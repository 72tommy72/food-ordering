import { PaginationParams } from "../../common/http/pagination";

/* -------------------------------------------------------------------------- */
/* Inputs - what the application accepts                                       */
/* -------------------------------------------------------------------------- */

/**
 * An image handed to the service. Deliberately NOT `Express.Multer.File`: the
 * business layer only needs the bytes, and typing it this way keeps the HTTP
 * layer's types out of the service (the controller adapts `req.file`).
 */
export interface ImageUpload {
    buffer: Buffer;
    mimetype: string;
    size: number;
}

export interface OptionInput {
    /** Keep an existing option's id so carts that reference it stay valid. */
    _id?: string;
    name: string;
    nameAr?: string | null;
    priceDelta: number;
    available: boolean;
}

export interface OptionGroupInput {
    _id?: string;
    name: string;
    nameAr?: string | null;
    minSelect: number;
    maxSelect: number;
    options: OptionInput[];
}

export interface CreateProductInput {
    branchId: string;
    name: string;
    /** "" or null clears it - the same for every Arabic field. */
    nameAr?: string | null;
    description: string;
    descriptionAr?: string | null;
    price: number;
    quantity: number;
    category: string;
    /** A section of the restaurant's own menu; null (or "") takes it out of any section. */
    sectionId?: string | null;
    available?: boolean;
    /** Mark as the restaurant's recommended dish. */
    chefPick?: boolean;
    optionGroups?: OptionGroupInput[];
}

/**
 * Every field optional - a PATCH may carry any subset. `branchId` is not here:
 * a menu item does not move between branches (their stock, orders and reviews
 * belong to the branch it was created in).
 */
export type UpdateProductInput = Partial<Omit<CreateProductInput, "available" | "branchId">> & {
    available?: boolean;
};

/** Fields the list endpoint is allowed to sort by, and the accepted syntax. */
export const PRODUCT_SORT_FIELDS = ["createdAt", "price", "name", "quantity", "rating"] as const;
export type ProductSortField = (typeof PRODUCT_SORT_FIELDS)[number];
export type SortDirection = "asc" | "desc";

export interface ProductSort {
    field: ProductSortField;
    direction: SortDirection;
}

/** Filters the list endpoints understand. All optional. */
export interface ProductFilters {
    category?: string;
    available?: boolean;
    branchId?: string;
    /** Management lists: name contains (English or Arabic). */
    q?: string;
    /** Management lists: one menu section, or "none" for dishes in no section. */
    sectionId?: string;
    /** Resolved by the service, never sent by a client: the branches the reader may see. */
    branchIds?: string[];
}

export interface ListProductsQuery extends PaginationParams, ProductFilters {
    sort: ProductSort;
}

/* -------------------------------------------------------------------------- */
/* Outputs - the API contract, independent of how the document is stored       */
/* -------------------------------------------------------------------------- */

export interface ProductImageResponse {
    url: string;
    id: string;
}

export interface ProductCategoryResponse {
    _id: string;
    name: string;
    nameAr: string | null;
}

export interface OptionResponse {
    _id: string;
    name: string;
    nameAr: string | null;
    priceDelta: number;
    available: boolean;
}

export interface OptionGroupResponse {
    _id: string;
    name: string;
    nameAr: string | null;
    minSelect: number;
    maxSelect: number;
    /** `minSelect >= 1`: the customer must choose. */
    required: boolean;
    options: OptionResponse[];
}

/**
 * What clients receive. `_id`, `image`, `createdBy` and the timestamps keep
 * their original names; the platform added `branchId`, `optionGroups`,
 * `rating` and the derived `isOrderable`.
 */
export interface ProductResponse {
    _id: string;
    branchId: string;
    name: string;
    nameAr: string | null;
    description: string;
    descriptionAr: string | null;
    price: number;
    quantity: number;
    available: boolean;
    /** The restaurant's recommended dish ("Chef Pick"). */
    chefPick: boolean;
    /** On the menu (`available`) AND in stock. What decides "Add" versus "Sold out". */
    isOrderable: boolean;
    image: ProductImageResponse;
    category: ProductCategoryResponse | null;
    /** The restaurant's own menu section it sits in, if any. */
    sectionId: string | null;
    optionGroups: OptionGroupResponse[];
    rating: { average: number; count: number };
    /** Management responses only. */
    createdBy?: string | null;
    /** Lists that mix places (search, favourites): which restaurant and branch sells it. */
    place?: import("../Restaurant/restaurant.service").ProductPlace | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * One heading of a branch's menu. Laid out by the restaurant's own sections
 * when it has placed products in them (in its order; items in no section last,
 * under `section: null`), otherwise by platform category (by name).
 */
export interface MenuSection {
    section: { _id: string; name: string; nameAr: string | null } | null;
    category: ProductCategoryResponse | null;
    products: ProductResponse[];
}

/* -------------------------------------------------------------------------- */
/* Persistence-facing shapes                                                   */
/* -------------------------------------------------------------------------- */

/**
 * What the repository is asked to write. Ids are plain strings here on purpose:
 * turning them into ObjectIds is a persistence concern, so it happens inside the
 * repository and no Mongoose type reaches the service or the controller.
 */
export interface ProductCreateAttributes {
    branchId: string;
    name: string;
    nameAr?: string | null;
    description: string;
    descriptionAr?: string | null;
    price: number;
    quantity: number;
    available: boolean;
    chefPick?: boolean;
    category: string;
    image: ProductImageResponse;
    optionGroups: OptionGroupInput[];
    createdBy: string;
    sectionId?: string | null;
}

/** What the repository writes on update - only the keys actually supplied. */
export type ProductUpdateAttributes = Partial<Omit<ProductCreateAttributes, "createdBy" | "branchId">>;
