import { randomUUID } from "crypto";
import Stripe from "stripe";
import { orderRepository, OrderRecord } from "./order.repository";
import { WebhookResult } from "./order.types";
import { giveCouponBack, releaseStock, reserveStock, Reservation } from "./order.stock";
import { cartRepository } from "../Cart/cart.repository";
import { authRepository } from "../Auth/auth.repository";
import { redeemCouponRef } from "../Coupon/coupon.service";
import { toMinorUnits } from "../../common/money/totals";
import { AppError } from "../../common/errors/app-error";
import { stripe } from "../../utils/stripe";
import { env } from "../../config/env";
import logger from "../../utils/logger";
import { notifyOrderEvent } from "../Notification/notification.service";
import { payFromWallet, refundToWallet, undoWalletPayment } from "../Wallet/wallet.service";
import { cardChargeOf } from "./order.mapper";
import { cardChargedOf, cardRefundable, listCardRefunds, partialRefundUpdated, refundStatusOf } from "./order.refunds";
import { expireTipSession, isTipSession, settleTipSession } from "./order.tips";
import { issueRefundUpdated } from "../Issue/issue.service";

/**
 * Stripe tells us what happened to a card checkout; this file decides what
 * that means for the order.
 *
 *  1. The signature is verified over the raw bytes, or nothing happens.
 *  2. The session must match the order it names - same customer, same amount
 *     in minor units, same currency. A mismatch is a payment-integrity failure
 *     and is never settled quietly.
 *  3. One delivery settles an order: it takes a short lease on the still-unpaid
 *     order, takes the stock and the coupon use, and only then marks it paid -
 *     so the order becomes visible to the customer and the restaurant already
 *     fully backed, and nobody can act on it half-settled.
 *  4. Once money is taken the order does not vanish. If its stock or coupon
 *     can no longer be honoured - a condition a retry cannot change - it is
 *     settled paid-and-cancelled and REFUNDED, and the webhook answers 2xx. A
 *     transient failure gives the lease back and is rethrown, so Stripe retries.
 *  5. The basket is emptied only if it is still the basket that was paid for.
 *  6. Refund updates from Stripe keep the order's refund state true.
 */

const PAID = "paid";
const NO_PAYMENT_REQUIRED = "no_payment_required";
const SETTLEMENT_HOLD_MS = 60_000;

/** Business refusals a retry cannot fix; anything else is treated as transient. */
const isBusinessRefusal = (error: unknown): boolean =>
    error instanceof AppError && error.statusCode >= 400 && error.statusCode < 500;

const paymentIntentOf = (session: Stripe.Checkout.Session): string | undefined =>
    typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;


/**
 * Refunds what is left of the card part of a paid card order and records the
 * outcome (the wallet part goes back to the wallet - see refundToWallet). The
 * refund is always for an EXPLICIT amount: what the card was charged, less
 * whatever already went back (an administrator's partial refund, a
 * complaint). Each attempt has its own idempotency key (a retried HTTP call
 * within one attempt cannot refund twice, and a genuine retry is not answered
 * with the first attempt's stored failure), and a refund an earlier attempt
 * made while its reply was lost is found and recorded instead of made again.
 * Never throws: a failed refund is recorded as `failed` for an administrator.
 */
