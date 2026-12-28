import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Order } from "../../src/modules/Order/order.model";
import { Branch } from "../../src/modules/Restaurant/restaurant.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { PlatformSettings } from "../../src/modules/Settings/settings.model";
import { AuditEvent } from "../../src/modules/Audit/audit.model";
import { makeAuthedUser, makeBurger, makeStorefront, pick } from "../helpers/factories";

/**
 * Automatic dispatch: the nearest free driver is offered an accepted delivery,
 * a driver may accept or decline and the next one is found, and an operator can
 * ask for a driver on demand.
 */

const oid = (v: unknown) => v as Types.ObjectId;
const BRANCH = { lat: 30.0609, lng: 31.2194 };

const autoDispatch = (on: boolean, extra: Record<string, unknown> = {}) =>
    PlatformSettings.updateOne({ key: "platform" }, { $set: { autoDispatch: on, ...extra } }, { upsert: true });

async function driverAt(lat: number, lng: number, options: { secondsAgo?: number; onShift?: boolean } = {}) {
    const d = await makeAuthedUser({ role: "driver" });
    await DriverProfile.create({ userId: d.user._id, isActive: true, onShift: options.onShift ?? true, location: { lat, lng, at: new Date(Date.now() - (options.secondsAgo ?? 10) * 1000) } });
    return d;
}

async function placedDelivery(options: { pickup?: boolean } = {}) {
    const store = await makeStorefront();
    await Branch.updateOne({ _id: store.branch._id }, { $set: { "address.location": BRANCH } });
    const burger = await makeBurger(oid(store.branch._id));
    await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
    const body = options.pickup ? { fulfillment: "pickup", paymentMethod: "cash", phone: "0100" } : { addressId: String(store.address._id), paymentMethod: "cash" };
    const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send(body);
    return { ...store, orderId: placed.body.order._id as string };
}
const accept = (auth: string, id: string) => request(app).patch(`/order/manage/${id}/status`).set("Authorization", auth).send({ status: "processing" });
const orderOf = async (id: string) => (await Order.findById(id).lean())!;
const driverOf = async (id: string) => (await orderOf(id)).delivery;
/** The driver holding an open offer right now. */
const offeredTo = async (id: string) => ((await orderOf(id)).driverAssignments ?? []).filter((a) => a.status === "offered").map((a) => String(a.driverId));
const acceptOffer = (auth: string, id: string) => request(app).post(`/order/driver/${id}/accept`).set("Authorization", auth).send({});

describe("automatic dispatch", () => {
    it("offers the delivery to the nearest free driver the moment the restaurant accepts it", async () => {
        await autoDispatch(true);
        const far = await driverAt(30.1, 31.3);
        const near = await driverAt(30.062, 31.221);
        await driverAt(30.0615, 31.2195, { onShift: false });
        await driverAt(30.0612, 31.2196, { secondsAgo: 20 * 60 }); // stale position
        const { vendor, customer, orderId } = await placedDelivery();

        await accept(vendor.auth, orderId);
        expect(await offeredTo(orderId)).toEqual([String(near.user._id)]);
        expect(await driverOf(orderId)).toBeUndefined();
        expect(far.user._id).toBeDefined();
        expect(await Notification.countDocuments({ userId: near.user._id, type: "delivery.assigned" })).toBe(1);
        // The customer hears once a driver actually takes it, not when one is asked.
        expect(await Notification.countDocuments({ userId: customer.user._id, type: "order.driver_assigned" })).toBe(0);
        expect(await AuditEvent.countDocuments({ action: "order.driver.dispatch", actorRole: "system", entityId: orderId })).toBe(1);

        const taken = await acceptOffer(near.auth, orderId);
        expect(taken.status).toBe(200);
        expect((await driverOf(orderId))!.driverId).toEqual(near.user._id);
        expect(await Notification.countDocuments({ userId: customer.user._id, type: "order.driver_assigned" })).toBe(1);
    });

    it("stays off when switched off, never sends a pickup, and respects the load limit and the radius", async () => {
        await autoDispatch(false);
        const near = await driverAt(30.062, 31.221);
        const off = await placedDelivery();
        await accept(off.vendor.auth, off.orderId);
        expect(await offeredTo(off.orderId)).toEqual([]);

        await autoDispatch(true, { maxDeliveriesPerDriver: 1, dispatchRadiusKm: 1 });
        const pickup = await placedDelivery({ pickup: true });
        await accept(pickup.vendor.auth, pickup.orderId);
        expect(await offeredTo(pickup.orderId)).toEqual([]);

        const first = await placedDelivery();
        await accept(first.vendor.auth, first.orderId);
        expect(await offeredTo(first.orderId)).toEqual([String(near.user._id)]);
        await acceptOffer(near.auth, first.orderId);
        // The only nearby driver is now carrying one delivery; the next waits.
        const second = await placedDelivery();
        await accept(second.vendor.auth, second.orderId);
        expect(await offeredTo(second.orderId)).toEqual([]);
    });

    it("the dispatch job offers deliveries that were waiting once a driver turns up", async () => {
        await autoDispatch(true);
        const { vendor, orderId } = await placedDelivery();
        await accept(vendor.auth, orderId);
        expect(await offeredTo(orderId)).toEqual([]);

        const late = await driverAt(30.063, 31.222);
        const run = await request(app).post("/jobs/dispatch.retry/run").set("Authorization", (await makeAuthedUser({ role: "admin" })).auth);
        expect(run.body.result).toBe("Assigned 1 of 1 waiting delivery");
        expect(await offeredTo(orderId)).toEqual([String(late.user._id)]);
    });
});

