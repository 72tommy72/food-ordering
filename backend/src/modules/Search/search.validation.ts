import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { DEFAULT_LIMIT, DEFAULT_PAGE, MAX_LIMIT } from "../../common/http/pagination";
import { MAX_QUERY_LENGTH, isSearchable } from "./search.query";
import { CUISINES } from "../Restaurant/restaurant.types";
import { SEARCH_SORTS } from "./search.types";

/**
 * "Too short" is a 422, not an empty result: a client should be able to tell
 * "keep typing" from "nothing matched".
 */
const q = () =>
    Joi.string()
        .trim()
        .max(MAX_QUERY_LENGTH)
        .required()
        .custom((value: string, helpers) => (isSearchable(value) ? value : helpers.message({ custom: "q must be at least 2 characters" })));

const paging = {
    page: Joi.number().integer().min(1).default(DEFAULT_PAGE),
    limit: Joi.number().integer().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
};

/** Cuisines arrive as one comma-separated string ("burgers,pizza"). */
const cuisineCsv = () =>
    Joi.string().custom((value: string, helpers) => {
        const list = [...new Set(value.split(",").map((c) => c.trim().toLowerCase()).filter(Boolean))];
        const bad = list.find((c) => !(CUISINES as readonly string[]).includes(c));
        if (bad) return helpers.message({ custom: `"${bad}" is not a cuisine` });
        if (list.length > 8) return helpers.message({ custom: "At most 8 cuisines" });
        return list;
    });

export const searchAllSchema = Joi.object({
    q: q(),
    cuisines: cuisineCsv(),
    budget: Joi.number().integer().valid(1, 2, 3),
    maxMinutes: Joi.number().integer().min(10).max(180),
    zoneId: Joi.string().custom(isValidIdObject),
    sort: Joi.string().valid(...SEARCH_SORTS).default("relevance"),
});
export const suggestSchema = Joi.object({ q: q() });
export const searchRestaurantsSchema = Joi.object({ q: q(), ...paging });
export const searchProductsSchema = Joi.object({ q: q(), ...paging, branchId: Joi.string().custom(isValidIdObject) });
