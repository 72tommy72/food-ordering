import request from "supertest";
import jwt from "jsonwebtoken";
import app from "../../src/app";
import { User } from "../../src/modules/Auth/auth.model";
import { Token } from "../../src/models/token.model";
import { env } from "../../src/config/env";
import { makeAuthedUser, makeUser, PASSWORD, sessionDigest } from "../helpers/factories";
import * as mail from "../../src/utils/sendEmail";
import { sha256Hex } from "../../src/common/security/hash";

const NEW_USER = {
    userName: "tester",
    email: "tester@example.com",
    password: "Passw0rdTest",
    confirmPassword: "Passw0rdTest",
};

/**
 * The activation code as the person receives it. Only a digest is stored, so
 * the email is the one place the code exists.
 */
let mailSpy: jest.SpyInstance;
beforeEach(() => {
    mailSpy = jest.spyOn(mail, "sendEmail");
});
afterEach(() => mailSpy.mockRestore());

const activationCodeOf = async (email: string) => {
    const call = [...mailSpy.mock.calls].reverse().find((c) => c[0].to === email);
    return String(call?.[0].html ?? "").match(/confirm-email\/([0-9a-f]{64})/)?.[1];
};

describe("full auth flow: register -> activate -> login -> protected route", () => {
    it("registers without ever returning the password or the activation code", async () => {
        const res = await request(app).post("/auth/register").send(NEW_USER);

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        const body = JSON.stringify(res.body);
        expect(body).not.toContain("password");
        expect(body).not.toContain("activationCode");
        expect(res.body.user).not.toHaveProperty("password");
    });

    it("BUG-02: emails a 64-character code and stores only its digest", async () => {
        await request(app).post("/auth/register").send(NEW_USER);
        const code = await activationCodeOf(NEW_USER.email);

        expect(code).toHaveLength(64);
        const stored = await User.findOne({ email: NEW_USER.email }).select("+pendingRegistrations +activationCode");
        expect(stored?.pendingRegistrations?.map((p) => p.codeDigest)).toEqual([sha256Hex(code!)]);
        expect(stored?.activationCode).toBeUndefined();
    });

    it("refuses login before activation", async () => {
        await request(app).post("/auth/register").send(NEW_USER);
        const res = await request(app)
            .post("/auth/login")
            .send({ email: NEW_USER.email, password: NEW_USER.password });

        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe("ACCOUNT_NOT_ACTIVATED");
    });

    it("BUG-04/BUG-05: activates via the emailed path and answers 200, not 500", async () => {
        await request(app).post("/auth/register").send(NEW_USER);
        const code = await activationCodeOf(NEW_USER.email);

        const res = await request(app).get(`/auth/confirm-email/${code}`);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);

        const user = await User.findOne({ email: NEW_USER.email }).select("+pendingRegistrations");
        expect(user?.isConfirmed).toBe(true);
        expect(user?.pendingRegistrations).toBeUndefined();
    });

    it("rejects a reused activation code", async () => {
        await request(app).post("/auth/register").send(NEW_USER);
        const code = await activationCodeOf(NEW_USER.email);
        await request(app).get(`/auth/confirm-email/${code}`);

        const again = await request(app).get(`/auth/confirm-email/${code}`);
        expect(again.status).toBe(404);
        expect(again.body.error.code).toBe("INVALID_ACTIVATION_CODE");
    });

    it("BUG-01: login records the token, and that token opens a protected route", async () => {
        await request(app).post("/auth/register").send(NEW_USER);
        const code = await activationCodeOf(NEW_USER.email);
        await request(app).get(`/auth/confirm-email/${code}`);

        const login = await request(app)
            .post("/auth/login")
            .send({ email: NEW_USER.email, password: NEW_USER.password });

        expect(login.status).toBe(200);
        expect(typeof login.body.token).toBe("string");
        expect(JSON.stringify(login.body)).not.toContain("password");

        // The row the middleware validates against really exists.
        const stored = await Token.findOne({ token: sessionDigest(login.body.token), isValid: true });
        expect(stored).not.toBeNull();

        const me = await request(app)
            .get("/auth/me")
            .set("Authorization", `${env.BEARER_TOKEN}${login.body.token}`);

        expect(me.status).toBe(200);
        expect(me.body.user.email).toBe(NEW_USER.email);
        expect(me.body.user).not.toHaveProperty("password");
    });

    it("rejects a signed-but-unregistered token with 401 (revocation actually works)", async () => {
        const user = await makeUser();
        const orphan = jwt.sign({ userId: user._id, email: user.email }, env.JWT_SECRET, { expiresIn: "1d" });

        const res = await request(app).get("/auth/me").set("Authorization", `${env.BEARER_TOKEN}${orphan}`);

        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe("SESSION_REVOKED");
    });

    it("BUG-03: an invalid or missing token yields 401, never 500", async () => {
        const none = await request(app).get("/auth/me");
        expect(none.status).toBe(401);

        const garbage = await request(app).get("/auth/me").set("Authorization", `${env.BEARER_TOKEN}garbage`);
        expect(garbage.status).toBe(401);
        expect(garbage.body.error.code).toBe("INVALID_TOKEN");

        const expired = jwt.sign({ userId: "x" }, env.JWT_SECRET, { expiresIn: -10 });
        const stale = await request(app).get("/auth/me").set("Authorization", `${env.BEARER_TOKEN}${expired}`);
        expect(stale.status).toBe(401);
        expect(stale.body.error.code).toBe("TOKEN_EXPIRED");
    });

    it("logout invalidates the session it was made with", async () => {
        const { auth } = await makeAuthedUser();
        expect((await request(app).get("/auth/me").set("Authorization", auth)).status).toBe(200);

        const out = await request(app).get("/auth").set("Authorization", auth);
        expect(out.status).toBe(200);

        const after = await request(app).get("/auth/me").set("Authorization", auth);
        expect(after.status).toBe(401);
        expect(after.body.error.code).toBe("SESSION_REVOKED");
    });

    it("rejects a duplicate confirmed email with 409, not 500", async () => {
        await makeUser({ email: "taken@example.com" });
        const res = await request(app)
            .post("/auth/register")
            .send({ ...NEW_USER, email: "taken@example.com" });

        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe("EMAIL_TAKEN");
    });
});

