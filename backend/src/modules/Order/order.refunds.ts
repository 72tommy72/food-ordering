import { Types } from "mongoose";
import { orderRepository, OrderRecord } from "./order.repository";
import { cardChargeOf, cashDueOf, orderNumberOf } from "./order.mapper";
import { walletRepository } from "../Wallet/wallet.repository";
import { financeRepository } from "../Finance/finance.repository";
import { vendorOwnerOfBranch } from "../Restaurant/restaurant.owner";
import { notifyUser } from "../Notification/notification.service";
import { refundMessages } from "../Notification/notification.messages";
import { AppError } from "../../common/errors/app-error";
import { money, toMinorUnits } from "../../common/money/totals";
import { stripe } from "../../utils/stripe";
import logger from "../../utils/logger";

/**
 * What has gone back to a card. Every refund the platform makes is for an
 * explicit amount, and Stripe is the record of what was actually refunded on
 * a payment - the order's cancellation refund, an administrator's partial
 * refunds and a complaint's refund all draw on the same charge.
 */

export interface CardRefund {
    id: string;
    status: string | null;
    /** In major units. */
    amount: number;
    metadata: Record<string, string>;
}

export const refundStatusOf = (status: string | null | undefined): "pending" | "succeeded" | "failed" =>
    status === "succeeded" ? "succeeded" : status === "failed" || status === "canceled" ? "failed" : "pending";

const counts = (status: string | null | undefined) => refundStatusOf(status) !== "failed";

/** Every refund Stripe holds for a payment, or null when Stripe cannot be asked right now. */
export async function listCardRefunds(paymentIntentId: string): Promise<CardRefund[] | null> {
    try {
        const list = await stripe.refunds.list({ payment_intent: paymentIntentId, limit: 100 });
        return list.data.map((r) => ({ id: r.id, status: r.status ?? null, amount: (r.amount ?? 0) / 100, metadata: (r.metadata ?? {}) as Record<string, string> }));
    } catch (error) {
        logger.warn(`Could not list refunds of ${paymentIntentId}: ${(error as Error).message}`);
        return null;
    }
}

/** What our own records say went back, for when Stripe cannot be asked. */
function recordedOnOrder(order: OrderRecord): number {
    const own = order.refund && order.refund.status !== "failed" ? order.refund.amount : 0;
    const partial = (order.partialRefunds ?? []).filter((r) => r.status !== "failed").reduce((sum, r) => sum + r.amount, 0);
    return money(own + partial);
}

/** What has gone back to the card on this order, failed refunds aside. */
export function refundedFrom(order: OrderRecord, refunds: CardRefund[] | null): number {
    if (!refunds) return recordedOnOrder(order);
    // The orders of a group share one payment: each counts only the refunds made for it.
    const own = order.group ? refunds.filter((r) => r.metadata.orderId === String(order._id)) : refunds;
    return money(own.filter((r) => counts(r.status)).reduce((sum, r) => sum + r.amount, 0));
}

/** What the card was charged - recorded at payment; an order changed since keeps it (its refunds draw on it). */
export const cardChargedOf = (order: OrderRecord): number => order.cardCharged ?? cardChargeOf(order);

/** What can still go back to the card: what it was charged, less what went back already. */
export async function cardRefundable(order: OrderRecord, refunds?: CardRefund[] | null): Promise<number> {
    if (order.paymentMethod !== "card" || !order.paymentIntentId || (order.paymentStatus !== "paid" && order.paymentStatus !== "refunded")) return 0;
    const known = refunds === undefined ? await listCardRefunds(order.paymentIntentId) : refunds;
    return money(Math.max(0, cardChargedOf(order) - refundedFrom(order, known)));
}

/**
 * What the customer paid for an order and has not had back in any way: the
 * card's charge less every refund on it, what the wallet paid less what came
 * back, the cash once handed over - less what a complaint credited to the
 * wallet. The ceiling for anything more given back, however it is given.
 */
