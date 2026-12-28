import { failure, op } from "./builder";

/**
 * The basket: one branch (or up to three, one order each), lines with option
 * picks, a coupon, and a live view that prices everything now and lists every
 * reason a checkout would be refused.
 */

const line = {
    lineId: "665f3a119a3e4d0012ab3901",
    productId: "665f1b2c9a3e4d0012ab34cd",
    name: "Classic Smash Burger",
    nameAr: "برجر سماش كلاسيك",
    image: "https://res.cloudinary.com/demo/image/upload/v1/burger.png",
    quantity: 2,
    basePrice: 185,
    unitPrice: 280,
    lineTotal: 560,
    selections: [
        { groupId: "665f1b2c9a3e4d0012ab3500", groupName: "Size", groupNameAr: "الحجم", options: [{ optionId: "665f1b2c9a3e4d0012ab3502", name: "Double", nameAr: "دبل", priceDelta: 60 }] },
        { groupId: "665f1b2c9a3e4d0012ab3510", groupName: "Extras", groupNameAr: "إضافات", options: [{ optionId: "665f1b2c9a3e4d0012ab3511", name: "Bacon", nameAr: "بيكون", priceDelta: 35 }] },
    ],
    note: "No pickles",
};

export const cartViewExample = {
    cart: {
        _id: "665f3a119a3e4d0012ab3900",
        branch: {
            _id: "665f1a119a3e4d0012ab3701",
            name: "Zamalek",
            nameAr: "الزمالك",
            restaurantId: "665f1a119a3e4d0012ab3601",
            restaurantName: "Nile Burger House",
            restaurantNameAr: "بيت برجر النيل",
            restaurantLogo: null,
            isOpenNow: true,
            canTakeOrders: true,
            preparationMinutes: 20,
        },
        items: [
            line,
            {
                lineId: "665f3a119a3e4d0012ab3902",
                productId: "665f1b2c9a3e4d0012ab34ce",
                name: "Truffle Fries",
                nameAr: null,
                image: null,
                quantity: 1,
                basePrice: 95,
                unitPrice: 0,
                lineTotal: 0,
                selections: [],
                issue: { code: "OUT_OF_STOCK", message: "Truffle Fries is sold out" },
            },
        ],
        itemCount: 3,
        coupon: { code: "SAVE10", discountType: "percentage", discountValue: 10 },
        updatedAt: "2026-03-01T12:00:00.000Z",
        groups: [
            {
                branch: { _id: "665f1a119a3e4d0012ab3701", name: "Zamalek", nameAr: "الزمالك", restaurantId: "665f1a119a3e4d0012ab3601", restaurantName: "Nile Burger House", restaurantNameAr: "بيت برجر النيل", restaurantLogo: null, isOpenNow: true, canTakeOrders: true, preparationMinutes: 20 },
                lineIds: ["665f3a119a3e4d0012ab3901", "665f3a119a3e4d0012ab3902"],
                totals: { totalBefore: 560, discount: 56, deliveryFee: 25, tip: 0, totalPrice: 529 },
                delivery: { zone: { _id: "665f1a119a3e4d0012ab3501", name: "Zamalek", nameAr: "الزمالك", city: "Cairo" }, served: true, fee: 25, minimumOrder: 100, meetsMinimum: true, etaMinutes: 45 },
                couponApplies: true,
            },
        ],
    },
    totals: { totalBefore: 560, discount: 56, deliveryFee: 25, tip: 0, totalPrice: 529, currency: "EGP" },
    delivery: { zone: { _id: "665f1a119a3e4d0012ab3501", name: "Zamalek", nameAr: "الزمالك", city: "Cairo" }, served: true, fee: 25, minimumOrder: 100, meetsMinimum: true, etaMinutes: 45 },
    canCheckout: false,
    blockers: [{ code: "CART_NEEDS_ATTENTION", message: "Some items need your attention before you can order" }],
};

