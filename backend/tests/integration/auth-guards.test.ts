import request from "supertest";
import jwt from "jsonwebtoken";
import app from "../../src/app";
import { User } from "../../src/modules/Auth/auth.model";
import { Token } from "../../src/models/token.model";
import { env } from "../../src/config/env";
import { makeAuthedUser, makeUser, sessionDigest } from "../helpers/factories";

/**
 * The authentication middleware has six ways to refuse a request and one way to
 * forbid one. The token-parsing three are covered as unit tests; these are the
 * three that need a real database behind them, plus the role gate.
 */

const authFor = async (userId: unknown) => {
    const token = jwt.sign({ userId, email: "x@example.com", role: "customer" }, env.JWT_SECRET, {
        expiresIn: "1d",
    });
    await Token.create({ token: sessionDigest(token), user: userId, expiredAt: new Date(Date.now() + 86_400_000) });
    return `${env.BEARER_TOKEN}${token}`;
};

describe("the middleware refuses a token whose account cannot be used", () => {
    /** The branch nothing exercised before: a live session for an account that
     *  was never activated. Login has its own 403; this is the other one. */
    it("403 ACCOUNT_NOT_ACTIVATED for a valid session on an unconfirmed account", async () => {
        const user = await makeUser({ isConfirmed: false });
        const auth = await authFor(user._id);

        const res = await request(app).get("/auth/me").set("Authorization", auth);

        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe("ACCOUNT_NOT_ACTIVATED");
    });

    it("401 USER_NOT_FOUND when the account behind a live session is gone", async () => {
        const user = await makeUser();
        const auth = await authFor(user._id);
        await User.deleteOne({ _id: user._id });

        const res = await request(app).get("/auth/me").set("Authorization", auth);

        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe("USER_NOT_FOUND");
    });

    it("401 SESSION_REVOKED once the session row is marked invalid", async () => {
        const { auth, token } = await makeAuthedUser();
        expect((await request(app).get("/auth/me").set("Authorization", auth)).status).toBe(200);

        await Token.updateOne({ token: sessionDigest(token) }, { $set: { isValid: false } });

        const res = await request(app).get("/auth/me").set("Authorization", auth);
        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe("SESSION_REVOKED");
    });

    it("401 TOKEN_MALFORMED when the header carries the wrong prefix", async () => {
        const { token } = await makeAuthedUser();

        const res = await request(app).get("/auth/me").set("Authorization", `Token ${token}`);

        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe("TOKEN_MALFORMED");
    });

    /** Every one of these guards runs on every protected route, not just Auth's. */
    it("applies the same refusal to another module's protected route", async () => {
        const user = await makeUser({ isConfirmed: false });
        const auth = await authFor(user._id);

        const res = await request(app).get("/cart").set("Authorization", auth);

        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe("ACCOUNT_NOT_ACTIVATED");
    });
});

/**
 * The wire form of an account, asserted at the HTTP boundary rather than only on
 * the mapper - so returning a document instead of the projection fails here even
 * though the model's transform would still have removed the secrets.
 */
describe("every Auth response publishes the same eleven-key account", () => {
    const PUBLIC_KEYS = ["_id", "createdAt", "email", "hasPassword", "isConfirmed", "language", "linkedAccounts", "phoneVerified", "role", "smsNotifications", "userName"];

    it("/auth/me answers success + user, and the user has exactly those keys", async () => {
        const { auth } = await makeAuthedUser();

        const res = await request(app).get("/auth/me").set("Authorization", auth);

        expect(res.status).toBe(200);
        expect(Object.keys(res.body).sort()).toEqual(["success", "user"]);
        expect(Object.keys(res.body.user).sort()).toEqual(PUBLIC_KEYS);
    });

    it("login answers success + message + token + user with the same projection", async () => {
        const user = await makeUser({ email: "shape@example.com" });
        await User.updateOne({ _id: user._id }, { isConfirmed: true });

        const res = await request(app)
            .post("/auth/login")
            .send({ email: "shape@example.com", password: "Passw0rdTest" });

        expect(Object.keys(res.body).sort()).toEqual(["message", "success", "token", "user"]);
        expect(Object.keys(res.body.user).sort()).toEqual(PUBLIC_KEYS);
    });

    it("register answers success + message + user with the same projection", async () => {
        const res = await request(app).post("/auth/register").send({
            userName: "shaper",
            email: "shaper@example.com",
            password: "Passw0rdTest",
            confirmPassword: "Passw0rdTest",
        });

        expect(res.status).toBe(201);
        expect(Object.keys(res.body).sort()).toEqual(["message", "success", "user"]);
        expect(Object.keys(res.body.user).sort()).toEqual(PUBLIC_KEYS);
    });

    it("logout answers success + message only", async () => {
        const { auth } = await makeAuthedUser();

        const res = await request(app).get("/auth").set("Authorization", auth);

        expect(Object.keys(res.body).sort()).toEqual(["message", "success"]);
    });
});

describe("the role gate reads the role off the authenticated account", () => {
    it("403 FORBIDDEN for a customer on an admin-only route", async () => {
        const { auth } = await makeAuthedUser();

        const res = await request(app).get("/coupon").set("Authorization", auth);

        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe("FORBIDDEN");
    });

    it("lets an admin through the same route", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });

        expect((await request(app).get("/coupon").set("Authorization", auth)).status).toBe(200);
    });

    /**
     * The role that matters is the stored one, not the one signed into the token:
     * a self-signed "admin" claim over a customer account must not open the gate.
     */
    it("ignores a role claimed by the token when the account says otherwise", async () => {
        const user = await makeUser({ role: "customer" });
        const forged = jwt.sign({ userId: user._id, email: user.email, role: "admin" }, env.JWT_SECRET, {
            expiresIn: "1d",
        });
        await Token.create({ token: sessionDigest(forged), user: user._id, expiredAt: new Date(Date.now() + 86_400_000) });

        const res = await request(app).get("/coupon").set("Authorization", `${env.BEARER_TOKEN}${forged}`);

        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe("FORBIDDEN");
    });
});
