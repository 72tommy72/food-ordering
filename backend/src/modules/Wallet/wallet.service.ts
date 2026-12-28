import { randomBytes, randomUUID } from "crypto";
import { walletRepository, WalletDraft, WalletEntryRecord } from "./wallet.repository";
import { WalletAsset } from "./wallet.model";
import { authRepository } from "../Auth/auth.repository";
import type { OrderRecord } from "../Order/order.repository";
import { getPlatformSettings } from "../Settings/settings.service";
import { notifyUser } from "../Notification/notification.service";
import { walletMessages } from "../Notification/notification.messages";
import { recordAudit } from "../Audit/audit.service";
import { AppError } from "../../common/errors/app-error";
import { Actor } from "../../common/types/actor";
import { money } from "../../common/money/totals";
import { PaginationMeta, PaginationParams } from "../../common/http/pagination";
import logger from "../../utils/logger";

/**
 * The customer's wallet: money (credit from refunds of wallet payments,
 * support credits, invitations, redeemed points and administrators) and
 * loyalty points (earned on delivered orders). Money pays for orders at
 * checkout; points turn into money.
 *
 * Every movement is an entry with a unique key, so booking the same credit or
 * debit twice writes nothing twice; a spend that would take a balance below
 * zero - two checkouts at once - is taken back and refused.
 */

/** Invitations one person is paid for, at most. */
export const MAX_REFERRAL_REWARDS = 50;

const orderKey = (order: { _id: unknown }, what: string) => `order:${String(order._id)}:${what}`;

export async function balances(userId: string): Promise<{ money: number; points: number }> {
    const [cash, points] = await Promise.all([walletRepository.balance(userId, "money"), walletRepository.balance(userId, "points")]);
    return { money: cash, points };
}

/* ------------------------------------------------------------ checkout */

/** How much of `total` the wallet can pay right now. */
export async function spendableFor(userId: string, total: number): Promise<number> {
    const available = await walletRepository.balance(userId, "money");
    return money(Math.max(0, Math.min(available, total)));
}

/**
 * Takes the wallet part of an order's price. Idempotent per order. Throws a
 * 409 when the balance no longer covers it (spent in another checkout
 * meanwhile) - a business refusal checkout and settlement already handle.
 */
/** Random pause, so spends that collided do not collide again. */
const backOff = () => new Promise((resolve) => setTimeout(resolve, 15 + Math.floor(Math.random() * 60)));
const SPEND_ATTEMPTS = 4;

/**
 * Books a debit and keeps it only if the balance stays at or above zero. When
 * two spends collide, each sees the other's debit and steps back; a spend the
 * balance would still cover on its own tries again after a short random pause,
 * so a collision does not refuse both. Answers whether this call booked it
 * (false: the key was already booked); throws `refusal` when it cannot be covered.
 */
async function spend(draft: WalletDraft, refusal: () => AppError): Promise<boolean> {
    const cost = -draft.amount;
    for (let attempt = 1; ; attempt += 1) {
        const written = await walletRepository.book([draft]);
        if (written === 0) return false;
        if ((await walletRepository.balance(draft.userId, draft.asset)) >= 0) return true;
        await walletRepository.removeByKey(draft.key);
        if (attempt >= SPEND_ATTEMPTS || (await walletRepository.balance(draft.userId, draft.asset)) < cost) throw refusal();
        await backOff();
    }
}

export async function payFromWallet(order: { _id: unknown; userId: unknown; walletApplied?: number }): Promise<boolean> {
    const amount = order.walletApplied ?? 0;
    if (amount <= 0) return false;
    return spend(
        { userId: String(order.userId), asset: "money", type: "order_payment", amount: -amount, key: orderKey(order, "wallet"), orderId: String(order._id) },
        () => AppError.conflict("Your wallet balance changed - it no longer covers this amount. Try again.", "WALLET_INSUFFICIENT")
    );
}

/**
 * A changed order costs more and the customer pays the difference from the
 * wallet: booked as an order payment under its own key (it comes back with the
 * order's wallet part if the order is cancelled).
 */
export async function payOrderDifference(orderId: unknown, userId: unknown, amount: number, key: string): Promise<boolean> {
    return spend(
        { userId: String(userId), asset: "money", type: "order_payment", amount: -amount, key, orderId: String(orderId) },
        () => AppError.conflict("Your wallet does not cover the difference - pay it in cash instead", "WALLET_INSUFFICIENT")
    );
}

