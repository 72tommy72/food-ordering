import { failure, op } from "./builder";

/** Dashboard figures for administrators (the platform) and vendors (their branches). */

const range = { from: "2026-02-01T00:00:00.000Z", to: "2026-03-02T23:59:59.000Z", currency: "EGP", timezone: "Africa/Cairo" };
const summary = {
    orders: 142,
    byStatus: { pending: 3, processing: 2, ready: 0, out_for_delivery: 1, delivered: 128, cancelled: 8 },
    revenue: 51230.5,
    itemSales: 47680.5,
    deliveryFees: 3550,
    tips: 420,
    discounts: 1210,
    commission: 6960.1,
    vendorEarnings: 40720.4,
    averageOrderValue: 381.12,
    cancelled: 8,
    cancellationRate: 0.056,
    byPaymentMethod: { card: { orders: 61, revenue: 23110 }, cash: { orders: 73, revenue: 28120.5 } },
    byFulfillment: { delivery: 120, pickup: 14 },
};
const point = { period: "2026-03-01", orders: 7, revenue: 2410, cancelled: 0 };
const product = { productId: "665f1b2c9a3e4d0012ab34cd", name: "Classic Smash Burger", quantity: 214, revenue: 39590, orders: 131 };
const place = { _id: "665f1a119a3e4d0012ab3701", name: "Zamalek", orders: 90, revenue: 33120, cancelled: 5 };

const rules =
    "Covers orders CREATED in the range (default: the last 30 days; at most 366). An order counts towards revenue unless it " +
    "was cancelled or is a card checkout nobody paid for - unpaid cash orders count, since the cash is collected at the door. " +
    "`revenue` is what customers pay (items after discount, plus delivery and tips); `itemSales` excludes delivery. " +
    "`commission` is the platform's share of the item sales at each order's frozen rate, and `vendorEarnings` the restaurants' " +
    "share (item sales after the discounts they funded, less commission) - for orders not yet delivered, what they will be. Periods are " +
    "calendar days in the platform time zone, and every period in the range is present (zeros included).";

const dateQuery = [
    { name: "from", schema: { type: "string", format: "date-time" } },
    { name: "to", schema: { type: "string", format: "date-time" } },
];
const branchQuery = { name: "branchId", schema: { type: "string" }, description: "One branch (vendors: only their own - anything else yields zeros)" };
/** Figures are money: a restaurant's owner reads them, its staff do not. */
const ownerOnly = {
    403: failure(
        "FORBIDDEN - wrong role; OWNER_ONLY - a vendor on a restaurant's staff asked for its figures (only its owner reads them)",
        "OWNER_ONLY",
        "Only the restaurant's owner can do this"
    ),
};

export const reportDocs = {
    "/reports/dashboard": {
        get: op({
            tag: "Reports",
            summary: "Dashboard",
            description: `${rules} Administrators also get \`platform\`: account, driver and restaurant counts.`,
            roles: ["admin", "vendor"],
            errors: ownerOnly,
            query: [...dateQuery, branchQuery],
            ok: {
                description: "Summary, daily series, top 5 products and per-branch figures",
                example: {
                    range,
                    summary,
                    series: [point],
                    topProducts: [product],
                    branches: [place],
                    platform: { customers: 5120, vendors: 38, drivers: 64, driversOnShift: 17, restaurants: 41, listedRestaurants: 37 },
                },
            },
        }),
    },
    "/reports/sales": {
        get: op({
            tag: "Reports",
            summary: "Sales over time",
            description: `${rules} \`groupBy\` week starts on Monday; month on the 1st.`,
            roles: ["admin", "vendor"],
            errors: ownerOnly,
            query: [...dateQuery, branchQuery, { name: "groupBy", schema: { type: "string", enum: ["day", "week", "month"], default: "day" } }],
            ok: { description: "The series and its summary", example: { range, groupBy: "day", series: [point], summary } },
        }),
    },
    "/reports/top-products": {
        get: op({
            tag: "Reports",
            summary: "Best sellers",
            description: "By quantity sold, then revenue. Counted orders only.",
            roles: ["admin", "vendor"],
            errors: ownerOnly,
            query: [...dateQuery, branchQuery, { name: "limit", schema: { type: "integer", minimum: 1, maximum: 50, default: 10 } }],
            ok: { description: "Products", example: { range, products: [product] } },
        }),
    },
    "/reports/restaurants": {
        get: op({
            tag: "Reports",
            summary: "Restaurants side by side",
            description: "Orders, revenue and cancellations per restaurant, highest revenue first.",
            roles: ["admin"],
            query: dateQuery,
            ok: { description: "Restaurants", example: { range, restaurants: [{ ...place, _id: "665f1a119a3e4d0012ab3601", name: "Nile Burger House" }] } },
        }),
    },
};
