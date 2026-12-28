import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Order } from "../../src/modules/Order/order.model";
import { Product } from "../../src/modules/Product/product.model";
import { Cart } from "../../src/modules/Cart/cart.model";
import { Coupon } from "../../src/modules/Coupon/coupon.model";
import { PlatformSettings } from "../../src/modules/Settings/settings.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { orderRepository } from "../../src/modules/Order/order.repository";
import { makeBurger, makeProduct, makeStorefront, pick } from "../helpers/factories";
import { deliver, sessionEvent, stripeFake } from "../helpers/stripe-fake";

/**
 * Card payments across the checkout -> Stripe -> webhook boundary. The charge
 * and the order are ONE set of terms: checkout writes them, Stripe is asked for
 * exactly that total, and settlement compares rather than recalculates. Money
 * taken is never lost: an unfulfillable paid order is cancelled and refunded,
 * and a transient failure is retried by Stripe rather than half-applied.
 */

beforeAll(() => stripeFake.install());
beforeEach(() => stripeFake.reset());

const oid = (v: unknown) => v as Types.ObjectId;

async function cardCheckout(options: { coupon?: boolean } = {}) {
    const store = await makeStorefront({ fee: 25 });
    const burger = await makeBurger(oid(store.branch._id), { price: 100, quantity: 10 });
    await request(app)
        .post("/cart/items")
        .set("Authorization", store.customer.auth)
        .send({ productId: String(burger._id), quantity: 2, selections: pick(burger, { Size: ["Double"] }) });
    if (options.coupon) {
        await Coupon.create({ code: "TENOFF", discountType: "fixed", discountValue: 10, minAmount: 0, expiresAt: new Date(Date.now() + 86_400_000) });
        await request(app).post("/cart/coupon").set("Authorization", store.customer.auth).send({ code: "TENOFF" });
    }
    const res = await request(app)
        .post("/order/checkout")
        .set("Authorization", store.customer.auth)
        .send({ addressId: String(store.address._id), paymentMethod: "card" });
    return { ...store, burger, res, session: stripeFake.last() };
}

const stockOf = async (id: unknown) => (await Product.findById(id))!.quantity;

describe("starting a card checkout", () => {
    it("asks Stripe for exactly the order's total, in the platform currency, and takes nothing yet", async () => {
        await PlatformSettings.updateOne({ key: "platform" }, { $set: { currency: "USD" } }, { upsert: true });
        const { res, session, burger, customer } = await cardCheckout({ coupon: true });

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ paymentMethod: "card", url: session.url, sessionId: session.id, totalPrice: 300 - 10 + 25, currency: "USD" });

        expect(session.currency).toBe("usd");
        expect(session.params.line_items.map((li) => [li.price_data.product_data.name, li.price_data.unit_amount, li.quantity])).toEqual([
            ["Smash Burger (Double)", 15000, 2],
            [expect.stringMatching(/^Delivery - /), 2500, 1],
        ]);
        expect(session.amountTotal).toBe(31500);
        expect(session.metadata).toEqual({ orderId: res.body.orderId, userId: String(customer.user._id) });
        expect(session.params.success_url).toContain("session_id={CHECKOUT_SESSION_ID}");
        expect(session.idempotencyKey).toBe(`checkout-${res.body.orderId}`);

        // Nothing taken, nothing visible: no stock, no coupon use, basket kept, no history entry.
        expect(await stockOf(burger._id)).toBe(10);
        expect((await Coupon.findOne({ code: "TENOFF" }))!.usedCount).toBe(0);
        expect((await Cart.findOne({ userId: customer.user._id }))!.items).toHaveLength(1);
        expect((await request(app).get("/order").set("Authorization", customer.auth)).body.orders).toEqual([]);
        expect((await request(app).get(`/order/${res.body.orderId}`).set("Authorization", customer.auth)).status).toBe(404);
    });

    it("leaves nothing behind when Stripe cannot be reached", async () => {
        stripeFake.failNextSession = true;
        const { res, customer } = await cardCheckout();
        expect(res.status).toBe(502);
        expect(res.body.error.code).toBe("PAYMENT_PROVIDER_UNAVAILABLE");
        expect(await Order.countDocuments({})).toBe(0);
        expect((await Cart.findOne({ userId: customer.user._id }))!.checkoutLockedUntil).toBeUndefined();
    });

    it("a new card checkout expires the customer's earlier unpaid session", async () => {
        const { customer, address, session } = await cardCheckout();
        const again = await request(app).post("/order/checkout").set("Authorization", customer.auth).send({ addressId: String(address._id), paymentMethod: "card" });
        expect(again.status).toBe(200);
        expect(stripeFake.expired).toEqual([session.id]);
    });
});

