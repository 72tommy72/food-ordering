import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Order } from "../../src/modules/Order/order.model";
import { Product } from "../../src/modules/Product/product.model";
import { Cart } from "../../src/modules/Cart/cart.model";
import { Coupon } from "../../src/modules/Coupon/coupon.model";
import { Branch } from "../../src/modules/Restaurant/restaurant.model";
import { DeliveryZone } from "../../src/modules/Delivery/delivery.model";
import { PlatformSettings } from "../../src/modules/Settings/settings.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { Address } from "../../src/modules/Address/address.model";
import { User } from "../../src/modules/Auth/auth.model";
import { orderRepository } from "../../src/modules/Order/order.repository";
import { makeAuthedUser, makeBurger, makeProduct, makeStorefront, makeZone, pick } from "../helpers/factories";

/**
 * Cash checkout end to end: every check happens before anything is taken; a
 * placed order freezes names, picks, prices, address and delivery terms; stock
 * and coupons are taken atomically and handed back on any later failure; a
 * double-tapped button or a retried request places one order.
 */

const oid = (v: unknown) => v as Types.ObjectId;
const add = (auth: string, body: object) => request(app).post("/cart/items").set("Authorization", auth).send(body);
const checkout = (auth: string, body: object, key?: string) => {
    const req = request(app).post("/order/checkout").set("Authorization", auth);
    return (key ? req.set("Idempotency-Key", key) : req).send(body);
};

async function readyBasket(options: Parameters<typeof makeStorefront>[0] = {}) {
    const store = await makeStorefront(options);
    const burger = await makeBurger(oid(store.branch._id), { price: 100, quantity: 10 });
    await add(store.customer.auth, { productId: String(burger._id), quantity: 2, selections: pick(burger, { Size: ["Double"], Extras: ["Bacon"] }), note: "No pickles" });
    return { ...store, burger };
}

const stockOf = async (id: unknown) => (await Product.findById(id))!.quantity;
const cartItems = async (userId: unknown) => (await Cart.findOne({ userId }))?.items.length ?? 0;

describe("placing a cash order", () => {
    it("freezes the whole commercial snapshot, takes stock, empties the basket and tells the restaurant", async () => {
        const { customer, branch, restaurant, zone, address, burger, vendor } = await readyBasket({ fee: 25, etaMinutes: 25, preparationMinutes: 15 });

        const res = await checkout(customer.auth, { addressId: String(address._id), paymentMethod: "cash", notes: "Ring twice" });

        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ paymentMethod: "cash", duplicate: false });
        const order = res.body.order;
        expect(order).toMatchObject({
            restaurant: { _id: String(restaurant._id), name: restaurant.name },
            branch: { _id: String(branch._id), name: branch.name },
            totalBefore: 340,
            discount: 0,
            deliveryFee: 25,
            totalPrice: 365,
            currency: "EGP",
            etaMinutes: 40,
            paymentMethod: "cash",
            paymentStatus: "unpaid",
            orderStatus: "pending",
            cashToCollect: 365,
            canCancel: true,
            notes: "Ring twice",
            deliveryAddress: { line1: "12 Brazil Street", floor: "4", city: "Cairo", zoneId: String(zone._id), zoneName: zone.name, phone: "+20 100 000 0000" },
        });
        expect(order.orderNumber).toBe(order._id.slice(-6).toUpperCase());
        expect(order.items).toEqual([
            expect.objectContaining({
                name: "Smash Burger",
                basePrice: 100,
                unitPrice: 170,
                quantity: 2,
                lineTotal: 340,
                note: "No pickles",
                selections: [
                    expect.objectContaining({ groupName: "Size", options: [expect.objectContaining({ name: "Double", priceDelta: 50 })] }),
                    expect.objectContaining({ groupName: "Extras", options: [expect.objectContaining({ name: "Bacon", priceDelta: 20 })] }),
                ],
            }),
        ]);
        expect(order.timeline).toEqual([expect.objectContaining({ status: "pending", byRole: "customer" })]);

        expect(await stockOf(burger._id)).toBe(8);
        expect(await cartItems(customer.user._id)).toBe(0);
        expect(await Notification.countDocuments({ userId: vendor.user._id, type: "order.new" })).toBe(1);
        expect(await Notification.countDocuments({ userId: customer.user._id })).toBe(1);

        // Renaming the product afterwards does not rewrite history.
        await Product.updateOne({ _id: burger._id }, { $set: { name: "Renamed", price: 999 } });
        const later = await request(app).get(`/order/${order._id}`).set("Authorization", customer.auth);
        expect(later.body.order.items[0]).toMatchObject({ name: "Smash Burger", unitPrice: 170 });
    });

    it("accepts a typed address, and takes the phone from the request or the account", async () => {
        const { customer, zone } = await readyBasket({ phone: null });
        await User.updateOne({ _id: customer.user._id }, { $set: { phone: "+20 111 222 3333" } });

        const res = await checkout(customer.auth, {
            address: { line1: "5 Road 9", area: "Maadi", city: "Cairo", zoneId: String(zone._id) },
            paymentMethod: "cash",
        });
        expect(res.status).toBe(201);
        expect(res.body.order.deliveryAddress).toMatchObject({ line1: "5 Road 9", area: "Maadi", phone: "+20 111 222 3333" });
    });

    it("needs exactly one of addressId and address", async () => {
        const { customer, address, zone } = await readyBasket();
        expect((await checkout(customer.auth, { paymentMethod: "cash" })).status).toBe(422);
        const both = await checkout(customer.auth, {
            addressId: String(address._id),
            address: { line1: "5 Road 9", city: "Cairo", zoneId: String(zone._id) },
            paymentMethod: "cash",
        });
        expect(both.status).toBe(422);
    });
});

