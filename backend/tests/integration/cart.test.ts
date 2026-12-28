import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Product } from "../../src/modules/Product/product.model";
import { Branch, Restaurant } from "../../src/modules/Restaurant/restaurant.model";
import { Coupon } from "../../src/modules/Coupon/coupon.model";
import { PlatformSettings } from "../../src/modules/Settings/settings.model";
import { Cart } from "../../src/modules/Cart/cart.model";
import { makeAuthedUser, makeBranch, makeBurger, makeProduct, makeRestaurant, makeStorefront, makeZone, pick } from "../helpers/factories";

/**
 * The multi-restaurant basket: one branch, lines with option picks priced
 * live, lines that went bad kept and flagged (audit F-CQ1), and a view that
 * lists every reason a checkout would be refused.
 */

const oid = (v: unknown) => v as Types.ObjectId;
const add = (auth: string, body: object) => request(app).post("/cart/items").set("Authorization", auth).send(body);
const view = (auth: string, query = "") => request(app).get(`/cart${query}`).set("Authorization", auth);

describe("adding to the basket", () => {
    it("prices a line from its picks and answers the live view", async () => {
        const { customer, branch } = await makeStorefront();
        const burger = await makeBurger(oid(branch._id), { price: 100 });

        const res = await add(customer.auth, {
            productId: String(burger._id),
            quantity: 2,
            selections: pick(burger, { Size: ["Double"], Extras: ["Bacon", "Cheese"] }),
            note: "No pickles",
        });

        expect(res.status).toBe(200);
        expect(res.body.cart.branch).toMatchObject({ _id: String(branch._id), canTakeOrders: true });
        expect(res.body.cart.items).toHaveLength(1);
        expect(res.body.cart.items[0]).toMatchObject({ quantity: 2, basePrice: 100, unitPrice: 180, lineTotal: 360, note: "No pickles" });
        expect(res.body.cart.items[0].selections.map((s: { groupName: string }) => s.groupName)).toEqual(["Size", "Extras"]);
        expect(res.body.totals).toMatchObject({ totalBefore: 360, discount: 0, deliveryFee: 0, totalPrice: 360, currency: "EGP" });
        expect(res.body.canCheckout).toBe(true);
    });

    it("refuses a missing required pick, too many picks and an unknown option with 422 INVALID_SELECTION", async () => {
        const { customer, branch } = await makeStorefront();
        const burger = await makeBurger(oid(branch._id));

        const none = await add(customer.auth, { productId: String(burger._id) });
        expect(none.status).toBe(422);
        expect(none.body.error.code).toBe("INVALID_SELECTION");

        expect((await add(customer.auth, { productId: String(burger._id), selections: pick(burger, { Size: ["Single", "Double"] }) })).status).toBe(422);
        const ghost = [{ groupId: String(burger.optionGroups[0]._id), optionIds: [String(new Types.ObjectId())] }];
        expect((await add(customer.auth, { productId: String(burger._id), selections: ghost })).status).toBe(422);
        expect(await Cart.countDocuments({ "items.0": { $exists: true } })).toBe(0);
    });

    it("merges the same picks into one line and keeps different picks apart", async () => {
        const { customer, branch } = await makeStorefront();
        const burger = await makeBurger(oid(branch._id));
        const single = pick(burger, { Size: ["Single"] });

        await add(customer.auth, { productId: String(burger._id), selections: single });
        await add(customer.auth, { productId: String(burger._id), selections: single, quantity: 2 });
        const res = await add(customer.auth, { productId: String(burger._id), selections: pick(burger, { Size: ["Double"] }) });

        expect(res.body.cart.items.map((l: { quantity: number; unitPrice: number }) => [l.quantity, l.unitPrice])).toEqual([
            [3, 100],
            [1, 150],
        ]);
        expect(res.body.cart.itemCount).toBe(4);
    });

    it("checks stock across every line of the same product", async () => {
        const { customer, branch } = await makeStorefront();
        const burger = await makeBurger(oid(branch._id), { quantity: 3 });
        await add(customer.auth, { productId: String(burger._id), quantity: 2, selections: pick(burger, { Size: ["Single"] }) });

        const over = await add(customer.auth, { productId: String(burger._id), quantity: 2, selections: pick(burger, { Size: ["Double"] }) });
        expect(over.status).toBe(409);
        expect(over.body.error.code).toBe("INSUFFICIENT_STOCK");
    });

    it("keeps a basket to one branch unless asked to start over", async () => {
        const { customer, branch } = await makeStorefront();
        const here = await makeProduct({ branchId: oid(branch._id), name: "Here" });
        const elsewhere = await makeProduct({ name: "Elsewhere" });
        await add(customer.auth, { productId: String(here._id) });

        const refused = await add(customer.auth, { productId: String(elsewhere._id) });
        expect(refused.status).toBe(409);
        expect(refused.body.error.code).toBe("CART_BRANCH_MISMATCH");
        expect(refused.body.error.details[0].field).toBe("replaceCart");

        const replaced = await add(customer.auth, { productId: String(elsewhere._id), replaceCart: true });
        expect(replaced.status).toBe(200);
        expect(replaced.body.cart.items.map((l: { name: string }) => l.name)).toEqual(["Elsewhere"]);
        expect(replaced.body.cart.branch._id).toBe(String(elsewhere.branchId));
    });

    it("refuses unlisted, off-menu and sold-out products", async () => {
        const { customer } = await makeStorefront();
        const hidden = await makeRestaurant({ isActive: false });
        const hiddenBranch = await makeBranch({ restaurantId: oid(hidden._id) });
        const unlisted = await makeProduct({ branchId: oid(hiddenBranch._id) });
        const offMenu = await makeProduct({ available: false });
        const soldOut = await makeProduct({ quantity: 0 });

        expect((await add(customer.auth, { productId: String(unlisted._id) })).status).toBe(404);
        expect((await add(customer.auth, { productId: String(offMenu._id) })).status).toBe(404);
        const out = await add(customer.auth, { productId: String(soldOut._id) });
        expect(out.status).toBe(409);
        expect(out.body.error.code).toBe("OUT_OF_STOCK");
    });

    it("is for customers only", async () => {
        const vendor = await makeAuthedUser({ role: "vendor" });
        const product = await makeProduct();
        expect((await add(vendor.auth, { productId: String(product._id) })).status).toBe(403);
        expect((await request(app).get("/cart")).status).toBe(401);
    });
});

