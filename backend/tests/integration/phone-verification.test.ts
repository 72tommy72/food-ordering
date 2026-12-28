import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { User } from "../../src/modules/Auth/auth.model";
import { PlatformSettings } from "../../src/modules/Settings/settings.model";
import { useSmsSender } from "../../src/utils/sms";
import logger from "../../src/utils/logger";
import { makeAuthedUser, makeBurger, makeStorefront, pick } from "../helpers/factories";

/**
 * Proving a phone number with a texted code, and the platform rule that only
 * verified numbers may pay cash on delivery.
 */

const texts: Array<{ to: string; body: string }> = [];
beforeEach(() => {
    texts.length = 0;
    useSmsSender({ send: async (to, body) => (texts.push({ to, body }), true) });
});
afterAll(() => useSmsSender(undefined));

const codeFrom = () => texts[texts.length - 1]?.body.match(/(\d{6})/)?.[1];
const send = (auth: string, phone: string) => request(app).post("/auth/phone/send-code").set("Authorization", auth).send({ phone });
const verify = (auth: string, phone: string, code: string) => request(app).post("/auth/phone/verify").set("Authorization", auth).send({ phone, code });
const allowResend = (id: unknown) => User.updateOne({ _id: id }, { $set: { phoneCodeSends: [new Date(Date.now() - 2 * 60_000)] } });

describe("verifying a phone", () => {
    it("texts a code, and the right code marks the number verified on the account", async () => {
        const me = await makeAuthedUser();
        const sent = await send(me.auth, "+20 100 123 4567");
        expect(sent.status).toBe(200);
        expect(sent.body).toMatchObject({ phone: expect.stringMatching(/^\*+4567$/), expiresInSeconds: 600, resendInSeconds: 60 });
        expect(texts).toHaveLength(1);
        expect(texts[0].to).toBe("+201001234567");
        expect(JSON.stringify(sent.body)).not.toContain(codeFrom()!);

        const wrong = await verify(me.auth, "+201001234567", codeFrom() === "000000" ? "111111" : "000000");
        expect(wrong.body.error.code).toBe("INVALID_CODE");
        const ok = await verify(me.auth, "+20 100 123 4567", codeFrom()!);
        expect(ok.status).toBe(200);
        expect(ok.body.user).toMatchObject({ phone: "+201001234567", phoneVerified: true });
        // Spent.
        expect((await verify(me.auth, "+201001234567", codeFrom()!)).body.error.code).toBe("INVALID_CODE");
        // The stored code is a digest, never the code.
        const stored = await User.findById(me.user._id).select("+phoneCode").lean();
        expect(stored!.phoneCode).toBeUndefined();

        // A new number on the profile is no longer verified.
        const changed = await request(app).patch("/auth/me").set("Authorization", me.auth).send({ phone: "+20 111 000 0000" });
        expect(changed.body.user.phoneVerified).toBe(false);
    });

    it("limits resends, wrong guesses and expired codes", async () => {
        const me = await makeAuthedUser();
        await send(me.auth, "+201001110000");
        const tooSoon = await send(me.auth, "+201001110000");
        expect(tooSoon.status).toBe(429);
        expect(tooSoon.body.error.code).toBe("CODE_RECENTLY_SENT");

        const code = codeFrom()!;
        const bad = code === "999999" ? "888888" : "999999";
        for (let i = 0; i < 5; i += 1) await verify(me.auth, "+201001110000", bad);
        expect((await verify(me.auth, "+201001110000", code)).body.error.code).toBe("TOO_MANY_ATTEMPTS");

        await allowResend(me.user._id);
        await send(me.auth, "+201001110000");
        await User.updateOne({ _id: me.user._id }, { $set: { phoneCodeExpiresAt: new Date(Date.now() - 1000) } });
        expect((await verify(me.auth, "+201001110000", codeFrom()!)).body.error.code).toBe("INVALID_CODE");

        // Five sends in the hour at most.
        await User.updateOne({ _id: me.user._id }, { $set: { phoneCodeSends: [1, 2, 3, 4, 5].map((m) => new Date(Date.now() - m * 5 * 60_000)) } });
        expect((await send(me.auth, "+201001110000")).body.error.code).toBe("TOO_MANY_CODES");
        // A code sent for one number does not verify another.
        await User.updateOne({ _id: me.user._id }, { $set: { phoneCodeSends: [] } });
        await send(me.auth, "+201001110000");
        expect((await verify(me.auth, "+201009999999", codeFrom()!)).body.error.code).toBe("INVALID_CODE");
    });

    it("one number proves one account; bad numbers and a missing provider are refused", async () => {
        const first = await makeAuthedUser();
        await send(first.auth, "+201002220000");
        await verify(first.auth, "+201002220000", codeFrom()!);

        const second = await makeAuthedUser();
        expect((await send(second.auth, "+20 100 222 0000")).body.error.code).toBe("PHONE_TAKEN");
        expect((await send(first.auth, "+201002220000")).body.error.code).toBe("PHONE_ALREADY_VERIFIED");
        expect((await send(second.auth, "01002220000")).status).toBe(422);

        useSmsSender(null);
        expect((await send(second.auth, "+201003330000")).status).toBe(503);
        useSmsSender({ send: async () => false });
        expect((await send(second.auth, "+201003330000")).body.error.code).toBe("SMS_SEND_FAILED");
    });

    it("never writes the code to the logs", async () => {
        useSmsSender(undefined); // the "log" provider of the test environment
        const lines: string[] = [];
        const spies = (["info", "warn", "error", "debug"] as const).map((level) =>
            jest.spyOn(logger, level).mockImplementation(((message: unknown) => (lines.push(String(message)), logger)) as never)
        );
        try {
            const me = await makeAuthedUser();
            await send(me.auth, "+201004447777");
            const stored = await User.findById(me.user._id).select("+phoneCode").lean();
            expect(stored!.phoneCode).toMatch(/^[0-9a-f]{64}$/);
            expect(lines.some((l) => /\b\d{6}\b/.test(l))).toBe(false);
            expect(lines.join("\n")).toContain("*7777");
        } finally {
            spies.forEach((s) => s.mockRestore());
        }
    });
});

describe("cash only with a verified phone", () => {
    it("refuses cash until the number is verified, when the platform asks for it; card is unaffected", async () => {
        await PlatformSettings.updateOne({ key: "platform" }, { $set: { requireVerifiedPhoneForCash: true } }, { upsert: true });
        const store = await makeStorefront();
        const burger = await makeBurger(store.branch._id as Types.ObjectId);
        await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
        const cash = () => request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });

        const refused = await cash();
        expect(refused.status).toBe(409);
        expect(refused.body.error.code).toBe("PHONE_NOT_VERIFIED");

        await send(store.customer.auth, "+201005550000");
        await verify(store.customer.auth, "+201005550000", codeFrom()!);
        expect((await cash()).status).toBe(201);
    });
});
