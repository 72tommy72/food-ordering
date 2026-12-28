import type { PaginationMeta, PaginationParams } from "../../common/http/pagination";
import type { BalanceStatus, MovementTotals, SettledSummary } from "./finance.fold";
import type { LedgerParty, LedgerType } from "./finance.split";

export interface DateRange {
    from?: Date;
    to?: Date;
}

export interface StatementQuery extends PaginationParams, DateRange {}

export interface BalancesQuery {
    status?: BalanceStatus;
}

export type MovementKind = "payout" | "collection";

export interface MovementInput {
    amount: number;
    /** A bank transfer or receipt number. The same reference cannot be recorded twice for one party. */
    reference?: string;
    note?: string;
}

export interface BalanceResponse {
    balance: number;
    status: BalanceStatus;
    earnings: number;
    cashCollected: number;
    tips: number;
    deliveryPay: number;
    adjustments: number;
    payouts: number;
    collections: number;
    entries: number;
    lastEntryAt: string | null;
}

export interface RestaurantBalanceResponse extends BalanceResponse {
    restaurantId: string;
    name: string;
}

export interface DriverBalanceResponse extends BalanceResponse {
    driverId: string;
    name: string;
}

export interface LedgerEntryResponse {
    _id: string;
    type: LedgerType;
    amount: number;
    currency: string;
    orderId: string | null;
    orderNumber: string | null;
    reference: string | null;
    note: string | null;
    at: string;
}

export interface StatementResponse {
    party: { type: LedgerParty; _id: string; name: string };
    currency: string;
    balance: number;
    status: BalanceStatus;
    range: { from: string | null; to: string | null };
    totals: MovementTotals;
    entries: LedgerEntryResponse[];
    pagination: PaginationMeta;
}

export interface FinanceSummaryResponse {
    range: { from: string; to: string; currency: string };
    delivered: SettledSummary;
    outstanding: {
        restaurants: { payable: number; receivable: number };
        drivers: { payable: number; receivable: number };
    };
}