export async function refundOrder(order: OrderRecord, reason: string): Promise<OrderRecord | null> {
    const at = new Date();
    const attempts = (order.refund?.attempts ?? 0) + 1;
    const id = String(order._id);
    if (!order.paymentIntentId) {
        logger.error(`Order ${order._id} needs a refund (${reason}) but has no payment intent recorded`);
        return orderRepository.setRefund(order._id, { status: "failed", amount: cardChargeOf(order), reason, attempts, at });
    }
    const known = await listCardRefunds(order.paymentIntentId);
    // The orders of a group share one payment: without Stripe's list, a retry could refund a sibling's money. Try again later.
    if (!known && order.group) {
        logger.error(`Refund for group order ${order._id} postponed: Stripe's refunds could not be listed`);
        return orderRepository.setRefund(order._id, { status: "failed", amount: cardChargedOf(order), reason, attempts, at });
    }
    const earlier = known?.find((r) => r.metadata.orderId === id && !r.metadata.kind && !r.metadata.issueId && refundStatusOf(r.status) !== "failed");
    if (earlier) {
        const status = refundStatusOf(earlier.status);
        return orderRepository.setRefund(order._id, { status, amount: earlier.amount, reason, refundId: earlier.id, attempts, at }, status === "succeeded" ? "refunded" : undefined);
    }
    const amount = await cardRefundable(order, known);
    if (amount <= 0) {
        // Everything charged has already gone back, in parts.
        return orderRepository.setRefund(order._id, { status: "succeeded", amount: 0, reason, attempts, at }, "refunded");
    }
    try {
        const refund = await stripe.refunds.create(
            { payment_intent: order.paymentIntentId, amount: toMinorUnits(amount), reason: "requested_by_customer", metadata: { orderId: id } },
            { idempotencyKey: `refund-${order._id}-${attempts}` }
        );
        const status = refundStatusOf(refund.status);
        const refunded = typeof refund.amount === "number" ? refund.amount / 100 : amount;
        return orderRepository.setRefund(
            order._id,
            { status, amount: refunded, reason, refundId: refund.id, attempts, at },
            status === "succeeded" ? "refunded" : undefined
        );
    } catch (error) {
        logger.error(`Refund for order ${order._id} failed (${reason}): ${(error as Error).message}`);
        return orderRepository.setRefund(order._id, { status: "failed", amount, reason, attempts, at });
    }
}

/** Asks Stripe where a pending refund stands and records the answer. */
export async function refreshRefund(order: OrderRecord): Promise<OrderRecord> {
    if (!order.refund?.refundId || order.refund.status !== "pending") return order;
    try {
        const refund = await stripe.refunds.retrieve(order.refund.refundId);
        return (await applyRefundState(order, refund.status)) ?? order;
    } catch (error) {
        logger.warn(`Could not refresh refund ${order.refund.refundId} of order ${order._id}: ${(error as Error).message}`);
        return order;
    }
}

async function applyRefundState(order: OrderRecord, stripeStatus: string | null | undefined): Promise<OrderRecord | null> {
    if (!order.refund) return order;
    const status = refundStatusOf(stripeStatus);
    if (status === order.refund.status) return order;
    return orderRepository.setRefund(order._id, { ...order.refund, status, at: new Date() }, status === "succeeded" ? "refunded" : undefined);
}

/**
 * A group's single payment: the sum must match every order's card part
 * exactly; each order is then settled on its own - one that cannot be
 * honoured is cancelled and its own part refunded, the others go ahead.
 */
async function settleGroup(session: Stripe.Checkout.Session): Promise<WebhookResult> {
    const orders = await orderRepository.findGroup(session.metadata!.groupId);
    // An order whose reference was never written (a crash after the session was created) still belongs to the group.
    if (orders.length === 0 || orders.some((o) => o.groupPaymentRef && o.groupPaymentRef !== session.id)) {
        logger.warn(`Stripe session ${session.id} completed but no group records it`);
        return { received: true, handled: false, type: "checkout.session.completed:unknown-group" };
    }
    const first = orders[0];
    if (orders.every((o) => o.paymentStatus !== "unpaid")) {
        return { received: true, handled: true, duplicate: true, orderId: String(first._id), orderStatus: first.orderStatus, paymentStatus: first.paymentStatus };
    }
    if (session.metadata?.userId && orders.some((o) => String(o.userId) !== String(session.metadata!.userId))) {
        logger.error(`Payment integrity failure on group session ${session.id}: metadata user does not own its orders`);
        throw AppError.badRequest("Checkout session does not match the orders it refers to", "PAYMENT_INTEGRITY_FAILED");
    }
    const collected = session.payment_status === PAID || (session.payment_status === NO_PAYMENT_REQUIRED && session.amount_total === 0);
    if (!collected) return { received: true, handled: false, type: `checkout.session.completed:${session.payment_status}` };

    // An order settled by an earlier delivery may have been changed since: it counts with what its card was charged.
    const recorded = orders.reduce((sum, o) => sum + toMinorUnits(o.paymentStatus === "unpaid" ? cardChargeOf(o) : cardChargedOf(o)), 0);
    const currencyMatches = !session.currency || orders.every((o) => session.currency!.toLowerCase() === o.currency.toLowerCase());
    if (session.amount_total !== recorded || !currencyMatches) {
        logger.error(`Payment integrity failure on group session ${session.id}: Stripe reports ${session.amount_total}, its orders record ${recorded}`);
        throw AppError.badRequest("Amount paid does not match the recorded order totals", "PAYMENT_INTEGRITY_FAILED");
    }

    if (orders.some((o) => !o.groupPaymentRef)) await orderRepository.setGroupPaymentRef(session.metadata!.groupId, session.id);
    for (const order of orders) {
        if (order.paymentStatus !== "unpaid") continue;
        await settleOne(order, session, cardChargeOf(order), false);
    }
    if (first.cartRevision !== undefined) {
        await cartRepository.clear(first.userId, first.cartRevision).catch((error: Error) => logger.error(`Group ${session.metadata!.groupId} paid but the basket was not emptied: ${error.message}`));
    }
    const now = (await orderRepository.findById(first._id)) ?? first;
    return { received: true, handled: true, duplicate: false, orderId: String(now._id), orderStatus: now.orderStatus, paymentStatus: now.paymentStatus };
}

