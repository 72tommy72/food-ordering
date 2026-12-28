import { money } from "../../common/money/totals";
import type { CommissionSnapshot, LedgerType } from "./finance.split";

/**
 * Balances and totals, folded in the application from ledger entries and
 * delivered orders - pure functions, so the money rules are pinned by unit
 * tests rather than hidden in a query.
 */

export type BalanceStatus = "payable" | "receivable" | "settled";

/** Positive: the platform owes the party (payable). Negative: the party owes the platform (receivable). */
export const statusOf = (balance: number): BalanceStatus => (balance > 0 ? "payable" : balance < 0 ? "receivable" : "settled");

export interface MovementTotals {
    /** A restaurant's share of its delivered orders. */
    earnings: number;
    /** Cash taken at the door or the counter and kept, as a positive number. */
    cashCollected: number;
    tips: number;
    /** A driver's pay for the deliveries they carried. */
    deliveryPay: number;
    /** Corrections, signed (a complaint charged to a restaurant is negative). */
    adjustments: number;
    /** Money the platform sent the party, as a positive number. */
    payouts: number;
    /** Money the party handed to the platform. */
    collections: number;
    /** The signed sum of every entry counted. */
    net: number;
    entries: number;
}

export interface BalanceFigure extends MovementTotals {
    balance: number;
    status: BalanceStatus;
    lastEntryAt: Date | null;
}

export interface FoldableEntry {
    partyId: unknown;
    type: LedgerType;
    amount: number;
    at: Date;
}

const emptyTotals = (): MovementTotals => ({ earnings: 0, cashCollected: 0, tips: 0, deliveryPay: 0, adjustments: 0, payouts: 0, collections: 0, net: 0, entries: 0 });

function add(totals: MovementTotals, entry: FoldableEntry): void {
    totals.entries += 1;
    totals.net = money(totals.net + entry.amount);
    const size = Math.abs(entry.amount);
    switch (entry.type) {
        case "earning":
            totals.earnings = money(totals.earnings + entry.amount);
            break;
        case "cash_collected":
            totals.cashCollected = money(totals.cashCollected + size);
            break;
        case "tip":
            totals.tips = money(totals.tips + entry.amount);
            break;
        case "delivery_pay":
            totals.deliveryPay = money(totals.deliveryPay + entry.amount);
            break;
        case "adjustment":
            totals.adjustments = money(totals.adjustments + entry.amount);
            break;
        case "payout":
            totals.payouts = money(totals.payouts + size);
            break;
        case "collection":
            totals.collections = money(totals.collections + size);
            break;
    }
}

/** Movement totals over some entries (a statement's date range, say). */
export function totalsOf(entries: FoldableEntry[]): MovementTotals {
    const totals = emptyTotals();
    for (const e of entries) add(totals, e);
    return totals;
}

/** Every party's all-time balance, keyed by party id. */
export function balancesOf(entries: FoldableEntry[]): Map<string, BalanceFigure> {
    const byParty = new Map<string, BalanceFigure>();
    for (const e of entries) {
        const id = String(e.partyId);
        const figure = byParty.get(id) ?? { ...emptyTotals(), balance: 0, status: "settled" as BalanceStatus, lastEntryAt: null };
        add(figure, e);
        figure.balance = figure.net;
        figure.status = statusOf(figure.balance);
        if (!figure.lastEntryAt || e.at > figure.lastEntryAt) figure.lastEntryAt = e.at;
        byParty.set(id, figure);
    }
    return byParty;
}

/** What is owed each way across a set of balances. */
export function outstandingOf(balances: Iterable<{ balance: number }>): { payable: number; receivable: number } {
    let payable = 0;
    let receivable = 0;
    for (const b of balances) {
        if (b.balance > 0) payable = money(payable + b.balance);
        else if (b.balance < 0) receivable = money(receivable - b.balance);
    }
    return { payable, receivable };
}

export interface SettledOrder {
    totalBefore: number;
    discount: number;
    deliveryFee: number;
    tip?: number;
    totalPrice: number;
    walletApplied?: number;
    paymentMethod: "card" | "cash";
    commission?: CommissionSnapshot;
    /** What the platform owes the driver who carried it (0 when none did). */
    driverPaid?: number;
}

export interface SettledSummary {
    orders: number;
    /** What customers paid, tips included. */
    gross: number;
    itemSales: number;
    commission: number;
    vendorEarnings: number;
    deliveryFees: number;
    platformFundedDiscounts: number;
    restaurantFundedDiscounts: number;
    tips: number;
    /** Commission + delivery fees - the discounts the platform funded. */
    platformEarnings: number;
    /** What the platform owes drivers for carrying these orders. */
    driverPay: number;
    /** Platform earnings less driver pay. */
    platformNet: number;
    cashOrders: number;
    /** Cash taken at doors and counters (the wallet part is never cash). */
    cashTaken: number;
    /** What customers paid from their wallets. */
    walletUsed: number;
}

/**
 * The platform's side of delivered orders. An order without a commission
 * snapshot (imported from the single-restaurant version) was never
 * commissioned: all of its item sales count as the restaurant's.
 */
export function summariseSettled(orders: SettledOrder[]): SettledSummary {
    const s: SettledSummary = {
        orders: 0,
        gross: 0,
        itemSales: 0,
        commission: 0,
        vendorEarnings: 0,
        deliveryFees: 0,
        platformFundedDiscounts: 0,
        restaurantFundedDiscounts: 0,
        tips: 0,
        platformEarnings: 0,
        driverPay: 0,
        platformNet: 0,
        cashOrders: 0,
        cashTaken: 0,
        walletUsed: 0,
    };
    for (const o of orders) {
        const split = o.commission;
        s.orders += 1;
        s.gross = money(s.gross + o.totalPrice);
        s.itemSales = money(s.itemSales + o.totalBefore - o.discount);
        s.deliveryFees = money(s.deliveryFees + o.deliveryFee);
        s.tips = money(s.tips + (o.tip ?? 0));
        s.commission = money(s.commission + (split?.amount ?? 0));
        s.vendorEarnings = money(s.vendorEarnings + (split ? split.vendorEarnings : o.totalBefore - o.discount));
        s.platformFundedDiscounts = money(s.platformFundedDiscounts + (split?.platformFundedDiscount ?? 0));
        s.restaurantFundedDiscounts = money(s.restaurantFundedDiscounts + (split ? split.restaurantFundedDiscount : o.discount));
        s.platformEarnings = money(s.platformEarnings + (split ? split.platformEarnings : o.deliveryFee));
        s.driverPay = money(s.driverPay + (o.driverPaid ?? 0));
        s.walletUsed = money(s.walletUsed + (o.walletApplied ?? 0));
        if (o.paymentMethod === "cash") {
            s.cashOrders += 1;
            s.cashTaken = money(s.cashTaken + Math.max(0, o.totalPrice - (o.walletApplied ?? 0)));
        }
    }
    s.platformNet = money(s.platformEarnings - s.driverPay);
    return s;
}
