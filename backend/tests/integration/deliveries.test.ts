import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Order } from "../../src/modules/Order/order.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { AuditEvent } from "../../src/modules/Audit/audit.model";
import { makeAuthedUser, makeBurger, makeStorefront, makeUser, pick } from "../helpers/factories";

/**
 * Drivers: who can be assigned, what a driver sees, and the two moves a
 * driver makes - picked up, delivered - with the cash to collect at the door.
 */

const oid = (v: unknown) => v as Types.ObjectId;

async function acceptedOrder() {
    const store = await makeStorefront();
    const burger = await makeBurger(oid(store.branch._id), { price: 100 });
    await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
    const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
    const orderId: string = placed.body.order._id;
    await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", store.vendor.auth).send({ status: "processing" });
    return { ...store, orderId };
}

async function driver(state: { isActive?: boolean; onShift?: boolean } = {}) {
    const d = await makeAuthedUser({ role: "driver" });
    await DriverProfile.create({ userId: d.user._id, isActive: state.isActive ?? true, onShift: state.onShift ?? true });
    return d;
}

/** The restaurant offers the delivery to one driver. */
const offer = (auth: string, orderId: string, driverId: unknown) =>
    request(app).put(`/order/manage/${orderId}/driver`).set("Authorization", auth).send({ driverId: String(driverId) });
/** Offered and taken: what one placement is now. */
const assign = async (auth: string, orderId: string, driver: { user: { _id: unknown }; auth: string }) => {
    const offered = await offer(auth, orderId, driver.user._id);
    if (offered.status !== 200) return offered;
    return request(app).post(`/order/driver/${orderId}/accept`).set("Authorization", driver.auth);
};
const driverMove = (auth: string, orderId: string, status: string) =>
    request(app).patch(`/order/driver/${orderId}/status`).set("Authorization", auth).send({ status });

describe("assigning a driver", () => {
    it("a restaurant assigns an on-shift driver; the driver is told and the rota counts the load", async () => {
        const { vendor, orderId, customer } = await acceptedOrder();
        const rider = await driver();

        const offered = await offer(vendor.auth, orderId, rider.user._id);
        expect(offered.status).toBe(200);
        // Offered is not assigned: the delivery carries nobody until the driver takes it.
        expect(offered.body.order.delivery).toBeNull();
        expect(offered.body.order.driverAssignments).toEqual([expect.objectContaining({ driverId: String(rider.user._id), status: "offered" })]);
        expect(offered.body.order.nextStatuses).not.toContain("out_for_delivery");

        const res = await request(app).post(`/order/driver/${orderId}/accept`).set("Authorization", rider.auth);
        expect(res.status).toBe(200);
        expect(res.body.order.delivery).toMatchObject({ driverId: String(rider.user._id), driverName: rider.user.userName });
        expect(await Notification.countDocuments({ userId: rider.user._id, type: "delivery.assigned" })).toBe(1);
        expect(await Notification.countDocuments({ userId: customer.user._id, type: "order.driver_assigned" })).toBe(1);
        expect(await AuditEvent.countDocuments({ action: "order.driver.assign", entityId: orderId })).toBe(1);

        const rota = await request(app).get("/driver").set("Authorization", vendor.auth);
        expect(rota.body.drivers.find((d: { userId: string }) => d.userId === String(rider.user._id)).activeDeliveries).toBe(1);
    });

    it("refuses an off-shift, a deactivated and a non-driver account, each with its own code", async () => {
        const { vendor, orderId } = await acceptedOrder();
        const off = await driver({ onShift: false });
        const inactive = await driver({ isActive: false });
        const customer = await makeUser();

        expect((await offer(vendor.auth, orderId, off.user._id)).body.error.code).toBe("DRIVER_OFF_SHIFT");
        expect((await offer(vendor.auth, orderId, inactive.user._id)).body.error.code).toBe("DRIVER_INACTIVE");
        const nobody = await offer(vendor.auth, orderId, customer._id);
        expect(nobody.status).toBe(404);
        expect(nobody.body.error.code).toBe("DRIVER_NOT_FOUND");
        expect((await Order.findById(orderId))!.delivery).toBeUndefined();
    });

    it("another restaurant cannot put a driver on this order", async () => {
        const { orderId } = await acceptedOrder();
        const other = await makeStorefront();
        const rider = await driver();
        expect((await offer(other.vendor.auth, orderId, rider.user._id)).status).toBe(404);
    });

    it("the driver can be swapped or removed until the order leaves, then not", async () => {
        const { vendor, orderId } = await acceptedOrder();
        const first = await driver();
        const second = await driver();
        await assign(vendor.auth, orderId, first);

        // Swapping is taking one off and putting the next on.
        const removed = await request(app).delete(`/order/manage/${orderId}/driver`).set("Authorization", vendor.auth);
        expect(removed.body.order.delivery).toBeNull();
        const swapped = await assign(vendor.auth, orderId, second);
        expect(swapped.body.order.delivery.driverId).toBe(String(second.user._id));

        await driverMove(second.auth, orderId, "out_for_delivery");
        const locked = await request(app).delete(`/order/manage/${orderId}/driver`).set("Authorization", vendor.auth);
        expect(locked.status).toBe(409);
        expect(locked.body.error.code).toBe("DRIVER_LOCKED");
        expect((await offer(vendor.auth, orderId, first.user._id)).body.error.code).toBe("DRIVER_LOCKED");
    });
});

