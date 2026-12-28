import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Product } from "../../src/modules/Product/product.model";
import { makeAuthedUser, makeCategory, makeProduct, makeBranch } from "../helpers/factories";
import { uploadImage, destroyImage } from "../../src/utils/cloud";

/** Every product belongs to a branch of a listed restaurant; each test gets a fresh one. */
let testBranchId: string;
beforeEach(async () => {
    testBranchId = String((await makeBranch())._id);
});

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

const seedProducts = async (count: number, categoryId?: Types.ObjectId) => {
    const category = categoryId ?? (await makeCategory())._id;
    for (let i = 0; i < count; i += 1) {
        await Product.create({
        branchId: new Types.ObjectId(testBranchId),
            name: `Item ${String(i).padStart(2, "0")}`,
            description: "seeded product",
            price: (i + 1) * 5,
            quantity: i,
            available: i % 2 === 0,
            category,
            image: { url: "https://cdn/x.png", id: `seed${i}` },
            createdBy: new Types.ObjectId(),
        });
    }
    return category;
};

/* -------------------------------------------------------------------------- */
/* Response contract                                                           */
/* -------------------------------------------------------------------------- */

describe("GET /products/:id - response contract", () => {
    it("returns exactly the mapped contract, with no __v", async () => {
        const product = await makeProduct();
        const res = await request(app).get(`/products/${product._id}`);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(Object.keys(res.body.product).sort()).toEqual(
            [
                "_id",
                "available",
                "branchId",
                "chefPick",
                "isOrderable",
                "optionGroups",
                "rating",
                "category",
                "createdAt",
                "description",
                "descriptionAr",
                "image",
                "name",
                "nameAr",
                "price",
                "quantity",
                "sectionId",
                "updatedAt",
            ].sort()
        );
        expect(res.body.product).not.toHaveProperty("__v");
    });

    it("404s for a product that does not exist", async () => {
        const res = await request(app).get(`/products/${new Types.ObjectId()}`);
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe("PRODUCT_NOT_FOUND");
    });

    it("422s for a malformed id", async () => {
        const res = await request(app).get("/products/not-an-id");
        expect(res.status).toBe(422);
        expect(res.body.error.code).toBe("VALIDATION_ERROR");
    });
});

describe("category is now the same shape on every endpoint", () => {
    it("create, get and update all return { _id, name }", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory("Pizzas");

        const created = await request(app)
            .post("/products/addProduct")
            .set("Authorization", auth)
            .field("branchId", testBranchId)
            .field("name", "Diavola")
            .field("price", "14")
            .field("description", "spicy")
            .field("category", String(category._id))
            .field("quantity", "3")
            .attach("productImage", PNG, { filename: "d.png", contentType: "image/png" });

        expect(created.status).toBe(201);
        expect(created.body.product.category).toEqual({ _id: String(category._id), name: "Pizzas", nameAr: null });

        const id = created.body.product._id;
        const fetched = await request(app).get(`/products/${id}`);
        expect(fetched.body.product.category).toEqual({ _id: String(category._id), name: "Pizzas", nameAr: null });

        const updated = await request(app)
            .patch(`/products/${id}`)
            .set("Authorization", auth)
            .send({ price: 15 });
        expect(updated.body.product.category).toEqual({ _id: String(category._id), name: "Pizzas", nameAr: null });
    });
});

/* -------------------------------------------------------------------------- */
/* Pagination                                                                  */
/* -------------------------------------------------------------------------- */

