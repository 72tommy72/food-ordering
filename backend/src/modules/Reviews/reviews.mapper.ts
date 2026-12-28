import { ReviewAuthor, ReviewRecord } from "./reviews.repository";
import { ManagedReviewResponse, ReviewAuthorResponse, ReviewResponse } from "./reviews.types";

/**
 * Turns a stored review into the API contract.
 *
 * It exists because the baseline capture proved the stored document and the
 * contract had drifted apart: `__v` was published on all three review-returning
 * endpoints, and `userId` came back as `{ _id, userName }` from the list but as a
 * bare id string from create and update. Mapping in one place makes the response
 * shape a decision rather than a side effect of whichever query happened to run.
 */

const isPopulatedAuthor = (value: ReviewRecord["userId"]): value is ReviewAuthor =>
    typeof value === "object" && value !== null && "userName" in value;

const toAuthorResponse = (value: ReviewRecord["userId"]): ReviewAuthorResponse | null => {
    if (!value) return null;
    // Not populated, or the account was deleted: the id may be known but the name
    // is not, and inventing one would be worse than saying so.
    if (!isPopulatedAuthor(value)) return null;
    return { _id: String(value._id), userName: value.userName };
};

export const toReviewResponse = (record: ReviewRecord): ReviewResponse => ({
    _id: String(record._id),
    productId: String(record.productId),
    userId: toAuthorResponse(record.userId),
    rating: record.rating,
    // `comment` is optional on the schema. Left as-is rather than defaulted to "":
    // an absent comment serialises to an absent key, which is exactly what the
    // endpoint returned before this migration.
    comment: record.comment,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
});

export const toReviewResponseList = (records: ReviewRecord[]): ReviewResponse[] =>
    records.map(toReviewResponse);

export const toManagedReviewResponse = (
    record: ReviewRecord,
    product: { _id: unknown; name: string; branchId: unknown } | undefined
): ManagedReviewResponse => ({
    ...toReviewResponse(record),
    isHidden: record.isHidden === true,
    ...(record.hiddenAt ? { hiddenAt: record.hiddenAt.toISOString() } : {}),
    product: product ? { _id: String(product._id), name: product.name, branchId: String(product.branchId) } : null,
});