/** Takes back a difference paid by `payOrderDifference` when the change could not be saved. */
export async function undoOrderDifference(key: string): Promise<void> {
    await walletRepository.removeByKey(key).catch((error: Error) => logger.error(`Could not undo wallet entry ${key}: ${error.message}`));
}

/** Money back to the wallet for a changed order that now costs less. Once per key. */
export async function creditOrderDifference(orderId: unknown, userId: unknown, amount: number, key: string): Promise<void> {
    if (amount <= 0) return;
    await walletRepository.book([{ userId: String(userId), asset: "money", type: "order_refund", amount, key, orderId: String(orderId) }]);
}

/** Takes a tip given after delivery from the wallet - once per order; 409 when the balance does not cover it. */
export async function payTipFromWallet(orderId: unknown, userId: unknown, amount: number): Promise<boolean> {
    return spend(
        { userId: String(userId), asset: "money", type: "tip", amount: -amount, key: `order:${String(orderId)}:after-tip`, orderId: String(orderId) },
        () => AppError.conflict("Your wallet does not cover this tip - tip by card instead", "WALLET_INSUFFICIENT")
    );
}

/**
 * Takes back a wallet payment for an order that was never written (checkout
 * or settlement failed after the payment). Only for the call that booked it.
 */
export async function undoWalletPayment(orderId: unknown): Promise<void> {
    try {
        await walletRepository.removeByKey(`order:${String(orderId)}:wallet`);
    } catch (error) {
        logger.error(`Could not undo the wallet payment of order ${String(orderId)}: ${(error as Error).message}`);
    }
}

/**
 * Gives back what the wallet paid towards a cancelled order (once) - net of
 * anything already given back, whether it was taken at checkout or when a
 * change to the order cost more. Never throws.
 */
export async function refundToWallet(order: { _id: unknown; userId: unknown; walletApplied?: number }): Promise<void> {
    try {
        // Only what was actually taken comes back.
        const amount = await walletRepository.netPaidForOrder(order._id);
        if (amount <= 0) return;
        await walletRepository.book([{ userId: String(order.userId), asset: "money", type: "order_refund", amount, key: orderKey(order, "wallet-back"), orderId: String(order._id) }]);
    } catch (error) {
        logger.error(`Wallet refund for order ${String(order._id)} failed: ${(error as Error).message}`);
    }
}

/* ---------------------------------------------------- after a delivery */

/**
 * What a delivered order earns: loyalty points on its item sales, and - for
 * a customer's first delivered order after an invitation - the referral
 * credit for both people. Never throws: the delivery has happened.
 */
export async function rewardDelivered(order: OrderRecord): Promise<void> {
    try {
        const settings = await getPlatformSettings();
        if (settings.loyaltyEnabled && settings.loyaltyPointsPerUnit > 0) {
            const points = Math.floor(money(order.totalBefore - order.discount) * settings.loyaltyPointsPerUnit);
            if (points > 0) {
                await walletRepository.book([{ userId: String(order.userId), asset: "points", type: "points_earned", amount: points, key: orderKey(order, "points"), orderId: String(order._id) }]);
            }
        }
        if (settings.referralEnabled) await rewardReferral(String(order.userId), settings.referrerReward, settings.refereeReward, settings.currency);
    } catch (error) {
        logger.error(`Rewards for order ${order._id} failed: ${(error as Error).message}`);
    }
}

async function rewardReferral(userId: string, referrerReward: number, refereeReward: number, currency: string): Promise<void> {
    const user = await authRepository.findById(userId);
    if (!user?.referredBy || user.referralRewardedAt) return;
    if (!(await authRepository.markReferralRewarded(userId))) return;

    const referrer = String(user.referredBy);
    if (refereeReward > 0) {
        await walletRepository.book([{ userId, asset: "money", type: "referral", amount: refereeReward, key: `referral:${userId}:referee` }]);
        await notifyUser(userId, "wallet.referral", walletMessages.referralReward(refereeReward, currency, false));
    }
    const inviter = await authRepository.findById(referrer);
    if (referrerReward > 0 && inviter && !inviter.deletedAt && (await walletRepository.countReferrerRewards(referrer)) < MAX_REFERRAL_REWARDS) {
        await walletRepository.book([{ userId: referrer, asset: "money", type: "referral", amount: referrerReward, key: `referral:${userId}:referrer` }]);
        await notifyUser(referrer, "wallet.referral", walletMessages.referralReward(referrerReward, currency, true));
    }
}

/* ------------------------------------------------------------- points */