describe("forgot password -> reset -> login with the new password", () => {
    const NEW_PASSWORD = "Str0ngerPass";

    /** The code as emailed - the database only ever holds its digest. */
    let mailSpy: jest.SpyInstance;
    beforeEach(() => {
        mailSpy = jest.spyOn(mail, "sendEmail");
    });
    afterEach(() => mailSpy.mockRestore());

    const forgetCodeOf = async (email: string) => {
        const calls = mailSpy.mock.calls.filter(([m]) => m.to === email);
        const html = String(calls[calls.length - 1]?.[0]?.html ?? "");
        return html.match(/>(\d{6})</)?.[1];
    };
    const storedDigestOf = async (email: string) => {
        const doc = await User.findOne({ email }).select("+forgetCode");
        return doc?.forgetCode;
    };

    it("BUG-02: stores the reset code so the flow can complete", async () => {
        const user = await makeUser();
        const res = await request(app).patch("/auth/forget-password").send({ email: user.email });

        expect(res.status).toBe(200);
        const code = await forgetCodeOf(user.email);
        expect(code).toMatch(/^\d{6}$/);
        // Stored only as a digest.
        expect(await storedDigestOf(user.email)).toBe(sha256Hex(code!));
    });

    it("BUG-06: resets the password, clears the code, and the new password works", async () => {
        const user = await makeUser();
        await request(app).patch("/auth/forget-password").send({ email: user.email });
        const code = await forgetCodeOf(user.email);

        const reset = await request(app).patch("/auth/reset-password").send({
            email: user.email,
            forgetCode: code,
            password: NEW_PASSWORD,
            confirmPassword: NEW_PASSWORD,
        });
        expect(reset.status).toBe(200);

        // the code must be consumed, not left valid forever
        expect(await storedDigestOf(user.email)).toBeUndefined();

        const oldPw = await request(app).post("/auth/login").send({ email: user.email, password: PASSWORD });
        expect(oldPw.status).toBe(401);

        const newPw = await request(app)
            .post("/auth/login")
            .send({ email: user.email, password: NEW_PASSWORD });
        expect(newPw.status).toBe(200);
        expect(typeof newPw.body.token).toBe("string");
    });

    it("BUG-06: the same reset code cannot be replayed", async () => {
        const user = await makeUser();
        await request(app).patch("/auth/forget-password").send({ email: user.email });
        const code = await forgetCodeOf(user.email);

        const body = {
            email: user.email,
            forgetCode: code,
            password: NEW_PASSWORD,
            confirmPassword: NEW_PASSWORD,
        };
        expect((await request(app).patch("/auth/reset-password").send(body)).status).toBe(200);

        const replay = await request(app).patch("/auth/reset-password").send(body);
        expect(replay.status).toBe(400);
        expect(replay.body.error.code).toBe("INVALID_RESET_CODE");
    });

    it("invalidates every existing session after a password reset", async () => {
        const { user, auth } = await makeAuthedUser();
        await request(app).patch("/auth/forget-password").send({ email: user.email });
        const code = await forgetCodeOf(user.email);

        await request(app).patch("/auth/reset-password").send({
            email: user.email,
            forgetCode: code,
            password: NEW_PASSWORD,
            confirmPassword: NEW_PASSWORD,
        });

        const res = await request(app).get("/auth/me").set("Authorization", auth);
        expect(res.status).toBe(401);
    });

    it("does not reveal whether an email is registered", async () => {
        const known = await makeUser();
        const a = await request(app).patch("/auth/forget-password").send({ email: known.email });
        const b = await request(app).patch("/auth/forget-password").send({ email: "nobody@example.com" });

        expect(a.status).toBe(b.status);
        expect(a.body.message).toBe(b.body.message);
    });
});
