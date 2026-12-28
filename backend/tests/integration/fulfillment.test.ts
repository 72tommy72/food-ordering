import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Branch } from "../../src/modules/Restaurant/restaurant.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { makeAuthedUser, makeBurger, makeStorefront, pick } from "../helpers/factories";
import { stripeFake } from "../helpers/stripe-fake";

/** The restaurant offers the delivery, the driver takes it - the two calls one placement is. */
const assignAndAccept = async (vendorAuth: string, orderId: string, driver: { user: { _id: unknown }; auth: string }) => {
    const offered = await request(app).put(`/order/manage/${orderId}/driver`).set("Authorization", vendorAuth).send({ driverId: String(driver.user._id) });
    if (offered.status !== 200) return offered;
    return request(app).post(`/order/driver/${orderId}/accept`).set("Authorization", driver.auth);
};


/**
 * Pickup orders, orders placed ahead, tips for drivers, and the `ready` step.
 */

beforeAll(() => stripeFake.install());
beforeEach(() => stripeFake.reset());

const oid = (v: unknown) => v as Types.ObjectId;

async function basket(options: Parameters<typeof makeStorefront>[0] = {}) {
    const store = await makeStorefront({ fee: 25, ...options });
    const burger = await makeBurger(oid(store.branch._id), { price: 100 });
    await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), quantity: 2, selections: pick(burger, { Size: ["Single"] }) });
    return { ...store, burger };
}
const checkout = (auth: string, body: object) => request(app).post("/order/checkout").set("Authorization", auth).send(body);
const move = (auth: string, id: string, status: string) => request(app).patch(`/order/manage/${id}/status`).set("Authorization", auth).send({ status });

/** A moment `minHours` from now. */
const futureAt = (minHours: number) => new Date(Date.now() + minHours * 3_600_000);

describe("pickup orders", () => {
    it("take no address, no delivery fee and no driver; go ready -> collected; the customer is told when to come", async () => {
        const { customer, vendor, branch } = await basket();
        const res = await checkout(customer.auth, { fulfillment: "pickup", paymentMethod: "cash", phone: "+20 111 000 0000" });

        expect(res.status).toBe(201);
        const order = res.body.order;
        expect(order).toMatchObject({
            fulfillment: "pickup",
            deliveryAddress: null,
            deliveryFee: 0,
            tip: 0,
            totalPrice: 200,
            contactPhone: "+20 111 000 0000",
            etaMinutes: 20,
            branch: { _id: String(branch._id), address: { line1: "1 Test Street", city: "Cairo" }, phone: "+20 100 000 0000" },
        });

        const accepted = await move(vendor.auth, order._id, "processing");
        expect(accepted.body.order.nextStatuses).toEqual(["ready", "delivered", "cancelled"]);
        const ready = await move(vendor.auth, order._id, "ready");
        expect(ready.body.order.nextStatuses).toEqual(["delivered", "cancelled"]);
        expect(await Notification.countDocuments({ userId: customer.user._id, type: "order.ready" })).toBe(1);

        const refused = await move(vendor.auth, order._id, "out_for_delivery");
        expect(refused.status).toBe(409);
        expect(refused.body.error.code).toBe("INVALID_TRANSITION");

        const collected = await move(vendor.auth, order._id, "delivered");
        expect(collected.body.order).toMatchObject({ orderStatus: "delivered", paymentStatus: "paid" });
    });

    it("cannot be given a driver", async () => {
        const { customer, vendor } = await basket();
        const driver = await makeAuthedUser({ role: "driver" });
        await DriverProfile.create({ userId: driver.user._id, isActive: true, onShift: true });
        const res = await checkout(customer.auth, { fulfillment: "pickup", paymentMethod: "cash", phone: "0100" });
        const assign = await assignAndAccept(vendor.auth, res.body.order._id, driver);
        expect(assign.status).toBe(409);
        expect(assign.body.error.code).toBe("NOT_A_DELIVERY");
    });

    it("are refused at a branch that does not offer pickup, and take no address or tip", async () => {
        const { customer, branch, address } = await basket();
        expect((await checkout(customer.auth, { fulfillment: "pickup", paymentMethod: "cash", addressId: String(address._id) })).status).toBe(422);
        expect((await checkout(customer.auth, { fulfillment: "pickup", paymentMethod: "cash", tip: 10 })).status).toBe(422);

        await Branch.updateOne({ _id: branch._id }, { $set: { offersPickup: false } });
        const view = await request(app).get("/cart?fulfillment=pickup").set("Authorization", customer.auth);
        expect(view.body.blockers.map((b: { code: string }) => b.code)).toContain("PICKUP_NOT_AVAILABLE");
        const res = await checkout(customer.auth, { fulfillment: "pickup", paymentMethod: "cash", phone: "0100" });
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe("PICKUP_NOT_AVAILABLE");
    });

    it("ignore the zone minimum and need a phone from the request or the account", async () => {
        const { customer } = await basket({ minimumOrder: 1000, phone: null });
        const res = await checkout(customer.auth, { fulfillment: "pickup", paymentMethod: "cash" });
        expect(res.status).toBe(422);
        expect(res.body.error.code).toBe("PHONE_REQUIRED");
        expect((await checkout(customer.auth, { fulfillment: "pickup", paymentMethod: "cash", phone: "0100" })).status).toBe(201);
    });
});

