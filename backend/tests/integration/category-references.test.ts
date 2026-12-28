import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Category } from "../../src/modules/Category/category.model";
import { Product } from "../../src/modules/Product/product.model";
import { makeAuthedUser, makeCategory, makeBranch } from "../helpers/factories";

/** Every product belongs to a branch of a listed restaurant; each test gets a fresh one. */
let testBranchId: string;
beforeEach(async () => {
    testBranchId = String((await makeBranch())._id);
});

/**
 * A product may never point at a category that is not there.
 *
 * Before this, both ends of that were open. Deleting a category left every
 * product referencing it holding a dead id - `populate` then rendered
 * `category: null`, while `GET /products?category=<dead id>` still matched them -
 * and product create/update accepted any well-formed ObjectId without checking
 * that a category answered to it.
 *
 * Guarding one end alone would have been theatre, so both are closed: a category
 * in use cannot be deleted, and a reference that names nothing cannot be stored.
 */

jest.mock("../../src/utils/cloud", () => ({
    uploadImage: jest.fn(async () => ({ url: "http://img/new.png", id: "new-asset" })),
    destroyImage: jest.fn(async () => undefined),
}));

const IMAGE = Buffer.from("fake-png-bytes");

const productIn = (categoryId: unknown, name = "Referencing Product") =>
    Product.create({
        branchId: new Types.ObjectId(testBranchId),
        name,
        description: "d",
        price: 10,
        quantity: 5,
        available: true,
        image: { url: "http://img/p.png", id: "p" },
        category: categoryId,
    });

describe("DELETE /categoryies/:id refuses a category that products still use", () => {
    it("deletes a category nothing references", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory("Unused Category");

        const res = await request(app).delete(`/categoryies/${String(category._id)}`).set("Authorization", auth);

        expect(res.status).toBe(200);
        expect(await Category.findById(category._id)).toBeNull();
    });

    it("answers 409 CATEGORY_IN_USE when a product references it", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory("Busy Category");
        await productIn(category._id);

        const res = await request(app).delete(`/categoryies/${String(category._id)}`).set("Authorization", auth);

        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe("CATEGORY_IN_USE");
        expect(res.body.error.message).toContain("1 product");
    });

    it("counts the products it is refusing for", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory("Very Busy Category");
        await productIn(category._id, "One");
        await productIn(category._id, "Two");
        await productIn(category._id, "Three");

        const res = await request(app).delete(`/categoryies/${String(category._id)}`).set("Authorization", auth);

        expect(res.body.error.message).toContain("3 products");
    });

    it("leaves the product completely unchanged", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory("Kept Category");
        const product = await productIn(category._id);
        const before = await Product.findById(product._id).lean();

        await request(app).delete(`/categoryies/${String(category._id)}`).set("Authorization", auth);

        const after = await Product.findById(product._id).lean();
        expect(after).toEqual(before);
        expect(String(after?.category)).toBe(String(category._id));
    });

    it("leaves the category itself present and intact", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory("Survivor Category");
        await productIn(category._id);

        await request(app).delete(`/categoryies/${String(category._id)}`).set("Authorization", auth);

        const still = await Category.findById(category._id);
        expect(still).not.toBeNull();
        expect(still?.name).toBe("Survivor Category");
        // The image is only dropped once the row is, so it is still recorded.
        expect(still?.image?.id).toBe("x");
    });

    it("succeeds on retry once the last reference is gone", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory("Eventually Free");
        const product = await productIn(category._id);

        const refused = await request(app)
            .delete(`/categoryies/${String(category._id)}`)
            .set("Authorization", auth);
        expect(refused.status).toBe(409);

        await Product.deleteOne({ _id: product._id });

        const allowed = await request(app)
            .delete(`/categoryies/${String(category._id)}`)
            .set("Authorization", auth);

        expect(allowed.status).toBe(200);
        expect(await Category.findById(category._id)).toBeNull();
    });

    it("also succeeds once the product has been moved to another category", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory("Emptied Category");
        const elsewhere = await makeCategory("Destination Category");
        const product = await productIn(category._id);

        await Product.updateOne({ _id: product._id }, { category: elsewhere._id });

        const res = await request(app).delete(`/categoryies/${String(category._id)}`).set("Authorization", auth);

        expect(res.status).toBe(200);
        expect(String((await Product.findById(product._id))?.category)).toBe(String(elsewhere._id));
    });

    it("still answers 404 for a category that does not exist", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });

        const res = await request(app)
            .delete(`/categoryies/${String(new Types.ObjectId())}`)
            .set("Authorization", auth);

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe("CATEGORY_NOT_FOUND");
    });

    it("is still admin-only, and refuses before it counts anything", async () => {
        const { auth } = await makeAuthedUser({ role: "customer" });
        const category = await makeCategory("Guarded Category");

        const res = await request(app).delete(`/categoryies/${String(category._id)}`).set("Authorization", auth);

        expect(res.status).toBe(403);
        expect(await Category.findById(category._id)).not.toBeNull();
    });
});

