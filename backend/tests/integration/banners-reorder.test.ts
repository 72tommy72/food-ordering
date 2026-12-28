import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Banner } from "../../src/modules/Banner/banner.model";
import { Product } from "../../src/modules/Product/product.model";
import { Restaurant } from "../../src/modules/Restaurant/restaurant.model";
import { Coupon } from "../../src/modules/Coupon/coupon.model";
import { AuditEvent } from "../../src/modules/Audit/audit.model";
import { makeAuthedUser, makeBurger, makeProduct, makeStorefront, makeZone, pick } from "../helpers/factories";
import { uploadImage, destroyImage } from "../../src/utils/cloud";

/** Home-screen banners, and ordering a past order again. */

jest.mock("../../src/utils/cloud", () => ({ uploadImage: jest.fn(), destroyImage: jest.fn() }));
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489", "hex");
let uploads = 0;
beforeEach(() => {
    (uploadImage as jest.Mock).mockImplementation(async () => ({ url: `https://cdn.test/b${++uploads}.png`, id: `b${uploads}` }));
    (destroyImage as jest.Mock).mockReset().mockResolvedValue(undefined);
});

const oid = (v: unknown) => v as Types.ObjectId;
const DAY = 86_400_000;

function create(auth: string, fields: Record<string, string>, withImage = true) {
    let req = request(app).post("/banners").set("Authorization", auth);
    for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
    return withImage ? req.attach("bannerImage", PNG, { filename: "b.png", contentType: "image/png" }) : req;
}

