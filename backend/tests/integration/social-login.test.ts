import request from "supertest";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import app from "../../src/app";
import { User } from "../../src/modules/Auth/auth.model";
import { useJwksFetcher } from "../../src/modules/Auth/social/id-token";
import { env } from "../../src/config/env";
import * as mail from "../../src/utils/sendEmail";
import { makeAuthedUser, makeUser, PASSWORD } from "../helpers/factories";

/**
 * Sign in with Google / Apple. The provider's key set is served from memory:
 * tokens are signed here with a real RSA key and verified by the real code.
 */

const google = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const apple = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const stranger = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = (key: crypto.KeyObject, kid: string) => ({ ...(key.export({ format: "jwk" }) as object), kid, use: "sig", alg: "RS256" });

let fetches = 0;
beforeAll(() =>
    useJwksFetcher(async (url) => {
        fetches += 1;
        return { keys: url.includes("google") ? [jwk(google.publicKey, "g1")] : [jwk(apple.publicKey, "a1")] };
    })
);
afterAll(() => useJwksFetcher(undefined));

let seq = 0;
function googleToken(claims: Record<string, unknown> = {}, options: { key?: crypto.KeyObject; kid?: string; expiresIn?: number } = {}) {
    seq += 1;
    return jwt.sign(
        { sub: `g-${seq}`, email: `person${seq}@gmail.com`, email_verified: true, name: "Amina Hassan", ...claims },
        options.key ?? google.privateKey,
        { algorithm: "RS256", keyid: options.kid ?? "g1", issuer: "https://accounts.google.com", audience: "test-google-android", expiresIn: options.expiresIn ?? 300 }
    );
}
const appleToken = (claims: Record<string, unknown>) =>
    jwt.sign({ email_verified: "true", ...claims }, apple.privateKey, { algorithm: "RS256", keyid: "a1", issuer: "https://appleid.apple.com", audience: "com.example.food", expiresIn: 300 });

const signIn = (provider: string, body: Record<string, unknown>) => request(app).post(`/auth/social/${provider}`).send(body);

describe("signing in with Google or Apple", () => {
    it("makes a new customer account the first time and signs the same person in afterwards", async () => {
        const token = googleToken({ sub: "g-new", email: "Amina@Gmail.com" });
        const first = await signIn("google", { idToken: token, language: "ar" });
        expect(first.status).toBe(201);
        expect(first.body).toMatchObject({ created: true, user: { email: "amina@gmail.com", role: "customer", isConfirmed: true, hasPassword: false, linkedAccounts: ["google"], language: "ar" } });
        expect(first.body.user.userName).toMatch(/^[A-Za-z0-9]{3,20}$/);
        expect((await request(app).get("/auth/me").set("Authorization", `${env.BEARER_TOKEN}${first.body.token}`)).status).toBe(200);

        const again = await signIn("google", { idToken: googleToken({ sub: "g-new", email: "amina@gmail.com" }) });
        expect(again.status).toBe(200);
        expect(again.body).toMatchObject({ created: false, user: { _id: first.body.user._id } });
        expect(await User.countDocuments({ email: "amina@gmail.com" })).toBe(1);
    });

    it("links to an existing account with the same proven email; the password still works", async () => {
        const existing = await makeUser({ email: "karim@example.com" });
        const res = await signIn("google", { idToken: googleToken({ email: "karim@example.com" }) });
        expect(res.status).toBe(200);
        expect(res.body.user).toMatchObject({ _id: String(existing._id), hasPassword: true, linkedAccounts: ["google"] });
        expect((await request(app).post("/auth/login").send({ email: "karim@example.com", password: PASSWORD })).status).toBe(200);
    });

    it("an unconfirmed registration of the address is taken over by its proven owner", async () => {
        const spy = jest.spyOn(mail, "sendEmail");
        await request(app).post("/auth/register").send({ userName: "squatter", email: "owner@example.com", password: "Squatt3rPass", confirmPassword: "Squatt3rPass" });
        spy.mockRestore();

        const res = await signIn("google", { idToken: googleToken({ email: "owner@example.com" }) });
        expect(res.status).toBe(200);
        expect(res.body.user).toMatchObject({ isConfirmed: true, hasPassword: false });
        // The squatter's password is gone with the pending registration.
        expect((await request(app).post("/auth/login").send({ email: "owner@example.com", password: "Squatt3rPass" })).status).toBe(401);
    });

    it("refuses forged, expired, foreign-audience and wrong-nonce tokens, administrators and unknown people without an email", async () => {
        const forged = await signIn("google", { idToken: googleToken({}, { key: stranger.privateKey }) });
        expect(forged.status).toBe(401);
        expect(forged.body.error.code).toBe("INVALID_SOCIAL_TOKEN");
        expect((await signIn("google", { idToken: googleToken({}, { expiresIn: -120 }) })).status).toBe(401);
        const foreign = jwt.sign({ sub: "x", email: "x@gmail.com", email_verified: true }, google.privateKey, { algorithm: "RS256", keyid: "g1", issuer: "https://accounts.google.com", audience: "someone-elses-app", expiresIn: 300 });
        expect((await signIn("google", { idToken: foreign })).status).toBe(401);
        expect((await signIn("google", { idToken: googleToken({}, { kid: "unknown" }) })).status).toBe(401);
        expect((await signIn("google", { idToken: googleToken({ nonce: "the-right-nonce" }), nonce: "another-nonce" })).status).toBe(401);
        expect((await signIn("google", { idToken: googleToken({ nonce: crypto.createHash("sha256").update("raw-nonce-1").digest("hex") }), nonce: "raw-nonce-1" })).status).toBe(201);

        await makeUser({ email: "boss@example.com", role: "admin" });
        expect((await signIn("google", { idToken: googleToken({ email: "boss@example.com" }) })).body.error.code).toBe("SOCIAL_NOT_ALLOWED");

        const noEmail = await signIn("apple", { idToken: appleToken({ sub: "a-hidden" }) });
        expect(noEmail.status).toBe(422);
        expect(noEmail.body.error.code).toBe("EMAIL_REQUIRED");
        // An unverified email is not trusted to find or make an account either.
        expect((await signIn("google", { idToken: googleToken({ email_verified: false }) })).body.error.code).toBe("EMAIL_REQUIRED");
    });

    it("an unknown key id refetches the key set at most once a minute", async () => {
        const before = fetches;
        await signIn("google", { idToken: googleToken({}, { kid: "rotated-1" }) });
        await signIn("google", { idToken: googleToken({}, { kid: "rotated-2" }) });
        expect(fetches - before).toBeLessThanOrEqual(1);
    });

    it("tells the apps which providers are on, and refuses one that is off", async () => {
        expect((await request(app).get("/auth/social/providers")).body.providers).toEqual({ google: true, apple: true });
        const saved = env.APPLE_CLIENT_IDS;
        env.APPLE_CLIENT_IDS = undefined;
        try {
            expect((await signIn("apple", { idToken: appleToken({ sub: "a1", email: "a@privaterelay.appleid.com" }) })).body.error.code).toBe("SOCIAL_DISABLED");
            expect((await request(app).get("/auth/social/providers")).body.providers).toEqual({ google: true, apple: false });
        } finally {
            env.APPLE_CLIENT_IDS = saved;
        }
        expect((await signIn("facebook", { idToken: googleToken() })).status).toBe(422);
    });
});

