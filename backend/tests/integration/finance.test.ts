import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { LedgerEntry } from "../../src/modules/Finance/finance.model";
import { Order } from "../../src/modules/Order/order.model";
import { Restaurant } from "../../src/modules/Restaurant/restaurant.model";
import { Coupon } from "../../src/modules/Coupon/coupon.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { AuditEvent } from "../../src/modules/Audit/audit.model";
import { makeAuthedUser, makeBurger, makeStorefront, pick } from "../helpers/factories";
import { deliver, sessionEvent, stripeFake } from "../helpers/stripe-fake";

/** The restaurant offers the delivery, the driver takes it - the two calls one placement is. */
const assignAndAccept = async (vendorAuth: string, orderId: string, driver: { user: { _id: unknown }; auth: string }) => {
    const offered = await request(app).put(`/order/manage/${orderId}/driver`).set("Authorization", vendorAuth).send({ driverId: String(driver.user._id) });
    if (offered.status !== 200) return offered;
    return request(app).post(`/order/driver/${orderId}/accept`).set("Authorization", driver.auth);
};


/**
 * Commission, the ledger, and the money that changes hands outside the app:
 * restaurant payouts and the cash drivers and restaurants hand in.
 */

beforeAll(() => stripeFake.install());
beforeEach(() => stripeFake.reset());

const oid = (v: unknown) => v as Types.ObjectId;
type Auth = { auth: string };

/** A storefront with 2 x 100 in the basket (delivery fee 25). */
async function basket(store?: Awaited<ReturnType<typeof makeStorefront>>) {
    const s = store ?? (await makeStorefront({ fee: 25 }));
    const burger = await makeBurger(oid(s.branch._id), { price: 100 });
    await request(app).post("/cart/items").set("Authorization", s.customer.auth).send({ productId: String(burger._id), quantity: 2, selections: pick(burger, { Size: ["Single"] }) });
    return s;
}

async function rider() {
    const d = await makeAuthedUser({ role: "driver" });
    await DriverProfile.create({ userId: d.user._id, isActive: true, onShift: true });
    return d;
}

const move = (auth: string, id: string, status: string) => request(app).patch(`/order/manage/${id}/status`).set("Authorization", auth).send({ status });

/** Places a cash delivery, has a driver deliver it, and returns everything. */
async function deliveredCashOrder(options: { tip?: number } = {}) {
    const store = await basket();
    const driver = await rider();
    const placed = await request(app)
        .post("/order/checkout")
        .set("Authorization", store.customer.auth)
        .send({ addressId: String(store.address._id), paymentMethod: "cash", ...(options.tip ? { tip: options.tip } : {}) });
    const id: string = placed.body.order._id;
    await move(store.vendor.auth, id, "processing");
    await assignAndAccept(store.vendor.auth, id, driver);
    await request(app).patch(`/order/driver/${id}/status`).set("Authorization", driver.auth).send({ status: "out_for_delivery" });
    const done = await request(app).patch(`/order/driver/${id}/status`).set("Authorization", driver.auth).send({ status: "delivered" });
    expect(done.body.order.orderStatus).toBe("delivered");
    return { ...store, driver, orderId: id };
}

const admin = () => makeAuthedUser({ role: "admin" });
const get = (who: Auth, url: string) => request(app).get(url).set("Authorization", who.auth);
const post = (who: Auth, url: string, body: object = {}) => request(app).post(url).set("Authorization", who.auth).send(body);

