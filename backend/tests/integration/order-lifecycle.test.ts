import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Order } from "../../src/modules/Order/order.model";
import { Product } from "../../src/modules/Product/product.model";
import { Coupon } from "../../src/modules/Coupon/coupon.model";
import { AuditEvent } from "../../src/modules/Audit/audit.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { makeAuthedUser, makeBurger, makeStorefront, pick } from "../helpers/factories";
import { deliver, sessionEvent, stripeFake } from "../helpers/stripe-fake";

/** The restaurant offers the delivery, the driver takes it - the two calls one placement is. */
const assignAndAccept = async (vendorAuth: string, orderId: string, driver: { user: { _id: unknown }; auth: string }) => {
    const offered = await request(app).put(`/order/manage/${orderId}/driver`).set("Authorization", vendorAuth).send({ driverId: String(driver.user._id) });
    if (offered.status !== 200) return offered;
    return request(app).post(`/order/driver/${orderId}/accept`).set("Authorization", driver.auth);
};


/**
 * After checkout: customers see and withdraw their own orders; restaurants
 * accept, reject, dispatch and complete theirs; cancelling gives back stock,
 * the coupon use and - for a paid card order - the money. Every move is
 * conditional on the state the caller saw, audited, and announced.
 */

beforeAll(() => stripeFake.install());
beforeEach(() => stripeFake.reset());

const oid = (v: unknown) => v as Types.ObjectId;

async function placed(options: { paymentMethod?: "cash" | "card"; coupon?: boolean } = {}) {
    const store = await makeStorefront();
    const burger = await makeBurger(oid(store.branch._id), { price: 100, quantity: 10 });
    await request(app)
        .post("/cart/items")
        .set("Authorization", store.customer.auth)
        .send({ productId: String(burger._id), quantity: 2, selections: pick(burger, { Size: ["Single"] }) });
    if (options.coupon) {
        await Coupon.create({ code: `C${Date.now()}`.slice(0, 12), discountType: "fixed", discountValue: 10, minAmount: 0, expiresAt: new Date(Date.now() + 86_400_000) });
        const code = (await Coupon.findOne().sort({ createdAt: -1 }))!.code;
        await request(app).post("/cart/coupon").set("Authorization", store.customer.auth).send({ code });
    }
    const res = await request(app)
        .post("/order/checkout")
        .set("Authorization", store.customer.auth)
        .send({ addressId: String(store.address._id), paymentMethod: options.paymentMethod ?? "cash" });
    if (options.paymentMethod === "card") await deliver(sessionEvent(stripeFake.last()));
    const orderId = options.paymentMethod === "card" ? res.body.orderId : res.body.order._id;
    return { ...store, burger, orderId };
}

const setStatus = (auth: string, id: string, status: string, reason?: string) =>
    request(app).patch(`/order/manage/${id}/status`).set("Authorization", auth).send({ status, ...(reason ? { reason } : {}) });

const stockOf = async (id: unknown) => (await Product.findById(id))!.quantity;

async function onShiftDriver() {
    const driver = await makeAuthedUser({ role: "driver" });
    await DriverProfile.create({ userId: driver.user._id, isActive: true, onShift: true });
    return driver;
}