const blockersNote =
    "`blockers` lists everything that would stop a checkout now: CART_EMPTY, CART_NEEDS_ATTENTION (a line has an `issue`: " +
    "PRODUCT_REMOVED, UNAVAILABLE, OUT_OF_STOCK, INSUFFICIENT_STOCK or OPTIONS_CHANGED - the line is kept and left out of the totals), " +
    "COUPON_NOT_USABLE (the coupon no longer applies; its discount is not counted), ORDERING_PAUSED, BRANCH_CLOSED, " +
    "ZONE_NOT_SERVED and BELOW_MINIMUM_ORDER (the last two only when an address or zone was given).\n\n" +
    "**Several restaurants**: `cart.groups` has one part per branch - one order each at checkout - with its own lines, totals, " +
    "delivery terms and minimum; `totals` adds them up (`delivery` is the first part's). A blocker about one part carries its " +
    "`branchId`. The coupon applies to one part (`couponApplies`): the restaurant it is limited to, or the first branch for a " +
    "platform-wide coupon.";

const lineNotFound = failure("CART_LINE_NOT_FOUND - no such line in your basket", "CART_LINE_NOT_FOUND", "That item is not in your basket");
const inProgress = failure(
    "CHECKOUT_IN_PROGRESS - an order is being placed from this basket right now",
    "CHECKOUT_IN_PROGRESS",
    "Your order is being placed - try again in a moment"
);

