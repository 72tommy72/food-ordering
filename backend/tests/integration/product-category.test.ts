import { Types } from "mongoose";
import request from "supertest";
import app from "../../src/app";
import { Product } from "../../src/modules/Product/product.model";
import { Category } from "../../src/modules/Category/category.model";
import { makeAuthedUser, makeCategory, makeProduct, makeBranch } from "../helpers/factories";
import { uploadImage, destroyImage } from "../../src/utils/cloud";

/** Every product belongs to a branch of a listed restaurant; each test gets a fresh one. */
let testBranchId: string;
beforeEach(async () => {
    testBranchId = String((await makeBranch())._id);
});

// Cloudinary is the only external service in this flow; the upload contract is
// what matters here, so it is stubbed and asserted on.
jest.mock("../../src/utils/cloud", () => ({
    uploadImage: jest.fn(),
    destroyImage: jest.fn(),
}));

const mockedUpload = uploadImage as jest.MockedFunction<typeof uploadImage>;
const mockedDestroy = destroyImage as jest.MockedFunction<typeof destroyImage>;

const PNG = Buffer.from(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489",
    "hex"
);

beforeEach(() => {
    let n = 0;
    mockedUpload.mockImplementation(async () => {
        n += 1;
        return { url: `https://cdn.test/img${n}.png`, id: `img${n}` };
    });
    mockedDestroy.mockResolvedValue(undefined);
});

describe("BUG-08 - product image upload actually reaches Cloudinary", () => {
    it("uploads the in-memory buffer (not an undefined disk path) and stores the result", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory();

        const res = await request(app)
            .post("/products/addProduct")
            .set("Authorization", auth)
            .field("branchId", testBranchId)
            .field("name", "Pepperoni")
            .field("price", "12.5")
            .field("description", "Spicy")
            .field("category", String(category._id))
            .field("quantity", "7")
            .field("available", "true")
            .attach("productImage", PNG, { filename: "pizza.png", contentType: "image/png" });

        expect(res.status).toBe(201);
        expect(mockedUpload).toHaveBeenCalledTimes(1);

        const [buffer, folder] = mockedUpload.mock.calls[0];
        expect(Buffer.isBuffer(buffer)).toBe(true);
        expect(buffer.length).toBeGreaterThan(0);
        expect(folder).toBe("products/images");

        expect(res.body.product.image).toEqual({ url: "https://cdn.test/img1.png", id: "img1" });
    });

    it("BUG-09 - persists quantity and available (the old typo dropped both)", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory();

        const res = await request(app)
            .post("/products/addProduct")
            .set("Authorization", auth)
            .field("branchId", testBranchId)
            .field("name", "Calzone")
            .field("price", "9")
            .field("description", "Folded")
            .field("category", String(category._id))
            .field("quantity", "4")
            .field("available", "false")
            .attach("productImage", PNG, { filename: "c.png", contentType: "image/png" });

        expect(res.status).toBe(201);

        const stored = await Product.findById(res.body.product._id);
        expect(stored?.quantity).toBe(4);
        expect(stored?.available).toBe(false);
        expect(stored?.price).toBe(9);
    });

    it("rejects a request with no image", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory();

        const res = await request(app)
            .post("/products/addProduct")
            .set("Authorization", auth)
            .field("branchId", testBranchId)
            .field("name", "NoImage")
            .field("price", "9")
            .field("description", "desc")
            .field("category", String(category._id))
            .field("quantity", "1");

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("IMAGE_REQUIRED");
    });

    it("rejects a non-image upload with 415 instead of accepting it", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory();

        const res = await request(app)
            .post("/products/addProduct")
            .set("Authorization", auth)
            .field("branchId", testBranchId)
            .field("name", "Evil")
            .field("price", "9")
            .field("description", "desc")
            .field("category", String(category._id))
            .field("quantity", "1")
            .attach("productImage", Buffer.from("#!/bin/sh"), { filename: "x.sh", contentType: "text/x-sh" });

        expect(res.status).toBe(415);
        expect(mockedUpload).not.toHaveBeenCalled();
    });
});