describe("a refused checkout takes nothing", () => {
    async function expectNothingTaken(ctx: { customer: { user: { _id: unknown } }; burger: { _id: unknown } }) {
        expect(await Order.countDocuments({})).toBe(0);
        expect(await stockOf(ctx.burger._id)).toBe(10);
        expect(await cartItems(ctx.customer.user._id)).toBe(1);
        // ...and the lock is released: the basket can still be edited.
        const cart = await Cart.findOne({ userId: ctx.customer.user._id });
        expect(cart?.checkoutLockedUntil).toBeUndefined();
    }

    it.each([
        ["ORDERING_PAUSED", 409, async () => PlatformSettings.updateOne({ key: "platform" }, { $set: { isAcceptingOrders: false } }, { upsert: true })],
        ["BRANCH_CLOSED", 409, async (c: Awaited<ReturnType<typeof readyBasket>>) => Branch.updateOne({ _id: c.branch._id }, { $set: { isAcceptingOrders: false } })],
        ["ZONE_NOT_AVAILABLE", 409, async (c: Awaited<ReturnType<typeof readyBasket>>) => DeliveryZone.updateOne({ _id: c.zone._id }, { $set: { isActive: false } })],
        ["ZONE_NOT_SERVED", 409, async (c: Awaited<ReturnType<typeof readyBasket>>) => Branch.updateOne({ _id: c.branch._id }, { $set: { servesZones: [] } })],
        ["BELOW_MINIMUM_ORDER", 409, async (c: Awaited<ReturnType<typeof readyBasket>>) => DeliveryZone.updateOne({ _id: c.zone._id }, { $set: { minimumOrder: 1000 } })],
        ["CART_NEEDS_ATTENTION", 409, async (c: Awaited<ReturnType<typeof readyBasket>>) => Product.updateOne({ _id: c.burger._id }, { $set: { quantity: 1 } })],
        ["PHONE_REQUIRED", 422, async (c: Awaited<ReturnType<typeof readyBasket>>) => Address.updateOne({ _id: c.address._id }, { $unset: { phone: 1 } })],
    ])("%s", async (code, status, breakIt) => {
        const ctx = await readyBasket();
        await breakIt(ctx as never);
        const res = await checkout(ctx.customer.auth, { addressId: String(ctx.address._id), paymentMethod: "cash" });
        expect(res.status).toBe(status);
        expect(res.body.error.code).toBe(code);
        if (code === "CART_NEEDS_ATTENTION") {
            expect(res.body.error.details[0].message).toBe("Only 1 left of Smash Burger");
            await Product.updateOne({ _id: ctx.burger._id }, { $set: { quantity: 10 } });
        }
        await expectNothingTaken(ctx);
    });

    it("refuses an empty basket", async () => {
        const { customer, address } = await makeStorefront();
        const res = await checkout(customer.auth, { addressId: String(address._id), paymentMethod: "cash" });
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("CART_EMPTY");
    });

    it("refuses another customer's saved address with 404", async () => {
        const { customer } = await readyBasket();
        const other = await makeStorefront();
        const res = await checkout(customer.auth, { addressId: String(other.address._id), paymentMethod: "cash" });
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe("ADDRESS_NOT_FOUND");
    });
});