describe("GET /products - pagination", () => {
    it("defaults to page 1 with 20 per page and reports meta", async () => {
        await seedProducts(3);
        const res = await request(app).get("/products");

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.products).toHaveLength(3);
        expect(res.body.pagination).toEqual({
            page: 1,
            limit: 20,
            total: 3,
            totalPages: 1,
            hasNextPage: false,
            hasPrevPage: false,
        });
    });

    it("returns the requested window", async () => {
        await seedProducts(25);

        const first = await request(app).get("/products?page=1&limit=10");
        expect(first.body.products).toHaveLength(10);
        expect(first.body.pagination).toMatchObject({ total: 25, totalPages: 3, hasNextPage: true, hasPrevPage: false });

        const last = await request(app).get("/products?page=3&limit=10");
        expect(last.body.products).toHaveLength(5);
        expect(last.body.pagination).toMatchObject({ hasNextPage: false, hasPrevPage: true });
    });

    it("does not repeat an item across pages", async () => {
        await seedProducts(9);
        const a = await request(app).get("/products?page=1&limit=4");
        const b = await request(app).get("/products?page=2&limit=4");
        const c = await request(app).get("/products?page=3&limit=4");

        const ids = [...a.body.products, ...b.body.products, ...c.body.products].map(
            (p: { _id: string }) => p._id
        );
        expect(ids).toHaveLength(9);
        expect(new Set(ids).size).toBe(9);
    });

    it("returns an empty page past the end", async () => {
        await seedProducts(2);
        const res = await request(app).get("/products?page=50");

        expect(res.status).toBe(200);
        expect(res.body.products).toEqual([]);
        expect(res.body.pagination).toMatchObject({ total: 2, hasNextPage: false });
    });

    it("handles an empty catalogue", async () => {
        const res = await request(app).get("/products");
        expect(res.body.products).toEqual([]);
        expect(res.body.pagination).toMatchObject({ total: 0, totalPages: 0 });
    });

    it("rejects nonsense paging instead of silently coercing it", async () => {
        expect((await request(app).get("/products?page=0")).status).toBe(422);
        expect((await request(app).get("/products?limit=-1")).status).toBe(422);
        expect((await request(app).get("/products?page=abc")).status).toBe(422);
    });

    it("caps limit so a client cannot ask for the whole collection", async () => {
        const res = await request(app).get("/products?limit=5000");
        expect(res.status).toBe(422);
        expect(res.body.error.details[0].field).toBe("limit");
    });
});

describe("GET /products - sorting and filtering", () => {
    it("sorts newest first by default", async () => {
        await seedProducts(3);
        const res = await request(app).get("/products");
        const dates = res.body.products.map((p: { createdAt: string }) => p.createdAt);
        expect([...dates].sort().reverse()).toEqual(dates);
    });

    it("sorts by a whitelisted field in both directions", async () => {
        await seedProducts(4);

        const asc = await request(app).get("/products?sort=price");
        expect(asc.body.products.map((p: { price: number }) => p.price)).toEqual([5, 10, 15, 20]);

        const desc = await request(app).get("/products?sort=-price");
        expect(desc.body.products.map((p: { price: number }) => p.price)).toEqual([20, 15, 10, 5]);
    });

    it("rejects sorting by a field that is not whitelisted", async () => {
        const res = await request(app).get("/products?sort=createdBy");
        expect(res.status).toBe(422);
        expect(res.body.error.details[0].message).toContain("sort must be one of");
    });

    it("filters by availability and by category, with a matching total", async () => {
        const category = await seedProducts(6);
        await seedProducts(3);

        const availableOnly = await request(app).get("/products?available=true");
        expect(availableOnly.body.pagination.total).toBe(availableOnly.body.products.length);
        expect(availableOnly.body.products.every((p: { available: boolean }) => p.available)).toBe(true);

        const byCategory = await request(app).get(`/products?category=${category}`);
        expect(byCategory.body.pagination.total).toBe(6);
    });

    it("ignores unknown query parameters rather than acting on them", async () => {
        await seedProducts(3);
        const res = await request(app).get("/products?bogus=1&limit=2");
        expect(res.status).toBe(200);
        expect(res.body.products).toHaveLength(2);
    });
});

