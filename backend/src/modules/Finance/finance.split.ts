import { money } from "../../common/money/totals";

/**
 * Who gets what from an order - pure arithmetic, shared by checkout (which
 * freezes the split on the order) and the ledger (which books it on delivery).
 *
 *   base            = items - the part of the discount the RESTAURANT funds
 *   commission      = base x rate                       (the platform's share)
 *   vendorEarnings  = base - commission                 (the restaurant's share)
 *   platformEarnings= commission + deliveryFee - the part of the discount the PLATFORM funds
 *   tip             -> whoever delivered it, in full
 *
 * A coupon limited to one restaurant is funded by that restaurant; a
 * platform-wide coupon is funded by the platform. Nothing is commissioned on
 * the delivery fee or the tip. The parts always add back up:
 *
 *   vendorEarnings + platformEarnings + tip = totalPrice
 */

export type CouponFunding = "restaurant" | "platform";

export interface CommissionSnapshot {
    rate: number;
    base: number;
    amount: number;
    restaurantFundedDiscount: number;
    platformFundedDiscount: number;
    vendorEarnings: number;
    platformEarnings: number;
}

export function splitOrder(
    totals: { totalBefore: number; discount: number; deliveryFee: number },
    rate: number,
    fundedBy: CouponFunding | null
): CommissionSnapshot {
    const restaurantFundedDiscount = fundedBy === "restaurant" ? totals.discount : 0;
    const platformFundedDiscount = fundedBy === "restaurant" ? 0 : totals.discount;
    const base = money(totals.totalBefore - restaurantFundedDiscount);
    const amount = money(base * rate);
    return {
        rate,
        base,
        amount,
        restaurantFundedDiscount,
        platformFundedDiscount,
        vendorEarnings: money(base - amount),
        platformEarnings: money(amount + totals.deliveryFee - platformFundedDiscount),
    };
}

export type LedgerParty = "restaurant" | "driver";
export const LEDGER_TYPES = ["earning", "cash_collected", "tip", "delivery_pay", "adjustment", "payout", "collection"] as const;
/**
 * EARNING - a restaurant's share of a delivered order. CASH_COLLECTED - cash
 * kept at the door or the counter. TIP - the deliverer's tip. DELIVERY_PAY -
 * what the platform pays a driver per delivery. ADJUSTMENT - a correction,
 * such as the cost of a customer's complaint charged to the restaurant.
 * PAYOUT / COLLECTION - money sent to, or handed in by, the party.
 */
export type LedgerType = (typeof LEDGER_TYPES)[number];

export interface LedgerDraft {
    party: LedgerParty;
    partyId: string;
    orderId?: string;
    type: LedgerType;
    /** Signed: positive = the platform owes this party; negative = the party owes the platform. */
    amount: number;
    /** Makes an order's entries idempotent: booking a delivery twice writes nothing twice. */
    key: string;
    note?: string;
}

export interface DeliveredOrder {
    _id: unknown;
    restaurantId: unknown;
    totalPrice: number;
    /** Paid from the customer's wallet - never collected at the door. */
    walletApplied?: number;
    /** A split card order: the part paid in cash at the hand-over. */
    cashAmount?: number;
    tip?: number;
    paymentMethod: "card" | "cash";
    fulfillment?: "delivery" | "pickup";
    delivery?: { driverId: unknown } | null;
    /** The driver's pay for this delivery, frozen at checkout. */
    driverPay?: { amount: number } | null;
    commission: CommissionSnapshot;
}

/**
 * What a delivered order means for each party's balance.
 *
 *  - the restaurant earns its share;
 *  - cash stays with whoever took it at the door or the counter: a driver, or
 *    the restaurant itself (a pickup, or a delivery made without a platform
 *    driver) - and that cash is owed on to the platform;
 *    Only what was due is cash: the wallet part was paid in the app;
 *  - the tip belongs to whoever delivered: the driver, or the restaurant when
 *    it delivered the order itself;
 *  - a driver who carried the order earns the delivery pay frozen on it.
 */
export function deliveryEntries(order: DeliveredOrder): LedgerDraft[] {
    const id = String(order._id);
    const restaurant = String(order.restaurantId);
    const driver = order.fulfillment !== "pickup" && order.delivery?.driverId ? String(order.delivery.driverId) : null;
    const entries: LedgerDraft[] = [
        { party: "restaurant", partyId: restaurant, orderId: id, type: "earning", amount: order.commission.vendorEarnings, key: `${id}:restaurant:earning` },
    ];

    // Cash: all that was due on a cash order; the cash part of a split card order.
    const cash = order.paymentMethod === "cash" ? money(Math.max(0, order.totalPrice - (order.walletApplied ?? 0))) : money(order.cashAmount ?? 0);
    if (cash > 0) {
        entries.push(
            driver
                ? { party: "driver", partyId: driver, orderId: id, type: "cash_collected", amount: -cash, key: `${id}:driver:cash` }
                : { party: "restaurant", partyId: restaurant, orderId: id, type: "cash_collected", amount: -cash, key: `${id}:restaurant:cash` }
        );
    }

    const tip = order.tip ?? 0;
    if (tip > 0) {
        entries.push(
            driver
                ? { party: "driver", partyId: driver, orderId: id, type: "tip", amount: tip, key: `${id}:driver:tip` }
                : { party: "restaurant", partyId: restaurant, orderId: id, type: "tip", amount: tip, key: `${id}:restaurant:tip` }
        );
    }

    const pay = order.driverPay?.amount ?? 0;
    if (driver && pay > 0) entries.push({ party: "driver", partyId: driver, orderId: id, type: "delivery_pay", amount: pay, key: `${id}:driver:pay` });
    return entries;
}
