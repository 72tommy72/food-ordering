import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Order } from "../../src/modules/Order/order.model";
import { Product } from "../../src/modules/Product/product.model";
import { Cart } from "../../src/modules/Cart/cart.model";
import { Coupon } from "../../src/modules/Coupon/coupon.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { Restaurant } from "../../src/modules/Restaurant/restaurant.model";
import { DeliveryZone } from "../../src/modules/Delivery/delivery.model";
import { orderRepository } from "../../src/modules/Order/order.repository";
import { cartRepository } from "../../src/modules/Cart/cart.repository";
import { makeAuthedUser, makeBranch, makeBurger, makeProduct, makeRestaurant, makeStorefront, pick } from "../helpers/factories";
import { deliver, sessionEvent, stripeFake } from "../helpers/stripe-fake";

/** The restaurant offers the delivery, the driver takes it - the two calls one placement is. */
const assignAndAccept = async (vendorAuth: string, orderId: string, driver: { user: { _id: unknown }; auth: string }) => {
    const offered = await request(app).put(`/order/manage/${orderId}/driver`).set("Authorization", vendorAuth).send({ driverId: String(driver.user._id) });
    if (offered.status !== 200) return offered;
    return request(app).post(`/order/driver/${orderId}/accept`).set("Authorization", driver.auth);
};


/**
 * One test (at least) per finding of the independent review, so each fix stays fixed.
 */

beforeAll(() => stripeFake.install());
beforeEach(() => stripeFake.reset());

const oid = (v: unknown) => v as Types.ObjectId;
const day = () => new Date(Date.now() + 86_400_000);

async function basket(options: { fee?: number; price?: number; quantity?: number } = {}) {
    const store = await makeStorefront({ fee: options.fee ?? 25 });
    const burger = await makeBurger(oid(store.branch._id), { price: options.price ?? 100, quantity: options.quantity ?? 10 });
    await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), quantity: 2, selections: pick(burger, { Size: ["Single"] }) });
    return { ...store, burger };
}
const checkout = (auth: string, addressId: unknown, paymentMethod: "cash" | "card", key?: string) => {
    const req = request(app).post("/order/checkout").set("Authorization", auth);
    return (key ? req.set("Idempotency-Key", key) : req).send({ addressId: String(addressId), paymentMethod });
};
const applyCoupon = (auth: string, code: string) => request(app).post("/cart/coupon").set("Authorization", auth).send({ code });

