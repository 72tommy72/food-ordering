import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Category } from "../../src/modules/Category/category.model";
import { makeAuthedUser, makeCategory } from "../helpers/factories";
import { uploadImage, destroyImage } from "../../src/utils/cloud";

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
        return { url: `https://cdn.test/c${n}.png`, id: `cimg${n}` };
    });
    mockedDestroy.mockResolvedValue(undefined);
});

const CONTRACT_KEYS = ["_id", "createdAt", "createdBy", "image", "name", "nameAr", "updatedAt"].sort();

/* -------------------------------------------------------------------------- */
/* Contract                                                                    */
/* -------------------------------------------------------------------------- */

describe("GET /categoryies/:id - response contract", () => {
    it("returns exactly the mapped contract, with no __v", async () => {
        const category = await makeCategory("Pizzas");
        const res = await request(app).get(`/categoryies/${category._id}`);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(Object.keys(res.body.category).sort()).toEqual(CONTRACT_KEYS);
        expect(res.body.category).not.toHaveProperty("__v");
        expect(res.body.category.name).toBe("Pizzas");
    });

    it("404s for a category that does not exist", async () => {
        const res = await request(app).get(`/categoryies/${new Types.ObjectId()}`);
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe("CATEGORY_NOT_FOUND");
    });

    it("422s for a malformed id", async () => {
        const res = await request(app).get("/categoryies/not-an-id");
        expect(res.status).toBe(422);
        expect(res.body.error.code).toBe("VALIDATION_ERROR");
    });
});

/* -------------------------------------------------------------------------- */
/* List - the lookup-set contract                                              */
/* -------------------------------------------------------------------------- */

describe("GET /categoryies", () => {
    const seed = async (n: number) => {
        for (let i = 0; i < n; i += 1) await makeCategory(`Cat ${String(i).padStart(2, "0")}`);
    };

    it("keeps the original key and returns EVERY category by default", async () => {
        await seed(25);
        const res = await request(app).get("/categoryies");

        expect(res.status).toBe(200);
        // 25 > any page size Product would have used - the whole set still comes back.
        expect(res.body.categoryies).toHaveLength(25);
        expect(res.body.pagination).toMatchObject({ total: 25, totalPages: 1, hasNextPage: false });
    });

    it("publishes the mapped contract for every item", async () => {
        await seed(2);
        const res = await request(app).get("/categoryies");

        for (const item of res.body.categoryies) {
            expect(Object.keys(item).sort()).toEqual(CONTRACT_KEYS);
        }
    });

    it("handles an empty collection", async () => {
        const res = await request(app).get("/categoryies");
        expect(res.body.categoryies).toEqual([]);
        expect(res.body.pagination).toMatchObject({ total: 0, totalPages: 0 });
    });

    it("pages only when the caller asks", async () => {
        await seed(5);

        const first = await request(app).get("/categoryies?page=1&limit=2");
        expect(first.body.categoryies).toHaveLength(2);
        expect(first.body.pagination).toMatchObject({ page: 1, limit: 2, total: 5, totalPages: 3, hasNextPage: true });

        const last = await request(app).get("/categoryies?page=3&limit=2");
        expect(last.body.categoryies).toHaveLength(1);
        expect(last.body.pagination).toMatchObject({ hasNextPage: false, hasPrevPage: true });
    });

    it("does not repeat an item across pages", async () => {
        await seed(6);
        const a = await request(app).get("/categoryies?page=1&limit=3");
        const b = await request(app).get("/categoryies?page=2&limit=3");
        const ids = [...a.body.categoryies, ...b.body.categoryies].map((c: { _id: string }) => c._id);
        expect(new Set(ids).size).toBe(6);
    });

    it("sorts alphabetically on request", async () => {
        await makeCategory("Zaatar");
        await makeCategory("Apple");
        await makeCategory("Mango");

        const asc = await request(app).get("/categoryies?sort=name");
        expect(asc.body.categoryies.map((c: { name: string }) => c.name)).toEqual(["Apple", "Mango", "Zaatar"]);

        const desc = await request(app).get("/categoryies?sort=-name");
        expect(desc.body.categoryies.map((c: { name: string }) => c.name)).toEqual(["Zaatar", "Mango", "Apple"]);
    });

    it("rejects nonsense query values instead of ignoring them", async () => {
        expect((await request(app).get("/categoryies?page=0")).status).toBe(422);
        expect((await request(app).get("/categoryies?limit=-1")).status).toBe(422);
        expect((await request(app).get("/categoryies?limit=5000")).status).toBe(422);

        const badSort = await request(app).get("/categoryies?sort=createdBy");
        expect(badSort.status).toBe(422);
        expect(badSort.body.error.details[0].message).toContain("sort must be one of");
    });

    it("ignores unknown query parameters", async () => {
        await seed(3);
        const res = await request(app).get("/categoryies?bogus=1");
        expect(res.status).toBe(200);
        expect(res.body.categoryies).toHaveLength(3);
    });
});

