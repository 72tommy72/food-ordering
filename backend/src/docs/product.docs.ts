import { failure, op, pagingQuery, paginationExample } from "./builder";

/**
 * Menu items. Every product belongs to one BRANCH; the public sees products of
 * listed restaurants only, a vendor manages the products of the branches they
 * own, and an administrator manages everything.
 */

export const productExample = {
    _id: "665f1b2c9a3e4d0012ab34cd",
    branchId: "665f1a119a3e4d0012ab3701",
    name: "Classic Smash Burger",
    nameAr: "برجر سماش كلاسيك",
    description: "Two smashed patties, cheddar, pickles, house sauce",
    descriptionAr: "قطعتين لحم سماش، شيدر، مخلل، صوص البيت",
    price: 185,
    quantity: 40,
    available: true,
    isOrderable: true,
    image: {
        url: "https://res.cloudinary.com/demo/image/upload/v1/burger.png",
        id: "food-app/products/images/abc",
    },
    category: { _id: "665f1a119a3e4d0012ab3400", name: "Burgers", nameAr: "برجر" },
    sectionId: "665f6a119a3e4d0012ab7001",
    optionGroups: [
        {
            _id: "665f1b2c9a3e4d0012ab3500",
            name: "Size",
            nameAr: "الحجم",
            minSelect: 1,
            maxSelect: 1,
            required: true,
            options: [
                { _id: "665f1b2c9a3e4d0012ab3501", name: "Single", nameAr: "سينجل", priceDelta: 0, available: true },
                { _id: "665f1b2c9a3e4d0012ab3502", name: "Double", nameAr: "دبل", priceDelta: 60, available: true },
            ],
        },
        {
            _id: "665f1b2c9a3e4d0012ab3510",
            name: "Extras",
            nameAr: "إضافات",
            minSelect: 0,
            maxSelect: 3,
            required: false,
            options: [
                { _id: "665f1b2c9a3e4d0012ab3511", name: "Bacon", nameAr: "بيكون", priceDelta: 35, available: true },
                { _id: "665f1b2c9a3e4d0012ab3512", name: "Jalapenos", nameAr: null, priceDelta: 15, available: false },
            ],
        },
    ],
    rating: { average: 4.6, count: 128 },
    createdBy: "665f1a119a3e4d0012ab34ff",
    createdAt: "2026-03-01T10:00:00.000Z",
    updatedAt: "2026-03-01T10:00:00.000Z",
};

const SORT_VALUES = ["createdAt", "-createdAt", "price", "-price", "name", "-name", "quantity", "-quantity", "rating", "-rating"];

const optionGroupsNote =
    "`optionGroups` is a JSON array (a JSON string in multipart forms) of up to 10 groups: " +
    "`{ _id?, name, minSelect (0-20, default 0), maxSelect (1-30, default 1), options: [{ _id?, name, priceDelta >= 0, available }] }`. " +
    "`minSelect >= 1` makes the group required; `maxSelect: 1` is a single choice. Send an existing `_id` back to keep it - " +
    "carts that reference that option stay valid. Sending `optionGroups` replaces the whole list.";

const productFields = (required: boolean) => ({
    type: "object",
    ...(required ? { required: ["branchId", "name", "description", "price", "quantity", "category", "productImage"] } : {}),
    properties: {
        ...(required ? { branchId: { type: "string", description: "The branch whose menu this is. Cannot be changed later." } } : {}),
        name: { type: "string", minLength: 2, maxLength: 120 },
        nameAr: { type: "string", maxLength: 120, description: "Arabic name. Empty string clears it (update)." },
        description: { type: "string", minLength: 2, maxLength: 2000 },
        descriptionAr: { type: "string", maxLength: 2000, description: "Arabic description. Empty string clears it (update)." },
        price: { type: "number", exclusiveMinimum: 0 },
        quantity: { type: "integer", minimum: 0, description: "Stock. 0 shows the item as sold out." },
        category: { type: "string", description: "Category id" },
        sectionId: {
            type: "string",
            nullable: true,
            description: "A section of the restaurant's own menu (GET /restaurants/{id}/sections). Empty string or null takes it out of any section.",
        },
        available: { type: "boolean", default: true, description: "On the menu. False hides it from customers." },
        optionGroups: { type: "string", description: optionGroupsNote },
        productImage: { type: "string", format: "binary", description: "png, jpg, jpeg or webp, up to 5 MB" },
    },
});