/** Turns points into wallet money at the platform's point value. */
export async function redeemPoints(userId: string, points: number): Promise<{ message: string; points: number; credited: number; balance: { money: number; points: number } }> {
    const settings = await getPlatformSettings();
    if (!settings.loyaltyEnabled) throw AppError.conflict("Loyalty points are switched off", "LOYALTY_DISABLED");
    if (points < settings.loyaltyMinRedeem) throw AppError.conflict(`Redeem at least ${settings.loyaltyMinRedeem} points`, "BELOW_MINIMUM_REDEEM");
    const credited = money(points * settings.loyaltyPointValue);
    if (credited <= 0) throw AppError.conflict("These points are worth nothing yet", "BELOW_MINIMUM_REDEEM");

    const id = randomUUID();
    await spend({ userId, asset: "points", type: "points_redeemed", amount: -points, key: `redeem:${id}:points` }, () =>
        AppError.conflict("You do not have that many points", "INSUFFICIENT_POINTS")
    );
    await walletRepository.book([{ userId, asset: "money", type: "points_redeemed", amount: credited, key: `redeem:${id}:money` }]);
    return { message: `${points} points added ${credited} ${settings.currency} to your wallet`, points, credited, balance: await balances(userId) };
}

/* ------------------------------------------------------------- views */

export interface WalletEntryResponse {
    _id: string;
    asset: WalletAsset;
    type: string;
    amount: number;
    orderId: string | null;
    note: string | null;
    at: string;
}

const toEntry = (e: WalletEntryRecord): WalletEntryResponse => ({
    _id: String(e._id),
    asset: e.asset,
    type: e.type,
    amount: e.amount,
    orderId: e.orderId ? String(e.orderId) : null,
    note: e.note ?? null,
    at: e.at.toISOString(),
});

/** The person's invitation code, created on first use. */
async function referralCodeOf(userId: string): Promise<string | null> {
    const user = await authRepository.findById(userId);
    if (!user) return null;
    if (user.referralCode) return user.referralCode;
    for (let attempt = 0; attempt < 5; attempt += 1) {
        const code = randomBytes(5).toString("base64url").replace(/[^A-Za-z0-9]/g, "").slice(0, 7).toUpperCase().padEnd(7, "X");
        const set = await authRepository.setReferralCodeIfMissing(userId, code);
        if (set) return set;
    }
    return null;
}

export async function myWallet(userId: string): Promise<{
    wallet: {
        currency: string;
        balance: number;
        points: number;
        pointsWorth: number;
        referralCode: string | null;
        loyalty: { enabled: boolean; pointsPerUnit: number; pointValue: number; minRedeem: number };
        referral: { enabled: boolean; referrerReward: number; refereeReward: number };
    };
}> {
    const [settings, bal, code] = await Promise.all([getPlatformSettings(), balances(userId), referralCodeOf(userId)]);
    return {
        wallet: {
            currency: settings.currency,
            balance: bal.money,
            points: bal.points,
            pointsWorth: money(bal.points * settings.loyaltyPointValue),
            referralCode: code,
            loyalty: { enabled: settings.loyaltyEnabled, pointsPerUnit: settings.loyaltyPointsPerUnit, pointValue: settings.loyaltyPointValue, minRedeem: settings.loyaltyMinRedeem },
            referral: { enabled: settings.referralEnabled, referrerReward: settings.referrerReward, refereeReward: settings.refereeReward },
        },
    };
}

const TIERS = [
    { name: "Bronze Diner", nameAr: "عميل برونزي", from: 0 },
    { name: "Silver Foodie", nameAr: "عميل فضي", from: 500 },
    { name: "Gold Gourmand", nameAr: "عميل ذهبي", from: 2000 },
] as const;

/** Lifetime savings and the loyalty tier earned from points over time. */
export async function summary(userId: string): Promise<{ summary: { currency: string; lifetimeSavings: number; pointsEarned: number; tier: { name: string; nameAr: string }; nextTier: { name: string; nameAr: string; pointsNeeded: number } | null } }> {
    const [settings, life] = await Promise.all([getPlatformSettings(), walletRepository.lifetime(userId)]);
    const index = TIERS.reduce((best, tier, i) => (life.pointsEarned >= tier.from ? i : best), 0);
    const next = TIERS[index + 1];
    return {
        summary: {
            currency: settings.currency,
            lifetimeSavings: life.savings,
            pointsEarned: life.pointsEarned,
            tier: { name: TIERS[index].name, nameAr: TIERS[index].nameAr },
            nextTier: next ? { name: next.name, nameAr: next.nameAr, pointsNeeded: next.from - life.pointsEarned } : null,
        },
    };
}

