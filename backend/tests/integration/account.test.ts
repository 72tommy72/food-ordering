import request from "supertest";
import app from "../../src/app";
import { User } from "../../src/modules/Auth/auth.model";
import { Token } from "../../src/models/token.model";
import { AuditEvent } from "../../src/modules/Audit/audit.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import * as mail from "../../src/utils/sendEmail";
import { MAX_RESET_ATTEMPTS } from "../../src/modules/Auth/auth.service";
import { makeAuthedUser, makeUser, PASSWORD, sessionDigest } from "../helpers/factories";

/**
 * The account features added for the platform: self-service profile and
 * password, sign-out variants, the administrators' directory and role changes,
 * and the per-account limit on reset-code guesses (audit H-1).
 */

describe("PATCH /auth/me", () => {
    it("updates username, phone and address", async () => {
        const { auth } = await makeAuthedUser();
        const res = await request(app)
            .patch("/auth/me")
            .set("Authorization", auth)
            .send({ userName: "renamed1", phone: "+20 100 000 0000", address: "12 Nile Street, Cairo" });

        expect(res.status).toBe(200);
        expect(res.body.user).toMatchObject({ userName: "renamed1", phone: "+20 100 000 0000", address: "12 Nile Street, Cairo" });
    });

    it("cannot change email or role - those keys are stripped", async () => {
        const { auth, user } = await makeAuthedUser();
        const res = await request(app)
            .patch("/auth/me")
            .set("Authorization", auth)
            .send({ userName: "renamed2", email: "evil@example.com", role: "admin" });

        expect(res.status).toBe(200);
        const stored = await User.findById(user._id);
        expect(stored?.email).toBe(user.email);
        expect(stored?.role).toBe("customer");
    });

    it("refuses an empty update with 422", async () => {
        const { auth } = await makeAuthedUser();
        const res = await request(app).patch("/auth/me").set("Authorization", auth).send({});
        expect(res.status).toBe(422);
    });

    it("requires a session", async () => {
        expect((await request(app).patch("/auth/me").send({ userName: "x12" })).status).toBe(401);
    });
});

describe("POST /auth/change-password", () => {
    const body = { currentPassword: PASSWORD, password: "N3wPassw0rd", confirmPassword: "N3wPassw0rd" };

    it("refuses a wrong current password with 400 and changes nothing", async () => {
        const { auth, user } = await makeAuthedUser();
        const before = (await User.findById(user._id).select("+password"))?.password;

        const res = await request(app)
            .post("/auth/change-password")
            .set("Authorization", auth)
            .send({ ...body, currentPassword: "Wr0ngPassword" });

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("INVALID_CURRENT_PASSWORD");
        expect((await User.findById(user._id).select("+password"))?.password).toBe(before);
    });

    it("changes the password, keeps this session, revokes the others", async () => {
        const { auth, user, token } = await makeAuthedUser();
        await Token.create({ token: "other-device-digest", user: user._id, expiredAt: new Date(Date.now() + 1e6) });

        const res = await request(app).post("/auth/change-password").set("Authorization", auth).send(body);

        expect(res.status).toBe(200);
        expect((await request(app).get("/auth/me").set("Authorization", auth)).status).toBe(200);
        expect((await Token.findOne({ token: "other-device-digest" }))?.isValid).toBe(false);
        expect((await Token.findOne({ token: sessionDigest(token) }))?.isValid).toBe(true);

        expect((await request(app).post("/auth/login").send({ email: user.email, password: PASSWORD })).status).toBe(401);
        expect((await request(app).post("/auth/login").send({ email: user.email, password: "N3wPassw0rd" })).status).toBe(200);
    });

    it("applies the new-password policy", async () => {
        const { auth } = await makeAuthedUser();
        const res = await request(app)
            .post("/auth/change-password")
            .set("Authorization", auth)
            .send({ currentPassword: PASSWORD, password: "weak", confirmPassword: "weak" });
        expect(res.status).toBe(422);
    });
});

describe("sign-out variants", () => {
    it("POST /auth/logout revokes only this session", async () => {
        const { auth, user } = await makeAuthedUser();
        await Token.create({ token: "second-digest", user: user._id, expiredAt: new Date(Date.now() + 1e6) });

        expect((await request(app).post("/auth/logout").set("Authorization", auth)).status).toBe(200);
        expect((await request(app).get("/auth/me").set("Authorization", auth)).status).toBe(401);
        expect((await Token.findOne({ token: "second-digest" }))?.isValid).toBe(true);
    });

    it("POST /auth/logout-all revokes every session of the account only", async () => {
        const { auth, user } = await makeAuthedUser();
        const other = await makeAuthedUser();
        await Token.create({ token: "second-digest", user: user._id, expiredAt: new Date(Date.now() + 1e6) });

        expect((await request(app).post("/auth/logout-all").set("Authorization", auth)).status).toBe(200);
        expect(await Token.countDocuments({ user: user._id, isValid: true })).toBe(0);
        expect(await Token.countDocuments({ user: other.user._id, isValid: true })).toBe(1);
    });
});

