import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Review } from "../../src/modules/Reviews/reviews.model";
import { makeAuthedUser, makeProduct } from "../helpers/factories";

describe("reviews CRUD (BUG-10)", () => {
    it("creates a review - the old code threw before reaching the database", async () => {
        const { auth, user } = await makeAuthedUser();
        const product = await makeProduct();

        const res = await request(app)
            .post(`/reviews/product/${product._id}`)
            .set("Authorization", auth)
            .send({ rating: 5, comment: "Great" });

        expect(res.status).toBe(201);
        expect(res.body.review).toMatchObject({ rating: 5, comment: "Great" });

        // Stored with the real schema fields, not Prisma's { data: {...} } shape
        // and not the non-existent `serviceId`.
        const stored = await Review.findById(res.body.review._id);
        expect(String(stored?.productId)).toBe(String(product._id));
        expect(String(stored?.userId)).toBe(String(user._id));
        expect(stored?.rating).toBe(5);
    });

    it("lists the reviews of a product", async () => {
        const a = await makeAuthedUser();
        const b = await makeAuthedUser();
        const product = await makeProduct();

        await request(app).post(`/reviews/product/${product._id}`).set("Authorization", a.auth).send({ rating: 4 });
        await request(app).post(`/reviews/product/${product._id}`).set("Authorization", b.auth).send({ rating: 2 });

        const res = await request(app).get(`/reviews/product/${product._id}`);

        expect(res.status).toBe(200);
        expect(res.body.count).toBe(2);
        expect(res.body.reviews.map((r: { rating: number }) => r.rating).sort()).toEqual([2, 4]);
    });

    it("rejects a second review of the same product by the same user", async () => {
        const { auth } = await makeAuthedUser();
        const product = await makeProduct();

        await request(app).post(`/reviews/product/${product._id}`).set("Authorization", auth).send({ rating: 5 });
        const again = await request(app)
            .post(`/reviews/product/${product._id}`)
            .set("Authorization", auth)
            .send({ rating: 1 });

        expect(again.status).toBe(409);
        expect(again.body.error.code).toBe("REVIEW_ALREADY_EXISTS");
    });

    it("404s when reviewing a product that does not exist", async () => {
        const { auth } = await makeAuthedUser();
        const res = await request(app)
            .post(`/reviews/product/64b7f1f1f1f1f1f1f1f1f1f1`)
            .set("Authorization", auth)
            .send({ rating: 3 });

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe("PRODUCT_NOT_FOUND");
    });

    it("rejects an out-of-range rating with 422", async () => {
        const { auth } = await makeAuthedUser();
        const product = await makeProduct();
        const res = await request(app)
            .post(`/reviews/product/${product._id}`)
            .set("Authorization", auth)
            .send({ rating: 9 });

        expect(res.status).toBe(422);
        expect(res.body.error.code).toBe("VALIDATION_ERROR");
    });
});

describe("SEC-02 - review ownership", () => {
    const setup = async () => {
        const userA = await makeAuthedUser();
        const userB = await makeAuthedUser();
        const product = await makeProduct();

        const created = await request(app)
            .post(`/reviews/product/${product._id}`)
            .set("Authorization", userA.auth)
            .send({ rating: 5, comment: "A's review" });

        return { userA, userB, reviewId: created.body.review._id as string };
    };

    it("User A can update their own review", async () => {
        const { userA, reviewId } = await setup();
        const res = await request(app)
            .patch(`/reviews/${reviewId}`)
            .set("Authorization", userA.auth)
            .send({ rating: 3 });

        expect(res.status).toBe(200);
        expect(res.body.review.rating).toBe(3);
    });

    it("User A CANNOT update User B's review", async () => {
        const { userB, reviewId } = await setup();
        const res = await request(app)
            .patch(`/reviews/${reviewId}`)
            .set("Authorization", userB.auth)
            .send({ rating: 1 });

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe("REVIEW_NOT_FOUND");

        // and the review is untouched
        const stored = await Review.findById(reviewId);
        expect(stored?.rating).toBe(5);
    });

    it("User A CANNOT delete User B's review", async () => {
        const { userB, reviewId } = await setup();
        const res = await request(app).delete(`/reviews/${reviewId}`).set("Authorization", userB.auth);

        expect(res.status).toBe(404);
        expect(await Review.findById(reviewId)).not.toBeNull();
    });

    it("User A can delete their own review", async () => {
        const { userA, reviewId } = await setup();
        const res = await request(app).delete(`/reviews/${reviewId}`).set("Authorization", userA.auth);

        expect(res.status).toBe(200);
        expect(await Review.findById(reviewId)).toBeNull();
    });

    it("requires authentication for write operations", async () => {
        const { reviewId } = await setup();
        expect((await request(app).patch(`/reviews/${reviewId}`).send({ rating: 1 })).status).toBe(401);
        expect((await request(app).delete(`/reviews/${reviewId}`)).status).toBe(401);
    });
});

/* -------------------------------------------------------------------------- */
/* Added by the Phase 2C migration                                             */
/* -------------------------------------------------------------------------- */

