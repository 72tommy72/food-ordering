import { randomUUID } from "crypto";
import Stripe from "stripe";
import { orderRepository, OrderRecord } from "./order.repository";
import { deliveredAtOf, orderNumberOf, toCustomerOrder } from "./order.mapper";
import { CustomerOrderResponse, WebhookResult } from "./order.types";
import { payTipFromWallet } from "../Wallet/wallet.service";
import { walletRepository } from "../Wallet/wallet.repository";
import { recordAfterTip } from "../Finance/finance.service";
import { vendorOwnerOfBranch } from "../Restaurant/restaurant.owner";
import { notifyUser } from "../Notification/notification.service";
import { tipMessages } from "../Notification/notification.messages";
import { money, toMinorUnits } from "../../common/money/totals";
import { AppError } from "../../common/errors/app-error";
import { stripe } from "../../utils/stripe";
import { env } from "../../config/env";
import logger from "../../utils/logger";

/**
 * A tip after the food arrived - for the driver who brought it (or the
 * restaurant, when it handed the order over itself), on top of any tip given
 * at checkout. Once per order, within 7 days of delivery, from the wallet or
 * by card through a Stripe session of its own. It is booked to whoever
 * delivered the moment the money is in, and they are told.
 */

export const TIP_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_TIP = 10_000;
/** Stripe's shortest session life is 30 minutes (31 for margin); another tip may start only well after Stripe stops taking this one. */
const SESSION_MINUTES = 31;
const REPLACEABLE_AFTER_MINUTES = 45;

export interface TipInput {
    amount: number;
    paymentMethod: "wallet" | "card";
}

export type TipResult =
    | { message: string; paymentMethod: "wallet"; order: CustomerOrderResponse }
    | { message: string; paymentMethod: "card"; url: string; sessionId: string; orderId: string; amount: number; currency: string; expiresAt: string };

const NOT_FOUND = () => AppError.notFound("Order not found", "ORDER_NOT_FOUND");

/** Books the tip and tells whoever received it. Never throws. */
async function delivered(order: OrderRecord): Promise<void> {
    const to = await recordAfterTip(order);
    if (!to || !order.afterTip) return;
    const recipient = to.party === "driver" ? to.partyId : await vendorOwnerOfBranch(String(order.branchId));
    if (recipient) {
        await notifyUser(recipient, "tip.received", tipMessages.received(orderNumberOf(order), order.afterTip.amount, order.currency), {
            orderId: String(order._id),
            orderNumber: orderNumberOf(order),
            amount: order.afterTip.amount,
        });
    }
}

export async function tipAfterDelivery(userId: string, orderId: string, input: TipInput): Promise<TipResult> {
    const order = await orderRepository.findForCustomer(userId, orderId);
    if (!order) throw NOT_FOUND();
    if (order.orderStatus !== "delivered") throw AppError.conflict("You can tip once the order has arrived", "TIP_NOT_POSSIBLE");
    const at = deliveredAtOf(order);
    if (!at || Date.now() - at.getTime() > TIP_WINDOW_MS) throw AppError.conflict("Tips can be given for 7 days after delivery", "TIP_WINDOW_CLOSED");
    if (order.afterTip?.status === "paid") throw AppError.conflict("You already tipped for this order - thank you!", "ALREADY_TIPPED");
    const now = new Date();
    if (order.afterTip?.status === "pending" && order.afterTip.expiresAt && order.afterTip.expiresAt > now) {
        throw AppError.conflict("Finish the card payment you started for this tip, or try again once it expires", "TIP_PENDING");
    }
    const amount = money(input.amount);

    if (input.paymentMethod === "wallet") {
        const claimed = await orderRepository.claimAfterTip(orderId, userId, { amount, method: "wallet", status: "pending", at: now, expiresAt: new Date(now.getTime() + 60_000) }, now);
        if (!claimed) throw AppError.conflict("This order's tip changed meanwhile - look again", "TIP_PENDING");
        let charged = amount;
        try {
            if (!(await payTipFromWallet(orderId, userId, amount))) {
                // An earlier attempt took the wallet tip and stopped before recording it: that tip is the one honoured.
                charged = money(-((await walletRepository.findByKey(`order:${orderId}:after-tip`))?.amount ?? -amount));
            }
        } catch (error) {
            await orderRepository.dropAfterTip(orderId);
            throw error;
        }
        const paid = (await orderRepository.markAfterTipPaid(orderId, null, undefined, new Date(), charged)) ?? (await orderRepository.findById(orderId))!;
        await delivered(paid);
        logger.info(`Order ${orderId}: tip of ${amount} after delivery, from the wallet`);
        return { message: "Thank you - your tip is on its way", paymentMethod: "wallet", order: toCustomerOrder(paid) };
    }

    const stripeExpiresAt = Math.floor((now.getTime() + SESSION_MINUTES * 60_000) / 1000);
    const expiresAt = new Date(now.getTime() + REPLACEABLE_AFTER_MINUTES * 60_000);
    const claimed = await orderRepository.claimAfterTip(orderId, userId, { amount, method: "card", status: "pending", at: now, expiresAt, sessionId: "" }, now);
    if (!claimed) throw AppError.conflict("This order's tip changed meanwhile - look again", "TIP_PENDING");
    let session: { id: string; url: string | null };
    try {
        const currency = order.currency.toLowerCase();
        session = await stripe.checkout.sessions.create(
            {
                mode: "payment",
                payment_method_types: ["card"],
                line_items: [{ price_data: { currency, product_data: { name: `Tip - order #${orderNumberOf(order)}` }, unit_amount: toMinorUnits(amount) }, quantity: 1 }],
                success_url: `${env.CLIENT_URL}/orders/${orderId}?tip=success`,
                cancel_url: `${env.CLIENT_URL}/orders/${orderId}?tip=cancelled`,
                client_reference_id: orderId,
                // Stripe stops taking payment well before another tip may start.
                expires_at: stripeExpiresAt,
                metadata: { kind: "tip", orderId, userId },
            } as never,
            { idempotencyKey: `tip-${orderId}-${randomUUID()}` }
        );
    } catch (error) {
        await orderRepository.dropAfterTip(orderId);
        logger.error(`Stripe session for the tip on order ${orderId} failed: ${(error as Error).message}`);
        throw new AppError("Card payments are unavailable right now - try again, or tip from your wallet", 502, "PAYMENT_PROVIDER_UNAVAILABLE");
    }
    await orderRepository.setAfterTipSession(orderId, session.id);
    return {
        message: "Complete the payment to send your tip",
        paymentMethod: "card",
        url: session.url ?? "",
        sessionId: session.id,
        orderId,
        amount,
        currency: order.currency,
        expiresAt: new Date(stripeExpiresAt * 1000).toISOString(),
    };
}

