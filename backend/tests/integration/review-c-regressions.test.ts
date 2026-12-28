import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { LedgerEntry } from "../../src/modules/Finance/finance.model";
import { Order } from "../../src/modules/Order/order.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { DeviceToken } from "../../src/modules/Notification/device.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { AuditEvent } from "../../src/modules/Audit/audit.model";
import { Banner } from "../../src/modules/Banner/banner.model";
import { vendorOwnerOfBranch } from "../../src/modules/Restaurant/restaurant.owner";
import { makeAuthedUser, makeBurger, makeRestaurant, makeStorefront, pick, PASSWORD } from "../helpers/factories";
import { uploadImage, destroyImage } from "../../src/utils/cloud";

/** The restaurant offers the delivery, the driver takes it - the two calls one placement is. */
const assignAndAccept = async (vendorAuth: string, orderId: string, driver: { user: { _id: unknown }; auth: string }) => {
    const offered = await request(app).put(`/order/manage/${orderId}/driver`).set("Authorization", vendorAuth).send({ driverId: String(driver.user._id) });
    if (offered.status !== 200) return offered;
    return request(app).post(`/order/driver/${orderId}/accept`).set("Authorization", driver.auth);
};


/**
 * Regressions for the independent review of the finance, realtime, push,
 * tracking, Arabic, banner and reorder work. Each test pins one finding.
 */

jest.mock("../../src/utils/cloud", () => ({ uploadImage: jest.fn(), destroyImage: jest.fn() }));
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489", "hex");
beforeEach(() => {
    (uploadImage as jest.Mock).mockResolvedValue({ url: "https://cdn.test/r.png", id: "r" });
    (destroyImage as jest.Mock).mockResolvedValue(undefined);
});

const oid = (v: unknown) => v as Types.ObjectId;
const admin = () => makeAuthedUser({ role: "admin" });

async function placedCash(options: { tip?: number } = {}) {
    const store = await makeStorefront();
    const burger = await makeBurger(oid(store.branch._id), { price: 100 });
    await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), quantity: 2, selections: pick(burger, { Size: ["Single"] }) });
    const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash", ...(options.tip ? { tip: options.tip } : {}) });
    return { ...store, burger, orderId: placed.body.order._id as string };
}

async function driverOnShift() {
    const d = await makeAuthedUser({ role: "driver" });
    await DriverProfile.create({ userId: d.user._id, isActive: true, onShift: true });
    return d;
}

