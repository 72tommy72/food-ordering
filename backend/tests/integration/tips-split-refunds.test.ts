import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Order } from "../../src/modules/Order/order.model";
import { LedgerEntry } from "../../src/modules/Finance/finance.model";
import { WalletEntry } from "../../src/modules/Wallet/wallet.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { makeAuthedUser, makeBurger, makeStorefront, pick } from "../helpers/factories";
import { deliver as deliverHook, sessionEvent, stripeFake } from "../helpers/stripe-fake";

/** The restaurant offers the delivery, the driver takes it - the two calls one placement is. */
const assignAndAccept = async (vendorAuth: string, orderId: string, driver: { user: { _id: unknown }; auth: string }) => {
    const offered = await request(app).put(`/order/manage/${orderId}/driver`).set("Authorization", vendorAuth).send({ driverId: String(driver.user._id) });
    if (offered.status !== 200) return offered;
    return request(app).post(`/order/driver/${orderId}/accept`).set("Authorization", driver.auth);
};


/** Paying part card / part cash, tipping after delivery, and administrators' partial refunds. */

beforeAll(() => stripeFake.install());
beforeEach(() => stripeFake.reset());

const oid = (v: unknown) => v as Types.ObjectId;

/** A storefront with two 100 burgers in the basket (200 + 25 delivery = 225). */
async function basket() {
    const store = await makeStorefront({ fee: 25 });
    const burger = await makeBurger(oid(store.branch._id), { price: 100 });
    await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), quantity: 2, selections: pick(burger, { Size: ["Single"] }) });
    const admin = await makeAuthedUser({ role: "admin" });
    return { ...store, burger, admin };
}

const checkout = (auth: string, addressId: unknown, body: Record<string, unknown>) =>
    request(app).post("/order/checkout").set("Authorization", auth).send({ addressId: String(addressId), ...body });

async function paidByCard(body: Record<string, unknown> = {}) {
    const s = await basket();
    const started = await checkout(s.customer.auth, s.address._id, { paymentMethod: "card", ...body });
    expect(started.status).toBe(200);
    expect((await deliverHook(sessionEvent(stripeFake.last()))).status).toBe(200);
    return { ...s, started, orderId: started.body.orderId as string };
}

const setStatus = (auth: string, id: string, status: string, reason?: string) =>
    request(app).patch(`/order/manage/${id}/status`).set("Authorization", auth).send({ status, ...(reason ? { reason } : {}) });

async function withDriver(s: { vendor: { auth: string }; orderId: string }) {
    const rider = await makeAuthedUser({ role: "driver" });
    await DriverProfile.create({ userId: rider.user._id, isActive: true, onShift: true });
    await setStatus(s.vendor.auth, s.orderId, "processing");
    expect((await assignAndAccept(s.vendor.auth, s.orderId, rider)).status).toBe(200);
    expect((await request(app).patch(`/order/driver/${s.orderId}/status`).set("Authorization", rider.auth).send({ status: "out_for_delivery" })).status).toBe(200);
    return rider;
}

describe("part card, part cash", () => {
    it("charges the card the rest, shows the split, collects the cash part at the door and books it", async () => {
        const s = await paidByCard({ cashAmount: 75 });
        expect(s.started.body).toMatchObject({ totalPrice: 225, amountDue: 150, cashAmount: 75 });
        expect(stripeFake.last().amountTotal).toBe(15000);

        const order = await request(app).get(`/order/${s.orderId}`).set("Authorization", s.customer.auth);
        expect(order.body.order).toMatchObject({ paymentMethod: "card", paymentStatus: "paid", payment: { wallet: 0, card: 150, cash: 75 }, cashToCollect: 75 });
        const told = await Notification.findOne({ userId: s.vendor.user._id, type: "order.new" }).lean();
        expect(told!.body).toContain("collect 75");

        const rider = await withDriver(s);
        const delivered = await request(app).patch(`/order/driver/${s.orderId}/status`).set("Authorization", rider.auth).send({ status: "delivered" });
        expect(delivered.body.order.cashToCollect).toBe(0);
        const cash = await LedgerEntry.findOne({ orderId: s.orderId, type: "cash_collected" }).lean();
        expect([cash!.party, cash!.amount]).toEqual(["driver", -75]);
    });

    it("refuses a cash part that leaves nothing for the card, and on a cash order", async () => {
        const s = await basket();
        const all = await checkout(s.customer.auth, s.address._id, { paymentMethod: "card", cashAmount: 225 });
        expect([all.status, all.body.error.code]).toEqual([422, "CASH_AMOUNT_TOO_HIGH"]);
        const cashOrder = await checkout(s.customer.auth, s.address._id, { paymentMethod: "cash", cashAmount: 50 });
        expect(cashOrder.status).toBe(422);
    });

    it("a cancelled split order refunds exactly the card part", async () => {
        const s = await paidByCard({ cashAmount: 25 });
        await setStatus(s.vendor.auth, s.orderId, "cancelled", "Out of buns");
        expect(stripeFake.refunds).toHaveLength(1);
        expect(stripeFake.refunds[0].amount).toBe(20000);
        expect((await Order.findById(s.orderId).lean())).toMatchObject({ paymentStatus: "refunded", refund: { status: "succeeded", amount: 200 } });
    });
});

