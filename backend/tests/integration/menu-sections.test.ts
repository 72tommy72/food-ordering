import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Product } from "../../src/modules/Product/product.model";
import { AuditEvent } from "../../src/modules/Audit/audit.model";
import { makeAuthedUser, makeBurger, makeStorefront } from "../helpers/factories";

/**
 * A restaurant lays out its own menu: sections in its order, products placed
 * in them. Without sections the menu keeps its category layout.
 */

const oid = (v: unknown) => v as Types.ObjectId;

async function setup() {
    const store = await makeStorefront();
    const burger = await makeBurger(oid(store.branch._id), { name: "Smash Burger" });
    const fries = await makeBurger(oid(store.branch._id), { name: "Fries" });
    const cola = await makeBurger(oid(store.branch._id), { name: "Cola" });
    const add = (name: string, extra: Record<string, unknown> = {}) =>
        request(app).post(`/restaurants/${store.restaurant._id}/sections`).set("Authorization", store.vendor.auth).send({ name, ...extra });
    return { ...store, burger, fries, cola, add };
}
const place = (auth: string, productId: unknown, sectionId: string | null) => request(app).patch(`/products/${productId}`).set("Authorization", auth).send({ sectionId });
const menuOf = async (branchId: unknown) => (await request(app).get(`/restaurants/branches/${branchId}/menu`)).body;

describe("menu sections", () => {
    it("without sections the menu is laid out by category", async () => {
        const s = await setup();
        const menu = await menuOf(s.branch._id);
        expect(menu.layout).toBe("categories");
        expect(menu.sections.every((g: { section: unknown }) => g.section === null)).toBe(true);
    });

    it("the restaurant's sections lay out the menu in its order; unplaced items come last", async () => {
        const s = await setup();
        const mains = (await s.add("Mains", { nameAr: "الأطباق الرئيسية" })).body.section;
        const drinks = (await s.add("Drinks")).body.section;
        const offers = (await s.add("Offers", { isActive: false })).body.section;
        expect([mains.sortOrder, drinks.sortOrder, offers.sortOrder]).toEqual([0, 1, 2]);
        expect((await s.add("Mains")).body.error.code).toBe("SECTION_EXISTS");

        expect((await place(s.vendor.auth, s.burger._id, mains._id)).body.product.sectionId).toBe(mains._id);
        await place(s.vendor.auth, s.cola._id, drinks._id);
        await place(s.vendor.auth, s.fries._id, offers._id); // hidden section: shown with the unplaced items

        let menu = await menuOf(s.branch._id);
        expect(menu.layout).toBe("sections");
        expect(menu.sections.map((g: { section: { name: string } | null; products: Array<{ name: string }> }) => [g.section?.name ?? null, g.products.map((p) => p.name)])).toEqual([
            ["Mains", ["Smash Burger"]],
            ["Drinks", ["Cola"]],
            [null, ["Fries"]],
        ]);
        expect(menu.sections[0].section.nameAr).toBe("الأطباق الرئيسية");

        const reordered = await request(app).put(`/restaurants/${s.restaurant._id}/sections/order`).set("Authorization", s.vendor.auth).send({ sectionIds: [drinks._id, offers._id, mains._id] });
        expect(reordered.status).toBe(200);
        const incomplete = await request(app).put(`/restaurants/${s.restaurant._id}/sections/order`).set("Authorization", s.vendor.auth).send({ sectionIds: [drinks._id] });
        expect(incomplete.status).toBe(422);
        menu = await menuOf(s.branch._id);
        expect(menu.sections.map((g: { section: { name: string } | null }) => g.section?.name ?? null)).toEqual(["Drinks", "Mains", null]);

        const shown = await request(app).get(`/restaurants/${s.restaurant._id}/sections`);
        expect(shown.body.sections.map((x: { name: string }) => x.name)).toEqual(["Drinks", "Mains"]);
        const all = await request(app).get(`/restaurants/manage/${s.restaurant._id}/sections`).set("Authorization", s.vendor.auth);
        expect(all.body.sections).toHaveLength(3);
    });

    it("deleting a section keeps its products on the menu; another restaurant's section cannot be used", async () => {
        const s = await setup();
        const mains = (await s.add("Mains")).body.section;
        await place(s.vendor.auth, s.burger._id, mains._id);

        const other = await setup();
        const foreign = (await other.add("Foreign")).body.section;
        const refused = await place(s.vendor.auth, s.burger._id, foreign._id);
        expect(refused.status).toBe(404);
        expect(refused.body.error.code).toBe("SECTION_NOT_FOUND");

        // Another vendor cannot touch it.
        expect((await request(app).patch(`/restaurants/sections/${mains._id}`).set("Authorization", other.vendor.auth).send({ name: "Mine" })).status).toBe(404);
        expect((await request(app).post(`/restaurants/${s.restaurant._id}/sections`).set("Authorization", other.vendor.auth).send({ name: "X" })).status).toBe(404);

        const renamed = await request(app).patch(`/restaurants/sections/${mains._id}`).set("Authorization", s.vendor.auth).send({ name: "Burgers", nameAr: "برجر" });
        expect(renamed.body.section).toMatchObject({ name: "Burgers", nameAr: "برجر" });

        const deleted = await request(app).delete(`/restaurants/sections/${mains._id}`).set("Authorization", s.vendor.auth);
        expect(deleted.body).toMatchObject({ productsMoved: 1 });
        expect((await Product.findById(s.burger._id).lean())!.sectionId ?? null).toBeNull();
        expect((await menuOf(s.branch._id)).layout).toBe("categories");
        expect(await AuditEvent.countDocuments({ entity: "section", entityId: String(mains._id) })).toBe(3);

        // Taking a product out of its section.
        const drinks = (await s.add("Drinks")).body.section;
        await place(s.vendor.auth, s.cola._id, drinks._id);
        expect((await place(s.vendor.auth, s.cola._id, null)).body.product.sectionId).toBeNull();
        const admin = await makeAuthedUser({ role: "admin" });
        expect((await request(app).get(`/restaurants/manage/${s.restaurant._id}/sections`).set("Authorization", admin.auth)).status).toBe(200);
    });
});
