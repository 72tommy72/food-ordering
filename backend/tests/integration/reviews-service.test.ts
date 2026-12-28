import { Types } from "mongoose";
import * as reviewsService from "../../src/modules/Reviews/reviews.service";
import { reviewsRepository } from "../../src/modules/Reviews/reviews.repository";
import { Review } from "../../src/modules/Reviews/reviews.model";
import { AppError } from "../../src/common/errors/app-error";
import { makeAuthedUser, makeProduct, makeRestaurant, makeBranch } from "../helpers/factories";

/**
 * Service tests cover the rules that are awkward to provoke over HTTP - the
 * duplicate race in particular. They assert outcomes (what was stored, what the
 * caller received), not which functions were called.
 */

describe("addReview - business rules", () => {
    it("refuses to review a product that does not exist, and writes nothing", async () => {
        const { user } = await makeAuthedUser();

        await expect(
            reviewsService.addReview(String(new Types.ObjectId()), String(user._id), { rating: 4 })
        ).rejects.toMatchObject({ statusCode: 404, code: "PRODUCT_NOT_FOUND" });

        expect(await Review.countDocuments({})).toBe(0);
    });

    it("stamps authorship from the caller, not from the payload", async () => {
        const product = await makeProduct();
        const { user } = await makeAuthedUser({ userName: "author" });

        const created = await reviewsService.addReview(String(product._id), String(user._id), { rating: 5 });

        expect(created.userId).toEqual({ _id: String(user._id), userName: "author" });
        expect(String((await Review.findById(created._id))?.userId)).toBe(String(user._id));
    });

    it("allows one review per user per product", async () => {
        const product = await makeProduct();
        const { user } = await makeAuthedUser();

        await reviewsService.addReview(String(product._id), String(user._id), { rating: 5 });
        await expect(
            reviewsService.addReview(String(product._id), String(user._id), { rating: 1 })
        ).rejects.toMatchObject({ statusCode: 409, code: "REVIEW_ALREADY_EXISTS" });

        expect(await Review.countDocuments({})).toBe(1);
    });

    it("lets different users review the same product", async () => {
        const product = await makeProduct();
        const a = await makeAuthedUser();
        const b = await makeAuthedUser();

        await reviewsService.addReview(String(product._id), String(a.user._id), { rating: 5 });
        await reviewsService.addReview(String(product._id), String(b.user._id), { rating: 1 });

        expect(await Review.countDocuments({ productId: product._id })).toBe(2);
    });

    it("lets one user review different products", async () => {
        const first = await makeProduct();
        const second = await makeProduct();
        const { user } = await makeAuthedUser();

        await reviewsService.addReview(String(first._id), String(user._id), { rating: 5 });
        await reviewsService.addReview(String(second._id), String(user._id), { rating: 3 });

        expect(await Review.countDocuments({ userId: user._id })).toBe(2);
    });

    /**
     * The defect this migration fixed. The duplicate guard is a read followed by a
     * write, so two concurrent requests can both pass the read. Before the catch
     * was added the second one surfaced the raw duplicate-key error as
     * DUPLICATE_KEY, giving two different codes for one situation. Reproduced here
     * by forcing the read to miss, which is exactly what the race does.
     */
    it("answers REVIEW_ALREADY_EXISTS even when the duplicate check is raced", async () => {
        const product = await makeProduct();
        const { user } = await makeAuthedUser();
        await reviewsService.addReview(String(product._id), String(user._id), { rating: 5 });

        const blindGuard = jest
            .spyOn(reviewsRepository, "findByProductAndUser")
            .mockResolvedValueOnce(null);

        await expect(
            reviewsService.addReview(String(product._id), String(user._id), { rating: 1 })
        ).rejects.toMatchObject({ statusCode: 409, code: "REVIEW_ALREADY_EXISTS" });

        expect(await Review.countDocuments({})).toBe(1);
        blindGuard.mockRestore();
    });
});

describe("updateReview / deleteReview - ownership", () => {
    const setup = async () => {
        const product = await makeProduct();
        const owner = await makeAuthedUser();
        const stranger = await makeAuthedUser();
        const review = await reviewsService.addReview(String(product._id), String(owner.user._id), {
            rating: 5,
            comment: "mine",
        });
        return { review, owner, stranger };
    };

    it("applies only the supplied fields", async () => {
        const { review, owner } = await setup();
        const updated = await reviewsService.updateReview(review._id, String(owner.user._id), { rating: 2 });

        expect(updated).toMatchObject({ rating: 2, comment: "mine" });
    });

    it("can clear a comment with an empty string", async () => {
        const { review, owner } = await setup();
        const updated = await reviewsService.updateReview(review._id, String(owner.user._id), { comment: "" });

        expect(updated.comment).toBe("");
        expect(updated.rating).toBe(5);
    });

    it("reports a stranger's review as not found rather than forbidden", async () => {
        const { review, stranger } = await setup();

        await expect(
            reviewsService.updateReview(review._id, String(stranger.user._id), { rating: 1 })
        ).rejects.toMatchObject({ statusCode: 404, code: "REVIEW_NOT_FOUND" });

        await expect(
            reviewsService.deleteReview(review._id, String(stranger.user._id))
        ).rejects.toBeInstanceOf(AppError);

        expect((await Review.findById(review._id))?.rating).toBe(5);
    });

    it("deletes the owner's own review", async () => {
        const { review, owner } = await setup();
        await reviewsService.deleteReview(review._id, String(owner.user._id));
        expect(await Review.findById(review._id)).toBeNull();
    });
});

describe("listProductReviews", () => {
    it("returns every review of the product, mapped and newest first", async () => {
        const product = await makeProduct();
        const a = await makeAuthedUser();
        const b = await makeAuthedUser();

        await reviewsService.addReview(String(product._id), String(a.user._id), { rating: 1 });
        await new Promise((r) => setTimeout(r, 10));
        await reviewsService.addReview(String(product._id), String(b.user._id), { rating: 5 });

        const reviews = await reviewsService.listProductReviews(String(product._id));

        expect(reviews.map((r) => r.rating)).toEqual([5, 1]);
        expect(reviews[0]).not.toHaveProperty("__v");
        expect(reviews[0].userId).toMatchObject({ userName: expect.any(String) });
    });

    it("returns an empty list rather than failing for a product with no reviews", async () => {
        const product = await makeProduct();
        expect(await reviewsService.listProductReviews(String(product._id))).toEqual([]);
    });

    it("404s a product customers cannot see (unknown, or of an unlisted restaurant)", async () => {
        await expect(reviewsService.listProductReviews(String(new Types.ObjectId()))).rejects.toMatchObject({ statusCode: 404 });
        const hidden = await makeRestaurant({ isActive: false });
        const product = await makeProduct({ branchId: (await makeBranch({ restaurantId: hidden._id as Types.ObjectId }))._id as Types.ObjectId });
        await expect(reviewsService.listProductReviews(String(product._id))).rejects.toMatchObject({ code: "PRODUCT_NOT_FOUND" });
    });
});
