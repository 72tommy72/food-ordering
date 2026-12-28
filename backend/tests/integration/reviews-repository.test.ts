import { Types } from "mongoose";
import { reviewsRepository } from "../../src/modules/Reviews/reviews.repository";
import { Review } from "../../src/modules/Reviews/reviews.model";
import { makeAuthedUser, makeProduct } from "../helpers/factories";

/**
 * Tested against a real database, not a mock: the repository's whole job is to
 * produce correct queries, and a mock would only assert that the code calls the
 * functions it was written to call. Ownership scoping in particular is a
 * property of the query itself and cannot be verified any other way.
 */

const oid = (value: unknown) => new Types.ObjectId(String(value));

const seed = async (productId: unknown, userId: unknown, rating = 4, comment?: string) =>
    Review.create({ productId: oid(productId), userId: oid(userId), rating, comment });

describe("reviewsRepository.findByProduct", () => {
    it("returns the product's reviews newest first, with the author's name resolved", async () => {
        const product = await makeProduct();
        const a = await makeAuthedUser({ userName: "older" });
        const b = await makeAuthedUser({ userName: "newer" });

        await seed(product._id, a.user._id, 3);
        await new Promise((r) => setTimeout(r, 10));
        await seed(product._id, b.user._id, 5);

        const found = await reviewsRepository.findByProduct(String(product._id));

        expect(found).toHaveLength(2);
        expect(found[0].rating).toBe(5); // newest first
        expect(found[0].userId).toMatchObject({ userName: "newer" });
    });

    it("fetches only the author's name, never the credentials", async () => {
        const product = await makeProduct();
        const { user } = await makeAuthedUser();
        await seed(product._id, user._id);

        const [review] = await reviewsRepository.findByProduct(String(product._id));
        const author = review.userId as unknown as Record<string, unknown>;

        expect(Object.keys(author).sort()).toEqual(["_id", "userName"]);
        expect(author).not.toHaveProperty("password");
        expect(author).not.toHaveProperty("email");
    });

    it("returns an empty list for a product with no reviews", async () => {
        expect(await reviewsRepository.findByProduct(String(new Types.ObjectId()))).toEqual([]);
    });

    it("does not return another product's reviews", async () => {
        const mine = await makeProduct();
        const theirs = await makeProduct();
        const { user } = await makeAuthedUser();
        await seed(theirs._id, user._id);

        expect(await reviewsRepository.findByProduct(String(mine._id))).toEqual([]);
    });

    it("returns plain objects, not hydrated documents", async () => {
        const product = await makeProduct();
        const { user } = await makeAuthedUser();
        await seed(product._id, user._id);

        const [review] = await reviewsRepository.findByProduct(String(product._id));
        expect(review).not.toHaveProperty("save");
        expect(review).not.toHaveProperty("$__");
    });
});

describe("reviewsRepository.findByProductAndUser", () => {
    it("finds this user's review of this product and nobody else's", async () => {
        const product = await makeProduct();
        const mine = await makeAuthedUser();
        const other = await makeAuthedUser();
        await seed(product._id, mine.user._id, 2);

        expect(await reviewsRepository.findByProductAndUser(String(product._id), String(mine.user._id)))
            .toMatchObject({ rating: 2 });
        expect(await reviewsRepository.findByProductAndUser(String(product._id), String(other.user._id)))
            .toBeNull();
    });
});

describe("reviewsRepository.create", () => {
    it("persists the review and returns it with the author populated", async () => {
        const product = await makeProduct();
        const { user } = await makeAuthedUser({ userName: "writer" });

        const created = await reviewsRepository.create({
            productId: String(product._id),
            userId: String(user._id),
            rating: 5,
            comment: "Excellent",
        });

        expect(created.userId).toMatchObject({ userName: "writer" });
        expect(String((await Review.findById(created._id))?.productId)).toBe(String(product._id));
    });

    it("rejects a rating the schema refuses, writing nothing", async () => {
        const product = await makeProduct();
        const { user } = await makeAuthedUser();

        await expect(
            reviewsRepository.create({ productId: String(product._id), userId: String(user._id), rating: 9 })
        ).rejects.toThrow();
        expect(await Review.countDocuments({})).toBe(0);
    });
});

describe("reviewsRepository.updateOwned / deleteOwned", () => {
    const setup = async () => {
        const product = await makeProduct();
        const owner = await makeAuthedUser();
        const stranger = await makeAuthedUser();
        const review = await seed(product._id, owner.user._id, 5, "mine");
        return { review, owner, stranger };
    };

    it("updates the owner's review and returns the new state with the author populated", async () => {
        const { review, owner } = await setup();
        const updated = await reviewsRepository.updateOwned(String(review._id), String(owner.user._id), {
            rating: 2,
        });

        expect(updated?.rating).toBe(2);
        expect(updated?.comment).toBe("mine");
        expect(updated?.userId).toMatchObject({ userName: expect.any(String) });
    });

    it("returns null - not the review - for a stranger, and changes nothing", async () => {
        const { review, stranger } = await setup();

        expect(await reviewsRepository.updateOwned(String(review._id), String(stranger.user._id), { rating: 1 }))
            .toBeNull();
        expect((await Review.findById(review._id))?.rating).toBe(5);
    });

    it("enforces schema validators on update", async () => {
        const { review, owner } = await setup();
        await expect(
            reviewsRepository.updateOwned(String(review._id), String(owner.user._id), { rating: 0 })
        ).rejects.toThrow();
        expect((await Review.findById(review._id))?.rating).toBe(5);
    });

    it("deletes the owner's review and returns what was removed", async () => {
        const { review, owner } = await setup();
        expect(await reviewsRepository.deleteOwned(String(review._id), String(owner.user._id)))
            .toMatchObject({ rating: 5 });
        expect(await Review.findById(review._id)).toBeNull();
    });

    it("will not delete a stranger's review", async () => {
        const { review, stranger } = await setup();
        expect(await reviewsRepository.deleteOwned(String(review._id), String(stranger.user._id))).toBeNull();
        expect(await Review.findById(review._id)).not.toBeNull();
    });

    it("returns null for a review that does not exist", async () => {
        const { owner } = await setup();
        expect(await reviewsRepository.updateOwned(String(new Types.ObjectId()), String(owner.user._id), { rating: 1 }))
            .toBeNull();
        expect(await reviewsRepository.deleteOwned(String(new Types.ObjectId()), String(owner.user._id))).toBeNull();
    });
});
