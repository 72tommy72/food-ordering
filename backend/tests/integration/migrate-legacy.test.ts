import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { User } from "../../src/modules/Auth/auth.model";
import { Product } from "../../src/modules/Product/product.model";
import { Order } from "../../src/modules/Order/order.model";
import { Cart } from "../../src/modules/Cart/cart.model";
import { Review } from "../../src/modules/Reviews/reviews.model";
import { Branch, Restaurant } from "../../src/modules/Restaurant/restaurant.model";
import { migrateLegacyData } from "../../src/scripts/migrate-legacy";
import { makeAuthedUser, makeSession } from "../helpers/factories";

/**
 * A database written by the single-restaurant version, migrated in place:
 * afterwards every endpoint reads it without error, and a second run changes
 * nothing.
 */

async function seedLegacy() {
    const legacyUser = new Types.ObjectId();
    await User.collection.insertOne({
        _id: legacyUser,
        userName: "oldtimer",
        email: "old@example.com",
        password: "x",
        isConfirmed: true,
        role: "user",
        phone: "+20 122 000 0000",
        createdAt: new Date(),
        updatedAt: new Date(),
    });
    const productId = new Types.ObjectId();
    await Product.collection.insertOne({
        _id: productId,
        name: "Margherita",
        description: "Classic",
        price: 80,
        quantity: 5,
        available: true,
        image: { url: "u", id: "i" },
        createdAt: new Date(),
        updatedAt: new Date(),
    });
    const orderId = new Types.ObjectId();
    await Order.collection.insertOne({
        _id: orderId,
        userId: legacyUser,
        items: [{ product: productId, name: "Margherita", price: 80, quantity: 2 }],
        totalBefore: 160,
        discount: 0,
        totalPrice: 160,
        shippingAddress: "9 Old Street, Cairo",
        paymentMethod: "stripe",
        paymentStatus: "paid",
        orderStatus: "delivered",
        paymentRef: "cs_legacy_1",
        createdAt: new Date("2025-06-01T10:00:00Z"),
        updatedAt: new Date("2025-06-01T11:00:00Z"),
    });
    await Cart.collection.insertOne({ userId: legacyUser, items: [{ product: productId, quantity: 1 }], createdAt: new Date(), updatedAt: new Date() });
    await Review.collection.insertOne({ productId, userId: legacyUser, rating: 4, createdAt: new Date(), updatedAt: new Date() });
    return { legacyUser, productId, orderId };
}

describe("migrating single-restaurant data", () => {
    it("a dry run reports and changes nothing", async () => {
        await seedLegacy();
        const report = await migrateLegacyData({ dryRun: true });
        expect(report).toMatchObject({ dryRun: true, usersRenamed: 1, storefrontCreated: true, productsAssigned: 1, ordersRewritten: 1, cartsEmptied: 1 });
        expect(await Restaurant.countDocuments({})).toBe(0);
        expect(await User.collection.countDocuments({ role: "user" })).toBe(1);
    });

    it("rewrites everything into the new shape, and every endpoint can read it", async () => {
        const { legacyUser, productId, orderId } = await seedLegacy();

        const report = await migrateLegacyData();
        expect(report).toMatchObject({ usersRenamed: 1, storefrontCreated: true, productsAssigned: 1, ordersRewritten: 1, cartsEmptied: 1, ratingsRefreshed: 1 });

        const user = await User.findById(legacyUser);
        expect(user!.role).toBe("customer");
        const branch = await Branch.findOne({});
        expect((await Product.findById(productId))!.branchId).toEqual(branch!._id);

        const token = await makeSession(user!);
        const auth = `Bearer ${token}`;
        const mine = await request(app).get("/order").set("Authorization", auth);
        expect(mine.status).toBe(200);
        expect(mine.body.orders[0]).toMatchObject({
            _id: String(orderId),
            paymentMethod: "card",
            paymentStatus: "paid",
            orderStatus: "delivered",
            totalPrice: 160,
            deliveryFee: 0,
            items: [expect.objectContaining({ productId: String(productId), unitPrice: 80, lineTotal: 160, selections: [] })],
            deliveryAddress: expect.objectContaining({ line1: "9 Old Street, Cairo", phone: "+20 122 000 0000" }),
            timeline: [expect.objectContaining({ status: "delivered", byRole: "system" })],
        });

        const cart = await request(app).get("/cart").set("Authorization", auth);
        expect(cart.status).toBe(200);
        expect(cart.body.cart.items).toEqual([]);

        const product = await request(app).get(`/products/${productId}`);
        expect(product.body.product.rating).toEqual({ average: 4, count: 1 });

        const admin = await makeAuthedUser({ role: "admin" });
        const queue = await request(app).get("/order/manage").set("Authorization", admin.auth);
        expect(queue.body.orders).toHaveLength(1);
        expect((await request(app).get("/reports/dashboard?from=2025-05-01T00:00:00Z&to=2025-07-01T00:00:00Z").set("Authorization", admin.auth)).body.summary.revenue).toBe(160);
    });

    it("is idempotent", async () => {
        await seedLegacy();
        await migrateLegacyData();
        const again = await migrateLegacyData();
        expect(again).toMatchObject({ usersRenamed: 0, storefrontCreated: false, productsAssigned: 0, ordersRewritten: 0, cartsEmptied: 0 });
        expect(await Restaurant.countDocuments({})).toBe(1);
        expect(await Branch.countDocuments({})).toBe(1);
    });
});
