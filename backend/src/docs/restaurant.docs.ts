import { failure, op, pagingQuery, paginationExample } from "./builder";
import { productExample } from "./product.docs";

const sectionExample = { _id: "665f6a119a3e4d0012ab7001", name: "Burgers", nameAr: "برجر" };
const section = { ...sectionExample, restaurantId: "665f1a119a3e4d0012ab3601", sortOrder: 0, isActive: true };
const sectionNotFound = failure("SECTION_NOT_FOUND - no such section in a restaurant you manage", "SECTION_NOT_FOUND", "Menu section not found");
const sectionsNote =
    "A restaurant's own menu sections (\"Offers\", \"Burgers\", \"Drinks\"), shared by all its branches and shown in `sortOrder`. " +
    "A product joins one with `sectionId`. Up to 50 per restaurant; names are unique per restaurant.";

/**
 * Restaurants and their branches. A restaurant is the brand (name, logo,
 * cuisines, owner); a branch is where food is cooked and from which it is
 * delivered - it has the address, hours, preparation time and the zones it
 * serves. Menus, carts and orders all belong to a branch.
 */

const CUISINE_ENUM = [
    "pizza", "burgers", "chicken", "grill", "seafood", "sushi", "asian", "italian", "egyptian", "lebanese",
    "syrian", "indian", "mexican", "sandwiches", "breakfast", "healthy", "desserts", "bakery", "coffee", "juices",
];

const restaurant = {
    _id: "665f1a119a3e4d0012ab3601",
    name: "Nile Burger House",
    nameAr: "بيت برجر النيل",
    slug: "nile-burger-house",
    description: "Smash burgers and loaded fries",
    descriptionAr: "برجر سماش وبطاطس محمّلة",
    logo: { url: "https://res.cloudinary.com/demo/image/upload/logo.png", id: "restaurants/images/logo" },
    cover: null,
    cuisines: ["burgers", "sandwiches"],
    isActive: true,
    rating: { average: 4.5, count: 312 },
    serviceRating: { average: 4.7, count: 1180, stars: [12, 20, 70, 310, 768] },
    branchCount: 2,
    isOpenNow: true,
    createdAt: "2026-02-01T10:00:00.000Z",
    updatedAt: "2026-02-01T10:00:00.000Z",
};

const { branchCount: _c, isOpenNow: _o, ...restaurantCore } = restaurant;
const managedRestaurant = { ...restaurantCore, ownerId: "665f1a119a3e4d0012ab3401", commissionRate: null, branchCount: 2 };
const ownerOnly = failure(
    "OWNER_ONLY - you are on this restaurant's staff; only its owner can do this (money, the restaurant's profile, opening or closing branches, the team)",
    "OWNER_ONLY",
    "Only the restaurant's owner can do this"
);
/** Who on a restaurant's team may do what - repeated where it matters. */
export const TEAM_NOTE =
    "A restaurant's OWNER (its `ownerId`) and its STAFF (vendor accounts the owner invited - see Team) both run it: orders, " +
    "the menu and sections, branch details and hours, complaints and reviews. Money (finance, reports, coupons), the " +
    "restaurant's own profile, opening and closing branches, and the team are the owner's alone - staff get 403 OWNER_ONLY there.";

const branch = {
    _id: "665f1a119a3e4d0012ab3701",
    restaurantId: restaurant._id,
    name: "Zamalek",
    nameAr: "الزمالك",
    address: { line1: "26 July Street", area: "Zamalek", city: "Cairo", location: { lat: 30.0609, lng: 31.2194 } },
    phone: "+20 2 2735 0000",
    openingHours: [
        { day: 5, open: "12:00", close: "02:00" },
        { day: 6, open: "12:00", close: "02:00" },
    ],
    isAcceptingOrders: true,
    offersPickup: true,
    preparationMinutes: 20,
    servesZones: ["665f1a119a3e4d0012ab3501"],
    isOpenNow: true,
    canTakeOrders: true,
    createdAt: "2026-02-01T10:00:00.000Z",
    updatedAt: "2026-02-01T10:00:00.000Z",
};

