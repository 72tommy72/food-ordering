/**
 * The side effects the HTTP tests cannot reach.
 *
 * `sendEmail` short-circuits to `true` whenever NODE_ENV is "test", which is what
 * keeps the suite off the network - and it also means the 502 branch, the one
 * that decides what a half-finished registration looks like, is unreachable
 * without replacing that one function. It is replaced here and nowhere else: the
 * database, the models and the repository are all real.
 */
jest.mock("../../src/utils/sendEmail", () => {
    const sendEmail = jest.fn(async () => true);
    return { __esModule: true, sendEmail, default: sendEmail };
});

import request from "supertest";
import app from "../../src/app";
import { sendEmail } from "../../src/utils/sendEmail";
import * as authService from "../../src/modules/Auth/auth.service";
import { User } from "../../src/modules/Auth/auth.model";
import { Token } from "../../src/models/token.model";
import { makeAuthedUser, makeUser, sessionDigest } from "../helpers/factories";
import { sha256Hex } from "../../src/common/security/hash";

const mailer = sendEmail as jest.MockedFunction<typeof sendEmail>;

/**
 * The reset code as the customer receives it. Only its digest is stored, so the
 * database cannot supply it - the email is the one place the code exists.
 */
const lastResetCode = (): string => {
    const html = String(mailer.mock.calls[mailer.mock.calls.length - 1]?.[0]?.html ?? "");
    const match = html.match(/>(\d{6})</);
    if (!match) throw new Error("no reset code in the last email");
    return match[1];
};

/** The activation code from the most recent email - the only place it exists in the clear. */
const lastActivationCode = (): string => {
    const html = String(mailer.mock.calls[mailer.mock.calls.length - 1]?.[0]?.html ?? "");
    const match = html.match(/confirm-email\/([0-9a-f]{64})/);
    if (!match) throw new Error("no activation code in the last email");
    return match[1];
};

const NEW_USER = {
    userName: "smtptester",
    email: "smtptester@example.com",
    password: "Passw0rdTest",
    confirmPassword: "Passw0rdTest",
};

beforeEach(() => {
    mailer.mockResolvedValue(true);
});

describe("registration when the mail server will not take the message", () => {
    it("answers 502 EMAIL_SEND_FAILED", async () => {
        mailer.mockResolvedValueOnce(false);

        const res = await request(app).post("/auth/register").send(NEW_USER);

        expect(res.status).toBe(502);
        expect(res.body.error.code).toBe("EMAIL_SEND_FAILED");
    });

    /**
     * The account is written BEFORE the message is sent and is deliberately not
     * rolled back. Losing it would turn a retryable mail outage into a lost
     * registration.
     */
    it("leaves the account persisted, unconfirmed, with a live activation code", async () => {
        mailer.mockResolvedValueOnce(false);

        await request(app).post("/auth/register").send(NEW_USER);

        const stored = await User.findOne({ email: NEW_USER.email }).select("+pendingRegistrations");
        expect(stored).not.toBeNull();
        expect(stored?.isConfirmed).toBe(false);
        expect(stored?.pendingRegistrations?.[0].codeDigest).toBe(sha256Hex(lastActivationCode()));
    });

    it("lets the caller register again: a new code is emailed, and the first one still works", async () => {
        mailer.mockResolvedValueOnce(false);
        await request(app).post("/auth/register").send(NEW_USER);
        const firstCode = lastActivationCode();

        const retry = await request(app).post("/auth/register").send(NEW_USER);

        expect(retry.status).toBe(201);
        const secondCode = lastActivationCode();
        expect(secondCode).not.toBe(firstCode);
        expect(await User.countDocuments({ email: NEW_USER.email })).toBe(1);
        expect((await request(app).get(`/auth/confirm-email/${firstCode}`)).status).toBe(200);
        // One activation spends every pending code.
        expect((await request(app).get(`/auth/confirm-email/${secondCode}`)).status).toBe(404);
    });

    /**
     * Authz review #1: keeping the FIRST registrant's credentials let anyone who
     * registered a stranger's email first have their password applied when the
     * real owner registered and clicked the owner's own link.
     */
    it("applies the credentials bound to the code that was used - never an earlier registrant's", async () => {
        await request(app).post("/auth/register").send({ ...NEW_USER, userName: "intruder", password: "Intrud3rPass", confirmPassword: "Intrud3rPass" });
        await request(app).post("/auth/register").send(NEW_USER);
        const ownersCode = lastActivationCode();

        expect((await request(app).get(`/auth/confirm-email/${ownersCode}`)).status).toBe(200);

        expect((await request(app).post("/auth/login").send({ email: NEW_USER.email, password: "Intrud3rPass" })).status).toBe(401);
        const login = await request(app).post("/auth/login").send({ email: NEW_USER.email, password: NEW_USER.password });
        expect(login.status).toBe(200);
        expect(login.body.user.userName).toBe(NEW_USER.userName);
    });

    /**
     * Audit M-1: a second registration used to REPLACE the pending account's
     * password, so anyone who knew a pending address could plant their own
     * password before the owner clicked the link.
     */
    it("never replaces the password or name of a pending account", async () => {
        await request(app).post("/auth/register").send(NEW_USER);
        const before = await User.findOne({ email: NEW_USER.email }).select("+password");

        const hijack = await request(app).post("/auth/register").send({
            ...NEW_USER,
            userName: "intruder",
            password: "Intrud3rPass",
            confirmPassword: "Intrud3rPass",
        });

        expect(hijack.status).toBe(201);
        const after = await User.findOne({ email: NEW_USER.email }).select("+password");
        expect(after?.password).toBe(before?.password);
        expect(after?.userName).toBe(NEW_USER.userName);
    });

    it("sends the activation link to the address that registered", async () => {
        await request(app).post("/auth/register").send(NEW_USER);

        expect(mailer).toHaveBeenCalledTimes(1);
        const [{ to, html }] = mailer.mock.calls[0];
        const code = lastActivationCode();
        expect(to).toBe(NEW_USER.email);
        expect(html).toContain(`/auth/confirm-email/${code}`);
        const stored = await User.findOne({ email: NEW_USER.email }).select("+pendingRegistrations");
        expect(stored?.pendingRegistrations?.[0].codeDigest).toBe(sha256Hex(code));
    });

    it("never puts the activation code in the response", async () => {
        const res = await request(app).post("/auth/register").send(NEW_USER);
        const code = lastActivationCode();

        expect(res.status).toBe(201);
        expect(JSON.stringify(res.body)).not.toContain(code);
        expect(JSON.stringify(res.body)).not.toContain(sha256Hex(code));
    });
});

