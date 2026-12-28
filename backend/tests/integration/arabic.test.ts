import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Product } from "../../src/modules/Product/product.model";
import { Restaurant, Branch } from "../../src/modules/Restaurant/restaurant.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { makeAuthedUser, makeBurger, makeCategory, makeStorefront, makeZone, pick } from "../helpers/factories";
import { uploadImage, destroyImage } from "../../src/utils/cloud";

/**
 * Arabic alongside English: content carries Arabic names that every response
 * includes, search finds Arabic however it is spelled, orders freeze the Arabic
 * names too, and people who chose Arabic get their notifications in Arabic.
 */

jest.mock("../../src/utils/cloud", () => ({ uploadImage: jest.fn(), destroyImage: jest.fn() }));
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489", "hex");
beforeEach(() => {
    (uploadImage as jest.Mock).mockResolvedValue({ url: "https://cdn.test/x.png", id: "x" });
    (destroyImage as jest.Mock).mockResolvedValue(undefined);
});

const oid = (v: unknown) => v as Types.ObjectId;

/** A storefront whose restaurant, branch and burger all have Arabic names. */
async function arabicStore() {
    const store = await makeStorefront();
    await Restaurant.updateOne({ _id: store.restaurant._id }, { $set: { nameAr: "بيت البرجر", descriptionAr: "برجر مشوي على الفحم" } });
    await Branch.updateOne({ _id: store.branch._id }, { $set: { nameAr: "الزمالك" } });
    const burger = await makeBurger(oid(store.branch._id), { price: 100, name: "Smash Burger" });
    const plain = (await Product.findById(burger._id).lean())!;
    const groups = plain.optionGroups.map((g) => ({
        ...g,
        nameAr: g.name === "Size" ? "الحجم" : "إضافات",
        options: g.options.map((o) => ({ ...o, nameAr: o.name === "Single" ? "سينجل" : o.name === "Double" ? "دبل" : null })),
    }));
    await Product.updateOne({ _id: burger._id }, { $set: { nameAr: "برجر سماش", descriptionAr: "لحم بقري طازج", optionGroups: groups } });
    return { ...store, burger: (await Product.findById(burger._id))! };
}

describe("Arabic content", () => {
    it("is written by operators, returned everywhere, and cleared with an empty string", async () => {
        const admin = await makeAuthedUser({ role: "admin" });

        const zone = await request(app).post("/delivery/zones").set("Authorization", admin.auth).send({ name: "Dokki", nameAr: "الدقي", city: "Giza", fee: 20 });
        expect(zone.body.zone).toMatchObject({ name: "Dokki", nameAr: "الدقي" });

        const category = await request(app)
            .post("/categoryies")
            .set("Authorization", admin.auth)
            .field("name", "Burgers")
            .field("nameAr", "برجر")
            .attach("categoryImage", PNG, { filename: "c.png", contentType: "image/png" });
        expect(category.body.category ?? category.body).toMatchObject({ nameAr: "برجر" });

        const restaurant = await request(app).post("/restaurants").set("Authorization", admin.auth).send({ name: "Koshary Corner", nameAr: "ركن الكشري", descriptionAr: "كشري مصري", cuisines: ["egyptian"] });
        expect(restaurant.body.restaurant).toMatchObject({ nameAr: "ركن الكشري", descriptionAr: "كشري مصري" });
        const id = restaurant.body.restaurant._id;

        const cleared = await request(app).patch(`/restaurants/${id}`).set("Authorization", admin.auth).send({ descriptionAr: "" });
        expect(cleared.body.restaurant).toMatchObject({ nameAr: "ركن الكشري", descriptionAr: null });

        const branch = await request(app)
            .post(`/restaurants/${id}/branches`)
            .set("Authorization", admin.auth)
            .send({ name: "Downtown", nameAr: "وسط البلد", address: { line1: "1 Talaat Harb", city: "Cairo" }, phone: "0100" });
        expect(branch.body.branch).toMatchObject({ name: "Downtown", nameAr: "وسط البلد" });

        const tooLong = await request(app).patch(`/restaurants/${id}`).set("Authorization", admin.auth).send({ nameAr: "ك".repeat(81) });
        expect(tooLong.status).toBe(422);
    });

    it("products and their options carry Arabic names from the API", async () => {
        const store = await makeStorefront();
        const category = await makeCategory("Mains");
        const created = await request(app)
            .post("/products/addProduct")
            .set("Authorization", store.vendor.auth)
            .field("branchId", String(store.branch._id))
            .field("name", "Grilled Chicken")
            .field("nameAr", "فراخ مشوية")
            .field("description", "Half a chicken")
            .field("descriptionAr", "نص فرخة")
            .field("price", "150")
            .field("quantity", "10")
            .field("category", String(category._id))
            .field("optionGroups", JSON.stringify([{ name: "Side", nameAr: "طبق جانبي", minSelect: 1, maxSelect: 1, options: [{ name: "Rice", nameAr: "رز" }, { name: "Fries" }] }]))
            .attach("productImage", PNG, { filename: "p.png", contentType: "image/png" });
        expect(created.status).toBe(201);
        expect(created.body.product).toMatchObject({
            nameAr: "فراخ مشوية",
            descriptionAr: "نص فرخة",
            category: { name: "Mains", nameAr: null },
            optionGroups: [{ name: "Side", nameAr: "طبق جانبي", options: [{ name: "Rice", nameAr: "رز" }, { name: "Fries", nameAr: null }] }],
        });

        const menu = await request(app).get(`/restaurants/branches/${store.branch._id}/menu`);
        expect(JSON.stringify(menu.body)).toContain("فراخ مشوية");
    });
});

