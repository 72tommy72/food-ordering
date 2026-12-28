import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Order } from "../../src/modules/Order/order.model";
import { Branch } from "../../src/modules/Restaurant/restaurant.model";
import { Address } from "../../src/modules/Address/address.model";
import { LedgerEntry } from "../../src/modules/Finance/finance.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { PlatformSettings } from "../../src/modules/Settings/settings.model";
import { makeAuthedUser, makeBurger, makeStorefront, pick } from "../helpers/factories";

/** The restaurant offers the delivery, the driver takes it - the two calls one placement is. */
const assignAndAccept = async (vendorAuth: string, orderId: string, driver: { user: { _id: unknown }; auth: string }) => {
    const offered = await request(app).put(`/order/manage/${orderId}/driver`).set("Authorization", vendorAuth).send({ driverId: String(driver.user._id) });
    if (offered.status !== 200) return offered;
    return request(app).post(`/order/driver/${orderId}/accept`).set("Authorization", driver.auth);
};


/**
 * Drivers are paid per delivery: a base amount plus a rate per kilometre,
 * frozen on the order at checkout and booked to the driver who carried it.
 */

const oid = (v: unknown) => v as Types.ObjectId;
const payRules = (base: number, perKm: number) =>
    PlatformSettings.updateOne({ key: "platform" }, { $set: { driverPayPerDelivery: base, driverPayPerKm: perKm } }, { upsert: true });

async function placed(options: { pickup?: boolean; mapped?: boolean } = {}) {
    const store = await makeStorefront();
    if (options.mapped !== false) {
        await Branch.updateOne({ _id: store.branch._id }, { $set: { "address.location": { lat: 30.0609, lng: 31.2194 } } });
        await Address.updateOne({ _id: store.address._id }, { $set: { location: { lat: 30.0609, lng: 31.2494 } } }); // ~2.89 km east
    }
    const burger = await makeBurger(oid(store.branch._id));
    await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
    const body = options.pickup ? { fulfillment: "pickup", paymentMethod: "cash", phone: "0100" } : { addressId: String(store.address._id), paymentMethod: "cash" };
    const res = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send(body);
    return { ...store, orderId: res.body.order._id as string };
}

async function withDriver(orderId: string, vendorAuth: string) {
    const driver = await makeAuthedUser({ role: "driver" });
    await DriverProfile.create({ userId: driver.user._id, isActive: true, onShift: true });
    await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", vendorAuth).send({ status: "processing" });
    await assignAndAccept(vendorAuth, orderId, driver);
    return driver;
}

describe("driver pay", () => {
    it("is frozen at checkout from base + per km, shown to the driver, and booked when he delivers", async () => {
        await payRules(20, 2);
        const { vendor, orderId } = await placed();
        const frozen = (await Order.findById(orderId).lean())!.driverPay!;
        expect(frozen.base).toBe(20);
        expect(frozen.distanceKm).toBeCloseTo(2.89, 1);
        expect(frozen.amount).toBeCloseTo(20 + 2 * frozen.distanceKm!, 2);

        const driver = await withDriver(orderId, vendor.auth);
        await payRules(99, 99); // a later change never touches what was promised
        const seen = await request(app).get(`/order/driver/${orderId}`).set("Authorization", driver.auth);
        expect(seen.body.order.driverPay).toEqual({ amount: frozen.amount, base: 20, perKm: 2, distanceKm: frozen.distanceKm });
        const asVendor = await request(app).get(`/order/manage/${orderId}`).set("Authorization", vendor.auth);
        expect(asVendor.body.order.driverPay).toBeUndefined();

        await request(app).patch(`/order/driver/${orderId}/status`).set("Authorization", driver.auth).send({ status: "out_for_delivery" });
        await request(app).patch(`/order/driver/${orderId}/status`).set("Authorization", driver.auth).send({ status: "delivered" });
        const pay = (await LedgerEntry.findOne({ orderId, type: "delivery_pay" }).lean())!;
        expect(pay).toMatchObject({ party: "driver", amount: frozen.amount });
        expect(String(pay.partyId)).toBe(String(driver.user._id));

        const statement = await request(app).get("/finance/drivers/me").set("Authorization", driver.auth);
        expect(statement.body.totals.deliveryPay).toBe(frozen.amount);

        const admin = await makeAuthedUser({ role: "admin" });
        const summary = await request(app).get("/finance/summary").set("Authorization", admin.auth);
        expect(summary.body.delivered.driverPay).toBe(frozen.amount);
        expect(summary.body.delivered.platformNet).toBeCloseTo(summary.body.delivered.platformEarnings - frozen.amount, 2);
    });

    it("without map positions the base alone; nothing for a pickup, nothing when the rules are off", async () => {
        await payRules(15, 3);
        const unmapped = await placed({ mapped: false });
        expect((await Order.findById(unmapped.orderId).lean())!.driverPay).toEqual({ base: 15, perKm: 3, distanceKm: null, amount: 15 });

        const pickup = await placed({ pickup: true });
        expect((await Order.findById(pickup.orderId).lean())!.driverPay).toBeUndefined();

        await payRules(0, 0);
        const off = await placed();
        expect((await Order.findById(off.orderId).lean())!.driverPay).toBeUndefined();
    });

    it("a driver who never carried the order is not paid for it", async () => {
        await payRules(20, 0);
        const { vendor, orderId } = await placed();
        await withDriver(orderId, vendor.auth);
        // The restaurant hands it over itself.
        await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", vendor.auth).send({ status: "delivered" });
        expect(await LedgerEntry.countDocuments({ orderId, type: "delivery_pay" })).toBe(0);
    });
});