const notFound = failure(
    "PRODUCT_NOT_FOUND - no such product, its restaurant is not listed (public), or it is not in your branches (vendors); " +
        "CATEGORY_NOT_FOUND - `category` names no category; SECTION_NOT_FOUND - `sectionId` is not a section of this restaurant; " +
        "BRANCH_NOT_FOUND - `branchId` is not a branch you manage (create)",
    "PRODUCT_NOT_FOUND",
    "Product not found"
);
const uploadErrors = {
    413: failure("FILE_TOO_LARGE - the image is over 5 MB", "FILE_TOO_LARGE", "File too large"),
    415: failure("UNSUPPORTED_MEDIA_TYPE - the upload is not an image", "UNSUPPORTED_MEDIA_TYPE", "Only image files are allowed"),
};
const invalidGroups = failure(
    "VALIDATION_ERROR - a field failed validation; INVALID_SELECTION - option groups are inconsistent " +
        "(minSelect > maxSelect, more required picks than available options, duplicate option names)",
    "INVALID_SELECTION",
    '"Size": minSelect cannot exceed maxSelect'
);

const listQuery = [
    ...pagingQuery(),
    { name: "sort", schema: { type: "string", enum: SORT_VALUES, default: "-createdAt" }, description: 'Prefix with "-" for descending.' },
    { name: "category", schema: { type: "string" }, description: "Category id" },
    { name: "available", schema: { type: "boolean" } },
    { name: "branchId", schema: { type: "string" }, description: "One branch's products" },
];

export const productDocs = {
    "/products": {
        get: op({
            tag: "Products",
            summary: "List products",
            description:
                "Products of LISTED restaurants, paginated. For one branch's menu grouped by category use " +
                "GET /restaurants/branches/{branchId}/menu; for text search use GET /search/products.",
            query: listQuery,
            ok: { description: "One page of products", example: { products: [productExample], pagination: paginationExample } },
        }),
    },

    "/products/manage": {
        get: op({
            tag: "Products",
            summary: "Products I manage",
            description:
                "Every product in the caller's reach - including unlisted restaurants and items off the menu. Same filters as GET /products, " +
                "plus `q` (name contains, English or Arabic) and `sectionId` (a menu section, or `none` for dishes in no section).",
            roles: ["admin", "vendor"],
            query: [
                ...listQuery,
                { name: "q", schema: { type: "string", maxLength: 60 }, description: "Name contains" },
                { name: "sectionId", schema: { type: "string" }, description: "A menu section id, or `none`" },
            ],
            ok: { description: "One page of products", example: { products: [productExample], pagination: paginationExample } },
        }),
    },

    "/products/addProduct": {
        post: op({
            tag: "Products",
            summary: "Add a menu item",
            description:
                "Multipart with a required `productImage`. A vendor may add only to branches they own. " +
                `Authorship is taken from the token. ${optionGroupsNote}`,
            roles: ["admin", "vendor"],
            body: {
                multipart: true,
                schema: productFields(true),
                example: { branchId: productExample.branchId, name: "Classic Smash Burger", description: "Two patties", price: 185, quantity: 40, category: productExample.category._id, optionGroups: '[{"name":"Size","minSelect":1,"maxSelect":1,"options":[{"name":"Single","priceDelta":0},{"name":"Double","priceDelta":60}]}]' },
            },
            ok: { status: 201, description: "The new product", example: { message: "Product created successfully", product: productExample } },
            errors: {
                400: failure("IMAGE_REQUIRED - no `productImage` was sent", "IMAGE_REQUIRED", "Product image is required"),
                404: notFound,
                422: invalidGroups,
                ...uploadErrors,
            },
        }),
    },

    "/products/{id}": {
        get: op({
            tag: "Products",
            summary: "One product",
            params: [{ name: "id" }],
            ok: { description: "The product", example: { product: productExample } },
            errors: { 404: notFound },
        }),
        patch: op({
            tag: "Products",
            summary: "Edit a menu item",
            description:
                "Partial: any subset of the fields, a replacement image, or both (an image alone is a valid update). " +
                "The branch cannot change. A vendor may edit only items in branches they own - anything else is 404.",
            roles: ["admin", "vendor"],
            params: [{ name: "id" }],
            body: { multipart: true, required: false, schema: productFields(false), example: { price: 195, quantity: 25 } },
            ok: { description: "The updated product", example: { message: "Product updated successfully", product: productExample } },
            errors: { 404: notFound, 422: invalidGroups, ...uploadErrors },
        }),
        delete: op({
            tag: "Products",
            summary: "Remove a menu item",
            description: "Removes the product, then its stored image. Recorded in the audit log.",
            roles: ["admin", "vendor"],
            params: [{ name: "id" }],
            ok: { description: "Deleted", example: { message: "Product deleted successfully" } },
            errors: { 404: notFound },
        }),
    },
};