/* -------------------------------------------------------------------------- */
/* Write flows                                                                 */
/* -------------------------------------------------------------------------- */

describe("POST /categoryies", () => {
    it("creates a category from multipart input", async () => {
        const { auth, user } = await makeAuthedUser({ role: "admin" });

        const res = await request(app)
            .post("/categoryies")
            .set("Authorization", auth)
            .field("name", "Desserts")
            .attach("categoryImage", PNG, { filename: "d.png", contentType: "image/png" });

        expect(res.status).toBe(201);
        expect(res.body.message).toBe("Category created successfully");
        expect(res.body.category).toMatchObject({
            name: "Desserts",
            image: { url: "https://cdn.test/c1.png", id: "cimg1" },
            createdBy: String(user._id),
        });

        const [buffer, folder] = mockedUpload.mock.calls[0];
        expect(Buffer.isBuffer(buffer)).toBe(true);
        expect(folder).toBe("categories/images");
    });

    it("rejects a missing image with 400", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const res = await request(app).post("/categoryies").set("Authorization", auth).field("name", "NoImage");

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("IMAGE_REQUIRED");
    });

    it("rejects a non-image upload with 415 without uploading", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const res = await request(app)
            .post("/categoryies")
            .set("Authorization", auth)
            .field("name", "Evil")
            .attach("categoryImage", Buffer.from("#!/bin/sh"), { filename: "x.sh", contentType: "text/x-sh" });

        expect(res.status).toBe(415);
        expect(mockedUpload).not.toHaveBeenCalled();
    });

    it("rejects a name that is too short or missing with 422", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const post = (name?: string) => {
            const req = request(app).post("/categoryies").set("Authorization", auth);
            if (name !== undefined) req.field("name", name);
            return req.attach("categoryImage", PNG, { filename: "x.png", contentType: "image/png" });
        };

        expect((await post("A")).status).toBe(422);
        expect((await post()).status).toBe(422);
        expect(await Category.countDocuments({})).toBe(0);
    });

    it("rejects a duplicate name with 409 and leaves no orphaned upload", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        await makeCategory("Taken");

        const res = await request(app)
            .post("/categoryies")
            .set("Authorization", auth)
            .field("name", "Taken")
            .attach("categoryImage", PNG, { filename: "t.png", contentType: "image/png" });

        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe("DUPLICATE_KEY");
        expect(mockedDestroy).toHaveBeenCalledWith("cimg1");
    });
});