describe("banners", () => {
    it("an administrator creates one with an image, a link, zones and a run; it is audited by field name", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const store = await makeStorefront();
        const res = await create(admin.auth, {
            title: "Burger week",
            titleAr: "أسبوع البرجر",
            linkType: "restaurant",
            linkTarget: String(store.restaurant._id),
            zoneIds: String(store.zone._id),
            endsAt: new Date(Date.now() + 7 * DAY).toISOString(),
            sortOrder: "2",
        });
        expect(res.status).toBe(201);
        expect(res.body.banner).toMatchObject({
            title: "Burger week",
            titleAr: "أسبوع البرجر",
            link: { type: "restaurant", id: String(store.restaurant._id) },
            zoneIds: [String(store.zone._id)],
            status: "live",
            sortOrder: 2,
            image: { url: expect.stringMatching(/^https:\/\/cdn\.test\//) },
        });
        const audit = await AuditEvent.findOne({ action: "banner.create" }).lean();
        expect(audit!.fields).toEqual(expect.arrayContaining(["image", "title", "linkTarget"]));
        expect(JSON.stringify(audit)).not.toContain("Burger week");
    });

    it("refuses a missing image, a missing link target, a non-https url, an unknown target and a run that ends first", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        expect((await create(admin.auth, { title: "No image" }, false)).body.error.code).toBe("IMAGE_REQUIRED");
        expect((await create(admin.auth, { title: "Link", linkType: "product" })).status).toBe(422);
        expect((await create(admin.auth, { title: "Link", linkType: "url", linkTarget: "http://example.com" })).status).toBe(422);
        expect((await create(admin.auth, { title: "Link", linkType: "cuisine", linkTarget: "martian" })).status).toBe(422);
        const ghost = await create(admin.auth, { title: "Link", linkType: "restaurant", linkTarget: String(new Types.ObjectId()) });
        expect(ghost.status).toBe(404);
        expect(ghost.body.error.code).toBe("LINK_TARGET_NOT_FOUND");
        const backwards = await create(admin.auth, { title: "Run", startsAt: new Date(Date.now() + 2 * DAY).toISOString(), endsAt: new Date(Date.now() + DAY).toISOString() });
        expect(backwards.status).toBe(422);
        expect(await Banner.countDocuments()).toBe(0);
        // Every refused create uploaded nothing, or took the upload back down.
        expect((uploadImage as jest.Mock).mock.calls.length).toBe((destroyImage as jest.Mock).mock.calls.length);
    });

    it("the app sees live banners for its zone plus the everywhere ones, in order - never scheduled, ended, inactive or dead-linked", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const store = await makeStorefront();
        const elsewhere = await makeZone();
        const hidden = await makeStorefront();
        await Restaurant.updateOne({ _id: hidden.restaurant._id }, { $set: { isActive: false } });

        await create(admin.auth, { title: "Everywhere B", sortOrder: "5" });
        await create(admin.auth, { title: "Everywhere A", sortOrder: "1", linkType: "cuisine", linkTarget: "Pizza" });
        await create(admin.auth, { title: "My zone", zoneIds: String(store.zone._id), linkType: "url", linkTarget: "https://example.com/promo" });
        await create(admin.auth, { title: "Other zone", zoneIds: String(elsewhere._id) });
        await create(admin.auth, { title: "Later", startsAt: new Date(Date.now() + DAY).toISOString() });
        await create(admin.auth, { title: "Off", isActive: "false" });
        await create(admin.auth, { title: "Unlisted", linkType: "restaurant", linkTarget: String(hidden.restaurant._id) });
        await Banner.create({ title: "Ended", image: { url: "u", id: "i" }, startsAt: new Date(Date.now() - 3 * DAY), endsAt: new Date(Date.now() - DAY) });

        const mine = await request(app).get(`/banners?zoneId=${store.zone._id}`);
        expect(mine.body.banners.map((b: { title: string }) => b.title)).toEqual(["My zone", "Everywhere A", "Everywhere B"]);
        expect(mine.body.banners[1].link).toEqual({ type: "cuisine", cuisine: "pizza" });
        expect(mine.body.banners[0].link).toEqual({ type: "url", url: "https://example.com/promo" });
        expect(mine.body.banners[0]).not.toHaveProperty("zoneIds");

        const anywhere = await request(app).get("/banners");
        expect(anywhere.body.banners.map((b: { title: string }) => b.title)).toEqual(["Everywhere A", "Everywhere B"]);

        const managed = await request(app).get("/banners/manage?status=scheduled").set("Authorization", admin.auth);
        expect(managed.body.banners.map((b: { title: string; status: string }) => `${b.title}:${b.status}`)).toEqual(["Later:scheduled"]);
        expect((await request(app).get("/banners/manage?status=ended").set("Authorization", admin.auth)).body.banners).toHaveLength(1);
        expect((await request(app).get("/banners/manage").set("Authorization", store.customer.auth)).status).toBe(403);
    });

    it("editing swaps the image (removing the old one), clears an end date, and deleting removes the image", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const created = await create(admin.auth, { title: "Promo", endsAt: new Date(Date.now() + DAY).toISOString() });
        const id = created.body.banner._id;
        const oldImage = created.body.banner.image.id;

        const edited = await request(app)
            .patch(`/banners/${id}`)
            .set("Authorization", admin.auth)
            .field("endsAt", "")
            .field("titleAr", "عرض")
            .attach("bannerImage", PNG, { filename: "n.png", contentType: "image/png" });
        expect(edited.body.banner).toMatchObject({ endsAt: null, titleAr: "عرض" });
        expect(edited.body.banner.image.id).not.toBe(oldImage);
        expect(destroyImage).toHaveBeenCalledWith(oldImage);

        expect((await request(app).patch(`/banners/${id}`).set("Authorization", admin.auth).send({})).status).toBe(422);

        const gone = await request(app).delete(`/banners/${id}`).set("Authorization", admin.auth);
        expect(gone.body.message).toBe("Banner deleted");
        expect(destroyImage).toHaveBeenCalledWith(edited.body.banner.image.id);
        expect((await request(app).delete(`/banners/${id}`).set("Authorization", admin.auth)).status).toBe(404);
    });
});