describe("declining", () => {
    it("frees the place, tells the restaurant, and offers it to the next driver - never the same one again", async () => {
        await autoDispatch(true);
        const first = await driverAt(30.0611, 31.2195);
        const second = await driverAt(30.07, 31.23);
        const { vendor, orderId } = await placedDelivery();
        await accept(vendor.auth, orderId);
        await acceptOffer(first.auth, orderId);
        expect((await driverOf(orderId))!.driverId).toEqual(first.user._id);

        const declined = await request(app).post(`/order/driver/${orderId}/decline`).set("Authorization", first.auth).send({ reason: "Flat tyre" });
        expect(declined.status).toBe(200);
        expect(await driverOf(orderId)).toBeUndefined();
        expect(await offeredTo(orderId)).toEqual([String(second.user._id)]);
        expect((await Order.findById(orderId).lean())!.declinedBy!.map(String)).toEqual([String(first.user._id)]);
        expect(await Notification.countDocuments({ userId: vendor.user._id, type: "delivery.declined" })).toBe(1);

        // The first driver no longer sees it; the second cannot decline once on the road.
        expect((await request(app).get(`/order/driver/${orderId}`).set("Authorization", first.auth)).status).toBe(404);
        await acceptOffer(second.auth, orderId);
        await request(app).patch(`/order/driver/${orderId}/status`).set("Authorization", second.auth).send({ status: "out_for_delivery" });
        const locked = await request(app).post(`/order/driver/${orderId}/decline`).set("Authorization", second.auth).send({});
        expect(locked.body.error.code).toBe("DRIVER_LOCKED");
    });
});

describe("dispatch on demand", () => {
    it("an operator asks for a driver even with automatic dispatch off, and is told when there is none", async () => {
        await autoDispatch(false);
        const { vendor, orderId } = await placedDelivery();
        await accept(vendor.auth, orderId);

        const none = await request(app).post(`/order/manage/${orderId}/dispatch`).set("Authorization", vendor.auth);
        expect(none.status).toBe(409);
        expect(none.body.error.code).toBe("NO_DRIVER_AVAILABLE");

        const d = await driverAt(30.0612, 31.2197);
        const ok = await request(app).post(`/order/manage/${orderId}/dispatch`).set("Authorization", vendor.auth);
        expect(ok.status).toBe(200);
        expect(await offeredTo(orderId)).toEqual([String(d.user._id)]);
        expect(ok.body.order.driverAssignments[0]).toMatchObject({ driverId: String(d.user._id), status: "offered" });
        expect(ok.body.distanceKm).toBeLessThan(1);
        expect((await request(app).post(`/order/manage/${orderId}/dispatch`).set("Authorization", vendor.auth)).body.error.code).toBe("DRIVER_ALREADY_ASSIGNED");
        expect((await request(app).post(`/order/manage/${orderId}/dispatch`).set("Authorization", (await makeAuthedUser({ role: "vendor" })).auth)).status).toBe(404);
    });
});