describe("booking a delivered order", () => {
    it("a cash delivery: the restaurant earns its share, the driver owes the cash less the tip", async () => {
        const { restaurant, driver, orderId } = await deliveredCashOrder({ tip: 15 });
        const entries = await LedgerEntry.find({ orderId }).sort({ key: 1 }).lean();
        expect(entries.map((e) => [e.party, e.type, e.amount])).toEqual([
            ["driver", "cash_collected", -240],
            ["driver", "tip", 15],
            ["restaurant", "earning", 170],
        ]);

        const boss = await admin();
        const restaurants = await get(boss, "/finance/restaurants");
        expect(restaurants.body.restaurants).toEqual([expect.objectContaining({ restaurantId: String(restaurant._id), balance: 170, status: "payable", earnings: 170 })]);
        const drivers = await get(boss, "/finance/drivers?status=receivable");
        expect(drivers.body.drivers).toEqual([expect.objectContaining({ driverId: String(driver.user._id), name: driver.user.userName, balance: -225, cashCollected: 240, tips: 15 })]);
        expect(drivers.body.outstanding).toEqual({ payable: 0, receivable: 225 });
        expect((await get(boss, "/finance/drivers?status=payable")).body.drivers).toEqual([]);
    });

    it("the order carries its frozen split for the vendor and the admin, never for the driver", async () => {
        const { vendor, driver, orderId } = await deliveredCashOrder();
        const managed = await get(vendor, `/order/manage/${orderId}`);
        expect(managed.body.order.earnings).toEqual({ commissionRate: 0.15, commission: 30, vendorEarnings: 170, restaurantFundedDiscount: 0 });
        expect((await get(driver, `/order/driver/${orderId}`)).body.order.earnings).toBeUndefined();
        expect((await get(driver, `/order/driver/${orderId}`)).body.order.commission).toBeUndefined();
    });

    it("reconciliation books what is missing and never books twice", async () => {
        const { orderId } = await deliveredCashOrder({ tip: 10 });
        const boss = await admin();
        expect((await post(boss, "/finance/reconcile")).body).toMatchObject({ ordersChecked: 1, entriesBooked: 0 });

        await LedgerEntry.deleteOne({ key: `${orderId}:driver:cash` });
        const fixed = await post(boss, "/finance/reconcile");
        expect(fixed.body).toMatchObject({ ordersChecked: 1, entriesBooked: 1, message: "Booked 1 missing entries" });
        expect(await LedgerEntry.countDocuments({ orderId })).toBe(3);
        expect((await post(boss, "/finance/reconcile")).body.entriesBooked).toBe(0);
    });

    it("an order that is not delivered, or was imported without a split, is not booked", async () => {
        const store = await basket();
        const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
        await move(store.vendor.auth, placed.body.order._id, "cancelled");
        const legacy = await deliveredCashOrder();
        await LedgerEntry.deleteMany({ orderId: legacy.orderId });
        await Order.collection.updateOne({ _id: new Types.ObjectId(legacy.orderId) }, { $unset: { commission: 1 } });

        expect((await post(await admin(), "/finance/reconcile")).body).toMatchObject({ ordersChecked: 0, entriesBooked: 0 });
        expect(await LedgerEntry.countDocuments()).toBe(0);
    });
});

describe("commission rates and who funds a coupon", () => {
    it("a restaurant's own rate beats the platform's, and its own coupon comes out of its share", async () => {
        const store = await makeStorefront({ fee: 25 });
        await Restaurant.updateOne({ _id: store.restaurant._id }, { $set: { commissionRate: 0.1 } });
        await Coupon.create({ code: "HOUSE10", discountType: "percentage", discountValue: 10, minAmount: 0, expiresAt: new Date(Date.now() + 86_400_000), restaurantId: store.restaurant._id });
        await basket(store);
        await request(app).post("/cart/coupon").set("Authorization", store.customer.auth).send({ code: "HOUSE10" });

        const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
        expect(placed.body.order.totalPrice).toBe(200 - 20 + 25);
        const order = await Order.findById(placed.body.order._id).lean();
        expect(order!.commission).toMatchObject({ rate: 0.1, base: 180, amount: 18, vendorEarnings: 162, restaurantFundedDiscount: 20, platformEarnings: 43 });
    });

    it("a change of rate applies to orders placed afterwards; the admin reads it back", async () => {
        const boss = await admin();
        expect((await get(boss, "/settings/manage")).body.settings.commissionRate).toBe(0.15);
        expect((await get(await makeAuthedUser({ role: "vendor" }), "/settings/manage")).status).toBe(403);
        expect((await get(boss, "/settings")).body.settings.commissionRate).toBeUndefined();

        const before = await basket();
        const first = await request(app).post("/order/checkout").set("Authorization", before.customer.auth).send({ addressId: String(before.address._id), paymentMethod: "cash" });
        const changed = await request(app).patch("/settings").set("Authorization", boss.auth).send({ commissionRate: 0.2 });
        expect(changed.body.settings.commissionRate).toBe(0.2);
        const after = await basket();
        const second = await request(app).post("/order/checkout").set("Authorization", after.customer.auth).send({ addressId: String(after.address._id), paymentMethod: "cash" });

        expect((await Order.findById(first.body.order._id).lean())!.commission!.rate).toBe(0.15);
        expect((await Order.findById(second.body.order._id).lean())!.commission!.amount).toBe(40);
    });

    it("only an administrator sets a restaurant's rate", async () => {
        const store = await makeStorefront();
        const vendorTry = await request(app).patch(`/restaurants/${store.restaurant._id}`).set("Authorization", store.vendor.auth).field("commissionRate", "0.05");
        expect(vendorTry.status).toBe(403);
        const boss = await admin();
        const set = await request(app).patch(`/restaurants/${store.restaurant._id}`).set("Authorization", boss.auth).field("commissionRate", "0.12");
        expect(set.body.restaurant.commissionRate).toBe(0.12);
        const cleared = await request(app).patch(`/restaurants/${store.restaurant._id}`).set("Authorization", boss.auth).field("commissionRate", "");
        expect(cleared.body.restaurant.commissionRate).toBeNull();
    });
});