describe("administrators' partial refunds", () => {
    it("refund part of a delivered card order, charged to the restaurant; never more than the card holds", async () => {
        const s = await paidByCard();
        await setStatus(s.vendor.auth, s.orderId, "processing");
        await setStatus(s.vendor.auth, s.orderId, "delivered");
        const refund = (body: Record<string, unknown>, auth = s.admin.auth) => request(app).post(`/order/manage/${s.orderId}/refunds`).set("Authorization", auth).send(body);

        expect((await refund({ amount: 30, reason: "Missing fries" }, s.vendor.auth)).status).toBe(403);
        const first = await refund({ amount: 30, reason: "Missing fries", chargeTo: "restaurant" });
        expect(first.status).toBe(200);
        expect(first.body.order.partialRefunds).toEqual([expect.objectContaining({ amount: 30, status: "succeeded" })]);
        expect(stripeFake.refunds[0]).toMatchObject({ amount: 3000, metadata: { orderId: s.orderId, kind: "partial", seq: "1" }, idempotencyKey: `order-partial-refund-${s.orderId}-1` });
        expect((await LedgerEntry.findOne({ orderId: s.orderId, type: "adjustment" }).lean())!.amount).toBe(-30);
        expect(await Notification.countDocuments({ userId: s.customer.user._id, type: "order.refunded" })).toBe(1);
        expect(await Notification.countDocuments({ userId: s.vendor.user._id, type: "refund.charged" })).toBe(1);

        const tooMuch = await refund({ amount: 196, reason: "Everything" });
        expect([tooMuch.status, tooMuch.body.error.code, tooMuch.body.error.message]).toEqual([409, "AMOUNT_TOO_HIGH", "At most 195 can go back to the card"]);
        const rest = await refund({ amount: 195, reason: "Goodwill" });
        expect(rest.body.order.paymentStatus).toBe("refunded");
        expect((await refund({ amount: 1, reason: "More" })).body.error.code).toBe("REFUND_NOT_POSSIBLE");
    });

    it("a partial refund that fails at the bank reverses the restaurant's charge", async () => {
        const s = await paidByCard();
        await setStatus(s.vendor.auth, s.orderId, "processing");
        await setStatus(s.vendor.auth, s.orderId, "delivered");
        stripeFake.refundStatus = "pending";
        const made = await request(app).post(`/order/manage/${s.orderId}/refunds`).set("Authorization", s.admin.auth).send({ amount: 40, reason: "Cold", chargeTo: "restaurant" });
        expect(made.body.order.partialRefunds[0].status).toBe("pending");
        const refundId = stripeFake.issued[0].id;
        const failed = JSON.stringify({ id: "evt_pf", object: "event", type: "refund.failed", data: { object: { id: refundId, object: "refund", status: "failed", metadata: { orderId: s.orderId, kind: "partial", seq: "1" } } } });
        const hook = await deliverHook(failed);
        expect(hook.body).toMatchObject({ handled: true, duplicate: false });
        expect((await Order.findById(s.orderId).lean())!.partialRefunds![0].status).toBe("failed");
        const charges = await LedgerEntry.find({ orderId: s.orderId, type: "adjustment" }).lean();
        expect(charges.reduce((sum, e) => sum + e.amount, 0)).toBe(0);
        // A redelivery changes nothing.
        expect((await deliverHook(failed)).body.duplicate).toBe(true);
    });

    it("a later cancellation refunds only what the card still holds; cash orders and restaurant charges before delivery are refused", async () => {
        const s = await paidByCard();
        const refund = await request(app).post(`/order/manage/${s.orderId}/refunds`).set("Authorization", s.admin.auth).send({ amount: 20, reason: "Late" });
        expect(refund.status).toBe(200);
        const notYet = await request(app).post(`/order/manage/${s.orderId}/refunds`).set("Authorization", s.admin.auth).send({ amount: 5, reason: "Late", chargeTo: "restaurant" });
        expect(notYet.body.error.code).toBe("CHARGE_NOT_POSSIBLE");
        await setStatus(s.vendor.auth, s.orderId, "cancelled", "Closed early");
        expect(stripeFake.refunds.map((r) => r.amount)).toEqual([2000, 20500]);
        expect((await Order.findById(s.orderId).lean())).toMatchObject({ paymentStatus: "refunded", refund: { amount: 205 } });

        const cash = await basket();
        const placed = await checkout(cash.customer.auth, cash.address._id, { paymentMethod: "cash" });
        const onCash = await request(app).post(`/order/manage/${placed.body.order._id}/refunds`).set("Authorization", cash.admin.auth).send({ amount: 5, reason: "Late" });
        expect(onCash.body.error.code).toBe("REFUND_NOT_POSSIBLE");
    });
});

