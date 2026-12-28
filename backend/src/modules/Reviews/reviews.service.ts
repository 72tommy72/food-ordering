import { reviewsRepository } from "./reviews.repository";
import { toManagedReviewResponse, toReviewResponse, toReviewResponseList } from "./reviews.mapper";
import {
    CreateReviewInput,
    ListManagedReviewsQuery,
    ManagedReviewResponse,
    ReviewResponse,
    ReviewUpdateAttributes,
    UpdateReviewInput,
} from "./reviews.types";
import { productRepository } from "../Product/product.repository";
import { restaurantRepository } from "../Restaurant/restaurant.repository";
import { branchScope } from "../Restaurant/restaurant.service";
import { recordAudit } from "../Audit/audit.service";
import { AppError } from "../../common/errors/app-error";
import { PaginationMeta } from "../../common/http/pagination";
import { Actor } from "../../common/types/actor";
import logger from "../../utils/logger";

/**
 * Reviews business layer.
 *
 * Knows nothing about Express (no req/res) and nothing about Mongoose (no
 * queries, no documents, no ObjectIds) - it composes the repository, the module's
 * rules, and hands back the API contract.
 *
 *  - The public list is NOT paginated: every VISIBLE review of one product plus
 *    a `count`, newest first - consumed whole by the product page.
 *  - Every change to a review (create, edit, delete, hide, show) re-folds the
 *    product's rating and its restaurant's from the visible reviews, so an
 *    aggregate can never drift from the reviews it summarises.
 *  - Ownership lives in the repository's filter: another user's review answers
 *    404, exactly like one that does not exist.
 */

const roundRating = (value: number): number => Math.round(value * 10) / 10;

/**
 * Recomputes the product's rating from its visible reviews, then the
 * restaurant's from its products. Best-effort by design: the review itself is
 * already written, and a failed fold is logged and repaired by the next change
 * rather than failing a customer's request.
 */
export async function refreshRatings(productId: string): Promise<void> {
    try {
        const ratings = await reviewsRepository.visibleRatings(productId);
        const count = ratings.length;
        const average = count ? roundRating(ratings.reduce((sum, r) => sum + r, 0) / count) : 0;
        await productRepository.setRating(productId, average, count);

        const product = await productRepository.findById(productId);
        if (!product?.branchId) return;
        const branch = await restaurantRepository.findBranchById(String(product.branchId));
        if (!branch) return;
        const branches = await restaurantRepository.findBranchesFor(String(branch.restaurantId));
        const products = await productRepository.ratingsForBranches(branches.map((b) => String(b._id)));
        const total = products.reduce((n, p) => n + p.ratingCount, 0);
        const weighted = products.reduce((sum, p) => sum + p.ratingAverage * p.ratingCount, 0);
        await restaurantRepository.setRating(String(branch.restaurantId), total ? roundRating(weighted / total) : 0, total);
    } catch (error) {
        logger.warn(`Rating refresh for product ${productId} failed: ${(error as Error).message}`);
    }
}

/** A product customers can see - on a listed restaurant's menu - or 404. */
async function assertVisibleProduct(productId: string) {
    const product = await productRepository.findById(productId);
    const listed = product ? await restaurantRepository.findListedBranchIds() : [];
    if (!product || !listed.includes(String(product.branchId))) {
        throw AppError.notFound("Product not found", "PRODUCT_NOT_FOUND");
    }
    return product;
}

/** Anyone may read the visible reviews of a product customers can see. */
export async function listProductReviews(productId: string): Promise<ReviewResponse[]> {
    await assertVisibleProduct(productId);
    const reviews = await reviewsRepository.findByProduct(productId);
    return toReviewResponseList(reviews);
}

/**
 * The product must exist, one review per user per product, and authorship comes
 * from the authenticated user - never from the request. The duplicate guard is
 * belt-and-braces: the lookup produces `REVIEW_ALREADY_EXISTS` on the ordinary
 * path, and the catch closes the race between that lookup and the write.
 */
export async function addReview(productId: string, userId: string, input: CreateReviewInput): Promise<ReviewResponse> {
    await assertVisibleProduct(productId);

    const alreadyReviewed = await reviewsRepository.findByProductAndUser(productId, userId);
    if (alreadyReviewed) {
        throw AppError.conflict("You have already reviewed this product", "REVIEW_ALREADY_EXISTS");
    }

    let review;
    try {
        review = await reviewsRepository.create({ productId, userId, rating: input.rating, comment: input.comment });
    } catch (error) {
        if ((error as { code?: number }).code === 11000) {
            throw AppError.conflict("You have already reviewed this product", "REVIEW_ALREADY_EXISTS");
        }
        throw error;
    }
    await refreshRatings(productId);
    return toReviewResponse(review);
}

export async function updateReview(reviewId: string, userId: string, input: UpdateReviewInput): Promise<ReviewResponse> {
    const attributes: ReviewUpdateAttributes = {};
    if (input.rating !== undefined) attributes.rating = input.rating;
    if (input.comment !== undefined) attributes.comment = input.comment;

    const review = await reviewsRepository.updateOwned(reviewId, userId, attributes);
    if (!review) throw AppError.notFound("Review not found", "REVIEW_NOT_FOUND");
    if (attributes.rating !== undefined) await refreshRatings(String(review.productId));
    return toReviewResponse(review);
}

export async function deleteReview(reviewId: string, userId: string): Promise<void> {
    const deleted = await reviewsRepository.deleteOwned(reviewId, userId);
    if (!deleted) throw AppError.notFound("Review not found", "REVIEW_NOT_FOUND");
    await refreshRatings(String(deleted.productId));
}

/* -------------------------------------------------------------- moderation */

/**
 * Reviews for operators: every review for an administrator; for a vendor, the
 * reviews of products in the branches they own (hidden ones included, so a
 * vendor can see what was moderated).
 */
export async function listManagedReviews(
    actor: Actor,
    query: ListManagedReviewsQuery
): Promise<{ reviews: ManagedReviewResponse[]; pagination: PaginationMeta }> {
    const scope = await branchScope(actor, "operate");
    const productIds = scope === undefined ? undefined : await productRepository.findIdsByBranches(scope);
    const page = await reviewsRepository.findPage(query, productIds);

    const products = await productRepository.findManyByIds([...new Set(page.items.map((r) => String(r.productId)))]);
    const byId = new Map(products.map((p) => [String(p._id), p]));
    return {
        reviews: page.items.map((r) => toManagedReviewResponse(r, byId.get(String(r.productId)))),
        pagination: page.meta,
    };
}

/** An administrator hides or restores a review; the ratings are re-folded either way. */
export async function setReviewHidden(
    actor: Actor,
    reviewId: string,
    isHidden: boolean
): Promise<{ message: string; review: ManagedReviewResponse }> {
    const review = await reviewsRepository.setHidden(reviewId, isHidden);
    if (!review) throw AppError.notFound("Review not found", "REVIEW_NOT_FOUND");
    await refreshRatings(String(review.productId));
    await recordAudit(actor, isHidden ? "review.hide" : "review.show", "review", reviewId, ["isHidden"]);
    const [product] = await productRepository.findManyByIds([String(review.productId)]);
    return {
        message: isHidden ? "Review hidden" : "Review restored",
        review: toManagedReviewResponse(review, product),
    };
}