describe("money path", () => {
    it("prices the coupon on its LIVE terms, not the copy taken when it was attached", async () => {
        const { customer, address } = await basket();
        const coupon = await Coupon.create({ code: "BIGSAVE", discountType: "fixed", discountValue: 150, minAmount: 0, expiresAt: day() });
        await applyCoupon(customer.auth, "BIGSAVE");
        await Coupon.updateOne({ _id: coupon._id }, { $set: { discountValue: 5 } });

        const view = await request(app).get("/cart").set("Authorization", customer.auth);
        expect(view.body.totals.discount).toBe(5);
        const res = await checkout(customer.auth, address._id, "cash");
        expect(res.body.order).toMatchObject({ discount: 5, coupon: { discountValue: 5, discount: 5 } });
    });

    it("redeems the coupon by identity: a rename cannot break settlement or consume another coupon", async () => {
        const { customer, address } = await basket();
        const a = await Coupon.create({ code: "SUMMER", discountType: "fixed", discountValue: 10, minAmount: 0, expiresAt: day() });
        await applyCoupon(customer.auth, "SUMMER");
        const res = await checkout(customer.auth, address._id, "card");
        await Coupon.updateOne({ _id: a._id }, { $set: { code: "SUMMER24" } });
        const b = await Coupon.create({ code: "SUMMER", discountType: "fixed", discountValue: 50, minAmount: 0, expiresAt: day(), maxUses: 1 });

        const hook = await deliver(sessionEvent(stripeFake.last()));
        expect(hook.body).toMatchObject({ orderStatus: "pending", paymentStatus: "paid" });
        expect((await Coupon.findById(a._id))!.usedCount).toBe(1);
        expect((await Coupon.findById(b._id))!.usedCount).toBe(0);
        expect(res.status).toBe(200);
    });

    it("an order is invisible to everyone until its payment is fully settled", async () => {
        const { vendor, customer, address } = await basket();
        const res = await checkout(customer.auth, address._id, "card");
        let seenMidway: unknown[] = ["not checked"];
        const spy = jest.spyOn(orderRepository, "reserveOne").mockImplementationOnce(async (...args) => {
            seenMidway = (await request(app).get("/order/manage").set("Authorization", vendor.auth)).body.orders;
            spy.mockRestore();
            return orderRepository.reserveOne(...args);
        });

        await deliver(sessionEvent(stripeFake.last()));
        expect(seenMidway).toEqual([]);
        expect((await request(app).get("/order/manage").set("Authorization", vendor.auth)).body.orders.map((o: { _id: string }) => o._id)).toEqual([res.body.orderId]);
    });

    it("a second delivery arriving mid-settlement is told to retry, and nothing is taken twice", async () => {
        const { customer, address, burger } = await basket();
        await checkout(customer.auth, address._id, "card");
        const session = stripeFake.last();
        let concurrent: request.Response | undefined;
        const spy = jest.spyOn(orderRepository, "reserveOne").mockImplementationOnce(async (...args) => {
            concurrent = await deliver(sessionEvent(session));
            spy.mockRestore();
            return orderRepository.reserveOne(...args);
        });

        const first = await deliver(sessionEvent(session));
        expect(first.body.duplicate).toBe(false);
        expect(concurrent!.status).toBe(409);
        expect(concurrent!.body.error.code).toBe("SETTLEMENT_IN_PROGRESS");
        expect((await deliver(sessionEvent(session))).body.duplicate).toBe(true);
        expect((await Product.findById(burger._id))!.quantity).toBe(8);
    });

    it("a basket that cannot be emptied after a cash order does not undo the order", async () => {
        const { customer, address, burger } = await basket();
        const clear = jest.spyOn(cartRepository, "clear").mockRejectedValueOnce(new Error("blip"));
        const res = await checkout(customer.auth, address._id, "cash");
        clear.mockRestore();

        expect(res.status).toBe(201);
        expect((await Product.findById(burger._id))!.quantity).toBe(8);
        expect(await Order.countDocuments({})).toBe(1);
    });

    it("a reservation that fails part-way with a database error leaks no stock", async () => {
        const { customer, address, branch, burger } = await basket();
        const fries = await makeProduct({ branchId: oid(branch._id), name: "Fries", quantity: 10 });
        await request(app).post("/cart/items").set("Authorization", customer.auth).send({ productId: String(fries._id) });
        const real = orderRepository.reserveOne.bind(orderRepository);
        let calls = 0;
        const spy = jest.spyOn(orderRepository, "reserveOne").mockImplementation(async (...args) => {
            calls += 1;
            if (calls === 2) throw new Error("connection reset");
            return real(...args);
        });
        const res = await checkout(customer.auth, address._id, "cash");
        spy.mockRestore();

        expect(res.status).toBe(500);
        expect((await Product.findById(burger._id))!.quantity).toBe(10);
        expect((await Product.findById(fries._id))!.quantity).toBe(10);
    });

    it("keeps a pending refund true to Stripe, and an administrator's retry asks Stripe first", async () => {
        const { vendor, customer, address } = await basket();
        const admin = await makeAuthedUser({ role: "admin" });
        const res = await checkout(customer.auth, address._id, "card");
        await deliver(sessionEvent(stripeFake.last()));
        stripeFake.refundStatus = "pending";
        await request(app).patch(`/order/manage/${res.body.orderId}/status`).set("Authorization", vendor.auth).send({ status: "cancelled", reason: "Closed" });
        const refundId = (await Order.findById(res.body.orderId).lean())!.refund!.refundId!;

        stripeFake.retrieveStatus = "succeeded";
        const retry = await request(app).post(`/order/manage/${res.body.orderId}/refund`).set("Authorization", admin.auth);
        expect(retry.body.order).toMatchObject({ paymentStatus: "refunded", refund: { status: "succeeded" } });
        expect(stripeFake.refunds).toHaveLength(1);

        // A later "failed" update from Stripe is recorded too.
        const event = JSON.stringify({ id: "evt_r", object: "event", type: "refund.updated", data: { object: { id: refundId, object: "refund", status: "failed", metadata: { orderId: res.body.orderId } } } });
        const hook = await deliver(event);
        expect(hook.body.handled).toBe(true);
        expect((await Order.findById(res.body.orderId).lean())!.refund!.status).toBe("failed");
    });

    it("each refund attempt uses its own idempotency key", async () => {
        const { vendor, customer, address } = await basket();
        const admin = await makeAuthedUser({ role: "admin" });
        const res = await checkout(customer.auth, address._id, "card");
        await deliver(sessionEvent(stripeFake.last()));
        stripeFake.refundStatus = "failed";
        await request(app).patch(`/order/manage/${res.body.orderId}/status`).set("Authorization", vendor.auth).send({ status: "cancelled", reason: "Closed" });
        stripeFake.refundStatus = "succeeded";
        await request(app).post(`/order/manage/${res.body.orderId}/refund`).set("Authorization", admin.auth);
        expect(stripeFake.refunds.map((r) => r.idempotencyKey)).toEqual([`refund-${res.body.orderId}-1`, `refund-${res.body.orderId}-2`]);
    });

    it("refuses a card checkout with nothing to charge", async () => {
        const { customer, address, zone } = await basket({ fee: 0 });
        await DeliveryZone.updateOne({ _id: zone._id }, { $set: { fee: 0 } });
        await Coupon.create({ code: "FREEFOOD", discountType: "percentage", discountValue: 100, minAmount: 0, expiresAt: day() });
        await applyCoupon(customer.auth, "FREEFOOD");
        const res = await checkout(customer.auth, address._id, "card");
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe("NOTHING_TO_CHARGE");
        expect(await Order.countDocuments({})).toBe(0);
    });

    it("refuses basket edits while a checkout holds the basket", async () => {
        const { customer, branch } = await basket();
        const cola = await makeProduct({ branchId: oid(branch._id), name: "Cola" });
        await Cart.updateOne({ userId: customer.user._id }, { $set: { checkoutLockedUntil: new Date(Date.now() + 60_000), checkoutLockToken: "someone" } });
        const res = await request(app).post("/cart/items").set("Authorization", customer.auth).send({ productId: String(cola._id) });
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe("CHECKOUT_IN_PROGRESS");
    });

    it("an idempotency key reused across payment methods still answers the cash order", async () => {
        const { customer, address } = await basket();
        await checkout(customer.auth, address._id, "card", "shared-key-0001");
        const first = await checkout(customer.auth, address._id, "cash", "shared-key-0001");
        const again = await checkout(customer.auth, address._id, "cash", "shared-key-0001");
        expect(first.status).toBe(201);
        expect(again.body).toMatchObject({ duplicate: true, order: { _id: first.body.order._id } });
    });
});

