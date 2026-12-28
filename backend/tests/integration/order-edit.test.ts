import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Order } from "../../src/modules/Order/order.model";
import { Product } from "../../src/modules/Product/product.model";
import { Branch } from "../../src/modules/Restaurant/restaurant.model";
import { Address } from "../../src/modules/Address/address.model";
import { Coupon } from "../../src/modules/Coupon/coupon.model";
import { WalletEntry } from "../../src/modules/Wallet/wallet.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { makeBurger, makeStorefront, makeZone, pick } from "../helpers/factories";
import { deliver as deliverHook, sessionEvent, stripeFake } from "../helpers/stripe-fake";

/** The customer changes an order before the restaurant accepts it. */

beforeAll(() => stripeFake.install());
beforeEach(() => stripeFake.reset());

const oid = (v: unknown) => v as Types.ObjectId;

async function placed(options: { paymentMethod?: "cash" | "card"; stock?: number; quantity?: number; coupon?: { code: string; minAmount: number } } = {}) {
    const store = await makeStorefront({ fee: 25 });
    const burger = await makeBurger(oid(store.branch._id), { price: 100, quantity: options.stock ?? 20 });
    const single = pick(burger, { Size: ["Single"] });
    await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), quantity: options.quantity ?? 2, selections: single });
    if (options.coupon) {
        await Coupon.create({ code: options.coupon.code, discountType: "fixed", discountValue: 20, minAmount: options.coupon.minAmount, expiresAt: new Date(Date.now() + 86_400_000) });
        await request(app).post("/cart/coupon").set("Authorization", store.customer.auth).send({ code: options.coupon.code });
    }
    const res = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: options.paymentMethod ?? "cash" });
    if (options.paymentMethod === "card") await deliverHook(sessionEvent(stripeFake.last()));
    const orderId: string = options.paymentMethod === "card" ? res.body.orderId : res.body.order._id;
    return { ...store, burger, single, orderId };
}

const edit = (auth: string, id: string, body: Record<string, unknown>) => request(app).patch(`/order/${id}`).set("Authorization", auth).send(body);
const stockOf = async (id: unknown) => (await Product.findById(id).lean())!.quantity;

describe("changing a pending cash order", () => {
    it("reprices, takes and gives back stock, recomputes the split, and tells the restaurant", async () => {
        const s = await placed();
        expect(await stockOf(s.burger._id)).toBe(18);
        const line = (quantity: number) => [{ productId: String(s.burger._id), quantity, selections: s.single, note: "Well done" }];

        const more = await edit(s.customer.auth, s.orderId, { items: line(3), notes: "Ring once" });
        expect(more.status).toBe(200);
        expect(more.body).toMatchObject({ difference: 100, order: { totalPrice: 325, cashToCollect: 325, notes: "Ring once", canCancel: true } });
        expect(more.body.order.items[0]).toMatchObject({ quantity: 3, note: "Well done" });
        expect(more.body.order.editedAt).not.toBeNull();
        expect(await stockOf(s.burger._id)).toBe(17);
        expect((await Order.findById(s.orderId).lean())!.commission!.base).toBe(300);
        expect(await Notification.countDocuments({ userId: s.vendor.user._id, type: "order.changed" })).toBe(1);

        const less = await edit(s.customer.auth, s.orderId, { items: line(1), notes: "" });
        expect(less.body).toMatchObject({ difference: -200, order: { totalPrice: 125 } });
        expect(less.body.order.notes).toBeUndefined();
        expect(await stockOf(s.burger._id)).toBe(19);
    });

    it("counts the stock the order holds as its own, and refuses more than exists", async () => {
        const s = await placed({ stock: 3 });
        expect(await stockOf(s.burger._id)).toBe(1);
        const ok = await edit(s.customer.auth, s.orderId, { items: [{ productId: String(s.burger._id), quantity: 3, selections: s.single }] });
        expect(ok.status).toBe(200);
        expect(await stockOf(s.burger._id)).toBe(0);
        const tooMany = await edit(s.customer.auth, s.orderId, { items: [{ productId: String(s.burger._id), quantity: 4, selections: s.single }] });
        expect([tooMany.status, tooMany.body.error.code, tooMany.body.error.details[0].field]).toEqual([409, "CART_NEEDS_ATTENTION", "items.0"]);
        expect(await stockOf(s.burger._id)).toBe(0);
    });

    it("moves the delivery to another served zone at its fee; refuses one the branch does not serve", async () => {
        const s = await placed();
        const far = await makeZone({ fee: 40 });
        const unserved = await makeZone({ fee: 10 });
        await Branch.updateOne({ _id: s.branch._id }, { $push: { servesZones: far._id } });
        const there = await Address.create({ userId: s.customer.user._id, label: "work", line1: "5 Tahrir Street", city: "Cairo", zoneId: far._id, phone: "+20 100 000 0002" });
        const nowhere = await Address.create({ userId: s.customer.user._id, label: "other", line1: "9 Road 9", city: "Cairo", zoneId: unserved._id, phone: "+20 100 000 0003" });

        expect((await edit(s.customer.auth, s.orderId, { addressId: String(nowhere._id) })).body.error.code).toBe("ZONE_NOT_SERVED");
        const moved = await edit(s.customer.auth, s.orderId, { addressId: String(there._id) });
        expect(moved.body.order).toMatchObject({ deliveryFee: 40, totalPrice: 240, contactPhone: "+20 100 000 0002", deliveryAddress: { zoneName: far.name, line1: "5 Tahrir Street" } });
        const phone = await edit(s.customer.auth, s.orderId, { phone: "+20 111 222 3333" });
        expect(phone.body.order.contactPhone).toBe("+20 111 222 3333");
    });

    it("keeps the coupon's minimum, stops once the restaurant accepts, and after 5 changes", async () => {
        const s = await placed({ coupon: { code: "EDIT20", minAmount: 150 } });
        expect((await Order.findById(s.orderId).lean())!.discount).toBe(20);
        const below = await edit(s.customer.auth, s.orderId, { items: [{ productId: String(s.burger._id), quantity: 1, selections: s.single }] });
        expect(below.body.error.code).toBe("COUPON_MIN_AMOUNT");

        for (let i = 1; i <= 5; i += 1) expect((await edit(s.customer.auth, s.orderId, { notes: `Note ${i}` })).status).toBe(200);
        expect((await edit(s.customer.auth, s.orderId, { notes: "Sixth" })).body.error.code).toBe("EDIT_LIMIT");

        const t = await placed();
        await request(app).patch(`/order/manage/${t.orderId}/status`).set("Authorization", t.vendor.auth).send({ status: "processing" });
        const late = await edit(t.customer.auth, t.orderId, { notes: "Too late" });
        expect([late.status, late.body.error.code]).toEqual([409, "ORDER_NOT_EDITABLE"]);
        expect((await edit(s.vendor.auth, s.orderId, { notes: "x" })).status).toBe(403);
    });
});

