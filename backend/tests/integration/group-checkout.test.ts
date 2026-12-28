import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Order } from "../../src/modules/Order/order.model";
import { Product } from "../../src/modules/Product/product.model";
import { Coupon } from "../../src/modules/Coupon/coupon.model";
import { Cart } from "../../src/modules/Cart/cart.model";
import { WalletEntry } from "../../src/modules/Wallet/wallet.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { orderRepository } from "../../src/modules/Order/order.repository";
import { makeAuthedUser, makeBranch, makeBurger, makeRestaurant, makeStorefront, pick } from "../helpers/factories";
import { deliver as deliverHook, sessionEvent, stripeFake } from "../helpers/stripe-fake";

/** A basket from several restaurants: one order per branch, placed and paid together. */

beforeAll(() => stripeFake.install());
beforeEach(() => stripeFake.reset());

const oid = (v: unknown) => v as Types.ObjectId;

/** Two restaurants delivering into the same zone, a burger (100) from each in the basket. */
async function twoRestaurants(options: { secondStock?: number } = {}) {
    const a = await makeStorefront({ fee: 25 });
    const ownerB = await makeAuthedUser({ role: "vendor" });
    const restaurantB = await makeRestaurant({ ownerId: oid(ownerB.user._id), name: "Koshary Corner" });
    const branchB = await makeBranch({ restaurantId: oid(restaurantB._id), servesZones: [oid(a.zone._id)] });
    const burgerA = await makeBurger(oid(a.branch._id), { price: 100 });
    const burgerB = await makeBurger(oid(branchB._id), { price: 100, quantity: options.secondStock ?? 20, name: "Koshary Bowl" });
    const add = (burger: typeof burgerA, extra: Record<string, unknown> = {}) =>
        request(app).post("/cart/items").set("Authorization", a.customer.auth).send({ productId: String(burger._id), quantity: 1, selections: pick(burger, { Size: ["Single"] }), ...extra });
    expect((await add(burgerA)).status).toBe(200);
    return { ...a, ownerB, restaurantB, branchB, burgerA, burgerB, add };
}

const checkout = (s: { customer: { auth: string }; address: { _id: unknown } }, body: Record<string, unknown>) =>
    request(app).post("/order/checkout").set("Authorization", s.customer.auth).send({ addressId: String(s.address._id), ...body });