describe("authorization and scoping", () => {
    it("reviews of an unlisted restaurant's products are neither readable nor writable", async () => {
        const customer = await makeAuthedUser();
        const hidden = await makeRestaurant({ isActive: false });
        const product = await makeProduct({ branchId: oid((await makeBranch({ restaurantId: oid(hidden._id) }))._id) });
        expect((await request(app).get(`/reviews/product/${product._id}`)).status).toBe(404);
        expect((await request(app).post(`/reviews/product/${product._id}`).set("Authorization", customer.auth).send({ rating: 5 })).status).toBe(404);
    });

    it("an owner who is no longer a vendor stops receiving order notifications", async () => {
        const { vendor, customer, address } = await basket();
        const admin = await makeAuthedUser({ role: "admin" });
        await request(app).patch(`/auth/users/${vendor.user._id}/role`).set("Authorization", admin.auth).send({ role: "customer" });
        await checkout(customer.auth, address._id, "cash");
        expect(await Notification.countDocuments({ userId: vendor.user._id })).toBe(0);
    });

    it("deactivating a driver releases their orders not yet on the road and closes their order screens", async () => {
        const { vendor, customer, address } = await basket();
        const admin = await makeAuthedUser({ role: "admin" });
        const driver = await makeAuthedUser({ role: "driver" });
        await DriverProfile.create({ userId: driver.user._id, isActive: true, onShift: true });
        const placed = await checkout(customer.auth, address._id, "cash");
        const orderId = placed.body.order._id;
        await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", vendor.auth).send({ status: "processing" });
        await assignAndAccept(vendor.auth, orderId, driver);

        await request(app).patch(`/driver/${driver.user._id}/active`).set("Authorization", admin.auth).send({ isActive: false });

        expect((await Order.findById(orderId).lean())!.delivery).toBeUndefined();
        const screen = await request(app).get("/order/driver").set("Authorization", driver.auth);
        expect(screen.status).toBe(403);
        expect(screen.body.error.code).toBe("DRIVER_INACTIVE");
        // ...and a vendor's rota no longer lists them.
        const rota = await request(app).get("/driver").set("Authorization", vendor.auth);
        expect(rota.body.drivers.map((d: { userId: string }) => d.userId)).not.toContain(String(driver.user._id));
    });

    it("the webhook answers a non-JSON body with 400, not 500", async () => {
        const res = await request(app).post("/order/webhook").set("Content-Type", "text/plain").set("stripe-signature", "t=1,v1=x").send("hello");
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("INVALID_SIGNATURE");
    });

    it("the public delivery quote does not reveal an unlisted restaurant's branch", async () => {
        const { branch, zone, restaurant } = await makeStorefront();
        await Restaurant.updateOne({ _id: restaurant._id }, { $set: { isActive: false } });
        const res = await request(app).get(`/delivery/quote?branchId=${branch._id}&zoneId=${zone._id}`);
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe("BRANCH_NOT_FOUND");
    });

    it("public product responses do not carry the owner's account id", async () => {
        const product = await makeProduct();
        const res = await request(app).get(`/products/${product._id}`);
        expect(res.body.product).not.toHaveProperty("createdBy");
    });

    it("reports refuse dates before 2000 instead of failing", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const res = await request(app).get("/reports/sales?from=0999-01-01T00:00:00Z&to=0999-01-10T00:00:00Z").set("Authorization", admin.auth);
        expect(res.status).toBe(422);
    });

    it("the audit log accepts `to` on its own", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        expect((await request(app).get("/audit?to=2026-01-01T00:00:00Z").set("Authorization", admin.auth)).status).toBe(200);
    });
});