describe("one order per intent", () => {
    it("a retried request with the same Idempotency-Key answers the order already placed", async () => {
        const { customer, address, burger } = await readyBasket();
        const first = await checkout(customer.auth, { addressId: String(address._id), paymentMethod: "cash" }, "retry-key-0001");
        const again = await checkout(customer.auth, { addressId: String(address._id), paymentMethod: "cash" }, "retry-key-0001");

        expect(first.status).toBe(201);
        expect(again.status).toBe(200);
        expect(again.body).toMatchObject({ duplicate: true, order: { _id: first.body.order._id } });
        expect(await Order.countDocuments({})).toBe(1);
        expect(await stockOf(burger._id)).toBe(8);
    });

    it("a double-tapped Place order places exactly one order", async () => {
        const { customer, address, burger } = await readyBasket();
        const results = await Promise.all([1, 2, 3].map(() => checkout(customer.auth, { addressId: String(address._id), paymentMethod: "cash" })));

        expect(results.filter((r) => r.status === 201)).toHaveLength(1);
        for (const r of results.filter((r) => r.status !== 201)) {
            expect(["CHECKOUT_IN_PROGRESS", "CART_EMPTY"]).toContain(r.body.error.code);
        }
        expect(await Order.countDocuments({})).toBe(1);
        expect(await stockOf(burger._id)).toBe(8);
    });

    it("two customers racing for the last unit: one order, no negative stock", async () => {
        const store = await makeStorefront();
        const last = await makeProduct({ branchId: oid(store.branch._id), quantity: 1, name: "Last One" });
        const second = await makeAuthedUser();
        const secondAddress = await Address.create({ userId: second.user._id, label: "home", line1: "1 Street", city: "Cairo", zoneId: store.zone._id, phone: "0100" });
        await add(store.customer.auth, { productId: String(last._id) });
        await add(second.auth, { productId: String(last._id) });

        const [a, b] = await Promise.all([
            checkout(store.customer.auth, { addressId: String(store.address._id), paymentMethod: "cash" }),
            checkout(second.auth, { addressId: String(secondAddress._id), paymentMethod: "cash" }),
        ]);

        expect([a.status, b.status].sort()).toEqual([201, 409]);
        // Where the loser is stopped depends on timing, and both are correct: at the
        // atomic reservation (INSUFFICIENT_STOCK) when both got past the basket check
        // together, or already at the basket check (CART_NEEDS_ATTENTION, the line
        // flagged sold out) when the winner had finished first.
        expect(["INSUFFICIENT_STOCK", "CART_NEEDS_ATTENTION"]).toContain([a, b].find((r) => r.status === 409)!.body.error.code);
        expect(await stockOf(last._id)).toBe(0);
        expect(await Order.countDocuments({})).toBe(1);
    });
});