describe("customers", () => {
    it("see their orders by scope and cannot see anyone else's", async () => {
        const mine = await placed();
        const theirs = await placed();

        const active = await request(app).get("/order?scope=active").set("Authorization", mine.customer.auth);
        expect(active.body.orders.map((o: { _id: string }) => o._id)).toEqual([mine.orderId]);
        expect((await request(app).get("/order?scope=past").set("Authorization", mine.customer.auth)).body.orders).toEqual([]);
        expect((await request(app).get(`/order/${theirs.orderId}`).set("Authorization", mine.customer.auth)).status).toBe(404);
    });

    it("withdraw a pending cash order: stock and coupon come back", async () => {
        const { customer, orderId, burger } = await placed({ coupon: true });
        expect(await stockOf(burger._id)).toBe(8);

        const res = await request(app).post(`/order/${orderId}/cancel`).set("Authorization", customer.auth).send({ reason: "Ordered by mistake" });

        expect(res.status).toBe(200);
        expect(res.body.order).toMatchObject({ orderStatus: "cancelled", canCancel: false, cashToCollect: 0, cancellation: { byRole: "customer", reason: "Ordered by mistake" } });
        expect(res.body.order.timeline.map((t: { status: string }) => t.status)).toEqual(["pending", "cancelled"]);
        expect(await stockOf(burger._id)).toBe(10);
        expect((await Coupon.findOne())!.usedCount).toBe(0);
    });

    it("withdraw a pending card order: it is refunded in full", async () => {
        const { customer, orderId } = await placed({ paymentMethod: "card" });
        const res = await request(app).post(`/order/${orderId}/cancel`).set("Authorization", customer.auth).send({});
        expect(res.body.order).toMatchObject({ orderStatus: "cancelled", paymentStatus: "refunded", refund: { status: "succeeded" } });
        expect(stripeFake.refunds).toHaveLength(1);
    });

    it("cannot withdraw once the restaurant has accepted", async () => {
        const { customer, vendor, orderId } = await placed();
        await setStatus(vendor.auth, orderId, "processing");
        const res = await request(app).post(`/order/${orderId}/cancel`).set("Authorization", customer.auth).send({});
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe("ORDER_NOT_CANCELLABLE");
    });
});

