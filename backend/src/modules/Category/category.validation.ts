import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { MAX_LIMIT } from "../../common/http/pagination";
import { arabicText } from "../../common/i18n/arabic";
import {
    CATEGORY_SORT_FIELDS,
    CategorySort,
    CreateCategoryInput,
    ListCategoriesQuery,
    UpdateCategoryInput,
} from "./category.types";

/* One definition per field, reused by create and update so the two cannot drift. */
const name = () => Joi.string().trim().min(2).max(60);
const objectId = () => Joi.string().custom(isValidIdObject);

/** `?sort=name` ascending, `?sort=-name` descending. */
const sort = () =>
    Joi.string()
        .custom((value: string, helpers): CategorySort | Joi.ErrorReport => {
            const direction = value.startsWith("-") ? "desc" : "asc";
            const field = value.replace(/^[-+]/, "");
            if (!(CATEGORY_SORT_FIELDS as readonly string[]).includes(field)) {
                return helpers.message({
                    custom: `sort must be one of: ${CATEGORY_SORT_FIELDS.join(", ")} (prefix with "-" for descending)`,
                });
            }
            return { field: field as CategorySort["field"], direction };
        })
        // Matches the order the endpoint returned before this migration.
        .default({ field: "createdAt", direction: "asc" });

/** `createdBy` is not accepted: ownership comes from the authenticated admin. */
export const addCategorySchema = Joi.object<CreateCategoryInput>({
    name: name().required(),
    nameAr: arabicText(60),
});

/**
 * No `.min(2)` guard here, unlike Product: an empty PATCH answered 200 before
 * this migration (recorded in the baseline) and clients may rely on that. The
 * behaviour is preserved deliberately rather than tightened in passing.
 */
export const updateCategorySchema = Joi.object<UpdateCategoryInput & { id: string }>({
    id: objectId().required(),
    name: name(),
    nameAr: arabicText(60),
});

export const categoryIdSchema = Joi.object<{ id: string }>({
    id: objectId().required(),
});

/**
 * Query contract for GET /categoryies.
 *
 * `page` and `limit` have NO defaults on purpose - their absence is what tells
 * the repository to return the whole lookup set. `limit` is still capped so a
 * caller that does opt in cannot ask for an unbounded window.
 */
export const listCategoriesSchema = Joi.object<ListCategoriesQuery>({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(MAX_LIMIT),
    sort: sort(),
});