export async function stillHeld(order: OrderRecord): Promise<number> {
    const card =
        order.paymentMethod === "card" && order.paymentIntentId && (order.paymentStatus === "paid" || order.paymentStatus === "refunded")
            ? Math.max(0, cardChargedOf(order) - refundedFrom(order, await listCardRefunds(order.paymentIntentId)))
            : 0;
    const wallet = Math.max(0, await walletRepository.netPaidForOrder(order._id));
    const cash = order.orderStatus === "delivered" ? cashDueOf(order) : 0;
    return money(Math.max(0, card + wallet + cash - (await walletRepository.creditedForOrder(order._id))));
}

/* ------------------------------------------- administrators' partial refunds */

export interface PartialRefundInput {
    amount: number;
    reason: string;
    /** Who bears it: the restaurant (only for a delivered order) or the platform (default). */
    chargeTo: "restaurant" | "platform";
}

/**
 * Gives part of a card payment back - a missing side dish, a goodwill
 * gesture - for an explicit amount, never more than the card still holds
 * after every earlier refund. Numbered once per order (two administrators at
 * the same moment cannot both take the same number), with an idempotency key
 * per number, and a refund Stripe made while its reply was lost is found
 * rather than made again. Charged to the restaurant as an adjustment, or
 * absorbed by the platform; the customer is told.
 */
export async function refundPart(actorId: string, order: OrderRecord, input: PartialRefundInput): Promise<OrderRecord> {
    if (order.paymentMethod !== "card" || order.paymentStatus !== "paid" || !order.paymentIntentId) {
        throw AppError.conflict("Only a paid card order can be refunded to the card - credit the wallet through a complaint instead", "REFUND_NOT_POSSIBLE");
    }
    if (input.chargeTo === "restaurant" && order.orderStatus !== "delivered") {
        throw AppError.conflict("The restaurant earned nothing on an order that was not delivered - charge the platform", "CHARGE_NOT_POSSIBLE");
    }
    const amount = money(input.amount);
    const known = await listCardRefunds(order.paymentIntentId);
    // Never more than the card still holds - nor than the customer has not already had back another way (a complaint's credit).
    const refundable = money(Math.min(await cardRefundable(order, known), await stillHeld(order)));
    if (amount > refundable) {
        throw AppError.conflict(refundable > 0 ? `At most ${refundable} can go back to the card` : "Everything charged to the card has already gone back", "AMOUNT_TOO_HIGH");
    }

    const seq = await orderRepository.claimPartialRefundSeq(order._id, order.partialRefundSeq ?? 0);
    if (!seq) throw AppError.conflict("Another refund on this order was just made - look at the order again", "CONCURRENT_MODIFICATION");
    const id = String(order._id);
    const metadata = { orderId: id, kind: "partial", seq: String(seq) };
    const at = new Date();
    let refund: { id: string; status: string | null; amount: number };
    try {
        const made = await stripe.refunds.create(
            { payment_intent: order.paymentIntentId, amount: toMinorUnits(amount), reason: "requested_by_customer", metadata },
            { idempotencyKey: `order-partial-refund-${id}-${seq}` }
        );
        refund = { id: made.id, status: made.status ?? null, amount: typeof made.amount === "number" ? made.amount / 100 : amount };
    } catch (error) {
        // Stripe may have made it and only the reply was lost.
        const found = (await listCardRefunds(order.paymentIntentId))?.find((r) => r.metadata.kind === "partial" && r.metadata.orderId === id && r.metadata.seq === String(seq));
        if (!found) {
            logger.error(`Partial refund ${seq} of order ${id} failed: ${(error as Error).message}`);
            await orderRepository.addPartialRefund(order._id, { seq, amount, reason: input.reason, chargedTo: input.chargeTo, status: "failed", byId: new Types.ObjectId(actorId), at });
            throw new AppError("The card refund could not be made right now - try again", 502, "REFUND_FAILED");
        }
        refund = found;
    }

    const status = refundStatusOf(refund.status);
    const allBack = status === "succeeded" && money(refundable - refund.amount) <= 0;
    const updated =
        (await orderRepository.addPartialRefund(
            order._id,
            { seq, amount: refund.amount, reason: input.reason, chargedTo: input.chargeTo, refundId: refund.id, status, byId: new Types.ObjectId(actorId), at },
            allBack ? "refunded" : undefined
        )) ?? order;

    const number = orderNumberOf(order);
    if (status !== "failed" && input.chargeTo === "restaurant") {
        try {
            await financeRepository.book(
                [{ party: "restaurant", partyId: String(order.restaurantId), orderId: id, type: "adjustment", amount: -refund.amount, key: `order-refund:${id}:${seq}:charge`, note: `Partial refund on order #${number}` }],
                order.currency,
                { createdBy: actorId }
            );
            const owner = await vendorOwnerOfBranch(String(order.branchId));
            if (owner) await notifyUser(owner, "refund.charged", refundMessages.charged(number, refund.amount, order.currency), { orderId: id, orderNumber: number, amount: refund.amount });
        } catch (error) {
            logger.error(`Partial refund ${seq} of order ${id}: the restaurant charge was not booked: ${(error as Error).message}`);
        }
    }
    if (status !== "failed") {
        await notifyUser(String(order.userId), "order.refunded", refundMessages.toCard(number, refund.amount, order.currency), { orderId: id, orderNumber: number, amount: refund.amount });
    }
    return updated;
}

