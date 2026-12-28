import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { User } from "../../src/modules/Auth/auth.model";
import { Order } from "../../src/modules/Order/order.model";
import { OrderIssue } from "../../src/modules/Issue/issue.model";
import { LedgerEntry } from "../../src/modules/Finance/finance.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { PlatformSettings } from "../../src/modules/Settings/settings.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { useSmsSender } from "../../src/utils/sms";
import { makeAuthedUser, makeBurger, makeStorefront, PASSWORD, pick } from "../helpers/factories";
import { deliver as deliverHook, sessionEvent, stripeFake } from "../helpers/stripe-fake";

/** The restaurant offers the delivery, the driver takes it - the two calls one placement is. */
const assignAndAccept = async (vendorAuth: string, orderId: string, driver: { user: { _id: unknown }; auth: string }) => {
    const offered = await request(app).put(`/order/manage/${orderId}/driver`).set("Authorization", vendorAuth).send({ driverId: String(driver.user._id) });
    if (offered.status !== 200) return offered;
    return request(app).post(`/order/driver/${orderId}/accept`).set("Authorization", driver.auth);
};


/** Regressions for the review of wallet, driver pay, issues and phone verification. */

beforeAll(() => stripeFake.install());
beforeEach(() => stripeFake.reset());
const oid = (v: unknown) => v as Types.ObjectId;

async function basket(qty = 1) {
    const store = await makeStorefront({ fee: 25 });
    const burger = await makeBurger(oid(store.branch._id), { price: 100 });
    await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), quantity: qty, selections: pick(burger, { Size: ["Single"] }) });
    const admin = await makeAuthedUser({ role: "admin" });
    return { ...store, admin };
}
const credit = (adminAuth: string, userId: unknown, amount: number) =>
    request(app).post(`/wallet/users/${userId}/adjust`).set("Authorization", adminAuth).send({ asset: "money", amount, note: "Goodwill" });

async function carry(orderId: string, vendorAuth: string) {
    await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", vendorAuth).send({ status: "processing" });
    const driver = await makeAuthedUser({ role: "driver" });
    await DriverProfile.create({ userId: driver.user._id, isActive: true, onShift: true });
    await assignAndAccept(vendorAuth, orderId, driver);
    await request(app).patch(`/order/driver/${orderId}/status`).set("Authorization", driver.auth).send({ status: "out_for_delivery" });
    await request(app).patch(`/order/driver/${orderId}/status`).set("Authorization", driver.auth).send({ status: "delivered" });
    return driver;
}

describe("reconciliation", () => {
    it("rebuilds lost entries with the cash actually due and the driver's pay", async () => {
        await PlatformSettings.updateOne({ key: "platform" }, { $set: { driverPayPerDelivery: 20 } }, { upsert: true });
        const s = await basket(1); // 125
        await credit(s.admin.auth, s.customer.user._id, 25);
        const placed = await request(app).post("/order/checkout").set("Authorization", s.customer.auth).send({ addressId: String(s.address._id), paymentMethod: "cash", useWallet: true });
        const orderId: string = placed.body.order._id;
        await carry(orderId, s.vendor.auth);
        const before = (await LedgerEntry.find({ orderId }).lean()).map((e) => `${e.type}:${e.amount}`).sort();

        await LedgerEntry.deleteMany({ orderId });
        await request(app).post("/finance/reconcile").set("Authorization", s.admin.auth);
        const after = (await LedgerEntry.find({ orderId }).lean()).map((e) => `${e.type}:${e.amount}`).sort();
        expect(after).toEqual(before);
        expect(after).toEqual(expect.arrayContaining(["cash_collected:-100", "delivery_pay:20"]));
    });
});