describe("tips", () => {
    it("are added to the total and to what the driver collects, never discounted, and charged as their own line", async () => {
        const { customer, address } = await basket();
        const cash = await checkout(customer.auth, { addressId: String(address._id), paymentMethod: "cash", tip: 15 });
        expect(cash.body.order).toMatchObject({ tip: 15, totalPrice: 200 + 25 + 15, cashToCollect: 240 });

        const again = await basket();
        const card = await checkout(again.customer.auth, { addressId: String(again.address._id), paymentMethod: "card", tip: 10.5 });
        expect(card.body.totalPrice).toBe(235.5);
        const lines = stripeFake.last().params.line_items.map((li) => [li.price_data.product_data.name, li.price_data.unit_amount]);
        expect(lines).toContainEqual(["Tip for your driver", 1050]);
        expect(stripeFake.last().amountTotal).toBe(23550);
    });
});

describe("orders placed ahead", () => {
    it("can be placed while the branch is closed, for a time it is open, and carry that time", async () => {
        const { customer, branch, address } = await basket();
        const at = futureAt(26);
        // Open only on the day of `at`, all day - and so closed right now (a different day).
        const day = at.getUTCDay();
        await Branch.updateOne({ _id: branch._id }, { $set: { openingHours: [{ day, open: "00:00", close: "23:59" }] } });
        await request(app).patch("/settings").set("Authorization", (await makeAuthedUser({ role: "admin" })).auth).send({ timezone: "UTC" });

        const now = await checkout(customer.auth, { addressId: String(address._id), paymentMethod: "cash" });
        expect(now.status).toBe(409);
        expect(now.body.error.code).toBe("BRANCH_CLOSED");

        const view = await request(app).get(`/cart?scheduledFor=${at.toISOString()}`).set("Authorization", customer.auth);
        expect(view.body.blockers.map((b: { code: string }) => b.code)).not.toContain("BRANCH_CLOSED");

        const ahead = await checkout(customer.auth, { addressId: String(address._id), paymentMethod: "cash", scheduledFor: at.toISOString() });
        expect(ahead.status).toBe(201);
        expect(ahead.body.order.scheduledFor).toBe(at.toISOString());
        expect(ahead.body.order.estimatedDeliveryAt).toBe(at.toISOString());
    });

    it("refuse a time too soon, too far, or when the branch is closed then", async () => {
        const { customer, branch, address } = await basket();
        const soon = await checkout(customer.auth, { addressId: String(address._id), paymentMethod: "cash", scheduledFor: new Date(Date.now() + 10 * 60_000).toISOString() });
        expect(soon.body.error.code).toBe("SCHEDULE_TOO_SOON");
        const far = await checkout(customer.auth, { addressId: String(address._id), paymentMethod: "cash", scheduledFor: futureAt(24 * 8).toISOString() });
        expect(far.body.error.code).toBe("SCHEDULE_TOO_FAR");

        const at = futureAt(50);
        await Branch.updateOne({ _id: branch._id }, { $set: { openingHours: [{ day: (at.getUTCDay() + 3) % 7, open: "10:00", close: "11:00" }] } });
        const closed = await checkout(customer.auth, { addressId: String(address._id), paymentMethod: "cash", scheduledFor: at.toISOString() });
        expect(closed.body.error.code).toBe("BRANCH_CLOSED");
    });

    it("operators can list scheduled orders on their own", async () => {
        const { customer, vendor, address } = await basket();
        await checkout(customer.auth, { addressId: String(address._id), paymentMethod: "cash", scheduledFor: futureAt(3).toISOString() });
        expect((await request(app).get("/order/manage?scheduled=true").set("Authorization", vendor.auth)).body.orders).toHaveLength(1);
        expect((await request(app).get("/order/manage?scheduled=false").set("Authorization", vendor.auth)).body.orders).toHaveLength(0);
        expect((await request(app).get("/order/manage?fulfillment=pickup").set("Authorization", vendor.auth)).body.orders).toHaveLength(0);
    });
});

describe("the ready step on a delivery", () => {
    it("tells the assigned driver, and the driver picks up from ready", async () => {
        const { customer, vendor, address } = await basket();
        const driver = await makeAuthedUser({ role: "driver" });
        await DriverProfile.create({ userId: driver.user._id, isActive: true, onShift: true });
        const placed = await checkout(customer.auth, { addressId: String(address._id), paymentMethod: "cash" });
        const id = placed.body.order._id;
        await move(vendor.auth, id, "processing");
        await assignAndAccept(vendor.auth, id, driver);
        await move(vendor.auth, id, "ready");
        expect(await Notification.countDocuments({ userId: driver.user._id, type: "delivery.ready" })).toBe(1);

        const picked = await request(app).patch(`/order/driver/${id}/status`).set("Authorization", driver.auth).send({ status: "out_for_delivery" });
        expect(picked.body.order.orderStatus).toBe("out_for_delivery");
        expect(picked.body.order.timeline.map((t: { status: string }) => t.status)).toEqual(["pending", "processing", "ready", "out_for_delivery"]);
    });
});