describe("pickups and card orders", () => {
    it("a cash pickup leaves the restaurant holding the cash: it owes the commission, and hands it in", async () => {
        const store = await basket();
        const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ fulfillment: "pickup", paymentMethod: "cash", phone: "0100" });
        const id = placed.body.order._id;
        for (const status of ["processing", "ready", "delivered"]) await move(store.vendor.auth, id, status);

        const boss = await admin();
        const url = `/finance/restaurants/${store.restaurant._id}`;
        expect((await get(boss, url)).body).toMatchObject({ balance: -30, status: "receivable" });

        const tooMuch = await post(boss, `${url}/collections`, { amount: 31 });
        expect(tooMuch.status).toBe(409);
        expect(tooMuch.body.error.code).toBe("AMOUNT_EXCEEDS_BALANCE");
        expect((await post(boss, `${url}/payouts`, { amount: 1 })).body.error.code).toBe("AMOUNT_EXCEEDS_BALANCE");

        const handedIn = await post(boss, `${url}/collections`, { amount: 30, reference: "CASH-001" });
        expect(handedIn.status).toBe(201);
        expect(handedIn.body.balance).toMatchObject({ balance: 0, status: "settled", collections: 30 });
    });

    it("a card delivery: the platform holds the money and pays the restaurant out; a transfer is recorded once", async () => {
        const store = await basket();
        const checkout = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "card" });
        expect(checkout.status).toBe(200);
        await deliver(sessionEvent(stripeFake.last()));
        const driver = await rider();
        const id = checkout.body.orderId;
        await move(store.vendor.auth, id, "processing");
        await assignAndAccept(store.vendor.auth, id, driver);
        await request(app).patch(`/order/driver/${id}/status`).set("Authorization", driver.auth).send({ status: "out_for_delivery" });
        await request(app).patch(`/order/driver/${id}/status`).set("Authorization", driver.auth).send({ status: "delivered" });
        expect(await LedgerEntry.countDocuments({ party: "driver" })).toBe(0);

        const boss = await admin();
        const url = `/finance/restaurants/${store.restaurant._id}/payouts`;
        const paid = await post(boss, url, { amount: 100, reference: "TRX-1", note: "Weekly" });
        expect(paid.status).toBe(201);
        expect(paid.body).toMatchObject({ entry: { type: "payout", amount: -100, reference: "TRX-1", note: "Weekly" }, balance: { balance: 70, payouts: 100 } });

        const again = await post(boss, url, { amount: 50, reference: "trx-1" });
        expect(again.status).toBe(409);
        expect(again.body.error.code).toBe("DUPLICATE_REFERENCE");

        expect(await Notification.countDocuments({ userId: store.vendor.user._id, type: "finance.payout" })).toBe(1);
        const audit = await AuditEvent.findOne({ action: "finance.restaurant.payout" }).lean();
        expect(audit).toMatchObject({ entity: "finance", fields: ["amount", "note", "reference"] });
        expect(JSON.stringify(audit)).not.toContain("TRX-1");
    });
});