describe("coupons at checkout", () => {
    const coupon = (overrides: object = {}) =>
        Coupon.create({ code: "SAVE10", discountType: "fixed", discountValue: 10, minAmount: 0, expiresAt: new Date(Date.now() + 86_400_000), maxUsesPerUser: 1, ...overrides });

    it("redeems exactly one use when the order is placed - not when it is attached", async () => {
        const { customer, address } = await readyBasket();
        const saved = await coupon();
        await request(app).post("/cart/coupon").set("Authorization", customer.auth).send({ code: "SAVE10" });
        expect((await Coupon.findById(saved._id))!.usedCount).toBe(0);

        const res = await checkout(customer.auth, { addressId: String(address._id), paymentMethod: "cash" });
        expect(res.body.order).toMatchObject({ discount: 10, totalPrice: 340 - 10 + 25, coupon: { code: "SAVE10", discount: 10 } });
        expect((await Coupon.findById(saved._id))!.usedCount).toBe(1);
    });

    it("re-checks the minimum against the basket being ordered, and takes nothing when it fails", async () => {
        const { customer, address, burger } = await readyBasket();
        await coupon({ minAmount: 300 });
        await request(app).post("/cart/coupon").set("Authorization", customer.auth).send({ code: "SAVE10" });
        const cart = await Cart.findOne({ userId: customer.user._id });
        await request(app).patch(`/cart/items/${cart!.items[0].lineId}`).set("Authorization", customer.auth).send({ quantity: 1 });

        const res = await checkout(customer.auth, { addressId: String(address._id), paymentMethod: "cash" });
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("COUPON_MIN_AMOUNT");
        expect(await stockOf(burger._id)).toBe(10);
        expect((await Coupon.findOne({ code: "SAVE10" }))!.usedCount).toBe(0);
    });

    it("gives the stock and the coupon use back when writing the order fails", async () => {
        const { customer, address, burger } = await readyBasket();
        const saved = await coupon();
        await request(app).post("/cart/coupon").set("Authorization", customer.auth).send({ code: "SAVE10" });
        const write = jest.spyOn(orderRepository, "create").mockRejectedValueOnce(new Error("write failed"));

        const res = await checkout(customer.auth, { addressId: String(address._id), paymentMethod: "cash" });
        write.mockRestore();

        expect(res.status).toBe(500);
        expect(await stockOf(burger._id)).toBe(10);
        expect((await Coupon.findById(saved._id))!.usedCount).toBe(0);
        expect(await cartItems(customer.user._id)).toBe(1);

        // Nothing is wedged: the same basket checks out on the next try.
        expect((await checkout(customer.auth, { addressId: String(address._id), paymentMethod: "cash" })).status).toBe(201);
    });

    it("lets only one of two customers take a coupon's last use", async () => {
        await coupon({ maxUses: 1 });
        const a = await readyBasket();
        const b = await readyBasket();
        for (const s of [a, b]) await request(app).post("/cart/coupon").set("Authorization", s.customer.auth).send({ code: "SAVE10" });

        const results = await Promise.all([a, b].map((s) => checkout(s.customer.auth, { addressId: String(s.address._id), paymentMethod: "cash" })));
        expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
        expect(results.find((r) => r.status === 409)!.body.error.code).toBe("COUPON_EXHAUSTED");
        // The refused customer's stock came back.
        const refused = results[0].status === 409 ? a : b;
        expect(await stockOf(refused.burger._id)).toBe(10);
    });
});

describe("the ordering brake applies to every branch", () => {
    it("pausing the platform stops checkout but not browsing", async () => {
        const { customer, address, branch } = await readyBasket();
        await PlatformSettings.updateOne({ key: "platform" }, { $set: { isAcceptingOrders: false } }, { upsert: true });
        expect((await request(app).get(`/restaurants/branches/${branch._id}/menu`)).status).toBe(200);
        expect((await checkout(customer.auth, { addressId: String(address._id), paymentMethod: "cash" })).body.error.code).toBe("ORDERING_PAUSED");
    });

    it("an unknown zone on a typed address is refused with 422", async () => {
        const { customer } = await readyBasket();
        const inactive = await makeZone({ isActive: false });
        const res = await checkout(customer.auth, { address: { line1: "1 Road", city: "Cairo", zoneId: String(inactive._id), phone: "0100" }, paymentMethod: "cash" });
        expect(res.status).toBe(422);
        expect(res.body.error.code).toBe("ZONE_NOT_AVAILABLE");
    });
});