describe("a driver's run", () => {
    it("picks up, delivers and collects the cash; each step is timed and announced", async () => {
        const { vendor, orderId, customer } = await acceptedOrder();
        const rider = await driver();
        await assign(vendor.auth, orderId, rider);

        const list = await request(app).get("/order/driver").set("Authorization", rider.auth);
        expect(list.body.orders).toHaveLength(1);
        expect(list.body.orders[0]).toMatchObject({ _id: orderId, cashToCollect: list.body.orders[0].totalPrice, nextStatuses: ["out_for_delivery"] });
        expect(list.body.orders[0].customer).toMatchObject({ _id: String(customer.user._id) });
        expect(list.body.orders[0].deliveryAddress.phone).toBe("+20 100 000 0000");

        const picked = await driverMove(rider.auth, orderId, "out_for_delivery");
        expect(picked.body).toMatchObject({ message: "On the way", order: { orderStatus: "out_for_delivery", nextStatuses: ["delivered"] } });
        expect(picked.body.order.delivery.pickedUpAt).toEqual(expect.any(String));

        const done = await driverMove(rider.auth, orderId, "delivered");
        expect(done.body.order).toMatchObject({ orderStatus: "delivered", paymentStatus: "paid", cashToCollect: 0 });
        expect(done.body.order.delivery.deliveredAt).toEqual(expect.any(String));
        expect(done.body.order.timeline.map((t: { status: string; byRole: string }) => `${t.status}:${t.byRole}`)).toEqual([
            "pending:customer",
            "processing:vendor",
            "out_for_delivery:driver",
            "delivered:driver",
        ]);
        expect(await Notification.countDocuments({ userId: customer.user._id, type: "order.out_for_delivery" })).toBe(1);

        expect((await request(app).get("/order/driver").set("Authorization", rider.auth)).body.orders).toEqual([]);
        expect((await request(app).get("/order/driver?scope=past").set("Authorization", rider.auth)).body.orders).toHaveLength(1);
    });

    it("cannot pick up an order the restaurant has not accepted, and cannot cancel", async () => {
        const store = await makeStorefront();
        const burger = await makeBurger(oid(store.branch._id));
        await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
        const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
        const orderId = placed.body.order._id;
        const rider = await driver();
        await assign(store.vendor.auth, orderId, rider);

        const early = await driverMove(rider.auth, orderId, "out_for_delivery");
        expect(early.status).toBe(409);
        expect(early.body.error.code).toBe("INVALID_TRANSITION");
        expect((await driverMove(rider.auth, orderId, "cancelled")).status).toBe(422);
    });

    it("another driver's order does not exist for me", async () => {
        const { vendor, orderId } = await acceptedOrder();
        const mine = await driver();
        const other = await driver();
        await assign(vendor.auth, orderId, mine);

        expect((await request(app).get(`/order/driver/${orderId}`).set("Authorization", other.auth)).status).toBe(404);
        expect((await driverMove(other.auth, orderId, "out_for_delivery")).status).toBe(404);
        expect((await request(app).get(`/order/driver/${orderId}`).set("Authorization", mine.auth)).status).toBe(200);
    });

    it("driver routes are for drivers only", async () => {
        const vendor = await makeAuthedUser({ role: "vendor" });
        expect((await request(app).get("/order/driver").set("Authorization", vendor.auth)).status).toBe(403);
    });
});
