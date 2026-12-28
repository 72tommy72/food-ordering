/**
 * The single place order money is computed - for the cart page, for checkout
 * and for the order snapshot alike.
 *
 *   totalPrice = totalBefore - discount + deliveryFee + tip
 *
 *  - `totalBefore` is the items: each line's unit price (base + options) times
 *    its quantity;
 *  - the discount applies to the items only, never to delivery, and is clamped
 *    to the items so a fixed coupon larger than the basket cannot go negative;
 *  - every amount is rounded to two decimals at each step, so repeated
 *    percentage maths cannot drift.
 */

export interface CouponTerms {
    discountType?: "percentage" | "fixed";
    discountValue?: number;
}

export interface Totals {
    totalBefore: number;
    discount: number;
    deliveryFee: number;
    /** For the driver; never discounted, never commissioned. */
    tip: number;
    totalPrice: number;
}

export const money = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** Minor units (cents, piastres) - what a payment provider is told. */
export const toMinorUnits = (n: number): number => Math.round(n * 100);

export function discountFor(totalBefore: number, coupon?: CouponTerms | null): number {
    if (!coupon?.discountType || typeof coupon.discountValue !== "number") return 0;
    const raw = coupon.discountType === "percentage" ? totalBefore * (coupon.discountValue / 100) : coupon.discountValue;
    return money(Math.min(Math.max(raw, 0), totalBefore));
}

export function computeTotals(lines: Array<{ lineTotal: number }>, coupon?: CouponTerms | null, deliveryFee = 0, tip = 0): Totals {
    const totalBefore = money(lines.reduce((sum, line) => sum + line.lineTotal, 0));
    const discount = discountFor(totalBefore, coupon);
    const fee = money(Math.max(deliveryFee, 0));
    const tipped = money(Math.max(tip, 0));
    return { totalBefore, discount, deliveryFee: fee, tip: tipped, totalPrice: money(totalBefore - discount + fee + tipped) };
}
