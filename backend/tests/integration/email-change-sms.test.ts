import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { User } from "../../src/modules/Auth/auth.model";
import { Token } from "../../src/models/token.model";
import { PlatformSettings } from "../../src/modules/Settings/settings.model";
import { settleOrderTexts } from "../../src/modules/Notification/order-sms";
import { useSmsSender } from "../../src/utils/sms";
import * as mail from "../../src/utils/sendEmail";
import { makeAuthedUser, makeBurger, makeSession, makeStorefront, PASSWORD, pick } from "../helpers/factories";
import { env } from "../../src/config/env";

/** Changing the account email by a code sent to the new address; order updates by SMS. */

let mailSpy: jest.SpyInstance;
beforeEach(() => (mailSpy = jest.spyOn(mail, "sendEmail")));
afterEach(() => mailSpy.mockRestore());
const lastMailTo = (to: string) => [...mailSpy.mock.calls].reverse().find((c) => c[0].to === to)?.[0] as { subject: string; html: string } | undefined;
const codeIn = (html?: string) => html?.match(/>(\d{6})</)?.[1];

describe("changing my email", () => {
    it("sends a code to the new address, moves the account, tells the old address and signs other devices out", async () => {
        const me = await makeAuthedUser({ email: "old.me@example.com" });
        const otherDevice = await makeSession(me.user);

        const wrong = await request(app).post("/auth/email/change").set("Authorization", me.auth).send({ newEmail: "new.me@example.com", password: "nope" });
        expect(wrong.body.error.code).toBe("INVALID_CURRENT_PASSWORD");
        const asked = await request(app).post("/auth/email/change").set("Authorization", me.auth).send({ newEmail: "New.Me@example.com", password: PASSWORD });
        expect(asked.status).toBe(200);
        expect(asked.body.sentTo).toMatch(/^n\*+@example\.com$/);
        const code = codeIn(lastMailTo("new.me@example.com")?.html)!;
        expect(code).toMatch(/^\d{6}$/);
        // Nothing changed yet.
        expect((await User.findById(me.user._id).lean())!.email).toBe("old.me@example.com");

        const bad = await request(app).post("/auth/email/confirm").set("Authorization", me.auth).send({ code: code === "000000" ? "111111" : "000000" });
        expect(bad.body.error.code).toBe("INVALID_CODE");
        const ok = await request(app).post("/auth/email/confirm").set("Authorization", me.auth).send({ code });
        expect(ok.status).toBe(200);
        expect(ok.body.user.email).toBe("new.me@example.com");
        expect(lastMailTo("old.me@example.com")?.subject).toBe("Your account email was changed");
        expect((await request(app).post("/auth/login").send({ email: "new.me@example.com", password: PASSWORD })).status).toBe(200);
        // This device stays signed in; the other one is out.
        expect((await request(app).get("/auth/me").set("Authorization", me.auth)).status).toBe(200);
        expect((await request(app).get("/auth/me").set("Authorization", `${env.BEARER_TOKEN}${otherDevice}`)).status).toBe(401);
        expect(await Token.countDocuments({ user: me.user._id, isValid: true })).toBeGreaterThanOrEqual(1);
    });

    it("refuses a taken or identical address and stops after 5 wrong codes", async () => {
        await makeAuthedUser({ email: "taken@example.com" });
        const me = await makeAuthedUser({ email: "me2@example.com" });
        const change = (newEmail: string) => request(app).post("/auth/email/change").set("Authorization", me.auth).send({ newEmail, password: PASSWORD });
        expect((await change("taken@example.com")).body.error.code).toBe("EMAIL_TAKEN");
        expect((await change("me2@example.com")).body.error.code).toBe("SAME_EMAIL");

        await change("fresh@example.com");
        const code = codeIn(lastMailTo("fresh@example.com")?.html)!;
        const wrong = code === "999999" ? "888888" : "999999";
        await Promise.all(Array.from({ length: 8 }, () => request(app).post("/auth/email/confirm").set("Authorization", me.auth).send({ code: wrong })));
        expect((await User.findById(me.user._id).select("+emailChangeAttempts").lean())!.emailChangeAttempts).toBeLessThanOrEqual(5);
        expect((await request(app).post("/auth/email/confirm").set("Authorization", me.auth).send({ code })).body.error.code).toBe("TOO_MANY_ATTEMPTS");
    });
});

describe("order updates by SMS", () => {
    const texts: Array<{ to: string; body: string }> = [];
    beforeEach(() => {
        texts.length = 0;
        useSmsSender({ send: async (to, body) => (texts.push({ to, body }), true) });
    });
    afterAll(() => useSmsSender(undefined));

    async function orderFor(verified: boolean, smsNotifications = true) {
        const store = await makeStorefront();
        await User.updateOne(
            { _id: store.customer.user._id },
            { $set: { language: "ar", smsNotifications, ...(verified ? { phone: "+201001112222", verifiedPhone: "+201001112222", phoneVerifiedAt: new Date() } : {}) } }
        );
        const burger = await makeBurger(store.branch._id as Types.ObjectId);
        await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
        const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
        return { ...store, orderId: placed.body.order._id as string };
    }
    const move = (auth: string, id: string, status: string, reason?: string) =>
        request(app).patch(`/order/manage/${id}/status`).set("Authorization", auth).send({ status, ...(reason ? { reason } : {}) });

    it("texts only the events the platform chose, to the verified phone, in the customer's language", async () => {
        await PlatformSettings.updateOne({ key: "platform" }, { $set: { smsOrderEvents: ["cancelled"] } }, { upsert: true });
        const s = await orderFor(true);
        await move(s.vendor.auth, s.orderId, "processing");
        await settleOrderTexts();
        expect(texts).toHaveLength(0);
        await move(s.vendor.auth, s.orderId, "cancelled", "Out of buns");
        await settleOrderTexts();
        expect(texts).toHaveLength(1);
        expect(texts[0].to).toBe("+201001112222");
        expect(texts[0].body).toMatch(/[؀-ۿ]/);
    });

    it("never texts an unverified phone or someone who switched SMS off; the setting is validated", async () => {
        await PlatformSettings.updateOne({ key: "platform" }, { $set: { smsOrderEvents: ["processing"] } }, { upsert: true });
        const unverified = await orderFor(false);
        await move(unverified.vendor.auth, unverified.orderId, "processing");
        const optedOut = await orderFor(true, false);
        await move(optedOut.vendor.auth, optedOut.orderId, "processing");
        await settleOrderTexts();
        expect(texts).toHaveLength(0);

        const me = await makeAuthedUser();
        expect((await request(app).patch("/auth/me").set("Authorization", me.auth).send({ smsNotifications: false })).body.user.smsNotifications).toBe(false);
        const admin = await makeAuthedUser({ role: "admin" });
        expect((await request(app).patch("/settings").set("Authorization", admin.auth).send({ smsOrderEvents: ["teleported"] })).status).toBe(422);
        const set = await request(app).patch("/settings").set("Authorization", admin.auth).send({ smsOrderEvents: ["ready", "out_for_delivery"] });
        expect(set.body.settings.smsOrderEvents).toEqual(["ready", "out_for_delivery"]);
    });
});