export const cartDocs = {
    "/cart": {
        get: op({
            tag: "Cart",
            summary: "My basket, priced now",
            description:
                "Every line priced at today's prices with its option picks, the totals (`totalPrice = totalBefore - discount + deliveryFee`), " +
                "and - when `addressId` or `zoneId` is given - the delivery fee, minimum and arrival estimate for that place. " +
                blockersNote,
            roles: ["customer"],
            query: [
                { name: "addressId", schema: { type: "string" }, description: "One of your saved addresses" },
                { name: "zoneId", schema: { type: "string" }, description: "Or a delivery zone directly (not both)" },
                { name: "fulfillment", schema: { type: "string", enum: ["delivery", "pickup"] }, description: "pickup: no delivery terms; blocks with PICKUP_NOT_AVAILABLE if the branch does not offer it" },
                { name: "scheduledFor", schema: { type: "string", format: "date-time" }, description: "Check the branch is open at this time instead of now" },
            ],
            ok: { description: "The basket", example: cartViewExample },
            errors: { 404: failure("ADDRESS_NOT_FOUND / ZONE_NOT_FOUND - the address or zone named does not exist", "ADDRESS_NOT_FOUND", "Address not found") },
        }),
        delete: op({
            tag: "Cart",
            summary: "Empty my basket",
            description: "Removes every line and the coupon; the basket then belongs to no branch.",
            roles: ["customer"],
            ok: { description: "The empty basket", example: { ...cartViewExample, cart: { ...cartViewExample.cart, branch: null, items: [], itemCount: 0, coupon: null } } },
            errors: { 409: inProgress },
        }),
    },

    "/cart/items": {
        post: op({
            tag: "Cart",
            summary: "Add to basket",
            description:
                "`selections` is one entry per option group you pick from: `{ groupId, optionIds }`. Required groups must be picked. " +
                "The same product with the same picks and note merges into its existing line. Adding a product from another branch " +
                "answers 409 CART_BRANCH_MISMATCH unless `replaceCart: true` (empties the basket first) or `addToGroup: true` (keeps it: " +
                "the basket then holds up to 3 branches and checkout places one order per branch, paid together - see POST /order/checkout).",
            roles: ["customer"],
            body: {
                example: {
                    productId: line.productId,
                    quantity: 2,
                    selections: [
                        { groupId: "665f1b2c9a3e4d0012ab3500", optionIds: ["665f1b2c9a3e4d0012ab3502"] },
                        { groupId: "665f1b2c9a3e4d0012ab3510", optionIds: ["665f1b2c9a3e4d0012ab3511"] },
                    ],
                    note: "No pickles",
                },
            },
            ok: { description: "The basket", example: cartViewExample },
            errors: {
                404: failure("PRODUCT_NOT_FOUND - no such product, not on the menu, or its restaurant is not listed", "PRODUCT_NOT_FOUND", "Product not found or unavailable"),
                409: failure(
                    "CART_BRANCH_MISMATCH - the basket holds another branch's items (send replaceCart: true or addToGroup: true); GROUP_FULL - already 3 branches; OUT_OF_STOCK; " +
                        "INSUFFICIENT_STOCK - more than is left across all your lines of it; CART_FULL - 50 lines; CHECKOUT_IN_PROGRESS",
                    "CART_BRANCH_MISMATCH",
                    "Your basket has items from Nile Burger House - Zamalek. Start a new basket to order from here."
                ),
                422: failure("VALIDATION_ERROR / INVALID_SELECTION - a required group was not picked, too many picks, or an unknown/unavailable option", "INVALID_SELECTION", 'Choose an option for "Size"'),
            },
        }),
    },

    "/cart/items/{lineId}": {
        patch: op({
            tag: "Cart",
            summary: "Change a line",
            description: "Any of `quantity` (0 removes the line), `selections` (replaces the picks) and `note` (\"\" clears it). A change that makes the line identical to another merges them.",
            roles: ["customer"],
            params: [{ name: "lineId" }],
            body: { example: { quantity: 3 } },
            ok: { description: "The basket", example: cartViewExample },
            errors: {
                404: lineNotFound,
                409: failure("PRODUCT_UNAVAILABLE - the product is gone (remove the line); INSUFFICIENT_STOCK; CHECKOUT_IN_PROGRESS", "INSUFFICIENT_STOCK", "Only 3 left of Classic Smash Burger"),
                422: failure("VALIDATION_ERROR / INVALID_SELECTION", "INVALID_SELECTION", 'Choose at most 1 option for "Size"'),
            },
        }),
        delete: op({
            tag: "Cart",
            summary: "Remove a line",
            roles: ["customer"],
            params: [{ name: "lineId" }],
            ok: { description: "The basket", example: cartViewExample },
            errors: { 404: lineNotFound, 409: inProgress },
        }),
    },

    "/cart/coupon": {
        post: op({
            tag: "Cart",
            summary: "Apply a coupon",
            description:
                "Checked against this basket, this restaurant and your own redemptions; nothing is consumed until the order is placed. " +
                "Checkout checks it again, so a basket edited below the coupon's minimum is refused there.",
            roles: ["customer"],
            body: { example: { code: "SAVE10" } },
            ok: { description: "The basket with the coupon", example: { message: "Coupon applied - you save 56", ...cartViewExample } },
            errors: {
                400: failure(
                    "CART_EMPTY; COUPON_EXPIRED; COUPON_MIN_AMOUNT - the items are below the coupon's minimum; COUPON_NOT_APPLICABLE - the coupon belongs to another restaurant",
                    "COUPON_MIN_AMOUNT",
                    "Coupon requires a minimum order of 200"
                ),
                404: failure("COUPON_NOT_FOUND - unknown or inactive code", "COUPON_NOT_FOUND", "Coupon not found or inactive"),
                409: failure("COUPON_EXHAUSTED / COUPON_ALREADY_USED / CHECKOUT_IN_PROGRESS", "COUPON_ALREADY_USED", "You have already used this coupon"),
            },
        }),
        delete: op({
            tag: "Cart",
            summary: "Remove the coupon",
            roles: ["customer"],
            ok: { description: "The basket without a coupon", example: { ...cartViewExample, cart: { ...cartViewExample.cart, coupon: null } } },
            errors: { 409: inProgress },
        }),
    },
};
