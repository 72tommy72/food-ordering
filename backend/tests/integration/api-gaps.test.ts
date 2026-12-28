import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Order } from "../../src/modules/Order/order.model";
import { Product } from "../../src/modules/Product/product.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { PlatformSettings } from "../../src/modules/Settings/settings.model";
import * as mail from "../../src/utils/sendEmail";
import { env } from "../../src/config/env";
import { makeAuthedUser, makeBurger, makeStorefront, PASSWORD, pick } from "../helpers/factories";

/** The restaurant offers the delivery, the driver takes it - the two calls one placement is. */
const assignAndAccept = async (vendorAuth: string, orderId: string, driver: { user: { _id: unknown }; auth: string }) => {
    const offered = await request(app).put(`/order/manage/${orderId}/driver`).set("Authorization", vendorAuth).send({ driverId: String(driver.user._id) });
    if (offered.status !== 200) return offered;
    return request(app).post(`/order/driver/${orderId}/accept`).set("Authorization", driver.auth);
};


/**
 * What the screens need that the API used to leave out: names on mixed lists,
 * open/closed on cards, the acceptance deadline, more filters, and a browser
 * landing for the activation link.
 */

const oid = (v: unknown) => v as Types.ObjectId;

async function placed(store?: Awaited<ReturnType<typeof makeStorefront>>, body: Record<string, unknown> = {}) {
    const s = store ?? (await makeStorefront());
    const burger = await makeBurger(oid(s.branch._id), { name: `Smash ${new Types.ObjectId().toString().slice(-4)}` });
    await request(app).post("/cart/items").set("Authorization", s.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
    const res = await request(app).post("/order/checkout").set("Authorization", s.customer.auth).send({ addressId: String(s.address._id), paymentMethod: "cash", ...body });
    return { ...s, burger, orderId: res.body.order._id as string };
}

describe("the activation link in a browser", () => {
    it("lands on the web app's result page; apps still get JSON", async () => {
        const spy = jest.spyOn(mail, "sendEmail");
        try {
            await request(app).post("/auth/register").send({ userName: "browser1", email: "browser1@example.com", password: PASSWORD, confirmPassword: PASSWORD });
            const code = String(spy.mock.calls[spy.mock.calls.length - 1][0].html).match(/confirm-email\/([0-9a-f]{64})/)![1];
            const ok = await request(app).get(`/auth/confirm-email/${code}`).set("Accept", "text/html,application/xhtml+xml");
            expect(ok.status).toBe(303);
            expect(ok.headers.location).toBe(`${env.CLIENT_URL}/account/activated?status=success`);
            const again = await request(app).get(`/auth/confirm-email/${code}`).set("Accept", "text/html");
            expect(again.headers.location).toBe(`${env.CLIENT_URL}/account/activated?status=invalid&code=INVALID_ACTIVATION_CODE`);
            expect((await request(app).get(`/auth/confirm-email/${code}`)).status).toBe(404);
        } finally {
            spy.mockRestore();
        }
    });
});

describe("mixed lists say where a dish is sold", () => {
    it("search and favourites carry the restaurant and branch of each dish, and cards say whether they are open", async () => {
        const s = await makeStorefront();
        const burger = await makeBurger(oid(s.branch._id), { name: "Zaatar Burger" });
        const search = await request(app).get("/search/products?q=zaatar");
        expect(search.body.products[0].place).toMatchObject({ branchId: String(s.branch._id), restaurantId: String(s.restaurant._id), restaurantName: s.restaurant.name, canTakeOrders: true });

        const restaurants = await request(app).get(`/search/restaurants?q=${encodeURIComponent(s.restaurant.name.split(" ")[0])}`);
        expect(restaurants.body.restaurants[0]).toMatchObject({ branchCount: 1, isOpenNow: true });

        await request(app).put(`/favorites/product/${burger._id}`).set("Authorization", s.customer.auth);
        await request(app).put(`/favorites/restaurant/${s.restaurant._id}`).set("Authorization", s.customer.auth);
        const favs = await request(app).get("/favorites").set("Authorization", s.customer.auth);
        expect(favs.body.products[0].place.branchName).toBe(s.branch.name);
        expect(favs.body.restaurants[0]).toMatchObject({ branchCount: 1, isOpenNow: true });
    });
});

describe("complaints name the restaurant and, for operators, the customer", () => {
    it("and administrators filter one customer's reports and sort them", async () => {
        const s = await placed();
        await request(app).patch(`/order/manage/${s.orderId}/status`).set("Authorization", s.vendor.auth).send({ status: "processing" });
        await request(app).patch(`/order/manage/${s.orderId}/status`).set("Authorization", s.vendor.auth).send({ status: "delivered" });
        const reported = await request(app).post("/issues").set("Authorization", s.customer.auth).send({ orderId: s.orderId, category: "quality", description: "Cold food" });
        expect(reported.body.issue.restaurant).toEqual({ _id: String(s.restaurant._id), name: s.restaurant.name, nameAr: null });
        expect(reported.body.issue.customer).toBeUndefined();

        const asVendor = await request(app).get("/issues").set("Authorization", s.vendor.auth);
        expect(asVendor.body.issues[0].customer).toMatchObject({ _id: String(s.customer.user._id), userName: s.customer.user.userName });

        const other = await placed();
        await request(app).patch(`/order/manage/${other.orderId}/status`).set("Authorization", other.vendor.auth).send({ status: "processing" });
        await request(app).patch(`/order/manage/${other.orderId}/status`).set("Authorization", other.vendor.auth).send({ status: "delivered" });
        await request(app).post("/issues").set("Authorization", other.customer.auth).send({ orderId: other.orderId, category: "late", description: "An hour late" });

        const admin = await makeAuthedUser({ role: "admin" });
        const mine = await request(app).get(`/issues?customerId=${s.customer.user._id}`).set("Authorization", admin.auth);
        expect(mine.body.issues.map((i: { orderId: string }) => i.orderId)).toEqual([s.orderId]);
        const oldest = await request(app).get("/issues?sort=oldest").set("Authorization", admin.auth);
        expect(oldest.body.issues.map((i: { orderId: string }) => i.orderId)).toEqual([s.orderId, other.orderId]);
        // A vendor's customerId is ignored, never widened.
        const vendorTry = await request(app).get(`/issues?customerId=${other.customer.user._id}`).set("Authorization", s.vendor.auth);
        expect(vendorTry.body.issues.map((i: { orderId: string }) => i.orderId)).toEqual([s.orderId]);
    });
});

describe("operators", () => {
    it("see by when a pending order must be accepted; drivers do not", async () => {
        await PlatformSettings.updateOne({ key: "platform" }, { $set: { acceptanceTimeoutMinutes: 10 } }, { upsert: true });
        const s = await placed();
        const pending = await request(app).get(`/order/manage/${s.orderId}`).set("Authorization", s.vendor.auth);
        const placedAt = new Date(pending.body.order.placedAt).getTime();
        expect(new Date(pending.body.order.acceptBy).getTime()).toBe(placedAt + 10 * 60_000);

        await request(app).patch(`/order/manage/${s.orderId}/status`).set("Authorization", s.vendor.auth).send({ status: "processing" });
        expect((await request(app).get(`/order/manage/${s.orderId}`).set("Authorization", s.vendor.auth)).body.order.acceptBy).toBeNull();

        const driver = await makeAuthedUser({ role: "driver" });
        await DriverProfile.create({ userId: driver.user._id, isActive: true, onShift: true, ratingAverage: 4.5, ratingCount: 2 });
        await assignAndAccept(s.vendor.auth, s.orderId, driver);
        const asDriver = await request(app).get(`/order/driver/${s.orderId}`).set("Authorization", driver.auth);
        expect(asDriver.body.order.acceptBy).toBeUndefined();
        const tracking = await request(app).get(`/order/${s.orderId}/tracking`).set("Authorization", s.customer.auth);
        expect(tracking.body.tracking.driver.rating).toEqual({ average: 4.5, count: 2 });
    });

    it("filter orders by restaurant, customer (administrators), refund state and scheduled window", async () => {
        const a = await placed();
        const b = await placed();
        await Order.updateOne({ _id: a.orderId }, { $set: { refund: { status: "failed", amount: 10, reason: "x", attempts: 1, at: new Date() } } });
        const later = new Date(Date.now() + 3 * 3_600_000);
        await Order.updateOne({ _id: b.orderId }, { $set: { scheduledFor: later } });
        const admin = await makeAuthedUser({ role: "admin" });
        const ids = async (q: string, auth = admin.auth) => (await request(app).get(`/order/manage?${q}`).set("Authorization", auth)).body.orders.map((o: { _id: string }) => o._id);

        expect(await ids(`restaurantId=${a.restaurant._id}`)).toEqual([a.orderId]);
        expect(await ids(`customerId=${b.customer.user._id}`)).toEqual([b.orderId]);
        expect(await ids("refundStatus=failed")).toEqual([a.orderId]);
        expect(await ids(`scheduledFrom=${new Date(Date.now() + 3_600_000).toISOString()}&scheduledTo=${new Date(Date.now() + 5 * 3_600_000).toISOString()}`)).toEqual([b.orderId]);
        // A vendor cannot look up a customer across the platform: the filter is ignored within its own orders.
        expect(await ids(`customerId=${b.customer.user._id}`, a.vendor.auth)).toEqual([a.orderId]);
    });

    it("search the menu they manage by name and by section", async () => {
        const s = await makeStorefront();
        const one = await makeBurger(oid(s.branch._id), { name: "Truffle Burger" });
        await makeBurger(oid(s.branch._id), { name: "Classic Burger" });
        const section = await request(app).post(`/restaurants/${s.restaurant._id}/sections`).set("Authorization", s.vendor.auth).send({ name: "Signature" });
        await Product.updateOne({ _id: one._id }, { $set: { sectionId: new Types.ObjectId(section.body.section._id) } });
        const names = async (q: string) => (await request(app).get(`/products/manage?${q}`).set("Authorization", s.vendor.auth)).body.products.map((p: { name: string }) => p.name);
        expect(await names("q=truffle")).toEqual(["Truffle Burger"]);
        expect(await names(`sectionId=${section.body.section._id}`)).toEqual(["Truffle Burger"]);
        expect(await names("sectionId=none")).toEqual(["Classic Burger"]);
    });

    it("administrators see how many branches deliver into each zone", async () => {
        const s = await makeStorefront();
        const admin = await makeAuthedUser({ role: "admin" });
        const zones = await request(app).get("/delivery/zones/manage").set("Authorization", admin.auth);
        expect(zones.body.zones.find((z: { _id: string }) => z._id === String(s.zone._id)).branchCount).toBe(1);
    });
});