async function settleCompleted(session: Stripe.Checkout.Session): Promise<WebhookResult> {
    // A tip given after delivery has a session of its own; so does a basket from several restaurants.
    if (isTipSession(session)) return settleTipSession(session);
    if (session.metadata?.groupId) return settleGroup(session);
    const order =
        (await orderRepository.findByPaymentRef(session.id)) ??
        (session.metadata?.orderId ? await orderRepository.findById(session.metadata.orderId) : null);

    if (!order) {
        logger.warn(`Stripe session ${session.id} completed but no order records it`);
        return { received: true, handled: false, type: "checkout.session.completed:unknown-session" };
    }

    if (order.paymentStatus !== "unpaid") {
        return { received: true, handled: true, duplicate: true, orderId: String(order._id), orderStatus: order.orderStatus, paymentStatus: order.paymentStatus };
    }

    if (session.metadata?.userId && String(order.userId) !== String(session.metadata.userId)) {
        logger.error(`Payment integrity failure on session ${session.id}: metadata user does not own order ${order._id}`);
        throw AppError.badRequest("Checkout session does not match the order it refers to", "PAYMENT_INTEGRITY_FAILED");
    }

    // Completed is not collected: an async method may still be pending, and
    // Stripe sends async_payment_succeeded later, which lands back here. A
    // session with nothing to collect is settled like a paid one.
    const collected = session.payment_status === PAID || (session.payment_status === NO_PAYMENT_REQUIRED && session.amount_total === 0);
    if (!collected) {
        logger.warn(`Stripe session ${session.id} completed with payment_status=${session.payment_status}; order ${order._id} left unpaid`);
        return { received: true, handled: false, type: `checkout.session.completed:${session.payment_status}` };
    }

    const charged = session.amount_total;
    // The card was charged the total less what the wallet pays (and, on a split order, less the cash part).
    const recorded = toMinorUnits(cardChargeOf(order));
    const currencyMatches = !session.currency || session.currency.toLowerCase() === order.currency.toLowerCase();
    if (typeof charged !== "number" || charged !== recorded || !currencyMatches) {
        logger.error(
            `Payment integrity failure on session ${session.id}: Stripe reports ${charged} ${session.currency}, order ${order._id} records ${recorded} ${order.currency}`
        );
        throw AppError.badRequest("Amount paid does not match the recorded order total", "PAYMENT_INTEGRITY_FAILED");
    }

    return settleOne(order, session, charged / 100, true);
}

/**
 * Settles ONE order Stripe has been paid for (alone, or as part of a group's
 * payment): lease it, take its stock, coupon use and wallet part, and only
 * then mark it paid with what its card part was (`cardCharged`). An order
 * that cannot be honoured is settled paid-and-cancelled and its own part
 * refunded. `clearBasket` empties the basket it was paid from (a group does
 * that once, after all its orders).
 */