/* -------------------------------------------------------------------------- */
/* Write flows - behaviour must be unchanged from before the refactor           */
/* -------------------------------------------------------------------------- */

describe("POST /products/addProduct", () => {
    it("creates a product from multipart input and stores the uploaded buffer", async () => {
        const { auth, user } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory();

        const res = await request(app)
            .post("/products/addProduct")
            .set("Authorization", auth)
            .field("branchId", testBranchId)
            .field("name", "Quattro")
            .field("price", "18.5")
            .field("description", "four cheeses")
            .field("category", String(category._id))
            .field("quantity", "6")
            .field("available", "false")
            .attach("productImage", PNG, { filename: "q.png", contentType: "image/png" });

        expect(res.status).toBe(201);
        expect(res.body.message).toBe("Product created successfully");
        expect(res.body.product).toMatchObject({ name: "Quattro", price: 18.5, quantity: 6, available: false });
        expect(res.body.product.createdBy).toBe(String(user._id));

        const [buffer, folder] = mockedUpload.mock.calls[0];
        expect(Buffer.isBuffer(buffer)).toBe(true);
        expect(folder).toBe("products/images");
    });

    it("removes the uploaded asset if the document cannot be written", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory();
        const failure = jest
            .spyOn(Product, "create")
            .mockRejectedValueOnce(new Error("write failed") as never);

        const res = await request(app)
            .post("/products/addProduct")
            .set("Authorization", auth)
            .field("branchId", testBranchId)
            .field("name", "Doomed")
            .field("price", "9")
            .field("description", "never saved")
            .field("category", String(category._id))
            .field("quantity", "1")
            .attach("productImage", PNG, { filename: "x.png", contentType: "image/png" });

        expect(res.status).toBe(500);
        expect(mockedDestroy).toHaveBeenCalledWith("img1");
        expect(await Product.countDocuments({})).toBe(0);
        failure.mockRestore();
    });

    it("rejects invalid price, quantity and missing fields with 422", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory();

        const bad = (field: string, value: string) =>
            request(app)
                .post("/products/addProduct")
                .set("Authorization", auth)
                .field("branchId", testBranchId)
                .field("name", "Bad")
                .field("price", "9")
                .field("description", "desc")
                .field("category", String(category._id))
                .field("quantity", "1")
                .field(field, value)
                .attach("productImage", PNG, { filename: "b.png", contentType: "image/png" });

        expect((await bad("price", "-3")).status).toBe(422);
        expect((await bad("quantity", "2.5")).status).toBe(422);
        expect((await bad("category", "not-an-id")).status).toBe(422);
        expect(await Product.countDocuments({})).toBe(0);
    });

    it("rejects a missing image with 400 and an oversized/!image file with 415", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory();
        const base = () =>
            request(app)
                .post("/products/addProduct")
                .set("Authorization", auth)
                .field("branchId", testBranchId)
                .field("name", "Item")
                .field("price", "9")
                .field("description", "desc")
                .field("category", String(category._id))
                .field("quantity", "1");

        expect((await base()).status).toBe(400);

        const wrongType = await base().attach("productImage", Buffer.from("#!/bin/sh"), {
            filename: "x.sh",
            contentType: "text/x-sh",
        });
        expect(wrongType.status).toBe(415);
        expect(mockedUpload).not.toHaveBeenCalled();
    });

    /**
     * The other half of the upload boundary, and the half the final review found
     * unguarded. Only the MIME rejection was covered, because that one throws an
     * AppError from the file filter; multer's own rejections were not mapped at
     * all and every one of them answered 500 "Internal server error" - a client
     * mistake reported as a server fault.
     */
    describe("multer's own rejections are client errors, not 500s", () => {
        const submit = async (attach: (r: request.Test) => request.Test) => {
            const { auth } = await makeAuthedUser({ role: "admin" });
            const category = await makeCategory();
            return attach(
                request(app)
                    .post("/products/addProduct")
                    .set("Authorization", auth)
                    .field("branchId", testBranchId)
                    .field("name", "Item")
                    .field("price", "9")
                    .field("description", "desc")
                    .field("category", String(category._id))
                    .field("quantity", "1")
            );
        };

        it("a file over the size cap -> 413, not 500", async () => {
            const oversized = Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024, 7)]);
            const res = await submit((r) =>
                r.attach("productImage", oversized, { filename: "big.png", contentType: "image/png" })
            );

            expect(res.status).toBe(413);
            expect(res.body.error.code).toBe("FILE_TOO_LARGE");
            expect(mockedUpload).not.toHaveBeenCalled();
            expect(await Product.countDocuments({ name: "Item" })).toBe(0);
        });

        it("a file under the wrong field name -> 400 naming the field, not 500", async () => {
            const res = await submit((r) =>
                r.attach("wrongFieldName", PNG, { filename: "a.png", contentType: "image/png" })
            );

            expect(res.status).toBe(400);
            expect(res.body.error.code).toBe("UPLOAD_REJECTED");
            expect(res.body.error.message).toContain("wrongFieldName");
        });

        it("a second file on a single-file route -> 400, not 500", async () => {
            const res = await submit((r) =>
                r
                    .attach("productImage", PNG, { filename: "a.png", contentType: "image/png" })
                    .attach("productImage", PNG, { filename: "b.png", contentType: "image/png" })
            );

            expect(res.status).toBe(400);
            expect(res.body.error.code).toBe("UPLOAD_REJECTED");
        });
    });
});