describe("PATCH /categoryies/:id", () => {
    it("renames without requiring an image", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory("Old");

        const res = await request(app)
            .patch(`/categoryies/${category._id}`)
            .set("Authorization", auth)
            .send({ name: "New" });

        expect(res.status).toBe(200);
        expect(res.body.category.name).toBe("New");
        expect(mockedUpload).not.toHaveBeenCalled();
    });

    it("replaces the image and removes the previous asset", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory("WithImage");

        const res = await request(app)
            .patch(`/categoryies/${category._id}`)
            .set("Authorization", auth)
            .attach("categoryImage", PNG, { filename: "n.png", contentType: "image/png" });

        expect(res.status).toBe(200);
        expect(res.body.category.image.id).toBe("cimg1");
        expect(mockedDestroy).toHaveBeenCalledWith(category.image?.id);
    });

    /** Regression guard for the bug this migration fixed. */
    it("cleans up the new upload when the rename collides", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        await makeCategory("Taken");
        const other = await makeCategory("Other");

        const res = await request(app)
            .patch(`/categoryies/${other._id}`)
            .set("Authorization", auth)
            .field("name", "Taken")
            .attach("categoryImage", PNG, { filename: "c.png", contentType: "image/png" });

        expect(res.status).toBe(409);
        expect(mockedDestroy).toHaveBeenCalledWith("cimg1");
        expect((await Category.findById(other._id))?.name).toBe("Other");
    });

    it("keeps answering 200 for an empty body, as it did before the migration", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory("Untouched");

        const res = await request(app).patch(`/categoryies/${category._id}`).set("Authorization", auth).send({});

        expect(res.status).toBe(200);
        expect(res.body.category.name).toBe("Untouched");
    });

    it("404s for a missing category without uploading first", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const res = await request(app)
            .patch(`/categoryies/${new Types.ObjectId()}`)
            .set("Authorization", auth)
            .attach("categoryImage", PNG, { filename: "g.png", contentType: "image/png" });

        expect(res.status).toBe(404);
        expect(mockedUpload).not.toHaveBeenCalled();
    });
});

describe("DELETE /categoryies/:id", () => {
    it("deletes the category and its asset", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const category = await makeCategory("Doomed");

        const res = await request(app).delete(`/categoryies/${category._id}`).set("Authorization", auth);

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ success: true, message: "Category deleted successfully" });
        expect(await Category.findById(category._id)).toBeNull();
        expect(mockedDestroy).toHaveBeenCalledWith(category.image?.id);
    });

    it("404s when it is already gone", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const res = await request(app).delete(`/categoryies/${new Types.ObjectId()}`).set("Authorization", auth);
        expect(res.status).toBe(404);
    });
});

/* -------------------------------------------------------------------------- */
/* Authorization - unchanged policy                                            */
/* -------------------------------------------------------------------------- */

describe("authorization", () => {
    it("keeps reads public and writes admin-only", async () => {
        const customer = await makeAuthedUser({ role: "customer" });
        const category = await makeCategory("Guarded");

        expect((await request(app).get("/categoryies")).status).toBe(200);
        expect((await request(app).get(`/categoryies/${category._id}`)).status).toBe(200);

        // unauthenticated
        expect((await request(app).post("/categoryies").field("name", "X")).status).toBe(401);
        expect((await request(app).patch(`/categoryies/${category._id}`).send({ name: "X" })).status).toBe(401);
        expect((await request(app).delete(`/categoryies/${category._id}`)).status).toBe(401);

        // authenticated but not an admin
        expect(
            (await request(app).post("/categoryies").set("Authorization", customer.auth).field("name", "X")).status
        ).toBe(403);
        expect(
            (await request(app).patch(`/categoryies/${category._id}`).set("Authorization", customer.auth).send({ name: "X" }))
                .status
        ).toBe(403);
        expect(
            (await request(app).delete(`/categoryies/${category._id}`).set("Authorization", customer.auth)).status
        ).toBe(403);

        // nothing was changed by any of the rejected attempts
        expect((await Category.findById(category._id))?.name).toBe("Guarded");
    });

    it("does not let the body claim ownership", async () => {
        const { auth, user } = await makeAuthedUser({ role: "admin" });

        const res = await request(app)
            .post("/categoryies")
            .set("Authorization", auth)
            .field("name", "Owned")
            .field("createdBy", String(new Types.ObjectId()))
            .attach("categoryImage", PNG, { filename: "o.png", contentType: "image/png" });

        expect(res.status).toBe(201);
        expect(String((await Category.findById(res.body.category._id))?.createdBy)).toBe(String(user._id));
    });
});