async function settleOne(order: OrderRecord, session: Stripe.Checkout.Session, cardCharged: number, clearBasket: boolean): Promise<WebhookResult> {
    const charged = Math.round(cardCharged * 100);
    const token = randomUUID();
    const held = await orderRepository.claimSettlement(order._id, token, SETTLEMENT_HOLD_MS);
    if (!held) {
        const now = await orderRepository.findById(order._id);
        if (now && now.paymentStatus !== "unpaid") {
            return { received: true, handled: true, duplicate: true, orderId: String(order._id), orderStatus: now.orderStatus, paymentStatus: now.paymentStatus };
        }
        // Another delivery of this event is settling it right now. Not a 2xx:
        // if that delivery fails, Stripe's retry of this one must still settle.
        throw AppError.conflict("This payment is being settled by another delivery", "SETTLEMENT_IN_PROGRESS");
    }

    const paymentIntentId = paymentIntentOf(session);
    let reserved: Reservation[] = [];
    let couponTaken = false;
    let walletTaken = false;
    try {
        // An account that stopped being a customer meanwhile (it joined a restaurant) cannot receive an order: refunded.
        const buyer = await authRepository.findById(held.userId);
        if (!buyer || buyer.role !== "customer") throw AppError.conflict("This account can no longer place orders", "ACCOUNT_NOT_CUSTOMER");
        reserved = await reserveStock(held.items);
        if (held.coupon?.code) {
            await redeemCouponRef({ couponId: held.coupon.couponId, code: held.coupon.code }, held.userId);
            couponTaken = true;
        }
        // The wallet part is taken only now that the card part is in.
        walletTaken = await payFromWallet(held);
    } catch (error) {
        await releaseStock(reserved);
        if (couponTaken) await giveCouponBack(held.coupon?.couponId, held.userId, `session ${session.id} could not be fulfilled`);
        if (walletTaken) await undoWalletPayment(held._id);

        if (!isBusinessRefusal(error)) {
            await orderRepository.releaseSettlement(held._id, token);
            throw error;
        }

        // Paid, but it cannot be honoured: settle it paid-and-cancelled, then refund.
        const reason = (error as AppError).message;
        const at = new Date();
        logger.error(`Paid session ${session.id} cannot be fulfilled (${(error as AppError).code}); order ${held._id} cancelled and refunded`);
        const cancelled = await orderRepository.completeSettlement(held._id, token, {
            orderStatus: "cancelled",
            placedAt: at,
            timeline: [{ status: "cancelled", at, byRole: "system", note: reason }],
            cancellation: { byRole: "system", reason, at },
            ...(paymentIntentId ? { paymentIntentId } : {}),
            cardCharged: charged / 100,
        });
        if (!cancelled) {
            const now = await orderRepository.findById(held._id);
            return { received: true, handled: true, duplicate: true, orderId: String(held._id), orderStatus: now?.orderStatus, paymentStatus: now?.paymentStatus };
        }
        const refunded = await refundOrder(cancelled, reason);
        // An earlier delivery of this event may have taken the wallet part; it goes back.
        await refundToWallet(cancelled);
        await notifyOrderEvent(refunded ?? cancelled, "cancelled");
        return { received: true, handled: true, duplicate: false, orderId: String(held._id), orderStatus: "cancelled", paymentStatus: refunded?.paymentStatus ?? "paid" };
    }

    const at = new Date();
    const paid = await orderRepository.completeSettlement(held._id, token, {
        orderStatus: "pending",
        placedAt: at,
        timeline: [{ status: "pending", at, byRole: "system", note: "Payment received" }],
        ...(paymentIntentId ? { paymentIntentId } : {}),
        cardCharged: charged / 100,
    });
    if (!paid) {
        // The lease ran out and another delivery finished first: hand back what
        // this one took. The wallet payment is keyed by the order, so it is the
        // settled order's either way - the winner kept it or refunded it.
        await releaseStock(reserved);
        if (couponTaken) await giveCouponBack(held.coupon?.couponId, held.userId, `session ${session.id} settled twice`);
        const now = await orderRepository.findById(held._id);
        // The other delivery cancelled it before this one took the wallet part: that part goes back (once).
        if (now?.orderStatus === "cancelled") await refundToWallet(now);
        return { received: true, handled: true, duplicate: true, orderId: String(held._id), orderStatus: now?.orderStatus, paymentStatus: now?.paymentStatus };
    }
    // Only the basket that was paid for: if the customer has changed it since, it is theirs to keep.
    if (clearBasket && paid.cartRevision !== undefined) {
        await cartRepository.clear(paid.userId, paid.cartRevision).catch((error: Error) =>
            logger.error(`Order ${paid._id} paid but the basket was not emptied: ${error.message}`)
        );
    }
    logger.info(`Order ${paid._id} paid via Stripe session ${session.id}`);
    await notifyOrderEvent(paid, "placed");
    return { received: true, handled: true, duplicate: false, orderId: String(paid._id), orderStatus: "pending", paymentStatus: "paid" };
}