describe("product update / delete", () => {
    it("updates every provided field, not just the name", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const product = await makeProduct({ price: 10, quantity: 5 });

        const res = await request(app)
            .patch(`/products/${product._id}`)
            .set("Authorization", auth)
            .send({ name: "Renamed", price: 22, quantity: 9, available: false });

        expect(res.status).toBe(200);
        const stored = await Product.findById(product._id);
        expect(stored).toMatchObject({ name: "Renamed", price: 22, quantity: 9, available: false });
    });

    it("no longer demands an image just to rename a product", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const product = await makeProduct();

        const res = await request(app)
            .patch(`/products/${product._id}`)
            .set("Authorization", auth)
            .send({ name: "Just a rename" });

        expect(res.status).toBe(200);
        expect(mockedUpload).not.toHaveBeenCalled();
    });

    it("replaces the image and removes the previous asset", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const product = await makeProduct();
        const oldImageId = product.image.id;

        const res = await request(app)
            .patch(`/products/${product._id}`)
            .set("Authorization", auth)
            .field("name", "New photo")
            .attach("productImage", PNG, { filename: "new.png", contentType: "image/png" });

        expect(res.status).toBe(200);
        expect(mockedUpload).toHaveBeenCalledTimes(1);
        expect(mockedDestroy).toHaveBeenCalledWith(oldImageId);

        const stored = await Product.findById(product._id);
        expect(stored?.image.id).toBe("img1");
    });

    it("deletes the product and its asset", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const product = await makeProduct();

        const res = await request(app).delete(`/products/${product._id}`).set("Authorization", auth);

        expect(res.status).toBe(200);
        expect(await Product.findById(product._id)).toBeNull();
        expect(mockedDestroy).toHaveBeenCalledWith(product.image.id);
    });

    it("404s for a missing product and 400s for a malformed id", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });

        const missing = await request(app)
            .delete("/products/64b7f1f1f1f1f1f1f1f1f1f1")
            .set("Authorization", auth);
        expect(missing.status).toBe(404);

        const malformed = await request(app).get("/products/not-an-id");
        expect(malformed.status).toBe(422);
    });
});

describe("SEC-06 - admin-only operations", () => {
    it("refuses a customer with 403 and lets an admin through", async () => {
        const customer = await makeAuthedUser({ role: "customer" });
        const admin = await makeAuthedUser({ role: "admin" });
        const product = await makeProduct();

        const denied = await request(app)
            .delete(`/products/${product._id}`)
            .set("Authorization", customer.auth);
        expect(denied.status).toBe(403);
        expect(denied.body.error.code).toBe("FORBIDDEN");
        expect(await Product.findById(product._id)).not.toBeNull();

        const allowed = await request(app)
            .delete(`/products/${product._id}`)
            .set("Authorization", admin.auth);
        expect(allowed.status).toBe(200);
    });

    it("does not let the body claim ownership of a product", async () => {
        const { auth, user } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory();

        const res = await request(app)
            .post("/products/addProduct")
            .set("Authorization", auth)
            .field("branchId", testBranchId)
            .field("name", "Owned")
            .field("price", "5")
            .field("description", "desc")
            .field("category", String(category._id))
            .field("quantity", "1")
            .field("createdBy", "64b7f1f1f1f1f1f1f1f1f1f1")
            .attach("productImage", PNG, { filename: "o.png", contentType: "image/png" });

        expect(res.status).toBe(201);
        const stored = await Product.findById(res.body.product._id);
        expect(String(stored?.createdBy)).toBe(String(user._id));
    });
});

describe("category CRUD with images", () => {
    it("creates, updates and deletes a category", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });

        const created = await request(app)
            .post("/categoryies")
            .set("Authorization", auth)
            .field("name", "Pizzas")
            .attach("categoryImage", PNG, { filename: "cat.png", contentType: "image/png" });

        expect(created.status).toBe(201);
        expect(mockedUpload).toHaveBeenCalledWith(expect.any(Buffer), "categories/images");
        const id = created.body.category._id;

        const renamed = await request(app)
            .patch(`/categoryies/${id}`)
            .set("Authorization", auth)
            .send({ name: "Pasta" });
        expect(renamed.status).toBe(200);
        expect((await Category.findById(id))?.name).toBe("Pasta");

        const removed = await request(app).delete(`/categoryies/${id}`).set("Authorization", auth);
        expect(removed.status).toBe(200);
        expect(await Category.findById(id)).toBeNull();
        expect(mockedDestroy).toHaveBeenCalledWith("img1");
    });

    it("rejects a duplicate category name with 409, not 500", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        await makeCategory("Desserts");

        const res = await request(app)
            .post("/categoryies")
            .set("Authorization", auth)
            .field("name", "Desserts")
            .attach("categoryImage", PNG, { filename: "d.png", contentType: "image/png" });

        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe("DUPLICATE_KEY");
        // the orphaned upload is cleaned up
        expect(mockedDestroy).toHaveBeenCalled();
    });
});
