import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { DEFAULT_LIMIT, DEFAULT_PAGE, MAX_LIMIT } from "../../common/http/pagination";
import { COST_BEARERS, ISSUE_CATEGORIES, ISSUE_STATUSES, RESOLUTION_TYPES } from "./issue.model";

const objectId = () => Joi.string().custom(isValidIdObject);
const paging = {
    page: Joi.number().integer().min(1).default(DEFAULT_PAGE),
    limit: Joi.number().integer().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
};

const itemList = () =>
    Joi.array()
        .items(Joi.object({ productId: objectId().required(), quantity: Joi.number().integer().min(1).max(100).default(1) }))
        .max(50)
        .unique("productId");

/**
 * JSON, or multipart with up to 3 `photos` - where a form has no arrays, so
 * `items` may arrive as a JSON string and is parsed into the same array.
 */
export const reportIssueSchema = Joi.object({
    orderId: objectId().required(),
    category: Joi.string().valid(...ISSUE_CATEGORIES).required(),
    description: Joi.string().trim().min(5).max(1000).required(),
    items: Joi.alternatives().try(
        itemList(),
        Joi.string().custom((value: string, helpers) => {
            let parsed: unknown;
            try {
                parsed = JSON.parse(value);
            } catch {
                return helpers.message({ custom: "items must be a JSON array" });
            }
            const { error, value: list } = itemList().validate(parsed);
            if (error) return helpers.message({ custom: `items: ${error.message}` });
            return list;
        })
    ),
});

export const listIssuesSchema = Joi.object({
    ...paging,
    status: Joi.string().valid(...ISSUE_STATUSES),
    category: Joi.string().valid(...ISSUE_CATEGORIES),
    orderId: objectId(),
    restaurantId: objectId(),
    customerId: objectId(),
    sort: Joi.string().valid("recent", "oldest", "newest").default("recent"),
});

export const issueIdSchema = Joi.object({ id: objectId().required() });

/** Text, photos (multipart, up to 3), or both - the service refuses a message with neither. */
export const issueMessageSchema = Joi.object({ id: objectId().required(), body: Joi.string().trim().max(1000).allow("").default("") });

export const resolveIssueSchema = Joi.object({
    id: objectId().required(),
    type: Joi.string().valid(...RESOLUTION_TYPES).required(),
    amount: Joi.number().min(0).max(1_000_000).precision(2).when("type", { is: "none", then: Joi.forbidden(), otherwise: Joi.required() }),
    chargeTo: Joi.string().valid(...COST_BEARERS).default("platform"),
    note: Joi.string().trim().max(500),
});

export const rejectIssueSchema = Joi.object({ id: objectId().required(), note: Joi.string().trim().min(3).max(500).required() });