describe("finance review", () => {
    it("an order the restaurant hands over itself never charges the assigned driver", async () => {
        const { vendor, restaurant, orderId } = await placedCash({ tip: 10 });
        const driver = await driverOnShift();
        await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", vendor.auth).send({ status: "processing" });
        await assignAndAccept(vendor.auth, orderId, driver);
        await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", vendor.auth).send({ status: "ready" });

        const done = await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", vendor.auth).send({ status: "delivered" });
        expect(done.body.order).toMatchObject({ orderStatus: "delivered", delivery: null });
        expect(await LedgerEntry.countDocuments({ party: "driver" })).toBe(0);
        const restaurantEntries = await LedgerEntry.find({ party: "restaurant", partyId: restaurant._id }).lean();
        expect(restaurantEntries.map((e) => e.type).sort()).toEqual(["cash_collected", "earning", "tip"]);
        expect(await Notification.countDocuments({ userId: driver.user._id, type: "delivery.unassigned" })).toBe(1);
    });

    it("a restaurant with an open balance cannot be deleted; a deleted one with history can still be settled", async () => {
        const boss = await admin();
        const restaurant = await makeRestaurant();
        await LedgerEntry.create({ party: "restaurant", partyId: restaurant._id, type: "earning", amount: 50, currency: "EGP", key: "manual:1", at: new Date() });

        const refused = await request(app).delete(`/restaurants/${restaurant._id}`).set("Authorization", boss.auth);
        expect(refused.status).toBe(409);
        expect(refused.body.error.code).toBe("RESTAURANT_HAS_BALANCE");

        // Deleted anyway (e.g. before this rule existed): its balance can still be paid out.
        await restaurant.deleteOne();
        const paid = await request(app).post(`/finance/restaurants/${restaurant._id}/payouts`).set("Authorization", boss.auth).send({ amount: 50 });
        expect(paid.status).toBe(201);
        expect(paid.body.balance.status).toBe("settled");
    });

    it("an upper-case id reads the same balance, and a reference is recorded once per party whichever way the money went", async () => {
        const boss = await admin();
        const restaurant = await makeRestaurant();
        await LedgerEntry.create({ party: "restaurant", partyId: restaurant._id, type: "earning", amount: 80, currency: "EGP", key: "manual:2", at: new Date() });
        await LedgerEntry.create({ party: "restaurant", partyId: restaurant._id, type: "cash_collected", amount: -200, currency: "EGP", key: "manual:3", at: new Date() });
        const upper = String(restaurant._id).toUpperCase();

        expect((await request(app).get(`/finance/restaurants/${upper}`).set("Authorization", boss.auth)).body.balance).toBe(-120);
        expect((await request(app).post(`/finance/restaurants/${upper}/collections`).set("Authorization", boss.auth).send({ amount: 100, reference: "TX-1" })).status).toBe(201);
        const reused = await request(app).post(`/finance/restaurants/${restaurant._id}/collections`).set("Authorization", boss.auth).send({ amount: 10, reference: "tx-1" });
        expect(reused.body.error.code).toBe("DUPLICATE_REFERENCE");
    });

    it("the currency cannot change once the ledger holds money in another", async () => {
        const boss = await admin();
        await LedgerEntry.create({ party: "driver", partyId: new Types.ObjectId(), type: "tip", amount: 5, currency: "EGP", key: "manual:4", at: new Date() });
        const res = await request(app).patch("/settings").set("Authorization", boss.auth).send({ currency: "USD" });
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe("CURRENCY_LOCKED");
        expect((await request(app).patch("/settings").set("Authorization", boss.auth).send({ currency: "EGP", isAcceptingOrders: true })).status).toBe(200);
    });

    it("creating a restaurant with its own commission is audited by name", async () => {
        const boss = await admin();
        const res = await request(app).post("/restaurants").set("Authorization", boss.auth).send({ name: "Rate Place", cuisines: ["pizza"], commissionRate: 0.1, isActive: false });
        const audit = await AuditEvent.findOne({ action: "restaurant.create", entityId: res.body.restaurant._id }).lean();
        expect(audit!.fields).toEqual(expect.arrayContaining(["commissionRate", "isActive"]));
    });
});

describe("reorder and banner review", () => {
    it("merging two identical lines past the per-line limit says what was left out", async () => {
        const { customer, burger, orderId } = await placedCash();
        await (await import("../../src/modules/Product/product.model")).Product.updateOne({ _id: burger._id }, { $set: { quantity: 500 } });
        const order = (await Order.findById(orderId).lean())!;
        const line = { ...order.items[0], quantity: 60 };
        await Order.collection.updateOne({ _id: order._id }, { $set: { items: [line, line] } });

        const res = await request(app).post(`/order/${orderId}/reorder`).set("Authorization", customer.auth).send({});
        expect(res.body.cart.items).toHaveLength(1);
        expect(res.body.cart.items[0].quantity).toBe(99);
        expect(res.body.added).toBe(99);
        expect(res.body.skipped).toEqual([expect.objectContaining({ reason: "QUANTITY_REDUCED" })]);
    });

    it("a banner linked with an upper-case id is stored in one spelling and shown", async () => {
        const boss = await admin();
        const store = await makeStorefront();
        const res = await request(app)
            .post("/banners")
            .set("Authorization", boss.auth)
            .field("title", "Shout")
            .field("linkType", "restaurant")
            .field("linkTarget", String(store.restaurant._id).toUpperCase())
            .attach("bannerImage", PNG, { filename: "b.png", contentType: "image/png" });
        expect(res.body.banner.link.id).toBe(String(store.restaurant._id));
        expect((await request(app).get("/banners")).body.banners).toHaveLength(1);
        expect((await request(app).post("/banners").set("Authorization", boss.auth).field("title", "Bad").field("linkType", "product").field("linkTarget", "nope").attach("bannerImage", PNG, { filename: "b.png", contentType: "image/png" })).status).toBe(422);
        expect(await Banner.countDocuments()).toBe(1);
    });
});