describe("GET /auth/users", () => {
    it("is for administrators only", async () => {
        const customer = await makeAuthedUser();
        expect((await request(app).get("/auth/users")).status).toBe(401);
        expect((await request(app).get("/auth/users").set("Authorization", customer.auth)).status).toBe(403);
    });

    it("pages, filters by role and searches email/username literally", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        await makeUser({ email: "alpha.vendor@example.com", userName: "alphavendor", role: "vendor" });
        await makeUser({ email: "beta@example.com", userName: "betacust" });

        const vendors = await request(app).get("/auth/users?role=vendor").set("Authorization", admin.auth);
        expect(vendors.status).toBe(200);
        expect(vendors.body.users.map((u: { email: string }) => u.email)).toEqual(["alpha.vendor@example.com"]);

        const search = await request(app).get("/auth/users?q=ALPHA.").set("Authorization", admin.auth);
        expect(search.body.users).toHaveLength(1);

        // A regex metacharacter is a literal, not a pattern.
        const literal = await request(app).get("/auth/users?q=.*").set("Authorization", admin.auth);
        expect(literal.body.users).toHaveLength(0);

        const paged = await request(app).get("/auth/users?limit=1&page=2").set("Authorization", admin.auth);
        expect(paged.body.pagination).toMatchObject({ page: 2, limit: 1, total: 3 });
        expect(paged.body.users).toHaveLength(1);
        expect(JSON.stringify(paged.body)).not.toContain("password");
    });
});

describe("PATCH /auth/users/:id/role", () => {
    it("moves an account to vendor and records the change as field names only", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const target = await makeUser();

        const res = await request(app)
            .patch(`/auth/users/${target._id}/role`)
            .set("Authorization", admin.auth)
            .send({ role: "vendor" });

        expect(res.status).toBe(200);
        expect(res.body.user.role).toBe("vendor");
        expect((await User.findById(target._id))?.role).toBe("vendor");

        const events = await AuditEvent.find({ entity: "user", entityId: String(target._id) }).lean();
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({ action: "user.role.update", fields: ["role"], actorRole: "admin" });
        expect(JSON.stringify(events[0])).not.toContain("vendor");
    });

    it("cannot grant admin", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const target = await makeUser();
        const res = await request(app)
            .patch(`/auth/users/${target._id}/role`)
            .set("Authorization", admin.auth)
            .send({ role: "admin" });
        expect(res.status).toBe(422);
        expect((await User.findById(target._id))?.role).toBe("customer");
    });

    it("cannot touch an administrator - 404, exactly like an unknown id", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const otherAdmin = await makeUser({ role: "admin" });

        const res = await request(app)
            .patch(`/auth/users/${otherAdmin._id}/role`)
            .set("Authorization", admin.auth)
            .send({ role: "customer" });

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe("USER_NOT_FOUND");
        expect((await User.findById(otherAdmin._id))?.role).toBe("admin");
    });

    it("takes a driver off the rota when the account leaves the driver role", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const driver = await makeUser({ role: "driver" });
        await DriverProfile.create({ userId: driver._id, isActive: true, onShift: true });

        await request(app)
            .patch(`/auth/users/${driver._id}/role`)
            .set("Authorization", admin.auth)
            .send({ role: "customer" });

        const profile = await DriverProfile.findOne({ userId: driver._id });
        expect(profile).toMatchObject({ isActive: false, onShift: false });
    });

    it("is for administrators only", async () => {
        const vendor = await makeAuthedUser({ role: "vendor" });
        const target = await makeUser();
        const res = await request(app)
            .patch(`/auth/users/${target._id}/role`)
            .set("Authorization", vendor.auth)
            .send({ role: "vendor" });
        expect(res.status).toBe(403);
    });
});

describe("reset codes die after too many wrong guesses (audit H-1)", () => {
    let mailSpy: jest.SpyInstance;
    beforeEach(() => {
        mailSpy = jest.spyOn(mail, "sendEmail");
    });
    afterEach(() => mailSpy.mockRestore());

    const lastCode = () => {
        const html = String(mailSpy.mock.calls[mailSpy.mock.calls.length - 1][0].html);
        return html.match(/>(\d{6})</)![1];
    };

    it(`accepts no code - not even the right one - after ${MAX_RESET_ATTEMPTS} misses`, async () => {
        const user = await makeUser();
        await request(app).patch("/auth/forget-password").send({ email: user.email });
        const code = lastCode();
        const wrong = (n: number) => String((Number(code) + n) % 1_000_000).padStart(6, "0");

        let last;
        for (let i = 1; i <= MAX_RESET_ATTEMPTS; i += 1) {
            last = await request(app)
                .patch("/auth/reset-password")
                .send({ email: user.email, forgetCode: wrong(i), password: "N3wPassw0rd", confirmPassword: "N3wPassw0rd" });
            expect(last.status).toBe(400);
            expect(last.body.error.code).toBe("INVALID_RESET_CODE");
        }
        expect(last!.body.error.message).toMatch(/Request a new reset code/);

        const right = await request(app)
            .patch("/auth/reset-password")
            .send({ email: user.email, forgetCode: code, password: "N3wPassw0rd", confirmPassword: "N3wPassw0rd" });
        expect(right.status).toBe(400);
        expect((await request(app).post("/auth/login").send({ email: user.email, password: PASSWORD })).status).toBe(200);
    });

    it("a fresh code resets the count", async () => {
        const user = await makeUser();
        await request(app).patch("/auth/forget-password").send({ email: user.email });
        const first = lastCode();
        await request(app)
            .patch("/auth/reset-password")
            .send({ email: user.email, forgetCode: first === "000000" ? "111111" : "000000", password: "N3wPassw0rd", confirmPassword: "N3wPassw0rd" });

        await request(app).patch("/auth/forget-password").send({ email: user.email });
        const second = lastCode();
        const stored = await User.findById(user._id).select("+forgetAttempts");
        expect(stored?.forgetAttempts).toBe(0);

        const ok = await request(app)
            .patch("/auth/reset-password")
            .send({ email: user.email, forgetCode: second, password: "N3wPassw0rd", confirmPassword: "N3wPassw0rd" });
        expect(ok.status).toBe(200);
    });
});