describe("forget-password when the mail server will not take the message", () => {
    it("answers 502 and leaves the reset code live", async () => {
        const user = await makeUser();
        mailer.mockResolvedValueOnce(false);

        const res = await request(app).patch("/auth/forget-password").send({ email: user.email });

        expect(res.status).toBe(502);
        expect(res.body.error.code).toBe("EMAIL_SEND_FAILED");

        const stored = await User.findById(user._id).select("+forgetCode +forgetCodeExpiresAt");
        // Only the digest of the emailed code is stored.
        expect(stored?.forgetCode).toBe(sha256Hex(lastResetCode()));
        expect(stored?.forgetCodeExpiresAt!.getTime()).toBeGreaterThan(Date.now());
    });

    it("the code stored by a failed send still works", async () => {
        const user = await makeUser();
        mailer.mockResolvedValueOnce(false);
        await request(app).patch("/auth/forget-password").send({ email: user.email });
        const code = lastResetCode();

        const reset = await request(app).patch("/auth/reset-password").send({
            email: user.email,
            forgetCode: code,
            password: "Str0ngerPass",
            confirmPassword: "Str0ngerPass",
        });

        expect(reset.status).toBe(200);
    });

    /** An unknown address must not even reach the mailer, and must not be
     *  distinguishable from a known one. */
    it("does not send, and does not differ, for an address nobody holds", async () => {
        const known = await makeUser();
        const a = await request(app).patch("/auth/forget-password").send({ email: known.email });
        mailer.mockClear();

        const b = await request(app).patch("/auth/forget-password").send({ email: "nobody@example.com" });

        expect(mailer).not.toHaveBeenCalled();
        expect(b.status).toBe(a.status);
        expect(b.body).toEqual(a.body);
    });
});