describe("searching in Arabic", () => {
    it("finds dishes and restaurants by their Arabic names, whatever the spelling", async () => {
        const store = await arabicStore();

        const dishes = await request(app).get(`/search/products?q=${encodeURIComponent("برجر")}`);
        expect(dishes.body.products.map((p: { _id: string }) => p._id)).toEqual([String(store.burger._id)]);

        // Harakat typed in the query ("بَيت") do not stop it finding "بيت البرجر".
        const places = await request(app).get(`/search/restaurants?q=${encodeURIComponent("بَيت")}`);
        expect(places.body.restaurants.map((r: { _id: string }) => r._id)).toEqual([String(store.restaurant._id)]);
        expect(places.body.restaurants[0]).toMatchObject({ nameAr: "بيت البرجر" });

        const described = await request(app).get(`/search/products?q=${encodeURIComponent("لحم بقرى")}`);
        expect(described.body.products).toHaveLength(1);

        // The operators' list filters by name in either language, too.
        const admin = await makeAuthedUser({ role: "admin" });
        const listed = await request(app).get(`/restaurants/manage?q=${encodeURIComponent("البرجر")}`).set("Authorization", admin.auth);
        expect(listed.body.restaurants.map((r: { _id: string }) => r._id)).toEqual([String(store.restaurant._id)]);
    });

    it("an Arabic cuisine word finds restaurants of that cuisine; suggestions work in Arabic", async () => {
        const store = await arabicStore();
        await Restaurant.updateOne({ _id: store.restaurant._id }, { $set: { cuisines: ["pizza"] } });

        const byCuisine = await request(app).get(`/search?q=${encodeURIComponent("عايز بيتزا")}`);
        expect(byCuisine.body.cuisines).toEqual(["pizza"]);
        expect(byCuisine.body.restaurants.map((r: { _id: string }) => r._id)).toEqual([String(store.restaurant._id)]);

        const suggest = await request(app).get(`/search/suggest?q=${encodeURIComponent("برج")}`);
        expect(suggest.body.suggestions).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ type: "product", nameAr: "برجر سماش" }),
                expect.objectContaining({ type: "cuisine", name: "burgers", nameAr: "برجر" }),
            ])
        );

        const cuisines = await request(app).get("/restaurants/cuisines");
        expect(cuisines.body.labels).toContainEqual({ value: "desserts", en: "Desserts", ar: "حلويات" });
    });
});

describe("orders keep the Arabic names", () => {
    it("the basket shows them, and the order freezes them - a later rename changes nothing", async () => {
        const store = await arabicStore();
        await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(store.burger._id), selections: pick(store.burger, { Size: ["Double"] }) });

        const cart = await request(app).get("/cart").set("Authorization", store.customer.auth);
        expect(cart.body.cart.branch).toMatchObject({ nameAr: "الزمالك", restaurantNameAr: "بيت البرجر" });
        expect(cart.body.cart.items[0]).toMatchObject({ nameAr: "برجر سماش", selections: [{ groupNameAr: "الحجم", options: [{ name: "Double", nameAr: "دبل" }] }] });

        const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
        await Product.updateOne({ _id: store.burger._id }, { $set: { nameAr: "اسم جديد" } });

        const order = await request(app).get(`/order/${placed.body.order._id}`).set("Authorization", store.customer.auth);
        expect(order.body.order).toMatchObject({
            restaurant: { nameAr: "بيت البرجر" },
            branch: { nameAr: "الزمالك" },
            items: [{ nameAr: "برجر سماش", selections: [{ groupNameAr: "الحجم", options: [{ nameAr: "دبل" }] }] }],
        });
    });
});

describe("notifications in the reader's language", () => {
    it("someone who chose Arabic hears in Arabic, with the restaurant's Arabic name; the others in English", async () => {
        const store = await arabicStore();
        const chose = await request(app).patch("/auth/me").set("Authorization", store.customer.auth).send({ language: "ar" });
        expect(chose.body.user.language).toBe("ar");
        expect((await request(app).patch("/auth/me").set("Authorization", store.customer.auth).send({ language: "fr" })).status).toBe(422);

        await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(store.burger._id), selections: pick(store.burger, { Size: ["Single"] }) });
        const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
        await request(app).patch(`/order/manage/${placed.body.order._id}/status`).set("Authorization", store.vendor.auth).send({ status: "processing" });

        const mine = await Notification.find({ userId: store.customer.user._id }).sort({ createdAt: 1 }).lean();
        expect(mine.map((n) => n.title)).toEqual([expect.stringContaining("تم استلام طلبك"), expect.stringContaining("تم تأكيد طلبك")]);
        expect(mine[1].body).toContain("بيت البرجر");

        const restaurant = await Notification.findOne({ userId: store.vendor.user._id, type: "order.new" }).lean();
        expect(restaurant!.title).toMatch(/^New order #/);
    });

    it("zones and branches without Arabic fall back to English in Arabic messages", async () => {
        const store = await makeStorefront();
        await makeZone();
        await request(app).patch("/auth/me").set("Authorization", store.customer.auth).send({ language: "ar" });
        const burger = await makeBurger(oid(store.branch._id));
        await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
        await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
        const note = await Notification.findOne({ userId: store.customer.user._id }).lean();
        expect(note!.body).toContain(store.restaurant.name);
    });
});