describe("tipping after delivery", () => {
    async function deliveredWithDriver() {
        const s = await basket();
        const placed = await checkout(s.customer.auth, s.address._id, { paymentMethod: "cash" });
        const orderId: string = placed.body.order._id;
        const rider = await withDriver({ vendor: s.vendor, orderId });
        await request(app).patch(`/order/driver/${orderId}/status`).set("Authorization", rider.auth).send({ status: "delivered" });
        return { ...s, orderId, rider };
    }
    const tip = (auth: string, orderId: string, body: Record<string, unknown>) => request(app).post(`/order/${orderId}/tip`).set("Authorization", auth).send(body);

    it("from the wallet: taken once, booked to the driver, who is told", async () => {
        const s = await deliveredWithDriver();
        await WalletEntry.create({ userId: s.customer.user._id, asset: "money", type: "admin_adjustment", amount: 30, key: `seed-${s.orderId}` });

        expect((await tip(s.customer.auth, s.orderId, { amount: 50, paymentMethod: "wallet" })).body.error.code).toBe("WALLET_INSUFFICIENT");
        const ok = await tip(s.customer.auth, s.orderId, { amount: 20, paymentMethod: "wallet" });
        expect(ok.status).toBe(201);
        expect(ok.body.order.afterTip).toMatchObject({ amount: 20, method: "wallet", status: "paid" });
        expect((await request(app).get("/wallet").set("Authorization", s.customer.auth)).body.wallet.balance).toBe(10);
        const booked = await LedgerEntry.findOne({ orderId: s.orderId, key: `${s.orderId}:driver:after-tip` }).lean();
        expect([booked!.party, String(booked!.partyId), booked!.amount, booked!.type]).toEqual(["driver", String(s.rider.user._id), 20, "tip"]);
        expect(await Notification.countDocuments({ userId: s.rider.user._id, type: "tip.received" })).toBe(1);
        expect((await tip(s.customer.auth, s.orderId, { amount: 5, paymentMethod: "wallet" })).body.error.code).toBe("ALREADY_TIPPED");
        // Reconciliation finds nothing missing.
        expect((await request(app).post("/finance/reconcile").set("Authorization", s.admin.auth)).body.entriesBooked).toBe(0);
    });

    it("by card: a session of its own, settled once by the webhook; an expired one can be tried again", async () => {
        const s = await deliveredWithDriver();
        const started = await tip(s.customer.auth, s.orderId, { amount: 15, paymentMethod: "card" });
        expect(started.status).toBe(200);
        expect(started.body).toMatchObject({ paymentMethod: "card", amount: 15, orderId: s.orderId });
        const session = stripeFake.last();
        expect([session.amountTotal, session.metadata.kind]).toEqual([1500, "tip"]);
        expect((await tip(s.customer.auth, s.orderId, { amount: 15, paymentMethod: "wallet" })).body.error.code).toBe("TIP_PENDING");

        // Expired unpaid: the tip is dropped and may start again.
        expect((await deliverHook(sessionEvent(session, "checkout.session.expired"))).body.handled).toBe(true);
        expect((await Order.findById(s.orderId).lean())!.afterTip).toBeUndefined();
        await tip(s.customer.auth, s.orderId, { amount: 25, paymentMethod: "card" });
        const second = stripeFake.last();

        const wrong = await deliverHook(sessionEvent(second, "checkout.session.completed", { amountTotal: 100 }));
        expect(wrong.body.error.code).toBe("PAYMENT_INTEGRITY_FAILED");
        const paid = await deliverHook(sessionEvent(second));
        expect(paid.body).toMatchObject({ handled: true, duplicate: false, orderId: s.orderId });
        expect((await deliverHook(sessionEvent(second))).body.duplicate).toBe(true);
        expect((await Order.findById(s.orderId).lean())!.afterTip).toMatchObject({ amount: 25, method: "card", status: "paid" });
        expect(await LedgerEntry.countDocuments({ orderId: s.orderId, key: `${s.orderId}:driver:after-tip`, amount: 25 })).toBe(1);
        // The order itself is untouched.
        expect((await Order.findById(s.orderId).lean())).toMatchObject({ orderStatus: "delivered", paymentStatus: "paid", tip: 0 });
    });

    it("only once the order has arrived, and not for someone else's order", async () => {
        const s = await basket();
        const placed = await checkout(s.customer.auth, s.address._id, { paymentMethod: "cash" });
        expect((await tip(s.customer.auth, placed.body.order._id, { amount: 10, paymentMethod: "wallet" })).body.error.code).toBe("TIP_NOT_POSSIBLE");
        const other = await makeAuthedUser();
        expect((await tip(other.auth, placed.body.order._id, { amount: 10, paymentMethod: "wallet" })).status).toBe(404);
    });
});