describe("password reset revokes every session", () => {
    it("invalidates sessions on other devices too", async () => {
        const { user, auth } = await makeAuthedUser();
        const second = await makeAuthedUser();
        await Token.create({ token: "another-device", user: user._id, expiredAt: new Date(Date.now() + 1e6) });

        await request(app).patch("/auth/forget-password").send({ email: user.email });
        const code = lastResetCode();
        await request(app).patch("/auth/reset-password").send({
            email: user.email,
            forgetCode: code,
            password: "Str0ngerPass",
            confirmPassword: "Str0ngerPass",
        });

        expect(await Token.countDocuments({ user: user._id, isValid: true })).toBe(0);
        expect((await request(app).get("/auth/me").set("Authorization", auth)).status).toBe(401);
        // and only that user's sessions
        expect(await Token.countDocuments({ user: second.user._id, isValid: true })).toBe(1);
    });

    /**
     * The replay test only ever presents the RIGHT code, so on its own it cannot
     * tell "the code matched" from "a code was outstanding". This one presents a
     * well-formed code that is simply not the one that was issued.
     */
    it("refuses a wrong code while a real one is outstanding, and changes nothing", async () => {
        const user = await makeUser();
        await request(app).patch("/auth/forget-password").send({ email: user.email });
        const issued = lastResetCode();
        const wrong = issued === "000000" ? "111111" : "000000";
        const before = (await User.findById(user._id).select("+password"))?.password;

        const res = await request(app).patch("/auth/reset-password").send({
            email: user.email,
            forgetCode: wrong,
            password: "Str0ngerPass",
            confirmPassword: "Str0ngerPass",
        });

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("INVALID_RESET_CODE");

        const after = await User.findById(user._id).select("+password +forgetCode");
        expect(after?.password).toBe(before);
        // the real code is still outstanding - one wrong guess must not consume it
        expect(after?.forgetCode).toBe(sha256Hex(issued));
        // and the old password still works
        expect((await request(app).post("/auth/login").send({ email: user.email, password: "Passw0rdTest" })).status)
            .toBe(200);
    });

    it("refuses a code that has passed its expiry", async () => {
        const user = await makeUser();
        await request(app).patch("/auth/forget-password").send({ email: user.email });
        const code = lastResetCode();
        await User.updateOne({ _id: user._id }, { $set: { forgetCodeExpiresAt: new Date(Date.now() - 1000) } });

        const res = await request(app).patch("/auth/reset-password").send({
            email: user.email,
            forgetCode: code,
            password: "Str0ngerPass",
            confirmPassword: "Str0ngerPass",
        });

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("RESET_CODE_EXPIRED");
    });
});

/**
 * Logout has two branches and only one of them is reachable over HTTP: the
 * middleware always supplies `req.authToken`, so the "no token" branch - log out
 * everywhere - is only ever entered from inside. It is called directly here
 * rather than left unproven.
 */
describe("logout distinguishes this device from all devices", () => {
    it("with a token: revokes only that session", async () => {
        const { user, token } = await makeAuthedUser();
        await Token.create({ token: "other-device", user: user._id, expiredAt: new Date(Date.now() + 1e6) });

        await authService.logout(String(user._id), token);

        expect((await Token.findOne({ token: sessionDigest(token) }))?.isValid).toBe(false);
        expect((await Token.findOne({ token: "other-device" }))?.isValid).toBe(true);
    });

    it("without a token: revokes every session the account has", async () => {
        const { user, token } = await makeAuthedUser();
        await Token.create({ token: "other-device", user: user._id, expiredAt: new Date(Date.now() + 1e6) });

        await authService.logout(String(user._id));

        expect((await Token.findOne({ token: sessionDigest(token) }))?.isValid).toBe(false);
        expect((await Token.findOne({ token: "other-device" }))?.isValid).toBe(false);
    });

    it("never touches another account's sessions", async () => {
        const mine = await makeAuthedUser();
        const theirs = await makeAuthedUser();

        await authService.logout(String(mine.user._id));

        expect(await Token.countDocuments({ user: theirs.user._id, isValid: true })).toBe(1);
    });
});

describe("login records a session that matches the token it issued", () => {
    it("stores the JWT with an expiry taken from the token's own exp", async () => {
        const user = await makeUser({ email: "session@example.com" });
        await User.updateOne({ _id: user._id }, { isConfirmed: true });

        const res = await request(app)
            .post("/auth/login")
            .send({ email: "session@example.com", password: "Passw0rdTest" });

        expect(res.status).toBe(200);
        // Stored as a digest: the raw JWT is nowhere in the collection.
        expect(await Token.findOne({ token: res.body.token })).toBeNull();
        const stored = await Token.findOne({ token: sessionDigest(res.body.token) });
        expect(stored).not.toBeNull();
        expect(stored?.isValid).toBe(true);

        const exp = JSON.parse(Buffer.from(res.body.token.split(".")[1], "base64").toString()).exp;
        expect(stored?.expiredAt.getTime()).toBe(exp * 1000);
    });

    it("signs userId and role into the token - and no email", async () => {
        const user = await makeUser({ email: "claims@example.com", role: "admin" });
        await User.updateOne({ _id: user._id }, { isConfirmed: true });

        const res = await request(app)
            .post("/auth/login")
            .send({ email: "claims@example.com", password: "Passw0rdTest" });

        const claims = JSON.parse(Buffer.from(res.body.token.split(".")[1], "base64").toString());
        expect(String(claims.userId)).toBe(String(user._id));
        expect(claims.email).toBeUndefined();
        expect(claims.role).toBe("admin");
        expect(typeof claims.exp).toBe("number");
    });
});
