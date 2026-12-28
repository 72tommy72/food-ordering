import { failure, op, pagingQuery, paginationExample } from './builder';

/**
 * Matches the routes as they are actually registered — a correspondence now
 * enforced by `tests/unit/reviews-docs.test.ts` rather than by hand.
 *
 * The paths were corrected in Phase 1 (all four operations used to be documented
 * on `/reviews/{id}` even though `id` meant a product on two of them). What the
 * Phase 2C migration adds here are the response shapes, which were never
 * documented at all — including the one field whose shape changed: `userId` is
 * now the same object on every endpoint, where create and update used to answer
 * with a bare id string.
 */
const reviewExample = {
    _id: '665f2c3d9a3e4d0012ab56ef',
    productId: '665f1b2c9a3e4d0012ab34cd',
    userId: { _id: '665f1a119a3e4d0012ab3400', userName: 'amina' },
    rating: 4,
    comment: 'Arrived hot, would order again.',
    createdAt: '2026-03-01T10:00:00.000Z',
    updatedAt: '2026-03-01T10:00:00.000Z',
};

const ratingField = { type: 'integer', minimum: 1, maximum: 5 };
const commentField = { type: 'string', maxLength: 500, description: 'Optional. Send "" to clear it.' };

export const reviewDocs = {
    '/reviews/product/{productId}': {
        get: {
            tags: ['Reviews'],
            summary: 'List the reviews of a product',
            description:
                'Returns every visible review of the product (hidden ones are left out), newest first, with a `count`. Deliberately ' +
                'not paginated and not sortable: the list belongs to one product and is consumed ' +
                'whole. `page`, `limit` and `sort` are stripped rather than acted on.',
            security: [],
            parameters: [
                {
                    name: 'productId',
                    in: 'path',
                    required: true,
                    schema: { type: 'string' },
                    description: 'Product ID',
                },
            ],
            responses: {
                200: {
                    description: 'Reviews retrieved successfully. An unreviewed product returns count 0, not 404.',
                    content: {
                        'application/json': {
                            example: {
                                success: true,
                                message: 'Reviews fetched successfully',
                                count: 1,
                                reviews: [reviewExample],
                            },
                        },
                    },
                },
                422: { description: 'Invalid product id' },
            },
        },

        post: {
            tags: ['Reviews'],
            summary: 'Review a product (one review per user per product)',
            description:
                'Customers only. Authorship is taken from the token; a `userId` in the body is ignored. ' +
                'The product and restaurant ratings are recomputed from visible reviews on every change.',
            security: [{ bearerAuth: [] }],
            parameters: [
                {
                    name: 'productId',
                    in: 'path',
                    required: true,
                    schema: { type: 'string' },
                    description: 'Product ID to review',
                },
            ],
            requestBody: {
                required: true,
                content: {
                    'application/json': {
                        schema: {
                            type: 'object',
                            required: ['rating'],
                            properties: { rating: ratingField, comment: commentField },
                        },
                        example: { rating: 4, comment: 'Great product!' },
                    },
                },
            },
            responses: {
                201: {
                    description: 'Review added successfully',
                    content: {
                        'application/json': {
                            example: {
                                success: true,
                                message: 'Review added successfully',
                                review: reviewExample,
                            },
                        },
                    },
                },
                401: { description: 'Unauthenticated' },
                403: { description: 'Not a customer account (FORBIDDEN)' },
                404: { description: 'Product not found (PRODUCT_NOT_FOUND)' },
                409: { description: 'You have already reviewed this product (REVIEW_ALREADY_EXISTS)' },
                422: { description: 'Validation error' },
            },
        },
    },

    '/reviews/{id}': {
        patch: {
            tags: ['Reviews'],
            summary: 'Update your own review',
            description:
                'Send a new rating, a new comment, or both; sending neither is rejected 422. ' +
                'A review belonging to another user answers 404 rather than 403, so the API does ' +
                'not confirm that someone else\'s review exists.',
            security: [{ bearerAuth: [] }],
            parameters: [
                {
                    name: 'id',
                    in: 'path',
                    required: true,
                    schema: { type: 'string' },
                    description: 'Review ID',
                },
            ],
            requestBody: {
                required: true,
                content: {
                    'application/json': {
                        schema: {
                            type: 'object',
                            minProperties: 1,
                            properties: { rating: ratingField, comment: commentField },
                        },
                        example: { rating: 5, comment: 'Updated review comment' },
                    },
                },
            },
            responses: {
                200: {
                    description: 'Review updated successfully',
                    content: {
                        'application/json': {
                            example: {
                                success: true,
                                message: 'Review updated successfully',
                                review: reviewExample,
                            },
                        },
                    },
                },
                401: { description: 'Unauthenticated' },
                404: { description: 'Review not found, or not yours (REVIEW_NOT_FOUND)' },
                422: { description: 'Validation error, or nothing to change' },
            },
        },

        delete: {
            tags: ['Reviews'],
            summary: 'Delete your own review',
            description: 'A review belonging to another user answers 404.',
            security: [{ bearerAuth: [] }],
            parameters: [
                {
                    name: 'id',
                    in: 'path',
                    required: true,
                    schema: { type: 'string' },
                    description: 'Review ID',
                },
            ],
            responses: {
                200: {
                    description: 'Review deleted successfully. The deleted review is not returned.',
                    content: {
                        'application/json': {
                            example: { success: true, message: 'Review deleted successfully' },
                        },
                    },
                },
                401: { description: 'Unauthenticated' },
                404: { description: 'Review not found, or not yours' },
            },
        },
    },

    '/reviews/manage': {
        get: op({
            tag: 'Reviews',
            summary: 'Reviews for moderation',
            description:
                'Administrators see every review; a vendor sees the reviews of products in the branches they own. ' +
                'Hidden reviews are included (with `isHidden: true`) and each carries the product it is about.',
            roles: ['admin', 'vendor'],
            query: [
                ...pagingQuery(),
                { name: 'productId', schema: { type: 'string' } },
                { name: 'rating', schema: { type: 'integer', minimum: 1, maximum: 5 } },
                { name: 'isHidden', schema: { type: 'boolean' } },
            ],
            ok: {
                description: 'One page of reviews',
                example: {
                    reviews: [{ ...reviewExample, isHidden: false, product: { _id: reviewExample.productId, name: 'Classic Smash Burger', branchId: '665f1a119a3e4d0012ab3701' } }],
                    pagination: paginationExample,
                },
            },
        }),
    },

    '/reviews/{id}/visibility': {
        patch: op({
            tag: 'Reviews',
            summary: 'Hide or restore a review',
            description:
                'A hidden review leaves the public list and stops counting towards the product and restaurant ' +
                'ratings, which are recomputed at once. Recorded in the audit log.',
            roles: ['admin'],
            params: [{ name: 'id', description: 'Review id' }],
            body: { example: { isHidden: true } },
            ok: {
                description: 'The review with its new state',
                example: { message: 'Review hidden', review: { ...reviewExample, isHidden: true, hiddenAt: '2026-03-02T09:00:00.000Z', product: null } },
            },
            errors: { 404: failure('REVIEW_NOT_FOUND - no such review', 'REVIEW_NOT_FOUND', 'Review not found') },
        }),
    },
};