describe("restaurants", () => {
    it("see their own queue only, with filters", async () => {
        const mine = await placed();
        await placed();
        const admin = await makeAuthedUser({ role: "admin" });

        const queue = await request(app).get("/order/manage?status=pending").set("Authorization", mine.vendor.auth);
        expect(queue.body.orders.map((o: { _id: string }) => o._id)).toEqual([mine.orderId]);
        expect(queue.body.orders[0]).toMatchObject({ customer: { _id: String(mine.customer.user._id) }, nextStatuses: ["processing", "cancelled"] });

        const byNumber = await request(app).get(`/order/manage?number=${mine.orderId.slice(-6)}`).set("Authorization", admin.auth);
        expect(byNumber.body.orders.map((o: { _id: string }) => o._id)).toEqual([mine.orderId]);

        expect((await request(app).get("/order/manage").set("Authorization", admin.auth)).body.pagination.total).toBe(2);
        expect((await request(app).get("/order/manage?paymentMethod=card").set("Authorization", admin.auth)).body.orders).toEqual([]);
    });

    it("an unpaid card checkout is in nobody's queue", async () => {
        const store = await makeStorefront();
        const burger = await makeBurger(oid(store.branch._id));
        await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
        await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "card" });
        expect((await request(app).get("/order/manage").set("Authorization", store.vendor.auth)).body.orders).toEqual([]);
    });

    it("cannot see or move another restaurant's order - 404", async () => {
        const mine = await placed();
        const theirs = await placed();
        expect((await request(app).get(`/order/manage/${theirs.orderId}`).set("Authorization", mine.vendor.auth)).status).toBe(404);
        expect((await setStatus(mine.vendor.auth, theirs.orderId, "processing")).status).toBe(404);
    });

    it("accept, then hand over without a driver; delivering a cash order marks it paid; everything is audited and announced", async () => {
        const { vendor, customer, orderId } = await placed();

        const accepted = await setStatus(vendor.auth, orderId, "processing");
        expect(accepted.status).toBe(200);
        expect(accepted.body.order).toMatchObject({ orderStatus: "processing", nextStatuses: ["ready", "delivered", "cancelled"] });

        const done = await setStatus(vendor.auth, orderId, "delivered");
        expect(done.body.order).toMatchObject({ orderStatus: "delivered", paymentStatus: "paid", cashToCollect: 0, nextStatuses: [] });

        const events = await AuditEvent.find({ entity: "order", entityId: orderId }).sort({ at: 1 }).lean();
        expect(events.map((e) => e.action)).toEqual(["order.processing", "order.delivered"]);
        expect(events[0].fields).toEqual(["orderStatus"]);
        const told = await Notification.find({ userId: customer.user._id }).lean();
        expect(told.map((n) => n.type).sort()).toEqual(["order.delivered", "order.placed", "order.processing"]);
    });

    it("rejecting needs a reason, and gives the stock back", async () => {
        const { vendor, orderId, burger, customer } = await placed();
        expect((await setStatus(vendor.auth, orderId, "cancelled")).status).toBe(422);

        const res = await setStatus(vendor.auth, orderId, "cancelled", "Kitchen closed early");
        expect(res.body.order).toMatchObject({ orderStatus: "cancelled", cancellation: { byRole: "vendor", reason: "Kitchen closed early" } });
        expect(await stockOf(burger._id)).toBe(10);
        const note = await Notification.findOne({ userId: customer.user._id, type: "order.cancelled" }).lean();
        expect(note!.body).toContain("Kitchen closed early");
    });

    it("cannot send an order out without a driver, skip a step, or move a finished order", async () => {
        const { vendor, orderId } = await placed();
        const early = await setStatus(vendor.auth, orderId, "delivered");
        expect(early.status).toBe(409);
        expect(early.body.error.code).toBe("INVALID_TRANSITION");

        await setStatus(vendor.auth, orderId, "processing");
        const noDriver = await setStatus(vendor.auth, orderId, "out_for_delivery");
        expect(noDriver.status).toBe(409);
        expect(noDriver.body.error.code).toBe("DRIVER_NOT_ASSIGNED");

        await setStatus(vendor.auth, orderId, "cancelled", "Out of buns");
        const again = await setStatus(vendor.auth, orderId, "processing");
        expect(again.status).toBe(409);
        expect(again.body.error.message).toBe("This order is already cancelled");
    });

    it("a vendor cannot cancel a run already on the road; an administrator can", async () => {
        const { vendor, orderId } = await placed();
        const admin = await makeAuthedUser({ role: "admin" });
        const driver = await onShiftDriver();
        await setStatus(vendor.auth, orderId, "processing");
        await assignAndAccept(vendor.auth, orderId, driver);
        await setStatus(vendor.auth, orderId, "out_for_delivery");

        expect((await setStatus(vendor.auth, orderId, "cancelled", "Customer unreachable")).status).toBe(403);
        const byAdmin = await setStatus(admin.auth, orderId, "cancelled", "Customer unreachable");
        expect(byAdmin.status).toBe(200);
        expect(await Notification.countDocuments({ userId: driver.user._id, type: "order.cancelled" })).toBe(1);
    });

    it("two people accepting the same order at once: one wins, the other is told", async () => {
        const { vendor, orderId } = await placed();
        const admin = await makeAuthedUser({ role: "admin" });
        const [a, b] = await Promise.all([setStatus(vendor.auth, orderId, "processing"), setStatus(admin.auth, orderId, "processing")]);

        expect([a.status, b.status].sort()).toEqual([200, 409]);
        expect(["CONCURRENT_MODIFICATION", "INVALID_TRANSITION"]).toContain([a, b].find((r) => r.status === 409)!.body.error.code);
        const order = await Order.findById(orderId).lean();
        expect(order!.timeline.filter((t) => t.status === "processing")).toHaveLength(1);
    });

    it("cancelling a paid card order refunds it; a failed refund can be retried by an administrator", async () => {
        const { vendor, orderId } = await placed({ paymentMethod: "card" });
        const admin = await makeAuthedUser({ role: "admin" });
        stripeFake.refundStatus = "failed";

        const res = await setStatus(vendor.auth, orderId, "cancelled", "Out of stock");
        expect(res.body.order).toMatchObject({ orderStatus: "cancelled", paymentStatus: "paid", refund: { status: "failed" } });

        expect((await request(app).post(`/order/manage/${orderId}/refund`).set("Authorization", vendor.auth)).status).toBe(403);
        stripeFake.refundStatus = "succeeded";
        const retry = await request(app).post(`/order/manage/${orderId}/refund`).set("Authorization", admin.auth);
        expect(retry.body.order).toMatchObject({ paymentStatus: "refunded", refund: { status: "succeeded" } });
        const twice = await request(app).post(`/order/manage/${orderId}/refund`).set("Authorization", admin.auth);
        expect(twice.body.error.code).toBe("REFUND_NOT_APPLICABLE");
    });

    it("the queue is closed to customers and drivers", async () => {
        const customer = await makeAuthedUser();
        const driver = await makeAuthedUser({ role: "driver" });
        expect((await request(app).get("/order/manage").set("Authorization", customer.auth)).status).toBe(403);
        expect((await request(app).get("/order/manage").set("Authorization", driver.auth)).status).toBe(403);
    });
});
