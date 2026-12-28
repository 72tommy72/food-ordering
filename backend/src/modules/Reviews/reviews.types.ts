/* -------------------------------------------------------------------------- */
/* Inputs - what the application accepts                                       */
/* -------------------------------------------------------------------------- */

export interface CreateReviewInput {
    rating: number;
    comment?: string;
}

/** Both fields optional - a PATCH may carry either or both. */
export type UpdateReviewInput = Partial<CreateReviewInput>;

/* -------------------------------------------------------------------------- */
/* Outputs - the API contract                                                  */
/* -------------------------------------------------------------------------- */

/** Only the display name is ever rendered, so only the display name is fetched. */
export interface ReviewAuthorResponse {
    _id: string;
    userName: string;
}

/**
 * What clients receive.
 *
 * Deliberately close to the stored document, because this phase refactors
 * architecture rather than redesigning the API: `_id` is not renamed, `productId`
 * stays a bare id string (it has never been populated - the caller already knows
 * which product it asked about), and the timestamps keep their names.
 *
 * Two things change, and both fix a defect the baseline capture proved:
 *  - `__v` is gone. It was published on every review, from all three endpoints.
 *  - `userId` is now the same shape everywhere. GET returned `{ _id, userName }`
 *    while POST and PATCH returned a bare id string, so no client could read the
 *    author with one code path.
 */
export interface ReviewResponse {
    _id: string;
    productId: string;
    userId: ReviewAuthorResponse | null;
    rating: number;
    comment?: string;
    createdAt: string;
    updatedAt: string;
}

/* -------------------------------------------------------------------------- */
/* Persistence-facing shapes                                                   */
/* -------------------------------------------------------------------------- */

/**
 * What the repository is asked to write. Ids are plain strings here on purpose:
 * turning them into ObjectIds is a persistence concern, so it happens inside the
 * repository and no Mongoose type reaches the service or the controller.
 */
export interface ReviewCreateAttributes {
    productId: string;
    userId: string;
    rating: number;
    comment?: string;
}

/** What the repository writes on update - only the keys actually supplied. */
export type ReviewUpdateAttributes = Partial<Pick<ReviewCreateAttributes, "rating" | "comment">>;

/* -------------------------------------------------------------------------- */
/* Moderation                                                                  */
/* -------------------------------------------------------------------------- */

export interface ListManagedReviewsQuery {
    page: number;
    limit: number;
    productId?: string;
    rating?: number;
    isHidden?: boolean;
    /** Resolved by the service from the caller: the branches whose reviews they may read. */
    branchIds?: string[];
}

/** A review as operators see it: the public shape plus its moderation state and product. */
export interface ManagedReviewResponse extends ReviewResponse {
    isHidden: boolean;
    hiddenAt?: string;
    product: { _id: string; name: string; branchId: string } | null;
}