describe("reorder", () => {
    async function pastOrder() {
        const store = await makeStorefront();
        const burger = await makeBurger(oid(store.branch._id), { price: 100, quantity: 10 });
        const fries = await makeProduct({ branchId: oid(store.branch._id), name: "Fries", price: 30, quantity: 10 });
        await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), quantity: 2, selections: pick(burger, { Size: ["Double"], Extras: ["Bacon"] }), note: "No onions" });
        await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(fries._id), quantity: 1 });
        const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
        return { ...store, burger, fries, orderId: placed.body.order._id as string };
    }
    const again = (auth: string, id: string, body: object = {}) => request(app).post(`/order/${id}/reorder`).set("Authorization", auth).send(body);

    it("puts the same dishes, picks and notes back in the basket at today's prices", async () => {
        const { customer, burger, orderId } = await pastOrder();
        await Product.updateOne({ _id: burger._id }, { $set: { price: 110 } });

        const res = await again(customer.auth, orderId);
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ added: 3, skipped: [], message: "Added 3 items to your basket" });
        const [line, fries] = res.body.cart.items;
        expect(line).toMatchObject({ productId: String(burger._id), quantity: 2, note: "No onions", unitPrice: 110 + 50 + 20 });
        expect(line.selections.map((s: { groupName: string }) => s.groupName)).toEqual(["Size", "Extras"]);
        expect(fries).toMatchObject({ name: "Fries", quantity: 1 });
    });

    it("leaves out what cannot be ordered and trims to the stock left, saying why", async () => {
        const { customer, burger, fries, orderId } = await pastOrder();
        await Product.updateOne({ _id: fries._id }, { $set: { available: false } });
        await Product.updateOne({ _id: burger._id }, { $set: { quantity: 1 } });

        const res = await again(customer.auth, orderId);
        expect(res.body.added).toBe(1);
        expect(res.body.skipped.map((s: { reason: string }) => s.reason).sort()).toEqual(["QUANTITY_REDUCED", "UNAVAILABLE"]);

        await Product.updateOne({ _id: burger._id }, { $set: { quantity: 0 } });
        await request(app).delete("/cart").set("Authorization", customer.auth);
        const nothing = await again(customer.auth, orderId);
        expect(nothing.status).toBe(409);
        expect(nothing.body.error.code).toBe("NOTHING_TO_REORDER");
    });

    it("a changed menu option drops that line; the other dishes still come back", async () => {
        const { customer, burger, orderId } = await pastOrder();
        const plain = (await Product.findById(burger._id).lean())!;
        await Product.updateOne({ _id: burger._id }, { $set: { optionGroups: plain.optionGroups.map((g) => ({ ...g, options: g.options.map((o) => ({ ...o, available: o.name !== "Bacon" })) })) } });
        const res = await again(customer.auth, orderId);
        expect(res.body.skipped).toEqual([expect.objectContaining({ reason: "OPTIONS_CHANGED", name: "Smash Burger" })]);
        expect(res.body.cart.items.map((l: { name: string }) => l.name)).toEqual(["Fries"]);
    });

    it("asks before replacing a basket that has items; a replaced basket drops its coupon", async () => {
        const { customer, orderId, burger } = await pastOrder();
        await request(app).post("/cart/items").set("Authorization", customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
        await Coupon.create({ code: "TEN", discountType: "fixed", discountValue: 10, minAmount: 0, expiresAt: new Date(Date.now() + DAY) });
        await request(app).post("/cart/coupon").set("Authorization", customer.auth).send({ code: "TEN" });

        const asked = await again(customer.auth, orderId);
        expect(asked.status).toBe(409);
        expect(asked.body.error.code).toBe("CART_NOT_EMPTY");

        const replaced = await again(customer.auth, orderId, { replaceCart: true });
        expect(replaced.status).toBe(200);
        expect(replaced.body.cart.coupon).toBeNull();
        expect(replaced.body.cart.itemCount).toBe(3);
    });

    it("only the customer's own orders, and not from a restaurant that left the app", async () => {
        const { customer, restaurant, orderId } = await pastOrder();
        expect((await again((await makeAuthedUser()).auth, orderId)).status).toBe(404);
        await Restaurant.updateOne({ _id: restaurant._id }, { $set: { isActive: false } });
        const res = await again(customer.auth, orderId);
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe("RESTAURANT_UNAVAILABLE");
    });
});
