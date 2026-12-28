import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { DeviceToken } from "../../src/modules/Notification/device.model";
import { setPushClient, settlePushes } from "../../src/modules/Notification/push.service";
import type { PushClient, PushMessage, SendOutcome } from "../../src/utils/fcm";
import { makeAuthedUser, makeBurger, makeStorefront, pick } from "../helpers/factories";

/**
 * Push notifications: registering devices, and every in-app notification
 * reaching the recipient's devices through FCM (a scripted sender here).
 */

const sent: Array<{ token: string; message: PushMessage }> = [];
const outcomes = new Map<string, SendOutcome>();
const fakeSender: PushClient = {
    async send(token, message) {
        sent.push({ token, message });
        return outcomes.get(token) ?? "sent";
    },
};

beforeEach(() => {
    sent.length = 0;
    outcomes.clear();
    setPushClient(fakeSender);
});
afterAll(() => setPushClient(undefined));

const token = (n: number | string) => `fcm-token-${n}-${"x".repeat(30)}`;
const register = (auth: string, t: string, platform = "android") => request(app).post("/notifications/devices").set("Authorization", auth).send({ token: t, platform });

describe("registering a device", () => {
    it("registers, re-registers without duplicating, and follows the account that registered it last", async () => {
        const a = await makeAuthedUser();
        const b = await makeAuthedUser();
        const first = await register(a.auth, token(1));
        expect(first.status).toBe(201);
        expect(first.body).toMatchObject({ device: { platform: "android" }, pushEnabled: true });
        await register(a.auth, token(1), "ios");
        expect(await DeviceToken.countDocuments()).toBe(1);

        await register(b.auth, token(1));
        const row = await DeviceToken.findOne({ token: token(1) }).lean();
        expect(String(row!.userId)).toBe(String(b.user._id));
    });

    it("keeps an account's ten most recent devices", async () => {
        const a = await makeAuthedUser();
        for (let i = 0; i < 12; i++) await register(a.auth, token(i));
        const kept = await DeviceToken.find({ userId: a.user._id }).lean();
        expect(kept).toHaveLength(10);
        expect(kept.map((d) => d.token)).not.toContain(token(0));
    });

    it("refuses a malformed token or platform; removing is idempotent and only ever your own", async () => {
        const a = await makeAuthedUser();
        const b = await makeAuthedUser();
        expect((await register(a.auth, "short")).status).toBe(422);
        expect((await register(a.auth, token(1), "windows")).status).toBe(422);
        expect((await register(a.auth, `${token(1)} <script>`)).status).toBe(422);

        await register(a.auth, token(1));
        const notYours = await request(app).delete("/notifications/devices").set("Authorization", b.auth).send({ token: token(1) });
        expect(notYours.body).toMatchObject({ removed: false });
        expect(await DeviceToken.countDocuments()).toBe(1);
        const mine = await request(app).delete("/notifications/devices").set("Authorization", a.auth).send({ token: token(1) });
        expect(mine.body).toMatchObject({ removed: true });
        expect((await request(app).delete("/notifications/devices").set("Authorization", a.auth).send({ token: token(1) })).body.removed).toBe(false);
    });

    it("signing out everywhere forgets every device of the account", async () => {
        const a = await makeAuthedUser();
        await register(a.auth, token(1));
        await register(a.auth, token(2), "web");
        await request(app).post("/auth/logout-all").set("Authorization", a.auth);
        expect(await DeviceToken.countDocuments({ userId: a.user._id })).toBe(0);
    });
});

describe("pushing", () => {
    async function placedOrder() {
        const store = await makeStorefront();
        const burger = await makeBurger(store.branch._id as Types.ObjectId);
        await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
        return store;
    }

    it("every notification reaches each of the recipient's devices, with the order in the data", async () => {
        const store = await placedOrder();
        await register(store.vendor.auth, token("vendor-phone"));
        await register(store.vendor.auth, token("vendor-web"), "web");
        await register(store.customer.auth, token("customer"));

        const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
        await settlePushes();

        const orderId = placed.body.order._id;
        const toVendor = sent.filter((s) => s.token.startsWith(token("vendor").slice(0, 16)));
        expect(sent.map((s) => s.token).sort()).toEqual([token("customer"), token("vendor-phone"), token("vendor-web")].sort());
        expect(toVendor.length).toBe(2);
        const vendorPush = sent.find((s) => s.token === token("vendor-phone"))!;
        expect(vendorPush.message.title).toMatch(/^New order #/);
        expect(vendorPush.message.data).toMatchObject({ type: "order.new", orderId, notificationId: expect.any(String) });
        expect(Object.values(vendorPush.message.data!).every((v) => typeof v === "string")).toBe(true);
    });

    it("a token FCM reports gone is forgotten; a failed send keeps it", async () => {
        const store = await placedOrder();
        await register(store.customer.auth, token("gone"));
        await register(store.customer.auth, token("flaky"));
        outcomes.set(token("gone"), "unregistered");
        outcomes.set(token("flaky"), "failed");

        await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
        await settlePushes();

        expect((await DeviceToken.find({ userId: store.customer.user._id }).lean()).map((d) => d.token)).toEqual([token("flaky")]);
    });

    it("with push switched off, notifications are still written and nothing is sent", async () => {
        setPushClient(null);
        const store = await placedOrder();
        await register(store.customer.auth, token("c"));
        expect((await register(store.customer.auth, token("c"))).body.pushEnabled).toBe(false);
        await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
        await settlePushes();
        expect(sent).toEqual([]);
        expect((await request(app).get("/notifications/unread-count").set("Authorization", store.customer.auth)).body.unreadCount).toBe(1);
    });
});