describe("a product cannot be given a category that does not exist", () => {
    it("refuses to create one with 404 CATEGORY_NOT_FOUND", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });

        const res = await request(app)
            .post("/products/addProduct")
            .set("Authorization", auth)
            .field("branchId", testBranchId)
            .field("name", "Orphan Candidate")
            .field("description", "a test product")
            .field("price", "10")
            .field("quantity", "5")
            .field("category", String(new Types.ObjectId()))
            .attach("productImage", IMAGE, { filename: "p.png", contentType: "image/png" });

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe("CATEGORY_NOT_FOUND");
        expect(await Product.countDocuments({})).toBe(0);
    });

    it("does not upload an image for a reference it is going to refuse", async () => {
        const { uploadImage } = jest.requireMock("../../src/utils/cloud");
        const { auth } = await makeAuthedUser({ role: "admin" });

        await request(app)
            .post("/products/addProduct")
            .set("Authorization", auth)
            .field("branchId", testBranchId)
            .field("name", "Orphan Candidate")
            .field("description", "a test product")
            .field("price", "10")
            .field("quantity", "5")
            .field("category", String(new Types.ObjectId()))
            .attach("productImage", IMAGE, { filename: "p.png", contentType: "image/png" });

        expect(uploadImage).not.toHaveBeenCalled();
    });

    it("refuses to move an existing product to one, and leaves it where it was", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory("Real Category");
        const product = await productIn(category._id);

        const res = await request(app)
            .patch(`/products/${String(product._id)}`)
            .set("Authorization", auth)
            .send({ category: String(new Types.ObjectId()) });

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe("CATEGORY_NOT_FOUND");
        expect(String((await Product.findById(product._id))?.category)).toBe(String(category._id));
    });

    it("refuses a category that was deleted after the product was created", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const gone = await makeCategory("Doomed Category");
        const goneId = String(gone._id);
        await Category.deleteOne({ _id: gone._id });

        const res = await request(app)
            .post("/products/addProduct")
            .set("Authorization", auth)
            .field("branchId", testBranchId)
            .field("name", "Late Arrival")
            .field("description", "a test product")
            .field("price", "10")
            .field("quantity", "5")
            .field("category", goneId)
            .attach("productImage", IMAGE, { filename: "p.png", contentType: "image/png" });

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe("CATEGORY_NOT_FOUND");
    });

    it("still accepts a real category, on create and on update", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const first = await makeCategory("First Category");
        const second = await makeCategory("Second Category");

        const created = await request(app)
            .post("/products/addProduct")
            .set("Authorization", auth)
            .field("branchId", testBranchId)
            .field("name", "Well Placed")
            .field("description", "a test product")
            .field("price", "10")
            .field("quantity", "5")
            .field("category", String(first._id))
            .attach("productImage", IMAGE, { filename: "p.png", contentType: "image/png" });

        expect(created.status).toBe(201);

        const moved = await request(app)
            .patch(`/products/${created.body.product._id}`)
            .set("Authorization", auth)
            .send({ category: String(second._id) });

        expect(moved.status).toBe(200);
        expect(String((await Product.findById(created.body.product._id))?.category)).toBe(String(second._id));
    });

    it("leaves an update that names no category alone", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory("Untouched Category");
        const product = await productIn(category._id);

        const res = await request(app)
            .patch(`/products/${String(product._id)}`)
            .set("Authorization", auth)
            .send({ price: 99 });

        expect(res.status).toBe(200);
        expect(String((await Product.findById(product._id))?.category)).toBe(String(category._id));
    });
});
