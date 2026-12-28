import { failure, op, paginationExample, pagingQuery } from "./builder";

/** The customer's wallet: credit, loyalty points and invitations. */

const rules = {
    loyalty: { enabled: true, pointsPerUnit: 0.1, pointValue: 0.1, minRedeem: 100 },
    referral: { enabled: true, referrerReward: 50, refereeReward: 30 },
};

const entry = {
    _id: "665f4a119a3e4d0012ab5001",
    asset: "money",
    type: "order_refund",
    amount: 120,
    orderId: "665f1a119a3e4d0012ab3a10",
    note: null,
    at: "2026-03-01T12:00:00.000Z",
};

const balance = { money: 150, points: 340 };

export const walletDocs = {
    "/wallet": {
        get: op({
            tag: "Wallet",
            summary: "My wallet",
            description:
                "The wallet balance (money that pays for orders - send `useWallet: true` at checkout), loyalty points and what " +
                "they are worth, the customer's invitation code (created on first call) and the platform's current rules. " +
                "Money comes in from refunds of wallet payments, support credits, invitations, redeemed points and administrators. " +
                "Points are earned on delivered orders: `pointsPerUnit` per unit of item sales after discounts, rounded down. " +
                "An invitation pays both people once the invited customer's first order is delivered.",
            roles: ["customer"],
            ok: { description: "The wallet", example: { wallet: { currency: "EGP", balance: 150, points: 340, pointsWorth: 34, referralCode: "K7QX2MA", ...rules } } },
        }),
    },

    "/wallet/entries": {
        get: op({
            tag: "Wallet",
            summary: "Wallet history",
            description:
                "Every movement, newest first. `amount` is signed (a payment is negative). Types: `order_payment`, `order_refund`, " +
                "`issue_credit`, `referral`, `points_earned`, `points_redeemed`, `admin_adjustment`, `forfeit`, `tip` (a tip given after delivery).",
            roles: ["customer"],
            query: [{ name: "asset", schema: { type: "string", enum: ["money", "points"] }, description: "Only money, or only points" }, ...pagingQuery()],
            ok: { description: "Entries", example: { entries: [entry, { ...entry, _id: "665f4a119a3e4d0012ab5002", asset: "points", type: "points_earned", amount: 34 }], pagination: paginationExample } },
        }),
    },

    "/wallet/points/redeem": {
        post: op({
            tag: "Wallet",
            summary: "Redeem points",
            description: "Turns points into wallet money at `pointValue` each. At least `minRedeem` points at a time.",
            roles: ["customer"],
            body: { example: { points: 200 } },
            ok: { description: "Redeemed", example: { message: "200 points added 20 EGP to your wallet", points: 200, credited: 20, balance: { money: 170, points: 140 } } },
            errors: {
                409: failure(
                    "LOYALTY_DISABLED - points are switched off; BELOW_MINIMUM_REDEEM - fewer than `minRedeem`; INSUFFICIENT_POINTS - the balance is lower",
                    "INSUFFICIENT_POINTS",
                    "You do not have that many points"
                ),
            },
        }),
    },

    "/wallet/users/{id}": {
        get: op({
            tag: "Wallet",
            summary: "A customer's wallet",
            roles: ["admin"],
            params: [{ name: "id", description: "The user's id" }],
            query: pagingQuery(),
            ok: { description: "Balance and entries", example: { balance, entries: [entry], pagination: paginationExample } },
            errors: { 404: failure("USER_NOT_FOUND", "USER_NOT_FOUND", "User not found") },
        }),
    },

    "/wallet/users/{id}/adjust": {
        post: op({
            tag: "Wallet",
            summary: "Credit or debit a wallet",
            description:
                "A goodwill credit or a correction. `amount` is signed; a debit may not take the balance below zero. The customer is " +
                "notified of a credit. Recorded in the audit log (field names only).",
            roles: ["admin"],
            params: [{ name: "id", description: "The user's id" }],
            body: { example: { asset: "money", amount: 50, note: "Sorry for the late delivery" } },
            ok: { description: "Adjusted", example: { message: "Wallet adjusted", balance } },
            errors: {
                404: failure("USER_NOT_FOUND", "USER_NOT_FOUND", "User not found"),
                409: failure("AMOUNT_EXCEEDS_BALANCE - the debit is larger than the balance", "AMOUNT_EXCEEDS_BALANCE", "A debit cannot take the balance below zero"),
            },
        }),
    },
};
