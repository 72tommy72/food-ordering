import { orderRepository, Ref } from "./order.repository";
import { AppError } from "../../common/errors/app-error";
import { releaseCoupon } from "../Coupon/coupon.service";
import logger from "../../utils/logger";

/**
 * Stock and coupon compensation, shared by checkout, payment settlement and
 * cancellation - the three places an order takes or gives back something
 * that is not its own.
 */

export interface Reservation {
    productId: Ref;
    quantity: number;
}

/** One reservation per product: two lines of the same product draw on the same shelf. */
export function aggregate(lines: Array<{ productId: Ref; quantity: number }>): Reservation[] {
    const byProduct = new Map<string, number>();
    for (const line of lines) byProduct.set(String(line.productId), (byProduct.get(String(line.productId)) ?? 0) + line.quantity);
    return [...byProduct].map(([productId, quantity]) => ({ productId, quantity }));
}

/**
 * Reserves every product atomically, one at a time. If one cannot be had - or
 * the database fails part-way - the ones already taken are handed back before
 * the error leaves this function, so a failed reservation never leaks stock.
 */
export async function reserveStock(lines: Array<{ productId: Ref; quantity: number }>): Promise<Reservation[]> {
    const taken: Reservation[] = [];
    try {
        for (const want of aggregate(lines)) {
            if (!(await orderRepository.reserveOne(want.productId, want.quantity))) {
                const current = await orderRepository.findProductStock(want.productId);
                throw AppError.conflict(
                    current ? `Only ${current.quantity} left of ${current.name}` : "An item in your basket is no longer available",
                    "INSUFFICIENT_STOCK"
                );
            }
            taken.push(want);
        }
        return taken;
    } catch (error) {
        await releaseStock(taken);
        throw error;
    }
}

export async function releaseStock(reservations: Reservation[]): Promise<void> {
    for (const r of reservations) await orderRepository.releaseOne(r.productId, r.quantity);
}

/**
 * Hands a consumed coupon use back. Never throws - it runs inside paths that
 * are already handling the real outcome - but never fails quietly either.
 */
export async function giveCouponBack(couponId: Ref | undefined, userId: Ref, why: string): Promise<void> {
    if (!couponId) {
        logger.error(`Cannot release a coupon use for user ${String(userId)} (${why}): no coupon id recorded`);
        return;
    }
    try {
        await releaseCoupon(couponId, userId);
    } catch (error) {
        logger.error(`Coupon release failed for user ${String(userId)} (${why}): ${(error as Error).message}`);
    }
}