const restaurantNotFound = failure(
    "RESTAURANT_NOT_FOUND - no such restaurant, it is not listed (public routes), or it is not yours (vendors)",
    "RESTAURANT_NOT_FOUND",
    "Restaurant not found"
);
const branchNotFound = failure(
    "BRANCH_NOT_FOUND - no such branch, its restaurant is not listed (public routes), or it is not yours (vendors)",
    "BRANCH_NOT_FOUND",
    "Branch not found"
);
const zoneMissing = failure("ZONE_NOT_FOUND - `servesZones` names a zone that does not exist (among the 422 codes)", "ZONE_NOT_FOUND", "One or more delivery zones do not exist");
const imageErrors = {
    413: failure("FILE_TOO_LARGE - an image is over the size limit", "FILE_TOO_LARGE", "File too large"),
    415: failure("UNSUPPORTED_MEDIA_TYPE - an upload is not an image", "UNSUPPORTED_MEDIA_TYPE", "Only image files are allowed"),
};

const hoursNote =
    "Opening hours are a list of `{ day, open, close }` windows: `day` 0 (Sunday) to 6 (Saturday), times `HH:mm` " +
    "in the platform time zone (GET /settings). `close` earlier than `open` runs past midnight. A day may have " +
    "several windows; an EMPTY list means no restriction (always open).";

const branchBody = {
    name: "Zamalek",
    nameAr: "الزمالك",
    address: { line1: "26 July Street", area: "Zamalek", city: "Cairo", location: { lat: 30.0609, lng: 31.2194 } },
    phone: "+20 2 2735 0000",
    openingHours: branch.openingHours,
    preparationMinutes: 20,
    servesZones: ["665f1a119a3e4d0012ab3501"],
};

const restaurantMultipart = (required: boolean) => ({
    type: "object",
    ...(required ? { required: ["name", "cuisines"] } : {}),
    properties: {
        name: { type: "string", minLength: 2, maxLength: 80 },
        nameAr: { type: "string", maxLength: 80, description: "Arabic name; an empty string clears it (update)." },
        description: { type: "string", maxLength: 1000 },
        descriptionAr: { type: "string", maxLength: 1000, description: "Arabic description; an empty string clears it (update)." },
        cuisines: {
            type: "string",
            description: `Comma-separated, at most 5, from: ${CUISINE_ENUM.join(", ")}. A JSON array is accepted on JSON requests.`,
        },
        ownerId: { type: "string", description: "A vendor's user id. Administrators only; empty string removes the owner (update)." },
        isActive: { type: "boolean", description: "Listed for customers. Administrators only." },
        commissionRate: {
            type: "number",
            minimum: 0,
            maximum: 0.5,
            description: "This restaurant's share taken by the platform (0.12 = 12%), for orders placed from now on. Administrators only; empty string (update) returns it to the platform default.",
        },
        logo: { type: "string", format: "binary" },
        cover: { type: "string", format: "binary" },
    },
});

