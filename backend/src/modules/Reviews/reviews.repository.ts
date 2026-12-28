import { Types } from "mongoose";
import { FilterQuery } from "mongoose";
import { IReview, Review } from "./reviews.model";
import { ListManagedReviewsQuery, ReviewCreateAttributes, ReviewUpdateAttributes } from "./reviews.types";
import { Page, buildPaginationMeta, skipFor } from "../../common/http/pagination";

/**
 * The only Reviews layer that talks to Mongoose.
 *
 * Two things make this repository different from Product's, and both come from
 * the module rather than from taste:
 *
 *  - there is no `findById`. Reviews are never read by id on their own; the two
 *    id-addressed operations are update and delete, and both must be scoped to
 *    the owner. Exposing an unscoped `findById` would invite a caller to read a
 *    review first and check ownership afterwards, which is the mistake the
 *    ownership-in-the-filter design exists to prevent.
 *  - there is no paging. `findByProduct` returns the whole list, because that is
 *    what the endpoint has always done - see the note in the service.
 *
 * Everything comes back as a plain object: the schema declares no methods, no
 * virtuals and no hooks, so nothing downstream needs a hydrated document.
 */

/** A review author after `populate` replaced the reference with the document. */
export interface ReviewAuthor {
    _id: Types.ObjectId;
    userName: string;
}

/** A review as it comes back from this repository: plain, author possibly populated. */
export interface ReviewRecord {
    _id: Types.ObjectId;
    productId: Types.ObjectId;
    userId?: Types.ObjectId | ReviewAuthor | null;
    rating: number;
    comment?: string;
    isHidden?: boolean;
    hiddenAt?: Date;
    createdAt: Date;
    updatedAt: Date;
}

/**
 * `.lean()` returns `FlattenMaps<IReview>`, whose `userId` type cannot express
 * "may have been replaced by a populated document". This one cast, in one place,
 * is that knowledge - it is not a way to silence the compiler elsewhere.
 */
const asRecord = (doc: unknown): ReviewRecord => doc as ReviewRecord;
const asRecords = (docs: unknown[]): ReviewRecord[] => docs as ReviewRecord[];

/** Only the author's display name is ever rendered, so only the name is fetched. */
const AUTHOR_PROJECTION = "userName";

/** Newest first. Fixed, not client-controlled - the endpoint takes no sort parameter. */
const NEWEST_FIRST = { createdAt: -1 } as const;

export const reviewsRepository = {
    /** Every review of one product, newest first, with the author's name resolved. */
    async findByProduct(productId: string): Promise<ReviewRecord[]> {
        const docs = await Review.find({ productId: new Types.ObjectId(productId), isHidden: { $ne: true } })
            .populate("userId", AUTHOR_PROJECTION)
            .sort(NEWEST_FIRST)
            .lean();
        return asRecords(docs);
    },

    /** The duplicate guard: has this user already reviewed this product? */
    async findByProductAndUser(productId: string, userId: string): Promise<ReviewRecord | null> {
        const found = await Review.findOne({
            productId: new Types.ObjectId(productId),
            userId: new Types.ObjectId(userId),
        }).lean();
        return found ? asRecord(found) : null;
    },

    async create(attributes: ReviewCreateAttributes): Promise<ReviewRecord> {
        const created = await Review.create({
            productId: new Types.ObjectId(attributes.productId),
            userId: new Types.ObjectId(attributes.userId),
            rating: attributes.rating,
            comment: attributes.comment,
        });
        // Populated here as well, so `userId` has the same shape on every endpoint.
        // Before this, create answered with a bare id string while the list
        // endpoint answered with an object.
        await created.populate("userId", AUTHOR_PROJECTION);
        return asRecord(created.toObject());
    },

    /**
     * Ownership is part of the filter, not a check the caller could forget: a
     * review belonging to someone else simply does not match, so the API cannot
     * leak "this exists but is not yours".
     */
    async updateOwned(
        reviewId: string,
        userId: string,
        attributes: ReviewUpdateAttributes
    ): Promise<ReviewRecord | null> {
        const updated = await Review.findOneAndUpdate(
            { _id: new Types.ObjectId(reviewId), userId: new Types.ObjectId(userId) },
            { $set: attributes },
            { new: true, runValidators: true }
        )
            .populate("userId", AUTHOR_PROJECTION)
            .lean();
        return updated ? asRecord(updated) : null;
    },

    /** Same ownership rule as `updateOwned`, for the same reason. */
    async deleteOwned(reviewId: string, userId: string): Promise<ReviewRecord | null> {
        const deleted = await Review.findOneAndDelete({
            _id: new Types.ObjectId(reviewId),
            userId: new Types.ObjectId(userId),
        }).lean();
        return deleted ? asRecord(deleted) : null;
    },

    /** The ratings that count: visible reviews of one product. */
    async visibleRatings(productId: string): Promise<number[]> {
        const docs = await Review.find({ productId: new Types.ObjectId(String(productId)), isHidden: { $ne: true } })
            .select("rating")
            .lean();
        return docs.map((d) => d.rating);
    },

    /**
     * The operators' list. `productIds` is the caller's reach (undefined for an
     * administrator); newest first.
     */
    async findPage(query: ListManagedReviewsQuery, productIds?: string[]): Promise<Page<ReviewRecord>> {
        const filter: FilterQuery<IReview> = {};
        if (productIds !== undefined) {
            const reach = query.productId ? productIds.filter((id) => id === query.productId) : productIds;
            filter.productId = { $in: reach.map((id) => new Types.ObjectId(id)) };
        } else if (query.productId) {
            filter.productId = new Types.ObjectId(query.productId);
        }
        if (query.rating !== undefined) filter.rating = query.rating;
        if (query.isHidden !== undefined) filter.isHidden = query.isHidden ? true : { $ne: true };

        const params = { page: query.page, limit: query.limit };
        const [docs, total] = await Promise.all([
            Review.find(filter)
                .populate("userId", AUTHOR_PROJECTION)
                .sort({ createdAt: -1, _id: -1 })
                .skip(skipFor(params))
                .limit(params.limit)
                .lean(),
            Review.countDocuments(filter),
        ]);
        return { items: asRecords(docs), meta: buildPaginationMeta(params, total) };
    },

    async setHidden(reviewId: string, isHidden: boolean): Promise<ReviewRecord | null> {
        if (!Types.ObjectId.isValid(reviewId)) return null;
        const update = isHidden ? { $set: { isHidden: true, hiddenAt: new Date() } } : { $set: { isHidden: false }, $unset: { hiddenAt: 1 } };
        const updated = await Review.findOneAndUpdate({ _id: new Types.ObjectId(reviewId) }, update, { new: true })
            .populate("userId", AUTHOR_PROJECTION)
            .lean();
        return updated ? asRecord(updated) : null;
    },
};

export type ReviewsRepository = typeof reviewsRepository;