describe("settling a paid session", () => {
    it("marks the order paid and pending, takes stock and the coupon, empties the basket, tells the restaurant", async () => {
        const { res, session, burger, customer, vendor } = await cardCheckout({ coupon: true });

        const hook = await deliver(sessionEvent(session));

        expect(hook.status).toBe(200);
        expect(hook.body).toMatchObject({ handled: true, duplicate: false, orderStatus: "pending", paymentStatus: "paid" });
        const order = await Order.findById(res.body.orderId).lean();
        expect(order).toMatchObject({ paymentStatus: "paid", orderStatus: "pending", paymentIntentId: `pi_${session.id}` });
        expect(order!.timeline).toEqual([expect.objectContaining({ status: "pending", byRole: "system", note: "Payment received" })]);
        expect(await stockOf(burger._id)).toBe(8);
        expect((await Coupon.findOne({ code: "TENOFF" }))!.usedCount).toBe(1);
        expect((await Cart.findOne({ userId: customer.user._id }))!.items).toHaveLength(0);
        expect(await Notification.countDocuments({ userId: vendor.user._id, type: "order.new" })).toBe(1);

        const mine = await request(app).get("/order").set("Authorization", customer.auth);
        expect(mine.body.orders.map((o: { _id: string }) => o._id)).toEqual([res.body.orderId]);
        expect(mine.body.orders[0]).toMatchObject({ cashToCollect: 0, canCancel: true });
    });

    it("settles once however many times Stripe delivers the event", async () => {
        const { res, session, burger } = await cardCheckout();
        const first = await deliver(sessionEvent(session));
        const results = await Promise.all([1, 2, 3].map(() => deliver(sessionEvent(session))));

        expect(first.body.duplicate).toBe(false);
        results.forEach((r) => expect(r.body).toMatchObject({ handled: true, duplicate: true, orderId: res.body.orderId }));
        expect(await stockOf(burger._id)).toBe(8);
    });

    it("keeps a basket the customer changed after paying", async () => {
        const { session, customer, branch } = await cardCheckout();
        const extra = await makeProduct({ branchId: oid(branch._id), name: "Cola" });
        await request(app).post("/cart/items").set("Authorization", customer.auth).send({ productId: String(extra._id) });

        await deliver(sessionEvent(session));
        const cart = await Cart.findOne({ userId: customer.user._id });
        expect(cart!.items.map((l) => l.name)).toEqual(["Smash Burger", "Cola"]);
    });

    it("refuses a session whose amount or currency does not match the order, and settles nothing", async () => {
        const { res, session, burger } = await cardCheckout();

        const wrongAmount = await deliver(sessionEvent(session, "checkout.session.completed", { amountTotal: session.amountTotal - 100 }));
        expect(wrongAmount.status).toBe(400);
        expect(wrongAmount.body.error.code).toBe("PAYMENT_INTEGRITY_FAILED");

        const wrongCurrency = await deliver(sessionEvent(session, "checkout.session.completed", { currency: "usd" }));
        expect(wrongCurrency.body.error.code).toBe("PAYMENT_INTEGRITY_FAILED");

        expect((await Order.findById(res.body.orderId))!.paymentStatus).toBe("unpaid");
        expect(await stockOf(burger._id)).toBe(10);
    });

    it("leaves an uncollected session unpaid", async () => {
        const { res, session } = await cardCheckout();
        const hook = await deliver(sessionEvent(session, "checkout.session.completed", { paymentStatus: "unpaid" }));
        expect(hook.body).toMatchObject({ handled: false });
        expect((await Order.findById(res.body.orderId))!.paymentStatus).toBe("unpaid");
    });

    it("rejects a forged signature", async () => {
        const { session } = await cardCheckout();
        const res = await deliver(sessionEvent(session), "t=1,v1=forged");
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("INVALID_SIGNATURE");
    });
});

