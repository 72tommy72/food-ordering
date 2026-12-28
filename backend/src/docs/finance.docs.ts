import { failure, op, pagingQuery, paginationExample } from "./builder";

/**
 * Commission, restaurant earnings, driver cash, payouts and collections: the
 * money between the platform and the people it works with.
 */

const ledgerRules =
    "Every delivered order is booked into a ledger: the restaurant's EARNING (item sales after the discounts it funded, less " +
    "commission), for a cash order the CASH_COLLECTED by whoever took it (the driver; the restaurant for a pickup or a delivery " +
    "without a platform driver) as a negative amount, and the TIP to whoever delivered. Administrators record PAYOUTS they send " +
    "(negative) and COLLECTIONS of cash handed in (positive). A driver who carried an order also earns its DELIVERY_PAY (base + " +
    "per km, frozen on the order at checkout from `driverPayPerDelivery` / `driverPayPerKm`); cash is only what was due - the part " +
    "paid from the customer's wallet is never cash. An ADJUSTMENT is a correction, such as the cost of a customer complaint " +
    "charged to the restaurant (negative). A balance is the sum of the entries: positive = `payable` (the " +
    "platform owes the party), negative = `receivable` (the party owes the platform), zero = `settled`.";

const balance = {
    balance: 1240.5,
    status: "payable",
    earnings: 8410.5,
    cashCollected: 3170,
    tips: 0,
    deliveryPay: 0,
    adjustments: -45,
    payouts: 4000,
    collections: 0,
    entries: 96,
    lastEntryAt: "2026-03-01T20:14:00.000Z",
};
const restaurantRow = { restaurantId: "665f1a119a3e4d0012ab3601", name: "Nile Burger House", ...balance };
const driverRow = {
    driverId: "665f1a119a3e4d0012ab3401",
    name: "rider1",
    ...balance,
    balance: -860,
    status: "receivable",
    earnings: 0,
    cashCollected: 5210,
    tips: 350,
    deliveryPay: 1840,
    adjustments: 0,
    payouts: 0,
    collections: 4000,
};

const entry = {
    _id: "665f4a119a3e4d0012ab4001",
    type: "earning",
    amount: 285.6,
    currency: "EGP",
    orderId: "665f3a119a3e4d0012ab3a01",
    orderNumber: "AB3A01",
    reference: null,
    note: null,
    at: "2026-03-01T20:14:00.000Z",
};
const totals = { earnings: 2140.2, cashCollected: 910, tips: 0, deliveryPay: 0, adjustments: 0, payouts: 1000, collections: 0, net: 230.2, entries: 21 };
const statementExample = {
    party: { type: "restaurant", _id: restaurantRow.restaurantId, name: restaurantRow.name },
    currency: "EGP",
    balance: 1240.5,
    status: "payable",
    range: { from: "2026-02-01T00:00:00.000Z", to: null },
    totals,
    entries: [entry, { ...entry, _id: "665f4a119a3e4d0012ab4002", type: "cash_collected", amount: -361 }],
    pagination: paginationExample,
};

const statusQuery = [{ name: "status", schema: { type: "string", enum: ["payable", "receivable", "settled"] }, description: "Only balances in this state" }];
const rangeQuery = [
    { name: "from", schema: { type: "string", format: "date-time" } },
    { name: "to", schema: { type: "string", format: "date-time" } },
];
const statementQuery = [...rangeQuery, ...pagingQuery()];
const statementNote =
    "`balance`/`status` are all-time; `totals` and `entries` (newest first) cover the range given (default: everything). " +
    "`totals.net` is the signed sum of the entries in the range.";

const movementBody = { example: { amount: 1000, reference: "TRX-2026-0301-17", note: "Weekly settlement" } };
const movementNote =
    "`amount` is positive (two decimals). `reference` (a transfer or receipt number) can be recorded once per party - a double " +
    "submit answers 409 DUPLICATE_REFERENCE instead of booking twice. The party is notified; the audit log records field names only.";