/** Is this a tip's Stripe session (not an order's)? */
export const isTipSession = (session: Stripe.Checkout.Session): boolean => session.metadata?.kind === "tip";

/** Stripe took a tip's payment: check it against the tip, mark it paid - once - and book it. */
export async function settleTipSession(session: Stripe.Checkout.Session): Promise<WebhookResult> {
    const order = await orderRepository.findByAfterTipSession(session.id);
    if (!order || !order.afterTip) return refundOrphanTip(session);
    if (order.afterTip.status === "paid") return { received: true, handled: true, duplicate: true, orderId: String(order._id), orderStatus: order.orderStatus, paymentStatus: order.paymentStatus };
    if (session.payment_status !== "paid") return { received: true, handled: false, type: `checkout.session.completed:${session.payment_status}` };

    const currencyMatches = !session.currency || session.currency.toLowerCase() === order.currency.toLowerCase();
    if (session.amount_total !== toMinorUnits(order.afterTip.amount) || !currencyMatches || (session.metadata?.userId && session.metadata.userId !== String(order.userId))) {
        logger.error(`Payment integrity failure on tip session ${session.id} for order ${order._id}`);
        throw AppError.badRequest("Amount paid does not match the tip", "PAYMENT_INTEGRITY_FAILED");
    }
    const paymentIntentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
    const paid = await orderRepository.markAfterTipPaid(order._id, session.id, paymentIntentId, new Date());
    if (!paid) return { received: true, handled: true, duplicate: true, orderId: String(order._id), orderStatus: order.orderStatus, paymentStatus: order.paymentStatus };
    await delivered(paid);
    logger.info(`Order ${order._id}: tip of ${order.afterTip.amount} after delivery, by card`);
    return { received: true, handled: true, duplicate: false, orderId: String(order._id), orderStatus: paid.orderStatus, paymentStatus: paid.paymentStatus };
}

/**
 * A tip paid on a session no order holds any more (paid at the last moment,
 * reported after another tip took its place): the money goes straight back,
 * so it is never kept with nobody credited.
 */
async function refundOrphanTip(session: Stripe.Checkout.Session): Promise<WebhookResult> {
    const paymentIntentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
    if (session.payment_status !== "paid" || !paymentIntentId || !session.amount_total) {
        logger.warn(`Stripe tip session ${session.id} completed but no order holds it`);
        return { received: true, handled: false, type: "checkout.session.completed:unknown-tip" };
    }
    await stripe.refunds.create(
        { payment_intent: paymentIntentId, amount: session.amount_total, reason: "duplicate", metadata: { ...(session.metadata?.orderId ? { orderId: session.metadata.orderId } : {}), kind: "orphan-tip" } },
        { idempotencyKey: `tip-orphan-refund-${session.id}` }
    );
    logger.error(`Tip session ${session.id} was paid after its tip was replaced - refunded in full`);
    return { received: true, handled: true, duplicate: false, orderId: session.metadata?.orderId ?? "" };
}

/** A tip's session ran out unpaid: the tip is dropped, so the customer can try again. */
export async function expireTipSession(session: Stripe.Checkout.Session): Promise<WebhookResult> {
    const order = await orderRepository.findByAfterTipSession(session.id);
    if (!order) return { received: true, handled: false, type: "checkout.session.expired:unknown-tip" };
    const dropped = await orderRepository.dropAfterTip(order._id, session.id);
    return { received: true, handled: true, duplicate: !dropped, orderId: String(order._id), orderStatus: order.orderStatus, paymentStatus: order.paymentStatus };
}