/**
 * Stripe changed the state of an administrator's partial refund. A refund
 * that failed at the bank takes back the restaurant's charge for it.
 * Null when the refund is not one of these.
 */
export async function partialRefundUpdated(refundId: string, stripeStatus: string | null | undefined, orderIdHint?: string): Promise<{ order: OrderRecord; changed: boolean } | null> {
    const status = refundStatusOf(stripeStatus);
    let order = (await orderRepository.findByPartialRefundId(refundId)) ?? (orderIdHint ? await orderRepository.findById(orderIdHint) : null);
    let entry = order?.partialRefunds?.find((r) => r.refundId === refundId);
    if (!order || !entry) return null;
    let updated: OrderRecord | null = null;
    // The list is written whole, guarded by the order's version: an order moving at the same moment means look again.
    for (let attempt = 0; attempt < 5; attempt += 1) {
        if (status === entry.status) return { order, changed: false };
        const refunds = (order.partialRefunds ?? []).map((r) => (r.refundId === refundId ? { ...r, status } : r));
        const back = money(refunds.filter((r) => r.status === "succeeded").reduce((sum, r) => sum + r.amount, 0));
        const paymentStatus = order.paymentStatus === "refunded" && status === "failed" ? "paid" : back >= cardChargedOf(order) ? "refunded" : undefined;
        updated = await orderRepository.replacePartialRefunds(order, refunds, paymentStatus);
        if (updated) break;
        order = (await orderRepository.findById(order._id)) ?? order;
        entry = order.partialRefunds?.find((r) => r.refundId === refundId) ?? entry;
    }
    // Not written: Stripe must deliver it again rather than be told it was handled.
    if (!updated) throw new AppError(`The state of refund ${refundId} could not be recorded`, 503, "CONCURRENT_MODIFICATION");
    if (status === "failed" && entry.chargedTo === "restaurant") {
        const id = String(order._id);
        await financeRepository
            .book(
                [{ party: "restaurant", partyId: String(order.restaurantId), orderId: id, type: "adjustment", amount: entry.amount, key: `order-refund:${id}:${entry.seq}:charge-back`, note: `Refund failed - charge reversed, order #${orderNumberOf(order)}` }],
                order.currency
            )
            .catch((error: Error) => logger.error(`Order ${id}: the charge of failed refund ${refundId} was not reversed: ${error.message}`));
    }
    if (status === "failed") logger.error(`Partial refund ${refundId} of order ${order._id} failed at Stripe`);
    return { order: updated, changed: true };
}
