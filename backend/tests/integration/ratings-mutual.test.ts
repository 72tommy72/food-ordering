import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Rating } from "../../src/modules/Rating/rating.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { Restaurant } from "../../src/modules/Restaurant/restaurant.model";
import { User } from "../../src/modules/Auth/auth.model";
import { makeAuthedUser, makeBurger, makeStorefront, pick } from "../helpers/factories";

/**
 * Ratings between the three sides of an order: each side rates the other two,
 * once, after delivery - and neither reads the other's words before writing
 * its own.
 */

const oid = (v: unknown) => v as Types.ObjectId;

async function deliveredOrder() {
    const store = await makeStorefront();
    const burger = await makeBurger(oid(store.branch._id), { price: 100 });
    await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
    const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
    const orderId: string = placed.body.order._id;
    await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", store.vendor.auth).send({ status: "processing" });

    const driver = await makeAuthedUser({ role: "driver" });
    await DriverProfile.create({ userId: driver.user._id, isActive: true, onShift: true });
    await request(app).put(`/order/manage/${orderId}/driver`).set("Authorization", store.vendor.auth).send({ driverId: String(driver.user._id) });
    await request(app).post(`/order/driver/${orderId}/accept`).set("Authorization", driver.auth);
    await request(app).patch(`/order/driver/${orderId}/status`).set("Authorization", driver.auth).send({ status: "out_for_delivery" });
    await request(app).patch(`/order/driver/${orderId}/status`).set("Authorization", driver.auth).send({ status: "delivered" });
    return { ...store, orderId, driver };
}

const rate = (auth: string, orderId: string, body: Record<string, unknown>) =>
    request(app).post(`/rating/orders/${orderId}`).set("Authorization", auth).send(body);
const read = (auth: string, orderId: string) => request(app).get(`/rating/orders/${orderId}`).set("Authorization", auth);

describe("every side rates the others", () => {
    it("takes one rating per side per target, and refuses the second", async () => {
        const { customer, vendor, driver, orderId } = await deliveredOrder();

        const fromCustomer = await rate(customer.auth, orderId, { restaurant: 5, driver: 4, comment: "Arrived hot" });
        expect(fromCustomer.status).toBe(201);
        expect(fromCustomer.body.ratings.mine.map((r: { target: string; score: number }) => `${r.target}:${r.score}`).sort()).toEqual(["driver:4", "restaurant:5"]);

        const again = await rate(customer.auth, orderId, { restaurant: 1 });
        expect(again.status).toBe(409);
        expect(again.body.error.code).toBe("ALREADY_RATED");

        expect((await rate(vendor.auth, orderId, { customer: 5, driver: 5 })).status).toBe(201);
        expect((await rate(driver.auth, orderId, { customer: 4, restaurant: 5 })).status).toBe(201);

        // Three sides, two targets each: six rows, never seven.
        expect(await Rating.countDocuments({ orderId })).toBe(6);
    });

    it("shows nobody the other side's rating until they have written their own", async () => {
        const { customer, vendor, orderId } = await deliveredOrder();

        const before = await read(vendor.auth, orderId);
        expect(before.status).toBe(200);
        expect(before.body.ratings.mine).toEqual([]);
        expect(before.body.ratings.theirs).toBeNull();
        expect(before.body.ratings.canRate).toBe(true);

        await rate(customer.auth, orderId, { restaurant: 5, comment: "Loved it" });
        // Still blind: the vendor has not answered yet.
        expect((await read(vendor.auth, orderId)).body.ratings.theirs).toBeNull();

        // One side written, one still open: the vendor can still rate the driver.
        await rate(vendor.auth, orderId, { customer: 4 });
        const after = await read(vendor.auth, orderId);
        expect(after.body.ratings.theirs).not.toBeNull();
        expect(after.body.ratings.theirs.map((r: { target: string; comment: string | null }) => `${r.target}:${r.comment ?? "-"}`).sort()).toEqual(["restaurant:Loved it"]);
        expect(after.body.ratings.canRate).toBe(true);

        await rate(vendor.auth, orderId, { driver: 3 });
        expect((await read(vendor.auth, orderId)).body.ratings.canRate).toBe(false);
    });

    it("refuses a side that is not the caller's to rate, and an order the caller is not on", async () => {
        const { customer, vendor, driver, orderId } = await deliveredOrder();

        const vendorRatingRestaurant = await rate(vendor.auth, orderId, { restaurant: 5 });
        expect(vendorRatingRestaurant.status).toBe(422);
        expect(vendorRatingRestaurant.body.error.details[0].field).toBe("restaurant");

        const driverRatingDriver = await rate(driver.auth, orderId, { driver: 5 });
        expect(driverRatingDriver.status).toBe(422);

        const stranger = await makeAuthedUser({ role: "customer" });
        expect((await rate(stranger.auth, orderId, { restaurant: 5 })).status).toBe(404);
        expect((await read(stranger.auth, orderId)).status).toBe(404);

        // Nothing was written by the refused attempts.
        expect(await Rating.countDocuments({ orderId })).toBe(0);
        expect((await rate(customer.auth, orderId, { restaurant: 3 })).status).toBe(201);
    });

    it("folds the scores into the restaurant, the driver and the customer", async () => {
        const { customer, vendor, driver, orderId, restaurant } = await deliveredOrder();

        await rate(customer.auth, orderId, { restaurant: 4, driver: 2 });
        await rate(vendor.auth, orderId, { customer: 5, driver: 4 });
        await rate(driver.auth, orderId, { customer: 3, restaurant: 2 });

        const fresh = await Restaurant.findById(restaurant._id).lean();
        expect(fresh!.serviceRatingAverage).toBe(3);
        expect(fresh!.serviceRatingCount).toBe(2);

        const driverProfile = await DriverProfile.findOne({ userId: driver.user._id }).lean();
        expect(driverProfile!.ratingAverage).toBe(3);
        expect(driverProfile!.ratingCount).toBe(2);

        const ratedCustomer = await User.findById(customer.user._id).lean();
        expect(ratedCustomer!.ratingAverage).toBe(4);
        expect(ratedCustomer!.ratingCount).toBe(2);
    });

    it("is refused before the order is delivered", async () => {
        const store = await makeStorefront();
        const burger = await makeBurger(oid(store.branch._id));
        await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
        const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
        const res = await rate(store.customer.auth, placed.body.order._id, { restaurant: 5 });
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe("ORDER_NOT_RATEABLE");
    });
});