describe("changing lines", () => {
    it("updates quantity, picks and note; quantity 0 removes; identical lines merge", async () => {
        const { customer, branch } = await makeStorefront();
        const burger = await makeBurger(oid(branch._id));
        await add(customer.auth, { productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
        const two = await add(customer.auth, { productId: String(burger._id), selections: pick(burger, { Size: ["Double"] }), note: "well done" });
        const [single, double] = two.body.cart.items;

        const renoted = await request(app).patch(`/cart/items/${double.lineId}`).set("Authorization", customer.auth).send({ note: "", quantity: 2 });
        expect(renoted.body.cart.items[1]).toMatchObject({ quantity: 2 });
        expect(renoted.body.cart.items[1]).not.toHaveProperty("note");

        // Changing the double to a single makes it the same as line one: they merge.
        const merged = await request(app)
            .patch(`/cart/items/${double.lineId}`)
            .set("Authorization", customer.auth)
            .send({ selections: pick(burger, { Size: ["Single"] }) });
        expect(merged.body.cart.items).toHaveLength(1);
        expect(merged.body.cart.items[0]).toMatchObject({ lineId: single.lineId, quantity: 3 });

        const removed = await request(app).patch(`/cart/items/${single.lineId}`).set("Authorization", customer.auth).send({ quantity: 0 });
        expect(removed.body.cart.items).toEqual([]);
        expect(removed.body.cart.branch).toBeNull();
    });

    it("404s a line that is not in the basket", async () => {
        const { customer } = await makeStorefront();
        const res = await request(app).delete(`/cart/items/${new Types.ObjectId()}`).set("Authorization", customer.auth);
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe("CART_LINE_NOT_FOUND");
    });

    it("DELETE /cart empties the basket and drops the coupon", async () => {
        const { customer, branch } = await makeStorefront();
        const product = await makeProduct({ branchId: oid(branch._id) });
        await add(customer.auth, { productId: String(product._id) });
        const res = await request(app).delete("/cart").set("Authorization", customer.auth);
        expect(res.body.cart).toMatchObject({ items: [], branch: null, coupon: null, itemCount: 0 });
    });
});

describe("lines that went bad are kept and flagged, never a 500 (audit F-CQ1)", () => {
    it("flags removed, off-menu, sold-out and changed-option lines and leaves them out of the totals", async () => {
        const { customer, branch } = await makeStorefront();
        const keep = await makeProduct({ branchId: oid(branch._id), name: "Keep", price: 40 });
        const gone = await makeProduct({ branchId: oid(branch._id), name: "Gone" });
        const offMenu = await makeProduct({ branchId: oid(branch._id), name: "Off" });
        const soldOut = await makeProduct({ branchId: oid(branch._id), name: "Sold" });
        const burger = await makeBurger(oid(branch._id));
        for (const p of [keep, gone, offMenu, soldOut]) await add(customer.auth, { productId: String(p._id) });
        await add(customer.auth, { productId: String(burger._id), selections: pick(burger, { Size: ["Double"] }) });

        await Product.deleteOne({ _id: gone._id });
        await Product.updateOne({ _id: offMenu._id }, { $set: { available: false } });
        await Product.updateOne({ _id: soldOut._id }, { $set: { quantity: 0 } });
        const groups = burger.toObject().optionGroups;
        groups[0].options[1].available = false;
        await Product.updateOne({ _id: burger._id }, { $set: { optionGroups: groups } });

        const res = await view(customer.auth);

        expect(res.status).toBe(200);
        const issues = Object.fromEntries(res.body.cart.items.map((l: { name: string; issue?: { code: string } }) => [l.name, l.issue?.code ?? null]));
        expect(issues).toEqual({ Keep: null, Gone: "PRODUCT_REMOVED", Off: "UNAVAILABLE", Sold: "OUT_OF_STOCK", "Smash Burger": "OPTIONS_CHANGED" });
        expect(res.body.totals.totalBefore).toBe(40);
        expect(res.body.canCheckout).toBe(false);
        expect(res.body.blockers.map((b: { code: string }) => b.code)).toContain("CART_NEEDS_ATTENTION");
    });

    it("flags every line of a product when together they want more than is left", async () => {
        const { customer, branch } = await makeStorefront();
        const burger = await makeBurger(oid(branch._id), { quantity: 5 });
        await add(customer.auth, { productId: String(burger._id), quantity: 2, selections: pick(burger, { Size: ["Single"] }) });
        await add(customer.auth, { productId: String(burger._id), quantity: 2, selections: pick(burger, { Size: ["Double"] }) });
        await Product.updateOne({ _id: burger._id }, { $set: { quantity: 3 } });

        const res = await view(customer.auth);
        expect(res.body.cart.items.map((l: { issue: { code: string } }) => l.issue.code)).toEqual(["INSUFFICIENT_STOCK", "INSUFFICIENT_STOCK"]);
        expect(res.body.cart.items[0].issue.message).toBe("Only 3 left of Smash Burger");
    });
});

describe("the view prices delivery and lists what blocks a checkout", () => {
    it("adds the zone's fee for a saved address and reports the minimum", async () => {
        const { customer, branch, address } = await makeStorefront({ fee: 25, minimumOrder: 150, etaMinutes: 25, preparationMinutes: 15 });
        const product = await makeProduct({ branchId: oid(branch._id), price: 100 });
        await add(customer.auth, { productId: String(product._id) });

        const short = await view(customer.auth, `?addressId=${address._id}`);
        expect(short.body.delivery).toMatchObject({ served: true, fee: 25, minimumOrder: 150, meetsMinimum: false, etaMinutes: 40 });
        expect(short.body.totals).toMatchObject({ totalBefore: 100, deliveryFee: 25, totalPrice: 125 });
        expect(short.body.blockers).toEqual([{ code: "BELOW_MINIMUM_ORDER", message: expect.stringMatching(/Add 50 more/) }]);

        await add(customer.auth, { productId: String(product._id) });
        const enough = await view(customer.auth, `?addressId=${address._id}`);
        expect(enough.body.canCheckout).toBe(true);
    });

    it("reports a zone the branch does not serve, a closed branch and a paused platform", async () => {
        const { customer, branch } = await makeStorefront();
        const faraway = await makeZone({ name: "Faraway" });
        const product = await makeProduct({ branchId: oid(branch._id) });
        await add(customer.auth, { productId: String(product._id) });

        const zone = await view(customer.auth, `?zoneId=${faraway._id}`);
        expect(zone.body.delivery.served).toBe(false);
        expect(zone.body.totals.deliveryFee).toBe(0);
        expect(zone.body.blockers.map((b: { code: string }) => b.code)).toEqual(["ZONE_NOT_SERVED"]);

        await Branch.updateOne({ _id: branch._id }, { $set: { isAcceptingOrders: false } });
        await PlatformSettings.updateOne({ key: "platform" }, { $set: { isAcceptingOrders: false } }, { upsert: true });
        const closed = await view(customer.auth);
        expect(closed.body.cart.branch.canTakeOrders).toBe(false);
        expect(closed.body.blockers.map((b: { code: string }) => b.code)).toEqual(["ORDERING_PAUSED", "BRANCH_CLOSED"]);
    });

    it("an empty basket cannot check out", async () => {
        const { customer } = await makeStorefront();
        const res = await view(customer.auth);
        expect(res.body.canCheckout).toBe(false);
        expect(res.body.blockers[0].code).toBe("CART_EMPTY");
    });
});

describe("coupons on the basket", () => {
    const coupon = (overrides: object = {}) =>
        Coupon.create({ code: "SAVE10", discountType: "percentage", discountValue: 10, minAmount: 0, expiresAt: new Date(Date.now() + 86_400_000), ...overrides });

    it("discounts the items only, never the delivery fee, and can be removed", async () => {
        const { customer, branch, address } = await makeStorefront({ fee: 30 });
        const product = await makeProduct({ branchId: oid(branch._id), price: 200 });
        await add(customer.auth, { productId: String(product._id) });
        await coupon();

        const applied = await request(app).post("/cart/coupon").set("Authorization", customer.auth).send({ code: "save10" });
        expect(applied.status).toBe(200);
        expect(applied.body.message).toBe("Coupon applied - you save 20");

        const priced = await view(customer.auth, `?addressId=${address._id}`);
        expect(priced.body.totals).toMatchObject({ totalBefore: 200, discount: 20, deliveryFee: 30, totalPrice: 210 });

        const removed = await request(app).delete("/cart/coupon").set("Authorization", customer.auth);
        expect(removed.body.cart.coupon).toBeNull();
        expect(removed.body.totals.discount).toBe(0);
    });

    it("refuses another restaurant's coupon with COUPON_NOT_APPLICABLE", async () => {
        const { customer, branch } = await makeStorefront();
        const product = await makeProduct({ branchId: oid(branch._id) });
        await add(customer.auth, { productId: String(product._id) });
        const other = await Restaurant.create({ name: "Other", slug: `other-${Date.now()}`, cuisines: ["pizza"] });
        await coupon({ restaurantId: other._id });

        const res = await request(app).post("/cart/coupon").set("Authorization", customer.auth).send({ code: "SAVE10" });
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("COUPON_NOT_APPLICABLE");
    });

    it("stops counting a coupon the basket no longer qualifies for, and says why", async () => {
        const { customer, branch } = await makeStorefront();
        const product = await makeProduct({ branchId: oid(branch._id), price: 60 });
        const first = await add(customer.auth, { productId: String(product._id), quantity: 2 });
        await coupon({ minAmount: 100 });
        await request(app).post("/cart/coupon").set("Authorization", customer.auth).send({ code: "SAVE10" });

        await request(app).patch(`/cart/items/${first.body.cart.items[0].lineId}`).set("Authorization", customer.auth).send({ quantity: 1 });
        const res = await view(customer.auth);
        expect(res.body.totals.discount).toBe(0);
        expect(res.body.cart.coupon.code).toBe("SAVE10");
        expect(res.body.blockers).toEqual([{ code: "COUPON_NOT_USABLE", message: "Coupon requires a minimum order of 100" }]);
    });
});

describe("concurrent edits are never silently lost", () => {
    it("every add that answered 200 is in the basket", async () => {
        const { customer, branch } = await makeStorefront();
        const products = await Promise.all([1, 2, 3, 4, 5].map((i) => makeProduct({ branchId: oid(branch._id), name: `P${i}` })));
        await add(customer.auth, { productId: String(products[0]._id) });

        const results = await Promise.all(products.slice(1).map((p) => add(customer.auth, { productId: String(p._id) })));
        const ok = results.filter((r) => r.status === 200).length;
        const conflicts = results.filter((r) => r.status === 409);
        conflicts.forEach((r) => expect(r.body.error.code).toBe("CONCURRENT_MODIFICATION"));
        expect(ok + conflicts.length).toBe(4);

        const final = await view(customer.auth);
        expect(final.body.cart.items).toHaveLength(1 + ok);
    });
});