describe("realtime, push and tracking review", () => {
    it("a vendor's rota shows no driver positions; an administrator's does", async () => {
        const driver = await driverOnShift();
        await request(app).put("/driver/me/location").set("Authorization", driver.auth).send({ lat: 30, lng: 31 });
        const find = (body: { drivers: Array<{ userId: string; lastLocation: unknown }> }) => body.drivers.find((d) => d.userId === String(driver.user._id))!;
        expect(find((await request(app).get("/driver").set("Authorization", (await makeAuthedUser({ role: "vendor" })).auth)).body).lastLocation).toBeNull();
        expect(find((await request(app).get("/driver").set("Authorization", (await admin()).auth)).body).lastLocation).toMatchObject({ lat: 30, lng: 31 });
    });

    it("signing a session out removes the devices it registered; a password change removes the other sessions' devices", async () => {
        const user = await makeAuthedUser();
        const other = await request(app).post("/auth/login").send({ email: user.user.email, password: PASSWORD });
        const otherAuth = `Bearer ${other.body.token}`;
        const register = (auth: string, token: string) => request(app).post("/notifications/devices").set("Authorization", auth).send({ token, platform: "android" });
        await register(user.auth, "phone-token-aaaaaaaaaaaaaaaaaaaaaaaa");
        await register(otherAuth, "tablet-token-bbbbbbbbbbbbbbbbbbbbbbb");

        await request(app).post("/auth/logout").set("Authorization", otherAuth);
        expect((await DeviceToken.find({ userId: user.user._id }).lean()).map((d) => d.token)).toEqual(["phone-token-aaaaaaaaaaaaaaaaaaaaaaaa"]);

        const third = await request(app).post("/auth/login").send({ email: user.user.email, password: PASSWORD });
        await register(`Bearer ${third.body.token}`, "laptop-token-cccccccccccccccccccccc");
        await request(app).post("/auth/change-password").set("Authorization", user.auth).send({ currentPassword: PASSWORD, password: "N3wPassw0rd!", confirmPassword: "N3wPassw0rd!" });
        expect((await DeviceToken.find({ userId: user.user._id }).lean()).map((d) => d.token)).toEqual(["phone-token-aaaaaaaaaaaaaaaaaaaaaaaa"]);
    });

    it("an owner who is no longer a vendor stops being the one who hears about the branch", async () => {
        const store = await makeStorefront();
        expect(await vendorOwnerOfBranch(String(store.branch._id))).toBe(String(store.vendor.user._id));
        await request(app).patch(`/auth/users/${store.vendor.user._id}/role`).set("Authorization", (await admin()).auth).send({ role: "customer" });
        expect(await vendorOwnerOfBranch(String(store.branch._id))).toBeNull();
    });

    it("searches made only of marks or control characters are refused or harmless, never a 500 or everything", async () => {
        await placedCash();
        expect((await request(app).get(`/search/products?q=${encodeURIComponent("ــ")}`)).status).toBe(422);
        expect((await request(app).get(`/search/products?q=${encodeURIComponent("بَ")}`)).status).toBe(422);
        const nul = await request(app).get(`/search/products?q=${encodeURIComponent("bu\u0000rger")}`);
        expect(nul.status).toBe(200);
        const marksOnly = await request(app).get(`/restaurants/manage?q=${encodeURIComponent("ــــ")}`).set("Authorization", (await admin()).auth);
        expect(marksOnly.status).toBe(200);
        expect(marksOnly.body.restaurants).toEqual([]);
    });
});