describe("PATCH /products/:id", () => {
    it("applies a partial update and leaves untouched fields alone", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const product = await makeProduct({ price: 10, quantity: 5 });

        const res = await request(app)
            .patch(`/products/${product._id}`)
            .set("Authorization", auth)
            .send({ price: 33 });

        expect(res.status).toBe(200);
        expect(res.body.product).toMatchObject({ price: 33, quantity: 5, name: product.name });
    });

    it("replaces the image and only then removes the previous asset", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const product = await makeProduct();

        const res = await request(app)
            .patch(`/products/${product._id}`)
            .set("Authorization", auth)
            .field("name", "New photo")
            .attach("productImage", PNG, { filename: "n.png", contentType: "image/png" });

        expect(res.status).toBe(200);
        expect(res.body.product.image.id).toBe("img1");
        expect(mockedDestroy).toHaveBeenCalledWith(product.image.id);
    });

    it("does not touch the image store when no file is sent", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const product = await makeProduct();

        await request(app).patch(`/products/${product._id}`).set("Authorization", auth).send({ name: "Renamed" });

        expect(mockedUpload).not.toHaveBeenCalled();
        expect(mockedDestroy).not.toHaveBeenCalled();
    });

    it("404s for a missing product and does not upload anything first", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });

        const res = await request(app)
            .patch(`/products/${new Types.ObjectId()}`)
            .set("Authorization", auth)
            .field("name", "Ghost")
            .attach("productImage", PNG, { filename: "g.png", contentType: "image/png" });

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe("PRODUCT_NOT_FOUND");
        expect(mockedUpload).not.toHaveBeenCalled();
    });

    it("422s when no field is supplied to change", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const product = await makeProduct();

        const res = await request(app).patch(`/products/${product._id}`).set("Authorization", auth).send({});
        expect(res.status).toBe(422);
        expect(res.body.error.code).toBe("VALIDATION_ERROR");
    });

    /**
     * Over the wire, because this is where it was broken: the schema is fed
     * body + params + query and never sees the file, so an image-only PATCH used
     * to be indistinguishable from an empty one and was rejected 422.
     */
    it("accepts a replacement image with no other field", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const product = await makeProduct();

        const res = await request(app)
            .patch(`/products/${product._id}`)
            .set("Authorization", auth)
            .attach("productImage", PNG, { filename: "only.png", contentType: "image/png" });

        expect(res.status).toBe(200);
        expect(res.body.product.image.id).toBe("img1");
        expect(res.body.product.name).toBe(product.name);
        expect(mockedDestroy).toHaveBeenCalledWith(product.image.id);
    });
});