export const restaurantDocs = {
    "/restaurants/cuisines": {
        get: op({
            tag: "Restaurants",
            summary: "The cuisine vocabulary",
            description: "The closed list restaurants are tagged with and the `cuisine` filter accepts.",
            ok: {
                description: "Every cuisine, with display labels in English and Arabic",
                example: { cuisines: CUISINE_ENUM, labels: [{ value: "burgers", en: "Burgers", ar: "برجر" }, { value: "desserts", en: "Desserts", ar: "حلويات" }] },
            },
        }),
    },

    "/restaurants": {
        get: op({
            tag: "Restaurants",
            summary: "Browse restaurants",
            description:
                "Listed restaurants, newest first. `isOpenNow` is true when at least one branch is accepting orders " +
                "inside its hours right now. Owner ids are never published here.",
            query: [
                ...pagingQuery(),
                { name: "cuisine", schema: { type: "string", enum: CUISINE_ENUM } },
                { name: "zoneId", schema: { type: "string" }, description: "Only restaurants with a branch delivering into this zone (the customer's address zone)" },
                { name: "sort", schema: { type: "string", enum: ["newest", "rating", "name"], default: "newest" } },
            ],
            ok: { description: "One page of restaurants", example: { restaurants: [restaurant], pagination: paginationExample } },
        }),
        post: op({
            tag: "Restaurants",
            summary: "Create a restaurant",
            description:
                "Multipart, with optional `logo` and `cover` images. The slug is derived from the name and made " +
                "unique. `ownerId`, when given, must be a vendor account. Recorded in the audit log.",
            roles: ["admin"],
            body: {
                multipart: true,
                example: { name: "Nile Burger House", cuisines: "burgers,sandwiches", ownerId: "665f1a119a3e4d0012ab3401" },
                schema: restaurantMultipart(true),
            },
            ok: { status: 201, description: "The new restaurant", example: { message: "Restaurant created", restaurant: managedRestaurant } },
            errors: {
                422: failure("VALIDATION_ERROR / OWNER_NOT_VENDOR - a field failed validation, or `ownerId` is not a vendor", "OWNER_NOT_VENDOR", "The owner must be an existing vendor account"),
                ...imageErrors,
            },
        }),
    },

    "/restaurants/{id}": {
        get: op({
            tag: "Restaurants",
            summary: "A restaurant and its branches",
            description: "Each branch carries `isOpenNow` and `canTakeOrders` computed at request time in the platform time zone.",
            params: [{ name: "id" }],
            ok: { description: "The restaurant", example: { restaurant: restaurantCore, branches: [branch] } },
            errors: { 404: restaurantNotFound },
        }),
        patch: op({
            tag: "Restaurants",
            summary: "Edit a restaurant",
            description:
                "Multipart; any of the fields and/or a new `logo` / `cover` (the old image is removed after the " +
                "update succeeds). A vendor may edit only restaurants they own (staff: 403 OWNER_ONLY), and may not send `ownerId`, " +
                "`isActive` or `commissionRate` - those answer 403 rather than being ignored.",
            roles: ["admin", "vendor"],
            params: [{ name: "id" }],
            body: { multipart: true, example: { description: "Now with vegan patties" }, schema: restaurantMultipart(false) },
            ok: { description: "The updated restaurant", example: { message: "Restaurant updated", restaurant: managedRestaurant } },
            errors: {
                403: failure("FORBIDDEN - wrong role, or a vendor sent `ownerId` / `isActive` / `commissionRate`; OWNER_ONLY - you are on the restaurant's staff", "FORBIDDEN", "Only an administrator can change a restaurant's owner, listing or commission"),
                404: restaurantNotFound,
                422: failure("VALIDATION_ERROR / OWNER_NOT_VENDOR - nothing to change, a bad field, or a non-vendor owner", "VALIDATION_ERROR", "Validation failed"),
                ...imageErrors,
            },
        }),
        delete: op({
            tag: "Restaurants",
            summary: "Delete a restaurant",
            description: "Refused while it still has branches. Its images are removed.",
            roles: ["admin"],
            params: [{ name: "id" }],
            ok: { description: "Deleted", example: { message: "Restaurant deleted" } },
            errors: {
                404: restaurantNotFound,
                409: failure(
                    "RESTAURANT_HAS_BRANCHES - delete its branches first; RESTAURANT_HAS_BALANCE - money is still owed either way (settle it in Finance first)",
                    "RESTAURANT_HAS_BRANCHES",
                    "Restaurant still has 2 branches; delete them first"
                ),
            },
        }),
    },

    "/restaurants/manage": {
        get: op({
            tag: "Restaurants",
            summary: "Restaurants I manage",
            description:
                "Administrators see every restaurant, listed or not, and may filter by owner or search by name. " +
                "A vendor sees the restaurants they own and the ones they are on the staff of (an `ownerId` filter is ignored), " +
                "each with `access`: `owner` or `staff` (staff do not see `commissionRate`). " + TEAM_NOTE,
            roles: ["admin", "vendor"],
            query: [
                ...pagingQuery(),
                { name: "cuisine", schema: { type: "string", enum: CUISINE_ENUM } },
                { name: "isActive", schema: { type: "boolean" } },
                { name: "ownerId", schema: { type: "string" } },
                { name: "q", schema: { type: "string", minLength: 2 }, description: "Name contains (literal, case-insensitive)" },
            ],
            ok: { description: "One page of restaurants", example: { restaurants: [{ ...managedRestaurant, access: "owner" }], pagination: paginationExample } },
        }),
    },

    "/restaurants/manage/{id}": {
        get: op({
            tag: "Restaurants",
            summary: "A restaurant I manage, with its branches",
            description: "Includes unlisted restaurants and the owner id; for a vendor, `access` (`owner` / `staff`). 404 for a vendor neither owning nor on the staff of it.",
            roles: ["admin", "vendor"],
            params: [{ name: "id" }],
            ok: { description: "The restaurant", example: { restaurant: { ...restaurantCore, ownerId: managedRestaurant.ownerId, commissionRate: null, access: "owner" }, branches: [branch] } },
            errors: { 404: restaurantNotFound },
        }),
    },

    "/restaurants/{id}/branches": {
        post: op({
            tag: "Branches",
            summary: "Open a branch",
            description: `${hoursNote} \`preparationMinutes\` (5-180, default 20) is added to each zone's travel time for arrival estimates. The owner only (staff: 403 OWNER_ONLY).`,
            roles: ["admin", "vendor"],
            params: [{ name: "id", description: "The restaurant id" }],
            body: { example: branchBody },
            ok: { status: 201, description: "The new branch", example: { message: "Branch created", branch } },
            errors: { 403: ownerOnly, 404: restaurantNotFound, 422: zoneMissing },
        }),
    },

    "/restaurants/branches/{branchId}": {
        get: op({
            tag: "Branches",
            summary: "A branch and its restaurant",
            description: "`canTakeOrders` = restaurant listed AND branch accepting orders AND inside its hours now.",
            params: [{ name: "branchId" }],
            ok: { description: "The branch", example: { branch, restaurant: restaurantCore } },
            errors: { 404: branchNotFound },
        }),
        patch: op({
            tag: "Branches",
            summary: "Edit a branch",
            description:
                "Any of name, address (replaced whole; `location: { lat, lng }` is the optional map pin shown on tracking screens), " +
                "phone, `isAcceptingOrders` (the owner's pause switch), `offersPickup`, preparationMinutes " +
                "and `servesZones` (replaces the whole list). Hours have their own route. The owner and the restaurant's staff.",
            roles: ["admin", "vendor"],
            params: [{ name: "branchId" }],
            body: { example: { isAcceptingOrders: false } },
            ok: { description: "The updated branch", example: { message: "Branch updated", branch: { ...branch, isAcceptingOrders: false, canTakeOrders: false } } },
            errors: { 404: branchNotFound, 422: zoneMissing },
        }),
        delete: op({
            tag: "Branches",
            summary: "Close a branch for good",
            description: "Refused while its menu still has products. The owner only (staff: 403 OWNER_ONLY).",
            roles: ["admin", "vendor"],
            params: [{ name: "branchId" }],
            ok: { description: "Deleted", example: { message: "Branch deleted" } },
            errors: {
                403: ownerOnly,
                404: branchNotFound,
                409: failure("BRANCH_HAS_PRODUCTS - remove its menu first", "BRANCH_HAS_PRODUCTS", "Branch still has 12 products on its menu; remove them first"),
            },
        }),
    },

    "/restaurants/branches/{branchId}/menu": {
        get: op({
            tag: "Branches",
            summary: "A branch's menu",
            description:
                "Products on the menu (`available`), products by name. When the restaurant has placed products in its own " +
                "sections, `layout` is `sections`: the restaurant's active sections in its order, then anything in no section " +
                "(`section: null`) last. Otherwise `layout` is `categories`: grouped by platform category - categories by name, " +
                "uncategorised last. Sold-out items stay listed with `isOrderable: false`. The branch carries " +
                "`canTakeOrders` so the page can show Closed without another request.",
            params: [{ name: "branchId" }],
            ok: {
                description: "The menu",
                example: {
                    branch,
                    restaurant: restaurantCore,
                    layout: "sections",
                    sections: [{ section: sectionExample, category: null, products: [productExample] }],
                },
            },
            errors: { 404: branchNotFound },
        }),
    },

    "/restaurants/branches/{branchId}/hours": {
        put: op({
            tag: "Branches",
            summary: "Replace a branch's weekly hours",
            description: `${hoursNote} Windows are stored sorted by day then opening time; up to 21 windows.`,
            roles: ["admin", "vendor"],
            params: [{ name: "branchId" }],
            body: { example: { openingHours: branch.openingHours } },
            ok: { description: "The branch with its new hours", example: { message: "Opening hours updated", branch } },
            errors: { 404: branchNotFound },
        }),
    },

    "/restaurants/{id}/sections": {
        get: op({
            tag: "Menu sections",
            summary: "A restaurant's menu sections",
            description: `${sectionsNote} Active sections of a listed restaurant, in order.`,
            params: [{ name: "id" }],
            ok: { description: "Sections", example: { sections: [section] } },
            errors: { 404: failure("RESTAURANT_NOT_FOUND", "RESTAURANT_NOT_FOUND", "Restaurant not found") },
        }),
        post: op({
            tag: "Menu sections",
            summary: "Add a menu section",
            description: `${sectionsNote} A new section goes last unless \`sortOrder\` is given. Audited.`,
            roles: ["admin", "vendor"],
            params: [{ name: "id" }],
            body: { example: { name: "Offers", nameAr: "العروض", sortOrder: 0 } },
            ok: { status: 201, description: "Created", example: { message: "Section created", section: { ...section, name: "Offers", nameAr: "العروض" } } },
            errors: {
                404: failure("RESTAURANT_NOT_FOUND - not a restaurant you manage", "RESTAURANT_NOT_FOUND", "Restaurant not found"),
                409: failure("SECTION_EXISTS; TOO_MANY_SECTIONS", "SECTION_EXISTS", "This restaurant already has a section with that name"),
            },
        }),
    },

    "/restaurants/{id}/sections/order": {
        put: op({
            tag: "Menu sections",
            summary: "Reorder the menu sections",
            description: "Send every section id of the restaurant, each once, in the new order.",
            roles: ["admin", "vendor"],
            params: [{ name: "id" }],
            body: { example: { sectionIds: ["665f6a119a3e4d0012ab7002", "665f6a119a3e4d0012ab7001"] } },
            ok: { description: "The new order", example: { message: "Sections reordered", sections: [section] } },
            errors: { 404: failure("RESTAURANT_NOT_FOUND", "RESTAURANT_NOT_FOUND", "Restaurant not found") },
        }),
    },

    "/restaurants/manage/{id}/sections": {
        get: op({
            tag: "Menu sections",
            summary: "Every menu section, hidden ones too",
            roles: ["admin", "vendor"],
            params: [{ name: "id" }],
            ok: { description: "Sections", example: { sections: [section, { ...section, _id: "665f6a119a3e4d0012ab7003", name: "Ramadan", isActive: false, sortOrder: 1 }] } },
            errors: { 404: failure("RESTAURANT_NOT_FOUND", "RESTAURANT_NOT_FOUND", "Restaurant not found") },
        }),
    },

    "/restaurants/sections/{sectionId}": {
        patch: op({
            tag: "Menu sections",
            summary: "Rename, move or hide a section",
            description: "Any of `name`, `nameAr` (\"\" clears it), `sortOrder`, `isActive`. A hidden section's products show under the untitled group at the end. Audited.",
            roles: ["admin", "vendor"],
            params: [{ name: "sectionId" }],
            body: { example: { name: "Our burgers", isActive: true } },
            ok: { description: "Updated", example: { message: "Section updated", section: { ...section, name: "Our burgers" } } },
            errors: { 404: sectionNotFound, 409: failure("SECTION_EXISTS", "SECTION_EXISTS", "This restaurant already has a section with that name") },
        }),
        delete: op({
            tag: "Menu sections",
            summary: "Delete a section",
            description: "Its products stay on the menu, in no section. Audited.",
            roles: ["admin", "vendor"],
            params: [{ name: "sectionId" }],
            ok: { description: "Deleted", example: { message: "Section deleted", productsMoved: 4 } },
            errors: { 404: sectionNotFound },
        }),
    },
};
