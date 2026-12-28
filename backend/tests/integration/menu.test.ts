import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Product } from "../../src/modules/Product/product.model";
import { AuditEvent } from "../../src/modules/Audit/audit.model";
import { uploadImage, destroyImage } from "../../src/utils/cloud";
import { makeAuthedUser, makeBranch, makeCategory, makeProduct, makeRestaurant, makeVendorBranch } from "../helpers/factories";

jest.mock("../../src/utils/cloud", () => ({
    uploadImage: jest.fn(),
    destroyImage: jest.fn(),
}));

const mockedUpload = uploadImage as jest.MockedFunction<typeof uploadImage>;
const mockedDestroy = destroyImage as jest.MockedFunction<typeof destroyImage>;
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489", "hex");

beforeEach(() => {
    let n = 0;
    mockedUpload.mockImplementation(async () => {
        n += 1;
        return { url: `https://cdn.test/img${n}.png`, id: `img${n}` };
    });
    mockedDestroy.mockResolvedValue(undefined);
});

const oid = (v: unknown) => v as Types.ObjectId;

const SIZE_GROUPS = JSON.stringify([
    {
        name: "Size",
        minSelect: 1,
        maxSelect: 1,
        options: [
            { name: "Single", priceDelta: 0 },
            { name: "Double", priceDelta: 60 },
        ],
    },
]);

const addProduct = async (auth: string, branchId: unknown, extra: Record<string, string> = {}) => {
    const category = await makeCategory();
    let req = request(app)
        .post("/products/addProduct")
        .set("Authorization", auth)
        .field("branchId", String(branchId))
        .field("name", extra.name ?? "Smash Burger")
        .field("description", "Two patties")
        .field("price", "185")
        .field("quantity", "10")
        .field("category", String(category._id));
    for (const [k, v] of Object.entries(extra)) if (k !== "name") req = req.field(k, v);
    return req.attach("productImage", PNG, "p.png");
};

describe("vendors manage their own branch menus", () => {
    it("a vendor adds a product with option groups to their own branch", async () => {
        const { vendor, branch } = await makeVendorBranch();
        const res = await addProduct(vendor.auth, branch._id, { optionGroups: SIZE_GROUPS });

        expect(res.status).toBe(201);
        expect(res.body.product).toMatchObject({
            branchId: String(branch._id),
            isOrderable: true,
            rating: { average: 0, count: 0 },
            optionGroups: [{ name: "Size", required: true, minSelect: 1, maxSelect: 1, options: [{ name: "Single" }, { name: "Double", priceDelta: 60 }] }],
        });
        const event = await AuditEvent.findOne({ entity: "product" }).lean();
        expect(event).toMatchObject({ action: "product.create", actorRole: "vendor" });
        expect(event?.fields).toContain("optionGroups");
    });

    it("a vendor cannot add to another vendor's branch - 404, and nothing is uploaded", async () => {
        const mine = await makeVendorBranch();
        const theirs = await makeVendorBranch();
        const res = await addProduct(mine.vendor.auth, theirs.branch._id);
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe("BRANCH_NOT_FOUND");
        expect(mockedUpload).not.toHaveBeenCalled();
        expect(await Product.countDocuments({})).toBe(0);
    });

    it("a vendor cannot edit or delete another vendor's product - 404", async () => {
        const mine = await makeVendorBranch();
        const theirs = await makeVendorBranch();
        const product = await makeProduct({ branchId: oid(theirs.branch._id) });

        const edit = await request(app).patch(`/products/${product._id}`).set("Authorization", mine.vendor.auth).send({ price: 1 });
        expect(edit.status).toBe(404);
        expect(edit.body.error.code).toBe("PRODUCT_NOT_FOUND");

        const del = await request(app).delete(`/products/${product._id}`).set("Authorization", mine.vendor.auth);
        expect(del.status).toBe(404);
        expect((await Product.findById(product._id))?.price).toBe(10);

        const own = await request(app).patch(`/products/${product._id}`).set("Authorization", theirs.vendor.auth).send({ price: 12 });
        expect(own.status).toBe(200);
    });

    it("refuses inconsistent option groups and malformed JSON with 422", async () => {
        const { vendor, branch } = await makeVendorBranch();
        const bad = JSON.stringify([{ name: "Size", minSelect: 2, maxSelect: 1, options: [{ name: "S" }, { name: "L" }] }]);
        const inconsistent = await addProduct(vendor.auth, branch._id, { optionGroups: bad });
        expect(inconsistent.status).toBe(422);
        expect(inconsistent.body.error.code).toBe("INVALID_SELECTION");

        const garbled = await addProduct(vendor.auth, branch._id, { optionGroups: "[{not json" });
        expect(garbled.status).toBe(422);
        expect(mockedUpload).not.toHaveBeenCalled();
    });

    it("keeps option ids that are sent back, so existing carts stay valid", async () => {
        const { vendor, branch } = await makeVendorBranch();
        const created = await addProduct(vendor.auth, branch._id, { optionGroups: SIZE_GROUPS });
        const group = created.body.product.optionGroups[0];

        const res = await request(app)
            .patch(`/products/${created.body.product._id}`)
            .set("Authorization", vendor.auth)
            .send({
                optionGroups: [
                    {
                        _id: group._id,
                        name: "Size",
                        minSelect: 1,
                        maxSelect: 1,
                        options: [
                            { _id: group.options[0]._id, name: "Single", priceDelta: 0 },
                            { _id: group.options[1]._id, name: "Double", priceDelta: 70 },
                            { name: "Triple", priceDelta: 120 },
                        ],
                    },
                ],
            });

        expect(res.status).toBe(200);
        const updated = res.body.product.optionGroups[0];
        expect(updated._id).toBe(group._id);
        expect(updated.options.map((o: { _id: string }) => o._id).slice(0, 2)).toEqual([group.options[0]._id, group.options[1]._id]);
        expect(updated.options[1].priceDelta).toBe(70);
        expect(updated.options).toHaveLength(3);
    });

    it("GET /products/manage lists only the vendor's branches, including items off the menu", async () => {
        const mine = await makeVendorBranch();
        const theirs = await makeVendorBranch();
        await makeProduct({ branchId: oid(mine.branch._id), name: "Mine On" });
        await makeProduct({ branchId: oid(mine.branch._id), name: "Mine Off", available: false });
        await makeProduct({ branchId: oid(theirs.branch._id), name: "Theirs" });

        const res = await request(app).get("/products/manage?sort=name").set("Authorization", mine.vendor.auth);
        expect(res.status).toBe(200);
        expect(res.body.products.map((p: { name: string }) => p.name)).toEqual(["Mine Off", "Mine On"]);

        const sneaky = await request(app).get(`/products/manage?branchId=${theirs.branch._id}`).set("Authorization", mine.vendor.auth);
        expect(sneaky.body.products).toEqual([]);

        const admin = await makeAuthedUser({ role: "admin" });
        const all = await request(app).get("/products/manage").set("Authorization", admin.auth);
        expect(all.body.pagination.total).toBe(3);

        const customer = await makeAuthedUser();
        expect((await request(app).get("/products/manage").set("Authorization", customer.auth)).status).toBe(403);
    });
});

