import bcrypt from "bcryptjs";
import { Types } from "mongoose";
import { authRepository } from "../../src/modules/Auth/auth.repository";
import { User } from "../../src/modules/Auth/auth.model";
import { Token } from "../../src/models/token.model";
import { makeAuthedUser, makeUser } from "../helpers/factories";

/**
 * Tested against a real database, not a mock. Everything interesting here is a
 * property of the queries themselves: which fields a lookup opts into, whether a
 * second registration collides or refreshes, whether an activation code can be
 * spent twice, and whether a write actually reached storage.
 */

const CODE = "a".repeat(64);
const attributes = (over: Partial<{ userName: string; email: string; password: string; activationCode: string }> = {}) => ({
    userName: "tester",
    email: "tester@example.com",
    password: "$2a$04$notARealHashButShapedLikeOne0000000000000000000000000",
    activationCode: CODE,
    ...over,
});

describe("authRepository lookups opt into exactly what they need", () => {
    it("findByEmail returns the account without any sensitive field", async () => {
        const user = await makeUser({ email: "look@example.com" });

        const found = (await authRepository.findByEmail("look@example.com")) as unknown as Record<string, unknown>;

        expect(String(found._id)).toBe(String(user._id));
        expect(found.password).toBeUndefined();
        expect(found.activationCode).toBeUndefined();
        expect(found.forgetCode).toBeUndefined();
    });

    it("findByEmail answers null for an address nobody has", async () => {
        expect(await authRepository.findByEmail("nobody@example.com")).toBeNull();
    });

    it("findByEmailWithPassword is the only lookup that loads the hash", async () => {
        const user = await makeUser({ email: "pw@example.com" });

        const plain = await authRepository.findByEmail("pw@example.com");
        const withPassword = await authRepository.findByEmailWithPassword("pw@example.com");

        expect((plain as unknown as Record<string, unknown>).password).toBeUndefined();
        expect(typeof withPassword?.password).toBe("string");
        expect(withPassword?.password).toBe((await User.findById(user._id).select("+password"))?.password);
    });

    it("findByEmailWithResetCode loads the code and its expiry, and nothing else", async () => {
        const user = await makeUser({ email: "reset@example.com" });
        const expiresAt = new Date(Date.now() + 60_000);
        await authRepository.savePasswordReset(user._id as Types.ObjectId, "042917", expiresAt);

        const found = await authRepository.findByEmailWithResetCode("reset@example.com");

        expect(found?.forgetCode).toBe("042917");
        expect(found?.forgetCodeExpiresAt?.getTime()).toBe(expiresAt.getTime());
        expect((found as unknown as Record<string, unknown>).password).toBeUndefined();
    });
});

describe("authRepository registration: create, or resend for a pending account", () => {
    it("creates an account when the address is new", async () => {
        const { user: created, created: isNew, activationCode } = await authRepository.createOrResendUnconfirmed(attributes());

        expect(isNew).toBe(true);
        expect(activationCode).toBe(CODE);
        expect(created.isConfirmed).toBe(false);
        expect(created.role).toBe("customer");
        expect(await User.countDocuments({ email: "tester@example.com" })).toBe(1);
    });

    /**
     * A second registration over an UNCONFIRMED account neither collides with
     * the unique index nor changes the account's credentials (audit M-1): it
     * records its own code bound to its own password, applied only if THAT code
     * is the one used to activate (authz review #1).
     */
    it("records a second attempt beside the first without touching the account's credentials", async () => {
        const first = await authRepository.createOrResendUnconfirmed(attributes());
        const OTHER = "$2a$04$aDifferentHash000000000000000000000000000000000000000";

        const second = await authRepository.createOrResendUnconfirmed(attributes({ userName: "renamed", password: OTHER, activationCode: "b".repeat(64) }));

        expect(second.created).toBe(false);
        expect(String(second.user._id)).toBe(String(first.user._id));
        expect(second.activationCode).toBe("b".repeat(64));
        expect(await User.countDocuments({ email: "tester@example.com" })).toBe(1);

        const stored = await User.findById(first.user._id).select("+password +pendingRegistrations");
        expect(stored?.password).not.toBe(OTHER);
        expect(stored?.pendingRegistrations?.map((p) => p.userName)).toEqual(["tester", "renamed"]);

        // Activating with the second code applies the second attempt's credentials.
        const activated = await authRepository.activateByCode("b".repeat(64));
        expect(activated?.userName).toBe("renamed");
        expect((await User.findById(first.user._id).select("+password"))?.password).toBe(OTHER);
    });

    it("keeps createdAt from the original registration", async () => {
        const first = await authRepository.createOrResendUnconfirmed(attributes());
        const second = await authRepository.createOrResendUnconfirmed(attributes({ userName: "renamed" }));

        expect(second.user.createdAt.getTime()).toBe(first.user.createdAt.getTime());
    });

    it("never returns a hash to its caller", async () => {
        const created = (await authRepository.createOrResendUnconfirmed(attributes())).user as unknown as Record<string, unknown>;

        expect(JSON.stringify(created)).not.toContain(CODE);
        expect(JSON.stringify(created)).not.toContain("notARealHash");
    });
});