async function cancelExpired(session: Stripe.Checkout.Session): Promise<WebhookResult> {
    if (isTipSession(session)) return expireTipSession(session);
    if (session.metadata?.groupId) {
        const orders = await orderRepository.findGroup(session.metadata.groupId);
        if (orders.length === 0) return { received: true, handled: false, type: "checkout.session.expired:unknown-group" };
        const cancelled = await orderRepository.cancelUnpaidGroup(session.id, new Date());
        return { received: true, handled: true, duplicate: cancelled === 0, orderId: String(orders[0]._id), orderStatus: cancelled ? "cancelled" : orders[0].orderStatus, paymentStatus: orders[0].paymentStatus };
    }
    const order = await orderRepository.findByPaymentRef(session.id);
    if (!order) return { received: true, handled: false, type: "checkout.session.expired:unknown-session" };

    const cancelled = await orderRepository.cancelUnpaidCardCheckout(session.id, new Date());
    if (!cancelled) {
        return { received: true, handled: true, duplicate: true, orderId: String(order._id), orderStatus: order.orderStatus, paymentStatus: order.paymentStatus };
    }
    return { received: true, handled: true, duplicate: false, orderId: String(cancelled._id), orderStatus: "cancelled", paymentStatus: "unpaid" };
}

/** A refund changed state at Stripe (it can go pending -> succeeded, or fail later). */
async function refundUpdated(refund: Stripe.Refund): Promise<WebhookResult> {
    // A partial refund made to settle a complaint belongs to the issue, not the order's own refund.
    const forIssue = await issueRefundUpdated(refund.id, refund.status);
    if (forIssue) return { received: true, handled: true, duplicate: !forIssue.changed, orderId: forIssue.orderId };

    // An administrator's partial refund.
    const partial = await partialRefundUpdated(refund.id, refund.status, refund.metadata?.kind === "partial" ? refund.metadata.orderId : undefined);
    if (partial) return { received: true, handled: true, duplicate: !partial.changed, orderId: String(partial.order._id), orderStatus: partial.order.orderStatus, paymentStatus: partial.order.paymentStatus };

    const order =
        (await orderRepository.findByRefundId(refund.id)) ??
        (refund.metadata?.orderId ? await orderRepository.findById(refund.metadata.orderId) : null);
    if (!order || order.refund?.refundId !== refund.id) {
        return { received: true, handled: false, type: "refund.updated:unknown-refund" };
    }
    const updated = (await applyRefundState(order, refund.status)) ?? order;
    if (updated.refund?.status === "failed") logger.error(`Refund ${refund.id} for order ${order._id} failed at Stripe - an administrator can retry it`);
    return { received: true, handled: true, duplicate: updated === order, orderId: String(order._id), orderStatus: updated.orderStatus, paymentStatus: updated.paymentStatus };
}

/**
 * `constructEvent` must see the exact bytes Stripe sent: `express.raw` is
 * mounted for this path in app.ts before `express.json`. If that ordering is
 * ever broken, the first guard fails loudly instead of rejecting every real
 * webhook as a bad signature.
 */
export async function handleStripeWebhook(rawBody: unknown, signature: string | undefined): Promise<WebhookResult> {
    if (!Buffer.isBuffer(rawBody)) {
        throw new AppError(
            "Webhook body was parsed before signature verification - express.raw must be mounted for /order/webhook before express.json",
            500,
            "RAW_BODY_UNAVAILABLE"
        );
    }
    if (!signature) throw AppError.badRequest("Missing stripe-signature header", "MISSING_SIGNATURE");
    if (!env.STRIPE_WEBHOOK_SECRET) throw new AppError("STRIPE_WEBHOOK_SECRET is not configured", 500, "WEBHOOK_NOT_CONFIGURED");

    let event: Stripe.Event;
    try {
        event = stripe.webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
    } catch (error) {
        throw AppError.badRequest(`Webhook signature verification failed: ${(error as Error).message}`, "INVALID_SIGNATURE");
    }

    switch (event.type) {
        case "checkout.session.completed":
        case "checkout.session.async_payment_succeeded":
            return settleCompleted(event.data.object as Stripe.Checkout.Session);
        case "checkout.session.expired":
        case "checkout.session.async_payment_failed":
            return cancelExpired(event.data.object as Stripe.Checkout.Session);
        case "refund.updated":
        case "refund.failed":
        case "charge.refund.updated":
            return refundUpdated(event.data.object as Stripe.Refund);
        default:
            return { received: true, handled: false, type: event.type };
    }
}