describe("response contract", () => {
    const create = async () => {
        const { auth, user } = await makeAuthedUser({ userName: "reviewer" });
        const product = await makeProduct();
        const res = await request(app)
            .post(`/reviews/product/${product._id}`)
            .set("Authorization", auth)
            .send({ rating: 4, comment: "Solid" });
        return { auth, user, product, res };
    };

    /**
     * Both defects the pre-migration baseline capture proved. `__v` was published
     * from all three review-returning endpoints, and `userId` came back as an
     * object from the list but as a bare id string from create and update.
     */
    it("never publishes __v, on any endpoint", async () => {
        const { auth, product, res } = await create();
        const list = await request(app).get(`/reviews/product/${product._id}`);
        const patched = await request(app)
            .patch(`/reviews/${res.body.review._id}`)
            .set("Authorization", auth)
            .send({ rating: 2 });

        expect(res.body.review).not.toHaveProperty("__v");
        expect(list.body.reviews[0]).not.toHaveProperty("__v");
        expect(patched.body.review).not.toHaveProperty("__v");
    });

    it("returns the author in the same shape from create, list and update", async () => {
        const { auth, user, product, res } = await create();
        const expected = { _id: String(user._id), userName: "reviewer" };

        const list = await request(app).get(`/reviews/product/${product._id}`);
        const patched = await request(app)
            .patch(`/reviews/${res.body.review._id}`)
            .set("Authorization", auth)
            .send({ rating: 2 });

        expect(res.body.review.userId).toEqual(expected);
        expect(list.body.reviews[0].userId).toEqual(expected);
        expect(patched.body.review.userId).toEqual(expected);
    });

    it("keeps the envelope it has always had", async () => {
        const { product, res } = await create();
        const list = await request(app).get(`/reviews/product/${product._id}`);

        expect(Object.keys(res.body).sort()).toEqual(["message", "review", "success"]);
        expect(Object.keys(list.body).sort()).toEqual(["count", "message", "reviews", "success"]);
        expect(list.body.count).toBe(1);
        expect(res.body.message).toBe("Review added successfully");
        expect(list.body.message).toBe("Reviews fetched successfully");
    });

    it("answers a delete with a message only, never the deleted review", async () => {
        const { auth, res } = await create();
        const deleted = await request(app)
            .delete(`/reviews/${res.body.review._id}`)
            .set("Authorization", auth);

        expect(Object.keys(deleted.body).sort()).toEqual(["message", "success"]);
        expect(deleted.body.message).toBe("Review deleted successfully");
    });

    it("leaves productId a plain id string - it is never populated", async () => {
        const { product, res } = await create();
        expect(res.body.review.productId).toBe(String(product._id));
    });

    /** The list is not paginated, and was not made paginated by this migration. */
    it("returns every review and ignores paging parameters", async () => {
        const product = await makeProduct();
        for (let i = 0; i < 3; i += 1) {
            const { auth } = await makeAuthedUser();
            await request(app).post(`/reviews/product/${product._id}`).set("Authorization", auth).send({ rating: 3 });
        }

        const paged = await request(app).get(`/reviews/product/${product._id}?page=2&limit=1`);

        expect(paged.status).toBe(200);
        expect(paged.body.count).toBe(3);
        expect(paged.body.reviews).toHaveLength(3);
        expect(paged.body).not.toHaveProperty("pagination");
    });

    it("answers 200 with an empty list for a product nobody has reviewed", async () => {
        const product = await makeProduct();
        const res = await request(app).get(`/reviews/product/${product._id}`);

        expect(res.status).toBe(200);
        expect(res.body.count).toBe(0);
        expect(res.body.reviews).toEqual([]);
    });
});

describe("hostile input", () => {
    it("rejects query operators in the product id instead of passing them to the database", async () => {
        for (const path of ["/reviews/product/not-an-id", "/reviews/product[$ne]/x"]) {
            expect((await request(app).get(path)).status).toBeGreaterThanOrEqual(400);
        }
        const injected = await request(app).get("/reviews/product/nope");
        expect(injected.status).toBe(422);
        expect(injected.body.error.code).toBe("VALIDATION_ERROR");
    });

    it("will not let a create set its own author or target product", async () => {
        const { auth, user } = await makeAuthedUser();
        const product = await makeProduct();
        const impostor = new Types.ObjectId();

        const res = await request(app)
            .post(`/reviews/product/${product._id}`)
            .set("Authorization", auth)
            .send({ rating: 5, userId: impostor, productId: impostor, _id: impostor, __v: 9 });

        expect(res.status).toBe(201);
        const stored = await Review.findById(res.body.review._id).lean();
        expect(String(stored?.userId)).toBe(String(user._id));
        expect(String(stored?.productId)).toBe(String(product._id));
        expect(await Review.findById(impostor)).toBeNull();
    });

    it("will not let an update reassign a review to another user or product", async () => {
        const { auth, user } = await makeAuthedUser();
        const product = await makeProduct();
        const impostor = new Types.ObjectId();

        const created = await request(app)
            .post(`/reviews/product/${product._id}`)
            .set("Authorization", auth)
            .send({ rating: 5 });

        const res = await request(app)
            .patch(`/reviews/${created.body.review._id}`)
            .set("Authorization", auth)
            .send({ rating: 2, userId: impostor, productId: impostor });

        expect(res.status).toBe(200);
        const stored = await Review.findById(created.body.review._id).lean();
        expect(stored?.rating).toBe(2);
        expect(String(stored?.userId)).toBe(String(user._id));
        expect(String(stored?.productId)).toBe(String(product._id));
    });

    it("never exposes the author's credentials alongside the review", async () => {
        const { auth } = await makeAuthedUser();
        const product = await makeProduct();
        await request(app).post(`/reviews/product/${product._id}`).set("Authorization", auth).send({ rating: 5 });

        const list = await request(app).get(`/reviews/product/${product._id}`);
        const author = list.body.reviews[0].userId;

        expect(Object.keys(author).sort()).toEqual(["_id", "userName"]);
        expect(author).not.toHaveProperty("password");
        expect(author).not.toHaveProperty("email");
        expect(author).not.toHaveProperty("role");
    });
});
