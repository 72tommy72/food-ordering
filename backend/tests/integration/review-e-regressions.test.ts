import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Order } from "../../src/modules/Order/order.model";
import { LedgerEntry } from "../../src/modules/Finance/finance.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { RestaurantMember } from "../../src/modules/Team/team.model";
import * as mail from "../../src/utils/sendEmail";
import { makeAuthedUser, makeBurger, makeStorefront, pick } from "../helpers/factories";
import { deliver as deliverHook, sessionEvent, stripeFake } from "../helpers/stripe-fake";

/** The restaurant offers the delivery, the driver takes it - the two calls one placement is. */
const assignAndAccept = async (vendorAuth: string, orderId: string, driver: { user: { _id: unknown }; auth: string }) => {
    const offered = await request(app).put(`/order/manage/${orderId}/driver`).set("Authorization", vendorAuth).send({ driverId: String(driver.user._id) });
    if (offered.status !== 200) return offered;
    return request(app).post(`/order/driver/${orderId}/accept`).set("Authorization", driver.auth);
};


/** Regressions found by the independent review of the staff, tips, refunds, edits and group work. */

beforeAll(() => stripeFake.install());
beforeEach(() => stripeFake.reset());

const oid = (v: unknown) => v as Types.ObjectId;

async function storeWithStaff() {
    const store = await makeStorefront({ fee: 25 });
    const staff = await makeAuthedUser({ role: "vendor" });
    const spy = jest.spyOn(mail, "sendEmail");
    await request(app).post(`/team/restaurants/${store.restaurant._id}/invitations`).set("Authorization", store.vendor.auth).send({ email: staff.user.email });
    const html = (spy.mock.calls[spy.mock.calls.length - 1][0] as { html: string }).html;
    spy.mockRestore();
    const token = decodeURIComponent(html.match(/team\/join\?token=([^"&]+)/)![1]);
    expect((await request(app).post("/team/invitations/accept").set("Authorization", staff.auth).send({ token })).status).toBe(200);
    const burger = await makeBurger(oid(store.branch._id), { price: 100 });
    return { ...store, staff, burger };
}

async function order(s: Awaited<ReturnType<typeof storeWithStaff>> | Awaited<ReturnType<typeof makeStorefront>>, burgerId: unknown, burger: Parameters<typeof pick>[0], body: Record<string, unknown> = {}) {
    await request(app).post("/cart/items").set("Authorization", s.customer.auth).send({ productId: String(burgerId), quantity: 2, selections: pick(burger, { Size: ["Single"] }) });
    const res = await request(app).post("/order/checkout").set("Authorization", s.customer.auth).send({ addressId: String(s.address._id), paymentMethod: "cash", ...body });
    if (body.paymentMethod === "card") await deliverHook(sessionEvent(stripeFake.last()));
    return (body.paymentMethod === "card" ? res.body.orderId : res.body.order._id) as string;
}

describe("staff and money", () => {
    it("staff see a restaurant's orders without the commission split, and complaints without who paid for them", async () => {
        const s = await storeWithStaff();
        const id = await order(s, s.burger._id, s.burger);
        const asStaff = await request(app).get(`/order/manage/${id}`).set("Authorization", s.staff.auth);
        expect(asStaff.status).toBe(200);
        expect(asStaff.body.order.earnings).toBeUndefined();
        expect((await request(app).get(`/order/manage/${id}`).set("Authorization", s.vendor.auth)).body.order.earnings).not.toBeUndefined();

        await request(app).patch(`/order/manage/${id}/status`).set("Authorization", s.vendor.auth).send({ status: "processing" });
        await request(app).patch(`/order/manage/${id}/status`).set("Authorization", s.vendor.auth).send({ status: "delivered" });
        const issue = await request(app).post("/issues").set("Authorization", s.customer.auth).send({ orderId: id, category: "quality", description: "Cold burgers" });
        const admin = await makeAuthedUser({ role: "admin" });
        await request(app).post(`/issues/${issue.body.issue._id}/resolve`).set("Authorization", admin.auth).send({ type: "wallet_credit", amount: 20, chargeTo: "restaurant" });
        expect((await request(app).get(`/issues/${issue.body.issue._id}`).set("Authorization", s.staff.auth)).body.issue.resolution.chargedTo).toBeNull();
        expect((await request(app).get(`/issues/${issue.body.issue._id}`).set("Authorization", s.vendor.auth)).body.issue.resolution.chargedTo).toBe("restaurant");
    });

    it("leaving the vendor role ends every staff membership", async () => {
        const s = await storeWithStaff();
        const admin = await makeAuthedUser({ role: "admin" });
        await request(app).patch(`/auth/users/${s.staff.user._id}/role`).set("Authorization", admin.auth).send({ role: "customer" });
        expect(await RestaurantMember.countDocuments({ userId: s.staff.user._id })).toBe(0);
        await request(app).patch(`/auth/users/${s.staff.user._id}/role`).set("Authorization", admin.auth).send({ role: "vendor" });
        expect((await request(app).get(`/restaurants/manage/${s.restaurant._id}`).set("Authorization", s.staff.auth)).status).toBe(404);
    });
});

describe("money given back has one ceiling", () => {
    it("an administrator's card refund counts what a complaint already credited to the wallet", async () => {
        const s = await makeStorefront({ fee: 25 });
        const burger = await makeBurger(oid(s.branch._id), { price: 100 });
        const id = await order(s, burger._id, burger, { paymentMethod: "card" });
        await request(app).patch(`/order/manage/${id}/status`).set("Authorization", s.vendor.auth).send({ status: "processing" });
        await request(app).patch(`/order/manage/${id}/status`).set("Authorization", s.vendor.auth).send({ status: "delivered" });
        const issue = await request(app).post("/issues").set("Authorization", s.customer.auth).send({ orderId: id, category: "quality", description: "All of it was cold" });
        const admin = await makeAuthedUser({ role: "admin" });
        expect((await request(app).post(`/issues/${issue.body.issue._id}/resolve`).set("Authorization", admin.auth).send({ type: "wallet_credit", amount: 200 })).status).toBe(200);
        const refund = await request(app).post(`/order/manage/${id}/refunds`).set("Authorization", admin.auth).send({ amount: 30, reason: "Again" });
        expect([refund.body.error.code, refund.body.error.message]).toEqual(["AMOUNT_TOO_HIGH", "At most 25 can go back to the card"]);
    });
});

describe("tips and reconciliation", () => {
    it("reconciliation books a split order's cash and a tip after delivery that were missed", async () => {
        const s = await makeStorefront({ fee: 25 });
        const burger = await makeBurger(oid(s.branch._id), { price: 100 });
        const id = await order(s, burger._id, burger, { paymentMethod: "card", cashAmount: 50 });
        const rider = await makeAuthedUser({ role: "driver" });
        await DriverProfile.create({ userId: rider.user._id, isActive: true, onShift: true });
        await request(app).patch(`/order/manage/${id}/status`).set("Authorization", s.vendor.auth).send({ status: "processing" });
        await assignAndAccept(s.vendor.auth, id, rider);
        await request(app).patch(`/order/driver/${id}/status`).set("Authorization", rider.auth).send({ status: "out_for_delivery" });
        await request(app).patch(`/order/driver/${id}/status`).set("Authorization", rider.auth).send({ status: "delivered" });
        await request(app).post(`/order/${id}/tip`).set("Authorization", s.customer.auth).send({ amount: 10, paymentMethod: "card" });
        await deliverHook(sessionEvent(stripeFake.last()));

        await LedgerEntry.deleteMany({ orderId: id });
        const admin = await makeAuthedUser({ role: "admin" });
        await request(app).post("/finance/reconcile").set("Authorization", admin.auth);
        const entries = await LedgerEntry.find({ orderId: id }).lean();
        expect(entries.find((e) => e.type === "cash_collected")?.amount).toBe(-50);
        expect(entries.find((e) => e.key === `${id}:driver:after-tip`)?.amount).toBe(10);
    });

    it("a tip paid on a session no order holds any more is refunded in full", async () => {
        const s = await makeStorefront({ fee: 25 });
        const burger = await makeBurger(oid(s.branch._id), { price: 100 });
        const id = await order(s, burger._id, burger);
        await request(app).patch(`/order/manage/${id}/status`).set("Authorization", s.vendor.auth).send({ status: "processing" });
        await request(app).patch(`/order/manage/${id}/status`).set("Authorization", s.vendor.auth).send({ status: "delivered" });
        await request(app).post(`/order/${id}/tip`).set("Authorization", s.customer.auth).send({ amount: 12, paymentMethod: "card" });
        const session = stripeFake.last();
        await Order.updateOne({ _id: id }, { $unset: { afterTip: 1 } });
        const hook = await deliverHook(sessionEvent(session));
        expect(hook.status).toBe(200);
        expect(stripeFake.refunds).toEqual([expect.objectContaining({ payment_intent: `pi_${session.id}`, amount: 1200, idempotencyKey: `tip-orphan-refund-${session.id}` })]);
    });
});

describe("changing orders paid before card charges were recorded", () => {
    it("keeps what the card was charged, so a later cancellation refunds the rest exactly", async () => {
        const s = await makeStorefront({ fee: 25 });
        const burger = await makeBurger(oid(s.branch._id), { price: 100 });
        const id = await order(s, burger._id, burger, { paymentMethod: "card" });
        await Order.updateOne({ _id: id }, { $unset: { cardCharged: 1 } });
        await request(app).patch(`/order/${id}`).set("Authorization", s.customer.auth).send({ items: [{ productId: String(burger._id), quantity: 1, selections: pick(burger, { Size: ["Single"] }) }] });
        expect((await Order.findById(id).lean())!.cardCharged).toBe(225);
        await request(app).patch(`/order/manage/${id}/status`).set("Authorization", s.vendor.auth).send({ status: "cancelled", reason: "Closed" });
        expect(stripeFake.refunds.map((r) => r.amount)).toEqual([10000, 12500]);
    });
});