describe("settling issues safely", () => {
    async function paidByCardAndDelivered() {
        const s = await basket(2);
        const started = await request(app).post("/order/checkout").set("Authorization", s.customer.auth).send({ addressId: String(s.address._id), paymentMethod: "card" });
        await deliverHook(sessionEvent(stripeFake.last()));
        const orderId: string = started.body.orderId;
        await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", s.vendor.auth).send({ status: "processing" });
        await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", s.vendor.auth).send({ status: "delivered" });
        const issue = await request(app).post("/issues").set("Authorization", s.customer.auth).send({ orderId, category: "damaged", description: "Crushed box" });
        return { ...s, orderId, issueId: issue.body.issue._id as string };
    }

    it("a refund Stripe made while the reply was lost is not made twice on retry", async () => {
        const s = await paidByCardAndDelivered();
        stripeFake.loseNextRefundReply = true;
        const lost = await request(app).post(`/issues/${s.issueId}/resolve`).set("Authorization", s.admin.auth).send({ type: "card_refund", amount: 50 });
        expect(lost.status).toBe(502);
        const retry = await request(app).post(`/issues/${s.issueId}/resolve`).set("Authorization", s.admin.auth).send({ type: "card_refund", amount: 50 });
        expect(retry.status).toBe(200);
        expect(stripeFake.issued.filter((r) => r.metadata.issueId === s.issueId)).toHaveLength(1);
    });

    it("a refund that later fails reverses the restaurant's charge and reopens the issue for another settlement", async () => {
        const s = await paidByCardAndDelivered();
        stripeFake.refundStatus = "pending";
        await request(app).post(`/issues/${s.issueId}/resolve`).set("Authorization", s.admin.auth).send({ type: "card_refund", amount: 40, chargeTo: "restaurant" });
        const refundId = (await OrderIssue.findById(s.issueId).lean())!.resolution!.refundId!;
        const failed = JSON.stringify({ id: "evt_f", object: "event", type: "refund.failed", data: { object: { id: refundId, object: "refund", status: "failed", metadata: { orderId: s.orderId, issueId: s.issueId } } } });
        expect((await deliverHook(failed)).status).toBe(200);

        const charges = await LedgerEntry.find({ orderId: s.orderId, type: "adjustment" }).lean();
        expect(charges.reduce((sum, e) => sum + e.amount, 0)).toBe(0);
        expect((await OrderIssue.findById(s.issueId).lean())!.status).toBe("in_review");
        expect(await Notification.countDocuments({ userId: s.customer.user._id, type: "issue.refund_failed" })).toBe(1);

        const again = await request(app).post(`/issues/${s.issueId}/resolve`).set("Authorization", s.admin.auth).send({ type: "wallet_credit", amount: 40, chargeTo: "restaurant" });
        expect(again.status).toBe(200);
        expect((await request(app).get("/wallet").set("Authorization", s.customer.auth)).body.wallet.balance).toBe(40);
        expect((await LedgerEntry.find({ orderId: s.orderId, type: "adjustment" }).lean()).reduce((sum, e) => sum + e.amount, 0)).toBe(-40);
    });

    it("never gives back more than was paid and not yet returned; a cancelled order is never charged to the restaurant", async () => {
        const s = await basket(2); // 225
        await credit(s.admin.auth, s.customer.user._id, 60);
        const placed = await request(app).post("/order/checkout").set("Authorization", s.customer.auth).send({ addressId: String(s.address._id), paymentMethod: "cash", useWallet: true });
        const orderId: string = placed.body.order._id;
        await request(app).post(`/order/${orderId}/cancel`).set("Authorization", s.customer.auth).send({ reason: "Changed my mind" });
        const issue = await request(app).post("/issues").set("Authorization", s.customer.auth).send({ orderId, category: "payment", description: "Where is my money" });

        const tooMuch = await request(app).post(`/issues/${issue.body.issue._id}/resolve`).set("Authorization", s.admin.auth).send({ type: "wallet_credit", amount: 225, chargeTo: "platform" });
        expect(tooMuch.body.error.code).toBe("AMOUNT_TOO_HIGH");
        const charged = await request(app).post(`/issues/${issue.body.issue._id}/resolve`).set("Authorization", s.admin.auth).send({ type: "none", chargeTo: "restaurant" });
        expect(charged.status).toBe(200); // nothing given, nothing charged
        expect(await LedgerEntry.countDocuments({ orderId })).toBe(0);
    });

    it("open issues close when the customer deletes the account", async () => {
        const s = await basket(1);
        const placed = await request(app).post("/order/checkout").set("Authorization", s.customer.auth).send({ addressId: String(s.address._id), paymentMethod: "cash" });
        const orderId: string = placed.body.order._id;
        await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", s.vendor.auth).send({ status: "processing" });
        await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", s.vendor.auth).send({ status: "delivered" });
        const issue = await request(app).post("/issues").set("Authorization", s.customer.auth).send({ orderId, category: "quality", description: "Cold food" });
        await request(app).delete("/auth/me").set("Authorization", s.customer.auth).send({ password: PASSWORD });
        expect((await OrderIssue.findById(issue.body.issue._id).lean())!.status).toBe("rejected");
        const res = await request(app).post(`/issues/${issue.body.issue._id}/resolve`).set("Authorization", s.admin.auth).send({ type: "wallet_credit", amount: 10 });
        expect(res.body.error.code).toBe("ISSUE_CLOSED");
    });
});

describe("the restaurant hears what to collect", () => {
    it("a wallet-covered order tells the restaurant there is nothing to collect", async () => {
        const s = await basket(1);
        await credit(s.admin.auth, s.customer.user._id, 500);
        await request(app).post("/order/checkout").set("Authorization", s.customer.auth).send({ addressId: String(s.address._id), paymentMethod: "cash", useWallet: true });
        const note = (await Notification.findOne({ userId: s.vendor.user._id, type: "order.new" }).lean()) ?? (await Notification.findOne({ userId: s.vendor.user._id }).sort({ createdAt: -1 }).lean());
        expect(note!.body).toContain("nothing to collect");
    });
});

describe("phone code guesses", () => {
    it("parallel wrong guesses cannot exceed the limit", async () => {
        const texts: string[] = [];
        useSmsSender({ send: async (_to, body) => (texts.push(body), true) });
        try {
            const me = await makeAuthedUser();
            await request(app).post("/auth/phone/send-code").set("Authorization", me.auth).send({ phone: "+201007770000" });
            const code = texts[0].match(/(\d{6})/)![1];
            const wrong = code === "000000" ? "111111" : "000000";
            await Promise.all(Array.from({ length: 12 }, () => request(app).post("/auth/phone/verify").set("Authorization", me.auth).send({ phone: "+201007770000", code: wrong })));
            const stored = await User.findById(me.user._id).select("+phoneCodeAttempts").lean();
            expect(stored!.phoneCodeAttempts).toBeLessThanOrEqual(5);
            expect((await request(app).post("/auth/phone/verify").set("Authorization", me.auth).send({ phone: "+201007770000", code })).body.error.code).toBe("TOO_MANY_ATTEMPTS");
        } finally {
            useSmsSender(undefined);
        }
    });
});

describe("the platform currency", () => {
    it("is locked once any wallet holds money", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const customer = await makeAuthedUser();
        await credit(admin.auth, customer.user._id, 10);
        const res = await request(app).patch("/settings").set("Authorization", admin.auth).send({ currency: "USD" });
        expect(res.body.error?.code).toBe("CURRENCY_LOCKED");
        expect((await Order.countDocuments({}))).toBe(0);
    });
});
