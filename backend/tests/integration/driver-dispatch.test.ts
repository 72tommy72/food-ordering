import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Order } from "../../src/modules/Order/order.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { PlatformSettings } from "../../src/modules/Settings/settings.model";
import { makeAuthedUser, makeBurger, makeStorefront, pick } from "../helpers/factories";

/**
 * A delivery that needs more than one driver: the restaurant says how many it
 * needs and puts several drivers forward, each answers for themselves, and the
 * order closes to everybody else the moment the last place is filled - with the
 * last place decided by the database, not by a check that two requests could
 * both pass.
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

async function driver() {
    const d = await makeAuthedUser({ role: "driver" });
    await DriverProfile.create({ userId: d.user._id, isActive: true, onShift: true });
    return d;
}

const assignMany = (auth: string, orderId: string, drivers: Array<{ user: { _id: unknown } }>, required?: number) =>
    request(app)
        .put(`/order/manage/${orderId}/drivers`)
        .set("Authorization", auth)
        .send({ driverIds: drivers.map((d) => String(d.user._id)), ...(required ? { required } : {}) });

const acceptOffer = (auth: string, orderId: string) => request(app).post(`/order/driver/${orderId}/accept`).set("Authorization", auth).send({});

const orderOf = async (id: string) => (await Order.findById(id).lean())!;
const placesOf = async (id: string) =>
    ((await orderOf(id)).driverAssignments ?? []).map((a) => `${a.driverName}:${a.status}`);

beforeAll(async () => {
    // The restaurant is deciding who to ask: nothing is dispatched behind its back.
    await PlatformSettings.updateOne({ key: "platform" }, { $set: { autoDispatch: false } }, { upsert: true });
});

describe("a delivery that needs two drivers", () => {
    it("takes the number the restaurant sets and offers the delivery to every driver it picks", async () => {
        const { vendor, orderId } = await acceptedOrder();
        const [a, b, c] = [await driver(), await driver(), await driver()];

        const res = await assignMany(vendor.auth, orderId, [a, b, c], 2);
        expect(res.status).toBe(200);
        expect(res.body.order.driversRequired).toBe(2);
        expect(res.body.order.driversAccepted).toBe(0);
        expect(res.body.order.driverAssignments.map((x: { status: string }) => x.status)).toEqual(["offered", "offered", "offered"]);
        // Offered is not assigned: nobody carries it yet.
        expect(res.body.order.delivery).toBeNull();
        expect(await Notification.countDocuments({ type: "delivery.assigned" })).toBe(3);

        // Each of them sees it on their own list.
        for (const d of [a, b, c]) {
            const mine = await request(app).get("/order/driver").set("Authorization", d.auth);
            expect(mine.body.orders.map((o: { _id: string }) => o._id)).toEqual([orderId]);
            expect((await request(app).get(`/order/driver/${orderId}`).set("Authorization", d.auth)).status).toBe(200);
        }
    });

    it("fills place by place, and closes to everybody else when the last one is taken", async () => {
        const { vendor, orderId } = await acceptedOrder();
        const [a, b, c] = [await driver(), await driver(), await driver()];
        await assignMany(vendor.auth, orderId, [a, b, c], 2);

        const first = await acceptOffer(a.auth, orderId);
        expect(first.status).toBe(200);
        expect(first.body.order.driversAccepted).toBe(1);
        expect((await orderOf(orderId)).delivery!.driverId).toEqual(a.user._id);

        const second = await acceptOffer(b.auth, orderId);
        expect(second.body.order.driversAccepted).toBe(2);
        // The third driver's offer is gone, and they were told.
        const places = await placesOf(orderId);
        expect(places.filter((p) => p.endsWith(":accepted"))).toHaveLength(2);
        expect(places.filter((p) => p.endsWith(":cancelled"))).toHaveLength(1);
        expect(await Notification.countDocuments({ userId: c.user._id, type: "delivery.taken" })).toBe(1);

        const late = await acceptOffer(c.auth, orderId);
        expect(late.status).toBe(409);
        expect(late.body.error.code).toBe("DELIVERY_TAKEN");
        expect((await orderOf(orderId)).driverAssignments!.filter((x) => x.status === "accepted")).toHaveLength(2);
    });

    it("gives exactly one driver the last place when two accept at the same moment", async () => {
        const { vendor, orderId } = await acceptedOrder();
        const [a, b] = [await driver(), await driver()];
        await assignMany(vendor.auth, orderId, [a, b], 1);

        const [first, second] = await Promise.all([acceptOffer(a.auth, orderId), acceptOffer(b.auth, orderId)]);
        const statuses = [first.status, second.status].sort();
        expect(statuses).toEqual([200, 409]);
        const refused = first.status === 409 ? first : second;
        expect(refused.body.error.code).toBe("DELIVERY_TAKEN");

        const order = await orderOf(orderId);
        expect(order.driverAssignments!.filter((x) => x.status === "accepted")).toHaveLength(1);
        expect(order.delivery).toBeDefined();
    });

    it("frees a place when a driver rejects theirs, and the next driver can be put on it", async () => {
        const { vendor, orderId } = await acceptedOrder();
        const [a, b, c] = [await driver(), await driver(), await driver()];
        await assignMany(vendor.auth, orderId, [a, b], 2);
        await acceptOffer(a.auth, orderId);

        const rejected = await request(app).post(`/order/driver/${orderId}/decline`).set("Authorization", b.auth).send({ reason: "Too far" });
        expect(rejected.status).toBe(200);
        const after = await orderOf(orderId);
        expect(after.driverAssignments!.map((x) => x.status).sort()).toEqual(["accepted", "rejected"]);

        const again = await assignMany(vendor.auth, orderId, [c], 2);
        expect(again.body.order.driversRequired).toBe(2);
        expect(again.body.order.driverAssignments.filter((x: { status: string }) => x.status === "offered")).toHaveLength(1);
    });

    it("will not send a two-driver delivery out on one driver", async () => {
        const { vendor, orderId } = await acceptedOrder();
        const [a, b] = [await driver(), await driver()];
        await assignMany(vendor.auth, orderId, [a, b], 2);
        await acceptOffer(a.auth, orderId);

        const early = await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", vendor.auth).send({ status: "out_for_delivery" });
        expect(early.status).toBe(409);
        expect(early.body.error.code).toBe("DRIVER_NOT_ASSIGNED");

        await acceptOffer(b.auth, orderId);
        const sent = await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", vendor.auth).send({ status: "out_for_delivery" });
        expect(sent.status).toBe(200);
    });

    it("hands the lead over to the next accepted driver when the lead is taken off", async () => {
        const { vendor, orderId } = await acceptedOrder();
        const [a, b] = [await driver(), await driver()];
        await assignMany(vendor.auth, orderId, [a, b], 2);
        await acceptOffer(a.auth, orderId);
        await acceptOffer(b.auth, orderId);

        const removed = await request(app).delete(`/order/manage/${orderId}/drivers/${a.user._id}`).set("Authorization", vendor.auth);
        expect(removed.status).toBe(200);
        expect(removed.body.order.delivery.driverId).toBe(String(b.user._id));
        expect(removed.body.order.driversAccepted).toBe(1);
    });

    it("takes one driver off without disturbing the other, and refuses a pickup order", async () => {
        const { vendor, orderId } = await acceptedOrder();
        const [a, b] = [await driver(), await driver()];
        await assignMany(vendor.auth, orderId, [a, b], 2);
        await acceptOffer(a.auth, orderId);

        const removed = await request(app).delete(`/order/manage/${orderId}/drivers/${a.user._id}`).set("Authorization", vendor.auth);
        expect(removed.status).toBe(200);
        expect(removed.body.order.delivery).toBeNull();
        expect(removed.body.order.driverAssignments.map((x: { status: string }) => x.status).sort()).toEqual(["cancelled", "offered"]);

        const store = await makeStorefront();
        const burger = await makeBurger(oid(store.branch._id));
        await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
        const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ fulfillment: "pickup", paymentMethod: "cash", phone: "01000000000" });
        const pickupId: string = placed.body.order._id;
        await request(app).patch(`/order/manage/${pickupId}/status`).set("Authorization", store.vendor.auth).send({ status: "processing" });
        const refused = await assignMany(store.vendor.auth, pickupId, [a], 1);
        expect(refused.status).toBe(409);
        expect(refused.body.error.code).toBe("NOT_A_DELIVERY");
    });

    it("keeps the single-driver path as it was: one offer, one place", async () => {
        const { vendor, orderId } = await acceptedOrder();
        const a = await driver();
        const offered = await request(app).put(`/order/manage/${orderId}/driver`).set("Authorization", vendor.auth).send({ driverId: String(a.user._id) });
        expect(offered.body.order.driversRequired).toBe(1);
        const accepted = await acceptOffer(a.auth, orderId);
        expect(accepted.body.order.delivery.driverId).toBe(String(a.user._id));
        expect(accepted.body.order.nextStatuses).toContain("out_for_delivery");
    });
});