const movementOk = (type: "payout" | "collection", after: typeof balance) => ({
    status: 201,
    description: "The entry and the balance after it",
    example: {
        message: `${type === "payout" ? "Payout" : "Collection"} of 1000 recorded`,
        entry: { ...entry, _id: "665f4a119a3e4d0012ab4003", type, amount: type === "payout" ? -1000 : 1000, orderId: null, orderNumber: null, reference: "TRX-2026-0301-17", note: "Weekly settlement" },
        balance: after,
    },
});
const exceeds = (what: string) =>
    failure(`AMOUNT_EXCEEDS_BALANCE - ${what}; DUPLICATE_REFERENCE - this reference is already recorded for this party`, "AMOUNT_EXCEEDS_BALANCE", "Nile Burger House is owed 1240.5 - a payout cannot be larger");
const restaurantNotFound = failure("RESTAURANT_NOT_FOUND - no such restaurant (or not yours)", "RESTAURANT_NOT_FOUND", "Restaurant not found");
const driverNotFound = failure("DRIVER_NOT_FOUND - no driver account with this id", "DRIVER_NOT_FOUND", "Driver not found");

export const financeDocs = {
    "/finance/summary": {
        get: op({
            tag: "Finance",
            summary: "Platform money summary",
            description:
                "Over the orders booked (delivered) in the range - default the last 30 days, at most 366: what customers paid (`gross`, " +
                "tips included), item sales, `commission`, `vendorEarnings`, delivery fees, the discounts each side funded, tips, and " +
                "`platformEarnings` (commission + delivery fees - platform-funded discounts), `driverPay` owed for carrying them and " +
                "`platformNet` (platform earnings - driver pay), the cash taken and what customers paid from their wallets (`walletUsed`). " +
                "`outstanding` is what is owed each way " +
                "right now, across every restaurant and driver. " +
                ledgerRules,
            roles: ["admin"],
            query: rangeQuery,
            ok: {
                description: "The summary",
                example: {
                    range: { from: "2026-02-01T00:00:00.000Z", to: "2026-03-02T23:59:59.000Z", currency: "EGP" },
                    delivered: {
                        orders: 128,
                        gross: 48110.5,
                        itemSales: 44340.5,
                        commission: 6651.1,
                        vendorEarnings: 37689.4,
                        deliveryFees: 3350,
                        platformFundedDiscounts: 820,
                        restaurantFundedDiscounts: 390,
                        tips: 420,
                        platformEarnings: 9181.1,
                        driverPay: 2240,
                        platformNet: 6941.1,
                        cashOrders: 70,
                        cashTaken: 26410,
                        walletUsed: 640,
                    },
                    outstanding: { restaurants: { payable: 12040.2, receivable: 310 }, drivers: { payable: 120, receivable: 2860 } },
                },
            },
            errors: { 400: failure("INVALID_RANGE - `from` after `to`, or more than 366 days", "INVALID_RANGE", "`from` must be before `to`") },
        }),
    },

    "/finance/reconcile": {
        post: op({
            tag: "Finance",
            summary: "Book missing ledger entries",
            description:
                "Walks every delivered order and books any entry that is missing (after a crash between a delivery and its booking, " +
                "say). Safe to run at any time: nothing is ever booked twice. Orders imported from the single-restaurant version carry " +
                "no commission and are not booked.",
            roles: ["admin"],
            ok: { description: "What was checked and booked", example: { message: "The ledger is up to date", ordersChecked: 128, entriesBooked: 0 } },
        }),
    },

    "/finance/restaurants": {
        get: op({
            tag: "Finance",
            summary: "Restaurant balances",
            description:
                "Administrators: every restaurant with ledger history. Vendors: each restaurant they own. Largest amounts first. " + ledgerRules,
            roles: ["admin", "vendor"],
            query: statusQuery,
            ok: { description: "The balances", example: { currency: "EGP", restaurants: [restaurantRow], outstanding: { payable: 1240.5, receivable: 0 } } },
        }),
    },

    "/finance/restaurants/{id}": {
        get: op({
            tag: "Finance",
            summary: "A restaurant's statement",
            description: `${statementNote} A vendor can read only restaurants they own (a restaurant's staff: 403 OWNER_ONLY).`,
            roles: ["admin", "vendor"],
            params: [{ name: "id" }],
            query: statementQuery,
            ok: { description: "The statement", example: statementExample },
            errors: {
                400: failure("INVALID_RANGE - `from` after `to`", "INVALID_RANGE", "`from` must be before `to`"),
                403: failure("FORBIDDEN - wrong role; OWNER_ONLY - you are on the restaurant's staff, and money is its owner's", "OWNER_ONLY", "Only the restaurant's owner can do this"),
                404: restaurantNotFound,
            },
        }),
    },

    "/finance/restaurants/{id}/payouts": {
        post: op({
            tag: "Finance",
            summary: "Record a payout to a restaurant",
            description: `Money the platform sent the restaurant; its balance goes down. At most what it is owed. ${movementNote}`,
            roles: ["admin"],
            params: [{ name: "id" }],
            body: movementBody,
            ok: movementOk("payout", { ...balance, balance: 240.5, payouts: 5000 }),
            errors: { 404: restaurantNotFound, 409: exceeds("the payout is larger than what the restaurant is owed") },
        }),
    },

    "/finance/restaurants/{id}/collections": {
        post: op({
            tag: "Finance",
            summary: "Record cash handed in by a restaurant",
            description: `Cash a restaurant took from customers (pickups, its own deliveries) and handed to the platform. At most what it owes. ${movementNote}`,
            roles: ["admin"],
            params: [{ name: "id" }],
            body: movementBody,
            ok: movementOk("collection", { ...balance, balance: -120, status: "receivable", collections: 1000 }),
            errors: { 404: restaurantNotFound, 409: exceeds("the restaurant owes less than this") },
        }),
    },

    "/finance/drivers": {
        get: op({
            tag: "Finance",
            summary: "Driver balances",
            description: "Every driver with ledger history, largest amounts first. A driver typically owes the cash collected at the door less their tips. " + ledgerRules,
            roles: ["admin"],
            query: statusQuery,
            ok: { description: "The balances", example: { currency: "EGP", drivers: [driverRow], outstanding: { payable: 0, receivable: 860 } } },
        }),
    },

    "/finance/drivers/me": {
        get: op({
            tag: "Finance",
            summary: "My cash and tips",
            description: `The calling driver's statement: cash collected at the door, tips, cash handed in, payouts. ${statementNote}`,
            roles: ["driver"],
            query: statementQuery,
            ok: {
                description: "The statement",
                example: {
                    ...statementExample,
                    party: { type: "driver", _id: driverRow.driverId, name: driverRow.name },
                    balance: -860,
                    status: "receivable",
                    totals: { earnings: 0, cashCollected: 910, tips: 35, deliveryPay: 0, adjustments: 0, payouts: 0, collections: 500, net: -375, entries: 9 },
                    entries: [{ ...entry, type: "cash_collected", amount: -361 }, { ...entry, _id: "665f4a119a3e4d0012ab4004", type: "tip", amount: 15 }],
                },
            },
            errors: { 400: failure("INVALID_RANGE - `from` after `to`", "INVALID_RANGE", "`from` must be before `to`") },
        }),
    },

    "/finance/drivers/{id}": {
        get: op({
            tag: "Finance",
            summary: "A driver's statement",
            description: statementNote,
            roles: ["admin"],
            params: [{ name: "id" }],
            query: statementQuery,
            ok: { description: "The statement", example: { ...statementExample, party: { type: "driver", _id: driverRow.driverId, name: driverRow.name } } },
            errors: { 400: failure("INVALID_RANGE - `from` after `to`", "INVALID_RANGE", "`from` must be before `to`"), 404: driverNotFound },
        }),
    },

    "/finance/drivers/{id}/collections": {
        post: op({
            tag: "Finance",
            summary: "Record cash handed in by a driver",
            description: `The cash a driver collected at the door, handed to the platform. At most what the driver owes. ${movementNote}`,
            roles: ["admin"],
            params: [{ name: "id" }],
            body: movementBody,
            ok: movementOk("collection", { ...balance, balance: 140, status: "payable", earnings: 0, cashCollected: 5210, tips: 350, payouts: 0, collections: 5000 }),
            errors: { 404: driverNotFound, 409: exceeds("the driver owes less than this") },
        }),
    },

    "/finance/drivers/{id}/payouts": {
        post: op({
            tag: "Finance",
            summary: "Record a payout to a driver",
            description: `Money sent to a driver the platform owes - typically card-order tips. At most what the driver is owed. ${movementNote}`,
            roles: ["admin"],
            params: [{ name: "id" }],
            body: movementBody,
            ok: movementOk("payout", { ...balance, balance: 0, status: "settled", earnings: 0, cashCollected: 0, tips: 1000, payouts: 1000 }),
            errors: { 404: driverNotFound, 409: exceeds("the payout is larger than what the driver is owed") },
        }),
    },
};