describe("the public sees listed restaurants only", () => {
    it("GET /products and GET /products/:id hide an unlisted restaurant's menu", async () => {
        const listed = await makeProduct({ name: "Visible" });
        const hidden = await makeRestaurant({ isActive: false });
        const hiddenBranch = await makeBranch({ restaurantId: oid(hidden._id) });
        const secret = await makeProduct({ name: "Secret", branchId: oid(hiddenBranch._id) });

        const list = await request(app).get("/products");
        expect(list.body.products.map((p: { name: string }) => p.name)).toEqual(["Visible"]);
        expect((await request(app).get(`/products/${listed._id}`)).status).toBe(200);
        expect((await request(app).get(`/products/${secret._id}`)).status).toBe(404);
    });

    it("GET /products?branchId narrows to one branch", async () => {
        const a = await makeProduct({ name: "A" });
        await makeProduct({ name: "B" });
        const res = await request(app).get(`/products?branchId=${a.branchId}`);
        expect(res.body.products.map((p: { name: string }) => p.name)).toEqual(["A"]);
    });
});

describe("GET /restaurants/branches/:branchId/menu", () => {
    it("groups the menu by category, hides items off the menu and flags sold-out ones", async () => {
        const branch = await makeBranch();
        const drinks = await makeCategory("Drinks");
        const burgers = await makeCategory("Burgers");
        const base = { branchId: branch._id, description: "d", image: { url: "u", id: "i" } };
        await Product.create({ ...base, name: "Cola", price: 20, quantity: 5, category: drinks._id });
        await Product.create({ ...base, name: "Smash", price: 185, quantity: 0, category: burgers._id });
        await Product.create({ ...base, name: "Classic", price: 150, quantity: 3, category: burgers._id });
        await Product.create({ ...base, name: "Secret Menu", price: 1, quantity: 3, available: false, category: burgers._id });
        await makeProduct({ name: "Elsewhere" });

        const res = await request(app).get(`/restaurants/branches/${branch._id}/menu`);

        expect(res.status).toBe(200);
        expect(res.body.branch._id).toBe(String(branch._id));
        expect(res.body.restaurant._id).toBe(String(branch.restaurantId));
        expect(
            res.body.sections.map((s: { category: { name: string }; products: Array<{ name: string; isOrderable: boolean }> }) => [
                s.category.name,
                s.products.map((p) => `${p.name}:${p.isOrderable}`),
            ])
        ).toEqual([
            ["Burgers", ["Classic:true", "Smash:false"]],
            ["Drinks", ["Cola:true"]],
        ]);
    });

    it("404s the branch of an unlisted restaurant", async () => {
        const hidden = await makeRestaurant({ isActive: false });
        const branch = await makeBranch({ restaurantId: oid(hidden._id) });
        expect((await request(app).get(`/restaurants/branches/${branch._id}/menu`)).status).toBe(404);
    });
});