describe("authRepository activation is single-use", () => {
    it("confirms the account and consumes the code in one operation", async () => {
        await authRepository.createOrResendUnconfirmed(attributes());

        const activated = await authRepository.activateByCode(CODE);

        expect(activated?.isConfirmed).toBe(true);
        const stored = await User.findOne({ email: "tester@example.com" }).select("+pendingRegistrations");
        expect(stored?.isConfirmed).toBe(true);
        expect(stored?.pendingRegistrations).toBeUndefined();
    });

    it("answers null the second time the same code is presented", async () => {
        await authRepository.createOrResendUnconfirmed(attributes());
        await authRepository.activateByCode(CODE);

        expect(await authRepository.activateByCode(CODE)).toBeNull();
    });

    it("answers null for a code nobody holds, without touching anybody", async () => {
        await authRepository.createOrResendUnconfirmed(attributes());

        expect(await authRepository.activateByCode("c".repeat(64))).toBeNull();
        expect((await User.findOne({ email: "tester@example.com" }))?.isConfirmed).toBe(false);
    });
});

describe("authRepository password reset writes reach storage", () => {
    it("persists the code and its expiry, read back from the database", async () => {
        const user = await makeUser();
        const expiresAt = new Date(Date.now() + 600_000);

        await authRepository.savePasswordReset(user._id as Types.ObjectId, "123456", expiresAt);

        const stored = await User.findById(user._id).select("+forgetCode +forgetCodeExpiresAt");
        expect(stored?.forgetCode).toBe("123456");
        expect(stored?.forgetCodeExpiresAt?.getTime()).toBe(expiresAt.getTime());
    });

    it("applyNewPassword replaces the hash AND consumes the code", async () => {
        const user = await makeUser();
        await authRepository.savePasswordReset(user._id as Types.ObjectId, "123456", new Date(Date.now() + 600_000));
        const hash = await bcrypt.hash("Str0ngerPass", 4);

        await authRepository.applyNewPassword(user._id as Types.ObjectId, hash);

        const stored = await User.findById(user._id).select("+password +forgetCode +forgetCodeExpiresAt");
        expect(stored?.password).toBe(hash);
        expect(stored?.forgetCode).toBeUndefined();
        expect(stored?.forgetCodeExpiresAt).toBeUndefined();
    });

    it("touches only the account it was given", async () => {
        const mine = await makeUser({ email: "mine@example.com" });
        const theirs = await makeUser({ email: "theirs@example.com" });
        const before = (await User.findById(theirs._id).select("+password"))?.password;

        await authRepository.applyNewPassword(mine._id as Types.ObjectId, await bcrypt.hash("Str0ngerPass", 4));

        expect((await User.findById(theirs._id).select("+password"))?.password).toBe(before);
    });
});

describe("authRepository owns the Auth-side token writes", () => {
    it("records a session the middleware's own query can find", async () => {
        const user = await makeUser();
        const expiredAt = new Date(Date.now() + 86_400_000);

        await authRepository.recordSession("a-raw-jwt", user._id as Types.ObjectId, "jest", expiredAt);

        const stored = await Token.findOne({ token: "a-raw-jwt", isValid: true });
        expect(stored).not.toBeNull();
        expect(String(stored?.user)).toBe(String(user._id));
        expect(stored?.agent).toBe("jest");
        expect(stored?.expiredAt.getTime()).toBe(expiredAt.getTime());
    });

    it("invalidateSession revokes exactly one session and leaves the others alone", async () => {
        const user = await makeUser();
        await authRepository.recordSession("phone", user._id as Types.ObjectId, undefined, new Date(Date.now() + 1e6));
        await authRepository.recordSession("laptop", user._id as Types.ObjectId, undefined, new Date(Date.now() + 1e6));

        await authRepository.invalidateSession("phone");

        expect((await Token.findOne({ token: "phone" }))?.isValid).toBe(false);
        expect((await Token.findOne({ token: "laptop" }))?.isValid).toBe(true);
    });

    it("invalidateAllSessions revokes every session for that user only", async () => {
        const mine = await makeAuthedUser();
        const theirs = await makeAuthedUser();
        await authRepository.recordSession("second-device", mine.user._id as Types.ObjectId, undefined, new Date(Date.now() + 1e6));

        await authRepository.invalidateAllSessions(mine.user._id as Types.ObjectId);

        expect(await Token.countDocuments({ user: mine.user._id, isValid: true })).toBe(0);
        expect(await Token.countDocuments({ user: theirs.user._id, isValid: true })).toBe(1);
    });

    it("accepts a user id as a string as well as an ObjectId", async () => {
        const { user } = await makeAuthedUser();

        await authRepository.invalidateAllSessions(String(user._id));

        expect(await Token.countDocuments({ user: user._id, isValid: true })).toBe(0);
    });
});