describe("money taken is never lost", () => {
    it("cancels and refunds a paid order whose stock is gone, and answers 2xx", async () => {
        const { res, session, burger } = await cardCheckout();
        await Product.updateOne({ _id: burger._id }, { $set: { quantity: 1 } });

        const hook = await deliver(sessionEvent(session));

        expect(hook.status).toBe(200);
        expect(hook.body).toMatchObject({ orderStatus: "cancelled", paymentStatus: "refunded" });
        // Always an explicit amount: everything the card was charged.
        expect(stripeFake.refunds).toEqual([{ payment_intent: `pi_${session.id}`, amount: session.amountTotal, idempotencyKey: `refund-${res.body.orderId}-1`, metadata: { orderId: res.body.orderId } }]);
        const order = await Order.findById(res.body.orderId).lean();
        expect(order).toMatchObject({ orderStatus: "cancelled", paymentStatus: "refunded", refund: { status: "succeeded", amount: order!.totalPrice } });
        expect(order!.cancellation).toMatchObject({ byRole: "system" });
        expect(await stockOf(burger._id)).toBe(1);
    });

    it("records a failed refund for an administrator to retry", async () => {
        const { res, session, burger } = await cardCheckout();
        await Product.updateOne({ _id: burger._id }, { $set: { quantity: 0 } });
        stripeFake.refundStatus = "failed";

        await deliver(sessionEvent(session));
        const order = await Order.findById(res.body.orderId).lean();
        expect(order).toMatchObject({ orderStatus: "cancelled", paymentStatus: "paid", refund: { status: "failed" } });
    });

    it("undoes the claim on a transient failure so Stripe's retry settles it", async () => {
        const { res, session, burger } = await cardCheckout();
        const blip = jest.spyOn(orderRepository, "reserveOne").mockRejectedValueOnce(new Error("connection reset"));

        const failed = await deliver(sessionEvent(session));
        blip.mockRestore();
        expect(failed.status).toBe(500);
        expect((await Order.findById(res.body.orderId))!.paymentStatus).toBe("unpaid");
        expect(await stockOf(burger._id)).toBe(10);

        const retried = await deliver(sessionEvent(session));
        expect(retried.body).toMatchObject({ duplicate: false, paymentStatus: "paid" });
        expect(await stockOf(burger._id)).toBe(8);
    });
});

describe("abandoned checkouts", () => {
    it("an expired session cancels the unpaid order, which stays out of every list", async () => {
        const { res, session, customer } = await cardCheckout();
        const hook = await deliver(sessionEvent(session, "checkout.session.expired"));
        expect(hook.body).toMatchObject({ handled: true, orderStatus: "cancelled" });
        expect((await Order.findById(res.body.orderId))!.orderStatus).toBe("cancelled");
        expect((await request(app).get("/order").set("Authorization", customer.auth)).body.orders).toEqual([]);
    });

    it("an expiry arriving after payment changes nothing", async () => {
        const { res, session } = await cardCheckout();
        await deliver(sessionEvent(session));
        const late = await deliver(sessionEvent(session, "checkout.session.expired"));
        expect(late.body).toMatchObject({ duplicate: true });
        expect(await Order.findById(res.body.orderId).lean()).toMatchObject({ orderStatus: "pending", paymentStatus: "paid" });
    });

    it("a payment that completes after an expiry is still honoured", async () => {
        const { res, session } = await cardCheckout();
        await deliver(sessionEvent(session, "checkout.session.expired"));
        const paid = await deliver(sessionEvent(session));
        expect(paid.body).toMatchObject({ duplicate: false, paymentStatus: "paid" });
        const order = await Order.findById(res.body.orderId).lean();
        expect(order).toMatchObject({ orderStatus: "pending", paymentStatus: "paid" });
        expect(order!.cancellation).toBeUndefined();
    });
});
