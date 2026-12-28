import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { CreateReviewInput, ListManagedReviewsQuery, UpdateReviewInput } from "./reviews.types";
import { DEFAULT_LIMIT, DEFAULT_PAGE, MAX_LIMIT } from "../../common/http/pagination";

/* Field rules live here once and are reused by create and update, so the two can
 * never drift apart. */
const rating = () => Joi.number().integer().min(1).max(5);
const comment = () => Joi.string().trim().max(500).allow("");
const objectId = () => Joi.string().custom(isValidIdObject);

/**
 * `productId` arrives from the route, not the body - `isValid` validates
 * body + params + query together, which is how it reaches this schema.
 */
export const addReviewSchema = Joi.object<CreateReviewInput & { productId: string }>({
    productId: objectId().required(),
    rating: rating().required(),
    comment: comment(),
});

/**
 * `.min(2)` means the id plus at least one field to change, so an empty PATCH is
 * rejected with 422 - the behaviour the baseline recorded.
 *
 * Unlike Product's update schema this is safe to express here: Reviews has no
 * file upload, so body + params + query is the whole request and the schema can
 * see everything the caller sent.
 */
export const updateReviewSchema = Joi.object<UpdateReviewInput & { id: string }>({
    id: objectId().required(),
    rating: rating(),
    comment: comment(),
}).min(2);

export const reviewIdSchema = Joi.object<{ id: string }>({
    id: objectId().required(),
});

/**
 * The list endpoint takes a product id and nothing else. There is deliberately no
 * `page`, `limit` or `sort` here: the endpoint returns every review of the
 * product, newest first, and unknown query keys are stripped by the validation
 * middleware rather than acted on.
 */
export const productIdParamSchema = Joi.object<{ productId: string }>({
    productId: objectId().required(),
});

export const manageReviewsSchema = Joi.object<ListManagedReviewsQuery>({
    page: Joi.number().integer().min(1).default(DEFAULT_PAGE),
    limit: Joi.number().integer().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
    productId: objectId(),
    rating: rating(),
    isHidden: Joi.boolean(),
});

export const reviewVisibilitySchema = Joi.object<{ id: string; isHidden: boolean }>({
    id: objectId().required(),
    isHidden: Joi.boolean().required(),
});
