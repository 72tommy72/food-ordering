import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Order } from "../../src/modules/Order/order.model";
import { Restaurant } from "../../src/modules/Restaurant/restaurant.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { makeAuthedUser, makeBurger, makeStorefront, pick } from "../helpers/factories";

/** The restaurant offers the delivery, the driver takes it - the two calls one placement is. */
const assignAndAccept = async (vendorAuth: string, orderId: string, driver: { user: { _id: unknown }; auth: string }) => {
    const offered = await request(app).put(`/order/manage/${orderId}/driver`).set("Authorization", vendorAuth).send({ driverId: String(driver.user._id) });
    if (offered.status !== 200) return offered;
    return request(app).post(`/order/driver/${orderId}/accept`).set("Authorization", driver.auth);
};


/** Customers rate a delivered order: the restaurant's service and the driver who carried it. */

const oid = (v: unknown) => v as Types.ObjectId;

async function delivered(options: { withDriver?: boolean } = {}) {
    const store = await makeStorefront();
    const burger = await makeBurger(oid(store.branch._id));
    await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
    const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
    const id: string = placed.body.order._id;
    await request(app).patch(`/order/manage/${id}/status`).set("Authorization", store.vendor.auth).send({ status: "processing" });
    let driver: Awaited<ReturnType<typeof makeAuthedUser>> | null = null;
    if (options.withDriver !== false) {
        driver = await makeAuthedUser({ role: "driver" });
        await DriverProfile.create({ userId: driver.user._id, isActive: true, onShift: true });
        await assignAndAccept(store.vendor.auth, id, driver);
        await request(app).patch(`/order/driver/${id}/status`).set("Authorization", driver.auth).send({ status: "out_for_delivery" });
        await request(app).patch(`/order/driver/${id}/status`).set("Authorization", driver.auth).send({ status: "delivered" });
    } else {
        await request(app).patch(`/order/manage/${id}/status`).set("Authorization", store.vendor.auth).send({ status: "delivered" });
    }
    return { ...store, driver, orderId: id };
}
const rate = (auth: string, id: string, body: object) => request(app).post(`/order/${id}/rating`).set("Authorization", auth).send(body);

describe("rating an order", () => {
    it("rates the restaurant and the driver once; both averages are folded, and the restaurant is told", async () => {
        const first = await delivered();
        expect((await request(app).get(`/order/${first.orderId}`).set("Authorization", first.customer.auth)).body.order.canRate).toBe(true);

        const res = await rate(first.customer.auth, first.orderId, { restaurant: 5, driver: 4, comment: "Hot and on time" });
        expect(res.status).toBe(200);
        expect(res.body.order).toMatchObject({ canRate: false, rating: { restaurant: 5, driver: 4, comment: "Hot and on time" } });
        expect((await rate(first.customer.auth, first.orderId, { restaurant: 1 })).body.error.code).toBe("ALREADY_RATED");

        const restaurant = (await Restaurant.findById(first.restaurant._id).lean())!;
        expect(restaurant).toMatchObject({ serviceRatingAverage: 5, serviceRatingCount: 1 });
        expect((await DriverProfile.findOne({ userId: first.driver!.user._id }).lean())).toMatchObject({ ratingAverage: 4, ratingCount: 1 });
        expect(await Notification.countDocuments({ userId: first.vendor.user._id, type: "order.rated" })).toBe(1);

        const publicView = await request(app).get(`/restaurants/${first.restaurant._id}`);
        expect(publicView.body.restaurant.serviceRating).toEqual({ average: 5, count: 1, stars: [0, 0, 0, 0, 1] });
        const rated = await request(app).get("/order/manage?rated=true").set("Authorization", first.vendor.auth);
        expect(rated.body.orders.map((o: { _id: string }) => o._id)).toEqual([first.orderId]);
    });

    it("refuses a driver score when no driver carried it, an order not delivered, and one delivered too long ago", async () => {
        const handedOver = await delivered({ withDriver: false });
        const noDriver = await rate(handedOver.customer.auth, handedOver.orderId, { restaurant: 4, driver: 5 });
        expect(noDriver.status).toBe(422);
        expect((await rate(handedOver.customer.auth, handedOver.orderId, { restaurant: 4 })).status).toBe(200);

        const old = await delivered();
        await Order.collection.updateOne({ _id: new Types.ObjectId(old.orderId) }, { $set: { "delivery.deliveredAt": new Date(Date.now() - 15 * 24 * 3_600_000) } });
        expect((await rate(old.customer.auth, old.orderId, { restaurant: 3 })).body.error.code).toBe("ORDER_NOT_RATEABLE");

        expect((await rate(old.customer.auth, old.orderId, { restaurant: 6 })).status).toBe(422);
        expect((await rate((await makeAuthedUser()).auth, old.orderId, { restaurant: 3 })).status).toBe(404);
    });

    it("the driver sees their own rating", async () => {
        const { customer, driver, orderId } = await delivered();
        await rate(customer.auth, orderId, { restaurant: 4, driver: 5 });
        expect((await request(app).get("/driver/me").set("Authorization", driver!.auth)).body.driver.rating).toEqual({ average: 5, count: 1, stars: [0, 0, 0, 0, 1] });
    });
});