describe("an account without a password", () => {
    it("sets its first password without a current one; unlinking the last way in is refused until then", async () => {
        const made = await signIn("google", { idToken: googleToken({ sub: "g-solo", email: "solo@gmail.com" }) });
        const auth = `${env.BEARER_TOKEN}${made.body.token}`;

        const unlink = await request(app).delete("/auth/social/google").set("Authorization", auth);
        expect(unlink.body.error.code).toBe("LAST_SIGN_IN_METHOD");

        const set = await request(app).post("/auth/change-password").set("Authorization", auth).send({ password: "N3wPassw0rd", confirmPassword: "N3wPassw0rd" });
        expect(set.status).toBe(200);
        expect((await request(app).get("/auth/me").set("Authorization", auth)).body.user.hasPassword).toBe(true);
        // From now on the current password is required.
        const again = await request(app).post("/auth/change-password").set("Authorization", auth).send({ password: "An0therPass", confirmPassword: "An0therPass" });
        expect(again.body.error.code).toBe("INVALID_CURRENT_PASSWORD");

        const unlinked = await request(app).delete("/auth/social/google").set("Authorization", auth);
        expect(unlinked.body.user.linkedAccounts).toEqual([]);
        expect((await request(app).post("/auth/login").send({ email: "solo@gmail.com", password: "N3wPassw0rd" })).status).toBe(200);
    });

    it("is deleted by confirming with DELETE rather than a password", async () => {
        const made = await signIn("google", { idToken: googleToken({ sub: "g-leaving", email: "leaving@gmail.com" }) });
        const auth = `${env.BEARER_TOKEN}${made.body.token}`;
        expect((await request(app).delete("/auth/me").set("Authorization", auth).send({})).status).toBe(422);
        expect((await request(app).delete("/auth/me").set("Authorization", auth).send({ confirmation: "DELETE" })).status).toBe(200);
        // The identity no longer signs in to the erased account: it makes a fresh one.
        const back = await signIn("google", { idToken: googleToken({ sub: "g-leaving", email: "leaving@gmail.com" }) });
        expect(back.status).toBe(201);
        expect(back.body.user._id).not.toBe(made.body.user._id);
    });
});

describe("linking", () => {
    it("links Apple to my account; a profile already on another account is refused", async () => {
        const me = await makeAuthedUser();
        const linked = await request(app).post("/auth/social/apple/link").set("Authorization", me.auth).send({ idToken: appleToken({ sub: "a-me", email: "relay1@privaterelay.appleid.com" }) });
        expect(linked.status).toBe(200);
        expect(linked.body.user.linkedAccounts).toEqual(["apple"]);
        const viaApple = await signIn("apple", { idToken: appleToken({ sub: "a-me" }) });
        expect(viaApple.body.user._id).toBe(String(me.user._id));

        const other = await makeAuthedUser();
        const taken = await request(app).post("/auth/social/apple/link").set("Authorization", other.auth).send({ idToken: appleToken({ sub: "a-me" }) });
        expect(taken.body.error.code).toBe("SOCIAL_ACCOUNT_IN_USE");
        const second = await request(app).post("/auth/social/apple/link").set("Authorization", me.auth).send({ idToken: appleToken({ sub: "a-other" }) });
        expect(second.body.error.code).toBe("SOCIAL_ALREADY_LINKED");
    });
});