describe("DELETE /products/:id", () => {
    it("deletes the product and its asset", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const product = await makeProduct();

        const res = await request(app).delete(`/products/${product._id}`).set("Authorization", auth);

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ success: true, message: "Product deleted successfully" });
        expect(await Product.findById(product._id)).toBeNull();
        expect(mockedDestroy).toHaveBeenCalledWith(product.image.id);
    });

    it("404s when it is already gone", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const res = await request(app).delete(`/products/${new Types.ObjectId()}`).set("Authorization", auth);
        expect(res.status).toBe(404);
    });
});

/* -------------------------------------------------------------------------- */
/* Authorization - unchanged policy                                            */
/* -------------------------------------------------------------------------- */

describe("authorization", () => {
    it("keeps reads public and writes admin-only", async () => {
        const customer = await makeAuthedUser({ role: "customer" });
        const product = await makeProduct();

        expect((await request(app).get("/products")).status).toBe(200);
        expect((await request(app).get(`/products/${product._id}`)).status).toBe(200);

        expect((await request(app).delete(`/products/${product._id}`)).status).toBe(401);
        expect(
            (await request(app).delete(`/products/${product._id}`).set("Authorization", customer.auth)).status
        ).toBe(403);
        expect(
            (await request(app).patch(`/products/${product._id}`).set("Authorization", customer.auth).send({ price: 1 }))
                .status
        ).toBe(403);

        expect(await Product.findById(product._id)).not.toBeNull();
    });

    /**
     * Properties the module already had and nothing was pinning. Both depend on
     * choices that look cosmetic from the outside - typing the filters as
     * strings/booleans rather than `any`, and validating with `stripUnknown` -
     * so a later relaxation of either would have gone unnoticed.
     */
    describe("hostile input", () => {
        it("rejects query operators instead of passing them to the database", async () => {
            await makeProduct();

            for (const query of ["category[$ne]=null", "available[$ne]=false", "sort[$where]=1", "category[]=x"]) {
                const res = await request(app).get(`/products?${query}`);
                expect(res.status).toBe(422);
                expect(res.body.error.code).toBe("VALIDATION_ERROR");
            }

            // A whitelisted-looking name that is really a prototype member.
            const viaPrototype = await request(app).get("/products?sort=constructor");
            expect(viaPrototype.status).toBe(422);
        });

        it("will not let a PATCH write fields that are not its to write", async () => {
            const { auth } = await makeAuthedUser({ role: "admin" });
            const product = await makeProduct({ price: 10 });
            const impostor = new Types.ObjectId();

            const res = await request(app)
                .patch(`/products/${product._id}`)
                .set("Authorization", auth)
                .send({
                    price: 11,
                    _id: impostor,
                    __v: 99,
                    createdBy: impostor,
                    image: { url: "https://attacker/evil.png", id: "evil" },
                });

            expect(res.status).toBe(200);

            const stored = await Product.findById(product._id).lean();
            expect(stored?.price).toBe(11); // the one field it was allowed to change
            expect(String(stored?._id)).toBe(String(product._id));
            expect(stored?.image).toEqual({ url: "http://img/p.png", id: "p" });
            expect(stored?.createdBy).toBeUndefined();
            expect(await Product.findById(impostor)).toBeNull();
        });
    });

    it("still takes createdBy from the token, never from the body", async () => {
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
            .field("createdBy", String(new Types.ObjectId()))
            .attach("productImage", PNG, { filename: "o.png", contentType: "image/png" });

        expect(res.status).toBe(201);
        expect(String((await Product.findById(res.body.product._id))?.createdBy)).toBe(String(user._id));
    });
});