describe("statements and who can read them", () => {
    it("a vendor reads their own restaurants only; another vendor is told it does not exist", async () => {
        const { vendor, restaurant } = await deliveredCashOrder();
        const mine = await get(vendor, "/finance/restaurants");
        expect(mine.body.restaurants).toEqual([expect.objectContaining({ restaurantId: String(restaurant._id), balance: 170 })]);

        const statement = await get(vendor, `/finance/restaurants/${restaurant._id}`);
        expect(statement.body).toMatchObject({ party: { type: "restaurant", name: restaurant.name }, balance: 170, totals: { earnings: 170, entries: 1 } });
        expect(statement.body.entries[0]).toMatchObject({ type: "earning", amount: 170, orderNumber: expect.any(String) });

        const stranger = await makeAuthedUser({ role: "vendor" });
        expect((await get(stranger, `/finance/restaurants/${restaurant._id}`)).status).toBe(404);
        expect((await get(stranger, "/finance/restaurants")).body.restaurants).toEqual([]);
        expect((await post(vendor, `/finance/restaurants/${restaurant._id}/payouts`, { amount: 1 })).status).toBe(403);
    });

    it("a driver reads their own statement, filtered by date; the admin reads anyone's", async () => {
        const { driver } = await deliveredCashOrder({ tip: 15 });
        const mine = await get(driver, "/finance/drivers/me");
        expect(mine.body).toMatchObject({ party: { type: "driver", _id: String(driver.user._id) }, balance: -225, status: "receivable", totals: { cashCollected: 240, tips: 15 } });

        const future = new Date(Date.now() + 86_400_000).toISOString();
        const empty = await get(driver, `/finance/drivers/me?from=${future}`);
        expect(empty.body).toMatchObject({ balance: -225, totals: { entries: 0 }, entries: [] });
        expect((await get(driver, `/finance/drivers/me?from=${future}&to=2026-01-01T00:00:00Z`)).body.error.code).toBe("INVALID_RANGE");

        const boss = await admin();
        expect((await get(boss, `/finance/drivers/${driver.user._id}`)).body.balance).toBe(-225);
        expect((await get(boss, `/finance/drivers/${new Types.ObjectId()}`)).status).toBe(404);
        expect((await get(driver, "/finance/drivers")).status).toBe(403);
        expect((await get(await makeAuthedUser(), "/finance/drivers/me")).status).toBe(403);
    });

    it("a driver hands in cash; the admin sees the platform summary", async () => {
        const { driver } = await deliveredCashOrder({ tip: 15 });
        const boss = await admin();
        const handedIn = await post(boss, `/finance/drivers/${driver.user._id}/collections`, { amount: 225 });
        expect(handedIn.body.balance).toMatchObject({ balance: 0, status: "settled" });
        expect(await Notification.countDocuments({ userId: driver.user._id, type: "finance.collection" })).toBe(1);

        const summary = await get(boss, "/finance/summary");
        expect(summary.body.delivered).toMatchObject({ orders: 1, gross: 240, itemSales: 200, commission: 30, vendorEarnings: 170, deliveryFees: 25, tips: 15, platformEarnings: 55, cashOrders: 1, cashTaken: 240 });
        expect(summary.body.outstanding).toEqual({ restaurants: { payable: 170, receivable: 0 }, drivers: { payable: 0, receivable: 0 } });
        expect((await get(await makeAuthedUser({ role: "vendor" }), "/finance/summary")).status).toBe(403);
    });

    it("the vendor dashboard shows the commission and the restaurant's earnings", async () => {
        const { vendor } = await deliveredCashOrder();
        const dash = await get(vendor, "/reports/dashboard");
        expect(dash.body.summary).toMatchObject({ commission: 30, vendorEarnings: 170 });
    });
});