describe("changing a pending card order", () => {
    it("cheaper: refunds the difference to the card for that exact amount; a later cancel refunds the rest", async () => {
        const s = await placed({ paymentMethod: "card" });
        const less = await edit(s.customer.auth, s.orderId, { items: [{ productId: String(s.burger._id), quantity: 1, selections: s.single }] });
        expect(less.body).toMatchObject({ difference: -100, returned: { cash: 0, card: 100, wallet: 0 }, order: { totalPrice: 125, payment: { card: 125 } } });
        expect(stripeFake.refunds[0]).toMatchObject({ amount: 10000, metadata: { kind: "edit", orderId: s.orderId } });
        expect(less.body.order.partialRefunds).toEqual([expect.objectContaining({ amount: 100, status: "succeeded" })]);

        await request(app).patch(`/order/manage/${s.orderId}/status`).set("Authorization", s.vendor.auth).send({ status: "cancelled", reason: "Closed" });
        expect(stripeFake.refunds.map((r) => r.amount)).toEqual([10000, 12500]);
        expect((await Order.findById(s.orderId).lean())!.paymentStatus).toBe("refunded");
    });

    it("dearer: the customer chooses wallet or cash; the wallet part comes back if it is cancelled", async () => {
        const s = await placed({ paymentMethod: "card" });
        const three = [{ productId: String(s.burger._id), quantity: 3, selections: s.single }];
        expect((await edit(s.customer.auth, s.orderId, { items: three })).body.error.code).toBe("PAYMENT_CHOICE_REQUIRED");
        const broke = await edit(s.customer.auth, s.orderId, { items: three, payDifferenceWith: "wallet" });
        expect(broke.body.error.code).toBe("WALLET_INSUFFICIENT");
        expect(await stockOf(s.burger._id)).toBe(18);

        const cash = await edit(s.customer.auth, s.orderId, { items: three, payDifferenceWith: "cash" });
        expect(cash.body.order).toMatchObject({ totalPrice: 325, payment: { card: 225, cash: 100 }, cashToCollect: 100 });

        await WalletEntry.create({ userId: s.customer.user._id, asset: "money", type: "admin_adjustment", amount: 500, key: `seed-${s.orderId}` });
        const four = [{ productId: String(s.burger._id), quantity: 4, selections: s.single }];
        const wallet = await edit(s.customer.auth, s.orderId, { items: four, payDifferenceWith: "wallet" });
        expect(wallet.body.order).toMatchObject({ totalPrice: 425, walletApplied: 100, payment: { wallet: 100, card: 225, cash: 100 } });
        expect((await request(app).get("/wallet").set("Authorization", s.customer.auth)).body.wallet.balance).toBe(400);

        // Two burgers fewer: the cash part goes first, then the card.
        const two = await edit(s.customer.auth, s.orderId, { items: [{ productId: String(s.burger._id), quantity: 2, selections: s.single }] });
        expect(two.body).toMatchObject({ difference: -200, returned: { cash: 100, card: 100, wallet: 0 }, order: { payment: { wallet: 100, card: 125, cash: 0 } } });

        await request(app).post(`/order/${s.orderId}/cancel`).set("Authorization", s.customer.auth).send({ reason: "Changed my mind" });
        expect((await request(app).get("/wallet").set("Authorization", s.customer.auth)).body.wallet.balance).toBe(500);
        expect(stripeFake.refunds.map((r) => r.amount)).toEqual([10000, 12500]);
    });
});