const FRIENDS_PER_MILESTONE = 5;

/** The people who joined with my code, what they earned me, and progress to the next milestone of five friends. */
export async function referrals(userId: string): Promise<{
    referrals: {
        currency: string;
        joined: number;
        rewarded: number;
        pending: number;
        rewardsEarned: number;
        milestone: { target: number; progress: number };
        friends: Array<{ name: string; joinedAt: string; status: "rewarded" | "pending"; reward: number }>;
    };
}> {
    const [settings, referred, life] = await Promise.all([getPlatformSettings(), authRepository.listReferred(userId), walletRepository.lifetime(userId)]);
    const rewarded = referred.filter((f) => f.referralRewardedAt).length;
    const target = (Math.floor(rewarded / FRIENDS_PER_MILESTONE) + 1) * FRIENDS_PER_MILESTONE;
    return {
        referrals: {
            currency: settings.currency,
            joined: referred.length,
            rewarded,
            pending: referred.length - rewarded,
            rewardsEarned: life.referralMoney,
            milestone: { target, progress: rewarded },
            friends: referred.map((f) => ({
                // privacy: first name or user name with the last part hidden
                name: f.userName.length > 3 ? `${f.userName.slice(0, -2)}${"*".repeat(2)}` : f.userName,
                joinedAt: f.createdAt.toISOString(),
                status: f.referralRewardedAt ? ("rewarded" as const) : ("pending" as const),
                reward: settings.referrerReward,
            })),
        },
    };
}

export async function entries(userId: string, asset: WalletAsset | undefined, params: PaginationParams): Promise<{ entries: WalletEntryResponse[]; pagination: PaginationMeta }> {
    const page = await walletRepository.page(userId, asset, params);
    return { entries: page.items.map(toEntry), pagination: page.meta };
}

/* -------------------------------------------------------- administrators */

export async function userWallet(userId: string, params: PaginationParams): Promise<{ balance: { money: number; points: number }; entries: WalletEntryResponse[]; pagination: PaginationMeta }> {
    const user = await authRepository.findById(userId);
    if (!user) throw AppError.notFound("User not found", "USER_NOT_FOUND");
    const [bal, page] = await Promise.all([balances(userId), entries(userId, undefined, params)]);
    return { balance: bal, ...page };
}

/**
 * An administrator credits or debits a wallet (a goodwill gesture, a
 * correction). A debit may not take the balance below zero. Audited; the
 * customer is told about a credit.
 */
export async function adjust(actor: Actor, userId: string, input: { asset: WalletAsset; amount: number; note: string }): Promise<{ message: string; balance: { money: number; points: number } }> {
    const user = await authRepository.findById(userId);
    if (!user || user.deletedAt) throw AppError.notFound("User not found", "USER_NOT_FOUND");
    const amount = input.asset === "points" ? Math.trunc(input.amount) : money(input.amount);
    if (amount === 0) throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [{ field: "amount", message: "amount cannot be 0" }]);

    const draft: WalletDraft = { userId, asset: input.asset, type: "admin_adjustment", amount, key: `adjust:${randomUUID()}`, note: input.note, createdBy: actor.id };
    if (amount > 0) await walletRepository.book([draft]);
    else await spend(draft, () => AppError.conflict("A debit cannot take the balance below zero", "AMOUNT_EXCEEDS_BALANCE"));
    await recordAudit(actor, `wallet.adjust.${input.asset}`, "wallet", userId, ["amount", "note"]);
    if (amount > 0) {
        const { currency } = await getPlatformSettings();
        await notifyUser(userId, "wallet.credit", input.asset === "money" ? walletMessages.credited(amount, currency) : walletMessages.pointsCredited(amount));
    }
    return { message: "Wallet adjusted", balance: await balances(userId) };
}

/** On account deletion: whatever is left is forfeited, so the books still add up. Never throws. */
export async function forfeitAll(userId: string): Promise<void> {
    try {
        const bal = await balances(userId);
        const drafts = [
            ...(bal.money !== 0 ? [{ userId, asset: "money" as const, type: "forfeit" as const, amount: -bal.money, key: `forfeit:${userId}:money` }] : []),
            ...(bal.points !== 0 ? [{ userId, asset: "points" as const, type: "forfeit" as const, amount: -bal.points, key: `forfeit:${userId}:points` }] : []),
        ];
        if (drafts.length) await walletRepository.book(drafts);
    } catch (error) {
        logger.error(`Wallet forfeit for ${userId} failed: ${(error as Error).message}`);
    }
}
