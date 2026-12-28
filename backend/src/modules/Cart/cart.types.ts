import type { SelectionInput, SelectionSnapshot } from "../Product/selection";
import type { Totals } from "../../common/money/totals";

export type { SelectionInput, SelectionSnapshot };

/** Most of one line a basket may hold - a typo guard, not a business limit. */
export const MAX_LINE_QUANTITY = 99;
/** How many distinct lines one basket may hold. */
export const MAX_CART_LINES = 50;
/** One basket, at most this many branches - one order each at checkout. */
export const MAX_GROUP_BRANCHES = 3;

/* ------------------------------------------------------------------ inputs */

export interface AddLineInput {
    productId: string;
    quantity: number;
    selections?: SelectionInput[];
    note?: string;
    /** Adding from another branch empties the basket first - only when asked to. */
    replaceCart?: boolean;
    /** Adding from another branch keeps the basket and orders from both (up to 3 branches): one order each. */
    addToGroup?: boolean;
}

export interface UpdateLineInput {
    quantity?: number;
    selections?: SelectionInput[];
    note?: string;
}

/** One line of a past order, as reordering reads it. */
export interface ReorderLine {
    productId: string;
    name: string;
    quantity: number;
    selections: SelectionInput[];
    note?: string;
}

/** Why a line of the past order was not put back in the basket (or not in full). */
export type ReorderSkipReason = "PRODUCT_REMOVED" | "UNAVAILABLE" | "OUT_OF_STOCK" | "OPTIONS_CHANGED" | "QUANTITY_REDUCED";

export interface ReorderSkip {
    productId: string;
    name: string;
    reason: ReorderSkipReason;
    message: string;
}

/** Optional delivery context for the cart page: price delivery to this address or zone. */
export interface CartViewQuery {
    addressId?: string;
    zoneId?: string;
    /** Price it as a pickup order: no delivery terms, and the branch must offer pickup. */
    fulfillment?: "delivery" | "pickup";
    /** Check the branch is open at this time instead of now (ordering ahead). */
    scheduledFor?: Date;
}

/* ----------------------------------------------------------------- outputs */

/**
 * Why a line cannot be ordered as it stands. The line is kept - deleting what
 * a customer chose without telling them is worse - and the cart says what to fix.
 */
export type LineIssueCode = "PRODUCT_REMOVED" | "UNAVAILABLE" | "OUT_OF_STOCK" | "INSUFFICIENT_STOCK" | "OPTIONS_CHANGED";

export interface LineIssue {
    code: LineIssueCode;
    message: string;
}

export interface CartLineResponse {
    lineId: string;
    productId: string;
    name: string;
    nameAr: string | null;
    image: string | null;
    /** The restaurant recommends this dish ("Chef Pick"). */
    chefPick: boolean;
    quantity: number;
    /** The product's base price now; null when the product is gone. */
    basePrice: number | null;
    /** Base plus picked options, now. */
    unitPrice: number;
    lineTotal: number;
    selections: SelectionSnapshot[];
    note?: string;
    issue?: LineIssue;
}

export interface CartBranchResponse {
    _id: string;
    name: string;
    nameAr: string | null;
    restaurantId: string;
    restaurantName: string;
    restaurantNameAr: string | null;
    restaurantLogo: string | null;
    isOpenNow: boolean;
    canTakeOrders: boolean;
    preparationMinutes: number;
}

export interface CartDeliveryResponse {
    zone: { _id: string; name: string; nameAr: string | null; city: string };
    served: boolean;
    fee: number;
    minimumOrder: number;
    /** Items after discount reach the zone's minimum. */
    meetsMinimum: boolean;
    etaMinutes: number;
}

/** Everything that stops a checkout right now, in the order a customer should fix them. */
export type CheckoutBlockerCode =
    | "CART_EMPTY"
    | "CART_NEEDS_ATTENTION"
    | "COUPON_NOT_USABLE"
    | "BRANCH_CLOSED"
    | "PICKUP_NOT_AVAILABLE"
    | "ORDERING_PAUSED"
    | "ZONE_NOT_SERVED"
    | "BELOW_MINIMUM_ORDER";

export interface CheckoutBlocker {
    code: CheckoutBlockerCode;
    message: string;
    /** In a basket from several branches: the branch it is about. */
    branchId?: string;
}

/** One branch's part of the basket - one order at checkout. */
export interface CartGroupResponse {
    branch: CartBranchResponse | null;
    /** The lines of this part (`lineId`s, in basket order). */
    lineIds: string[];
    totals: Totals;
    delivery: CartDeliveryResponse | null;
    /** Whether the basket's coupon applies to this part. */
    couponApplies: boolean;
}

export interface CartView {
    cart: {
        _id: string;
        branch: CartBranchResponse | null;
        items: CartLineResponse[];
        itemCount: number;
        coupon: { code: string; discountType: "percentage" | "fixed"; discountValue: number } | null;
        updatedAt: string;
        /** One part per branch (one order each at checkout); a single-branch basket has one. */
        groups: CartGroupResponse[];
    };
    totals: Totals & { currency: string };
    /** Present when the request named an address or zone. */
    delivery: CartDeliveryResponse | null;
    canCheckout: boolean;
    blockers: CheckoutBlocker[];
}