describe("a basket from several restaurants", () => {
    it("asks before mixing, then holds up to 3 branches, priced part by part", async () => {
        const s = await twoRestaurants();
        const refused = await s.add(s.burgerB);
        expect(refused.body.error.code).toBe("CART_BRANCH_MISMATCH");
        expect(refused.body.error.details.map((d: { field: string }) => d.field)).toEqual(["replaceCart", "addToGroup"]);

        const added = await s.add(s.burgerB, { addToGroup: true });
        expect(added.status).toBe(200);
        expect(added.body.cart.groups.map((g: { branch: { _id: string } }) => g.branch._id)).toEqual([String(s.branch._id), String(s.branchB._id)]);

        const view = await request(app).get(`/cart?addressId=${s.address._id}`).set("Authorization", s.customer.auth);
        expect(view.body.cart.groups.map((g: { totals: { totalPrice: number } }) => g.totals.totalPrice)).toEqual([125, 125]);
        expect(view.body.totals).toMatchObject({ totalBefore: 200, deliveryFee: 50, totalPrice: 250 });
        expect(view.body.canCheckout).toBe(true);

        const third = await makeBranch({ servesZones: [oid(s.zone._id)] });
        const fourth = await makeBranch({ servesZones: [oid(s.zone._id)] });
        expect((await s.add(await makeBurger(oid(third._id)), { addToGroup: true })).status).toBe(200);
        expect((await s.add(await makeBurger(oid(fourth._id)), { addToGroup: true })).body.error.code).toBe("GROUP_FULL");
    });

    it("cash: one order per branch, the tip shared out, every restaurant told, the basket emptied", async () => {
        const s = await twoRestaurants();
        await s.add(s.burgerB, { addToGroup: true });
        const res = await checkout(s, { paymentMethod: "cash", tip: 15 });
        expect(res.status).toBe(201);
        expect(res.body.orders).toHaveLength(2);
        const [first, second] = res.body.orders;
        expect(first).toMatchObject({ branch: { _id: String(s.branch._id) }, tip: 7.5, deliveryFee: 25, totalPrice: 132.5, group: { id: res.body.groupId, size: 2, index: 0 } });
        expect(second).toMatchObject({ branch: { _id: String(s.branchB._id) }, tip: 7.5, totalPrice: 132.5, group: { index: 1 } });
        expect(await Notification.countDocuments({ userId: s.vendor.user._id, type: "order.new" })).toBe(1);
        expect(await Notification.countDocuments({ userId: s.ownerB.user._id, type: "order.new" })).toBe(1);
        expect((await Cart.findOne({ userId: s.customer.user._id }).lean())!.items).toEqual([]);
        // Each restaurant sees only its own order.
        const queueB = await request(app).get("/order/manage").set("Authorization", s.ownerB.auth);
        expect(queueB.body.orders.map((o: { _id: string }) => o._id)).toEqual([second._id]);
    });

    it("cash: all or nothing - an order that cannot be written takes the others back", async () => {
        const s = await twoRestaurants();
        await s.add(s.burgerB, { addToGroup: true });
        await WalletEntry.create({ userId: s.customer.user._id, asset: "money", type: "admin_adjustment", amount: 50, key: `seed-${s.customer.user._id}` });
        const original = orderRepository.create.bind(orderRepository);
        let calls = 0;
        const spy = jest.spyOn(orderRepository, "create").mockImplementation(async (attributes) => {
            calls += 1;
            if (calls === 2) throw new Error("database hiccup");
            return original(attributes);
        });
        try {
            const res = await checkout(s, { paymentMethod: "cash", useWallet: true });
            expect(res.status).toBe(500);
        } finally {
            spy.mockRestore();
        }
        expect(await Order.countDocuments({ userId: s.customer.user._id })).toBe(0);
        expect((await Product.findById(s.burgerA._id).lean())!.quantity).toBe(20);
        expect((await request(app).get("/wallet").set("Authorization", s.customer.auth)).body.wallet.balance).toBe(50);
        expect((await Cart.findOne({ userId: s.customer.user._id }).lean())!.items).toHaveLength(2);
    });

    it("card: one session for the sum; each order settled and refunded on its own", async () => {
        const s = await twoRestaurants();
        await s.add(s.burgerB, { addToGroup: true });
        const res = await checkout(s, { paymentMethod: "card" });
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ totalPrice: 250, amountDue: 250 });
        expect(res.body.orderIds).toHaveLength(2);
        const session = stripeFake.last();
        expect(session.amountTotal).toBe(25000);
        expect(session.metadata.groupId).toBe(res.body.groupId);
        // Not orders yet.
        expect((await request(app).get("/order").set("Authorization", s.customer.auth)).body.orders).toEqual([]);

        expect((await deliverHook(sessionEvent(session, "checkout.session.completed", { amountTotal: 12500 }))).body.error.code).toBe("PAYMENT_INTEGRITY_FAILED");
        const paid = await deliverHook(sessionEvent(session));
        expect(paid.body).toMatchObject({ handled: true, duplicate: false });
        const orders = await Order.find({ "group.id": res.body.groupId }).sort({ "group.index": 1 }).lean();
        expect(orders.map((o) => [o.paymentStatus, o.orderStatus, o.cardCharged, o.paymentIntentId])).toEqual([
            ["paid", "pending", 125, `pi_${session.id}`],
            ["paid", "pending", 125, `pi_${session.id}`],
        ]);
        expect((await deliverHook(sessionEvent(session))).body.duplicate).toBe(true);
        expect((await Cart.findOne({ userId: s.customer.user._id }).lean())!.items).toEqual([]);

        // Restaurant B cancels: only its part goes back.
        await request(app).patch(`/order/manage/${orders[1]._id}/status`).set("Authorization", s.ownerB.auth).send({ status: "cancelled", reason: "Sold out" });
        expect(stripeFake.refunds).toEqual([expect.objectContaining({ amount: 12500, metadata: { orderId: String(orders[1]._id) } })]);
        // A's card part is untouched by B's refund.
        const admin = await makeAuthedUser({ role: "admin" });
        const tooMuch = await request(app).post(`/order/manage/${orders[0]._id}/refunds`).set("Authorization", admin.auth).send({ amount: 126, reason: "Test" });
        expect(tooMuch.body.error.message).toBe("At most 125 can go back to the card");
    });

    it("card: an order whose stock is gone by the time it is paid is cancelled and only its part refunded", async () => {
        const s = await twoRestaurants();
        await s.add(s.burgerB, { addToGroup: true });
        const res = await checkout(s, { paymentMethod: "card" });
        await Product.updateOne({ _id: s.burgerB._id }, { $set: { quantity: 0 } });
        const paid = await deliverHook(sessionEvent(stripeFake.last()));
        expect(paid.status).toBe(200);
        const [a, b] = await Order.find({ "group.id": res.body.groupId }).sort({ "group.index": 1 }).lean();
        expect([a.orderStatus, a.paymentStatus]).toEqual(["pending", "paid"]);
        expect([b.orderStatus, b.paymentStatus]).toEqual(["cancelled", "refunded"]);
        expect(stripeFake.refunds.map((r) => r.amount)).toEqual([12500]);
    });

    it("card: an expired session cancels every order of it; a restaurant's coupon applies to its own order", async () => {
        const s = await twoRestaurants();
        await s.add(s.burgerB, { addToGroup: true });
        await Coupon.create({ code: "KOSHARY20", discountType: "fixed", discountValue: 20, minAmount: 0, expiresAt: new Date(Date.now() + 86_400_000), restaurantId: s.restaurantB._id });
        expect((await request(app).post("/cart/coupon").set("Authorization", s.customer.auth).send({ code: "KOSHARY20" })).status).toBe(200);
        const view = await request(app).get("/cart").set("Authorization", s.customer.auth);
        expect(view.body.cart.groups.map((g: { couponApplies: boolean }) => g.couponApplies)).toEqual([false, true]);

        const res = await checkout(s, { paymentMethod: "card" });
        expect(res.body.totalPrice).toBe(230);
        const orders = await Order.find({ "group.id": res.body.groupId }).sort({ "group.index": 1 }).lean();
        expect(orders.map((o) => o.discount)).toEqual([0, 20]);
        const expired = await deliverHook(sessionEvent(stripeFake.last(), "checkout.session.expired"));
        expect(expired.body.handled).toBe(true);
        expect((await Order.find({ "group.id": res.body.groupId }).lean()).map((o) => o.orderStatus)).toEqual(["cancelled", "cancelled"]);
    });
});
