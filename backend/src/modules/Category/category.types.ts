import { PaginationParams } from "../../common/http/pagination";

/* -------------------------------------------------------------------------- */
/* Inputs                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Image bytes crossing into the business layer. Same shape Product uses, and for
 * the same reason: the service must not depend on `Express.Multer.File`.
 * It is redeclared here rather than imported from Product - two modules sharing
 * a three-field type is not a reason to couple them, and there is no shared
 * upload module in this phase.
 */
export interface ImageUpload {
    buffer: Buffer;
    mimetype: string;
    size: number;
}

export interface CreateCategoryInput {
    name: string;
    nameAr?: string | null;
}

/** A category has exactly one editable field, so update is `name` and/or a new image. */
export interface UpdateCategoryInput {
    name?: string;
    /** "" or null clears it. */
    nameAr?: string | null;
}

/**
 * Sorting the lookup list. `name` is the useful one (alphabetical menus);
 * `createdAt` matches the current default order.
 */
export const CATEGORY_SORT_FIELDS = ["createdAt", "name"] as const;
export type CategorySortField = (typeof CATEGORY_SORT_FIELDS)[number];

export interface CategorySort {
    field: CategorySortField;
    direction: "asc" | "desc";
}

/**
 * Query for GET /categoryies.
 *
 * `page`/`limit` are OPTIONAL, unlike Product. Categories are a lookup set: the
 * storefront reads the whole list to build its filter (that is what Product's
 * own `?category=` filter is driven from), so defaulting to a page would
 * silently hide categories from every consumer. Paging is therefore something a
 * caller opts into, and the default still returns the complete set.
 */
export interface ListCategoriesQuery {
    page?: number;
    limit?: number;
    sort: CategorySort;
}

/** Present only when the caller asked to page. */
export type CategoryPageRequest = PaginationParams | undefined;

/* -------------------------------------------------------------------------- */
/* Output - the public contract                                                */
/* -------------------------------------------------------------------------- */

export interface CategoryImageResponse {
    url: string;
    id: string;
}

/**
 * What clients receive. Field names, `_id`, the image object and the timestamps
 * are exactly what the endpoint returned before this migration.
 *
 * One thing changes, and it is a defect fix: `__v` is no longer published.
 */
export interface CategoryResponse {
    _id: string;
    name: string;
    /** Null until an Arabic name is written. */
    nameAr: string | null;
    image: CategoryImageResponse | null;
    createdBy: string | null;
    createdAt: string;
    updatedAt: string;
}

/* -------------------------------------------------------------------------- */
/* Persistence-facing shapes                                                   */
/* -------------------------------------------------------------------------- */

/** Ids are plain strings here; the repository turns them into ObjectIds. */
export interface CategoryCreateAttributes {
    name: string;
    nameAr?: string | null;
    image: CategoryImageResponse;
    createdBy: string;
}

export type CategoryUpdateAttributes = Partial<Omit<CategoryCreateAttributes, "createdBy">>;
