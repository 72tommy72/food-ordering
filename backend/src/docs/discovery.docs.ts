import { failure, op, pagingQuery, paginationExample } from "./builder";
import { productExample } from "./product.docs";

/** Search and favourites - how customers find restaurants and dishes again. */

const restaurant = {
    _id: "665f1a119a3e4d0012ab3601",
    name: "Nile Burger House",
    slug: "nile-burger-house",
    logo: null,
    cover: null,
    cuisines: ["burgers"],
    isActive: true,
    rating: { average: 4.5, count: 312 },
    serviceRating: { average: 4.7, count: 1180, stars: [12, 20, 70, 310, 768] },
    branchCount: 2,
    isOpenNow: true,
    createdAt: "2026-02-01T10:00:00.000Z",
    updatedAt: "2026-02-01T10:00:00.000Z",
};

/** Dishes in lists that mix places carry where they are sold. */
const placedProduct = {
    ...productExample,
    place: {
        branchId: productExample.branchId,
        branchName: "Zamalek",
        branchNameAr: "الزمالك",
        restaurantId: "665f1a119a3e4d0012ab3601",
        restaurantName: "Nile Burger House",
        restaurantNameAr: "بيت برجر النيل",
        restaurantLogo: null,
        isOpenNow: true,
        canTakeOrders: true,
    },
};

const qParam = {
    name: "q",
    required: true,
    schema: { type: "string", minLength: 2, maxLength: 80 },
    description:
        "Every word must match (any order), case-insensitive, as part of a word; singular/plural forms match each other. " +
        "Fewer than 2 characters answers 422 - 'keep typing', not 'nothing found'.",
};

const matching =
    "Restaurants match on name or description - English or Arabic - or when the query names a cuisine (\"burger\" or " +
    "\"برجر\" -> burgers). Arabic matches however the word was spelled (any alef, ي/ى, ة/ه, with or without harakat). " +
    "Products match on name, description or category name, and only products on the menu of LISTED restaurants are searched. " +
    "Best rated first. Restaurant results carry `branchCount` and `isOpenNow`; dish results carry `place` - the restaurant " +
    "and branch that sell it, and whether it can take an order now.";

const kindParams = [
    { name: "kind", description: "restaurant | product", example: "restaurant" },
    { name: "id", description: "The restaurant or product id" },
];

export const searchDocs = {
    "/search": {
        get: op({
            tag: "Search",
            summary: "Search everything",
            description: `Up to 5 restaurants and 10 products, and the cuisines the query names. ${matching}`,
            query: [qParam],
            ok: { description: "Results", example: { query: "burger", cuisines: ["burgers"], restaurants: [restaurant], products: [placedProduct] } },
        }),
    },
    "/search/restaurants": {
        get: op({
            tag: "Search",
            summary: "Search restaurants",
            description: matching,
            query: [qParam, ...pagingQuery()],
            ok: { description: "One page", example: { query: "burger", restaurants: [restaurant], pagination: paginationExample } },
        }),
    },
    "/search/products": {
        get: op({
            tag: "Search",
            summary: "Search dishes",
            description: `${matching} Pass \`branchId\` to search one branch's menu.`,
            query: [qParam, ...pagingQuery(), { name: "branchId", schema: { type: "string" } }],
            ok: { description: "One page", example: { query: "burger", products: [placedProduct], pagination: paginationExample } },
        }),
    },
    "/search/suggest": {
        get: op({
            tag: "Search",
            summary: "Type-ahead suggestions",
            description:
                "Names (English or Arabic) that START with the query: up to 4 restaurants, 4 distinct dish names, 3 cuisines " +
                "(an Arabic query suggests cuisines by their Arabic names).",
            query: [qParam],
            ok: {
                description: "Suggestions",
                example: {
                    query: "bur",
                    suggestions: [
                        { type: "restaurant", _id: restaurant._id, name: "Burger Lab", nameAr: "برجر لاب" },
                        { type: "product", _id: productExample._id, name: "Burger Deluxe", nameAr: "برجر ديلوكس", branchId: productExample.branchId },
                        { type: "cuisine", name: "burgers", nameAr: "برجر" },
                    ],
                },
            },
        }),
    },
};

export const favoriteDocs = {
    "/favorites": {
        get: op({
            tag: "Favorites",
            summary: "My favourites",
            description:
                "Hearted restaurants and products, newest first, resolved to full objects: restaurants with `branchCount` and " +
                "`isOpenNow`, dishes with `place` (restaurant, branch, open now). Anything no longer visible " +
                "(deleted, unlisted, off the menu) is left out rather than returned broken.",
            roles: ["customer"],
            query: [{ name: "kind", schema: { type: "string", enum: ["restaurant", "product"] } }],
            ok: { description: "Favourites", example: { restaurants: [restaurant], products: [placedProduct] } },
        }),
    },
    "/favorites/ids": {
        get: op({
            tag: "Favorites",
            summary: "My favourite ids",
            description: "Just the ids - enough to draw filled hearts on any list.",
            roles: ["customer"],
            ok: { description: "Ids by kind", example: { restaurants: [restaurant._id], products: [productExample._id] } },
        }),
    },
    "/favorites/{kind}/{id}": {
        put: op({
            tag: "Favorites",
            summary: "Heart a restaurant or product",
            description: "Idempotent - hearting twice is still one heart. At most 200 favourites.",
            roles: ["customer"],
            params: kindParams,
            ok: { description: "Hearted", example: { message: "Added to favourites", favorite: { kind: "restaurant", id: restaurant._id, isFavorite: true } } },
            errors: {
                404: failure("RESTAURANT_NOT_FOUND / PRODUCT_NOT_FOUND - nothing visible has this id", "RESTAURANT_NOT_FOUND", "Restaurant not found"),
                409: failure("FAVORITES_LIMIT_REACHED - 200 favourites already", "FAVORITES_LIMIT_REACHED", "You can keep up to 200 favourites; remove one first"),
            },
        }),
        delete: op({
            tag: "Favorites",
            summary: "Un-heart",
            description: "Idempotent - removing something that is not a favourite still answers 200.",
            roles: ["customer"],
            params: kindParams,
            ok: { description: "Removed", example: { message: "Removed from favourites", favorite: { kind: "restaurant", id: restaurant._id, isFavorite: false } } },
        }),
    },
};
