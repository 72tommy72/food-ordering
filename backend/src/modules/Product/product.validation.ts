import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { DEFAULT_LIMIT, DEFAULT_PAGE, MAX_LIMIT } from "../../common/http/pagination";
import { arabicText } from "../../common/i18n/arabic";
import {
    CreateProductInput,
    ListProductsQuery,
    PRODUCT_SORT_FIELDS,
    ProductSort,
    UpdateProductInput,
} from "./product.types";

/* Field rules live here once and are reused by create and update, so the two can
 * never drift apart. */
const name = () => Joi.string().trim().min(2).max(120);
const description = () => Joi.string().trim().min(2).max(2000);
const price = () => Joi.number().positive().precision(2);
const quantity = () => Joi.number().integer().min(0);
const available = () => Joi.boolean();
const objectId = () => Joi.string().custom(isValidIdObject);

const optionGroupList = Joi.array()
    .items(
        Joi.object({
            _id: objectId(),
            name: Joi.string().trim().min(1).max(60).required(),
            nameAr: arabicText(60),
            minSelect: Joi.number().integer().min(0).max(20).default(0),
            maxSelect: Joi.number().integer().min(1).max(30).default(1),
            options: Joi.array()
                .items(
                    Joi.object({
                        _id: objectId(),
                        name: Joi.string().trim().min(1).max(60).required(),
                        nameAr: arabicText(60),
                        priceDelta: Joi.number().min(0).precision(2).default(0),
                        available: Joi.boolean().default(true),
                    })
                )
                .min(1)
                .max(30)
                .required(),
        })
    )
    .max(10);

/**
 * Option groups arrive as a JSON array, or - from a multipart form, which has no
 * nested fields - as one JSON string. Both are validated by the same schema.
 */
const optionGroups = () =>
    Joi.alternatives().try(
        optionGroupList,
        Joi.string().custom((value: string, helpers) => {
            let parsed: unknown;
            try {
                parsed = JSON.parse(value);
            } catch {
                return helpers.message({ custom: "optionGroups must be a JSON array" });
            }
            const { error, value: validated } = optionGroupList.validate(parsed, { abortEarly: true, stripUnknown: true });
            if (error) return helpers.message({ custom: `optionGroups: ${error.message}` });
            return validated;
        })
    );

/** `?sort=price` ascending, `?sort=-price` descending. */
const sort = () =>
    Joi.string()
        .custom((value: string, helpers): ProductSort | Joi.ErrorReport => {
            const direction = value.startsWith("-") ? "desc" : "asc";
            const field = value.replace(/^[-+]/, "");
            if (!(PRODUCT_SORT_FIELDS as readonly string[]).includes(field)) {
                return helpers.message({
                    custom: `sort must be one of: ${PRODUCT_SORT_FIELDS.join(", ")} (prefix with "-" for descending)`,
                });
            }
            return { field: field as ProductSort["field"], direction };
        })
        .default({ field: "createdAt", direction: "desc" });

/** A menu section id, or null / "" (multipart sends strings) to take the item out of any section. */
const sectionId = () => Joi.alternatives(objectId(), Joi.valid(null, "")).custom((v) => (v === "" ? null : v));

export const createProductSchema = Joi.object<CreateProductInput>({
    branchId: objectId().required(),
    name: name().required(),
    nameAr: arabicText(120),
    description: description().required(),
    descriptionAr: arabicText(2000),
    price: price().required(),
    category: objectId().required(),
    sectionId: sectionId(),
    quantity: quantity().required(),
    available: available().default(true),
    chefPick: Joi.boolean(),
    optionGroups: optionGroups(),
});

/**
 * Note what is deliberately NOT here: a `.min(2)` requiring the id plus at least
 * one field. It was, and it made replacing only a product's image impossible -
 * `isValid` sees body + params + query, never `req.file`, so an image-only PATCH
 * looked like an empty one and was rejected 422 even though the route mounts
 * `upload.single` and the service implements exactly that path.
 *
 * "A PATCH must ask for something" is still enforced, in `product.service.ts`,
 * which is the first place that can see both halves of the request.
 */
export const updateProductSchema = Joi.object<UpdateProductInput & { id: string }>({
    id: objectId().required(),
    name: name(),
    nameAr: arabicText(120),
    description: description(),
    descriptionAr: arabicText(2000),
    price: price(),
    category: objectId(),
    sectionId: sectionId(),
    quantity: quantity(),
    available: available(),
    chefPick: Joi.boolean(),
    optionGroups: optionGroups(),
});

export const productIdSchema = Joi.object<{ id: string }>({
    id: objectId().required(),
});

/**
 * Query contract for GET /products. Unknown query keys are stripped by the
 * validation middleware, so a typo silently changing the result set is not
 * possible.
 */
export const listProductsSchema = Joi.object<ListProductsQuery>({
    page: Joi.number().integer().min(1).default(DEFAULT_PAGE),
    limit: Joi.number().integer().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
    sort: sort(),
    category: objectId(),
    available: available(),
    branchId: objectId(),
});

/** The vendor/administrator menu list: the same filters plus a name search and a section, over the caller's own branches. */
export const manageProductsSchema = listProductsSchema.keys({
    q: Joi.string().trim().min(1).max(60),
    sectionId: Joi.alternatives(objectId(), Joi.valid("none")),
});

export const branchMenuSchema = Joi.object<{ branchId: string }>({ branchId: objectId().required() });

/** Kept as an alias: the router and older tests refer to the create schema by this name. */
export const addProductSchema = createProductSchema;
