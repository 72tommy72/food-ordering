import { Types } from "mongoose";
import { orderRepository, OrderRecord } from "./order.repository";
import { toCustomerOrder } from "./order.mapper";
import { CardCheckoutResponse, CashCheckoutResponse, CheckoutInput } from "./order.types";
import { expireSuperseded, orderAttributes, prepare, Prepared } from "./order.checkout";
import { giveCouponBack, releaseStock, reserveStock, Reservation } from "./order.stock";
import { cartRepository, CartRecord } from "../Cart/cart.repository";
import { branchesOf, partOf } from "../Cart/cart.pricing";
import { couponRepository } from "../Coupon/coupon.repository";
import { restaurantRepository } from "../Restaurant/restaurant.repository";
import { redeemCouponRef } from "../Coupon/coupon.service";
import { payFromWallet, spendableFor, undoWalletPayment } from "../Wallet/wallet.service";
import { notifyOrderEvent } from "../Notification/notification.service";
import { money, toMinorUnits } from "../../common/money/totals";
import { AppError } from "../../common/errors/app-error";
import { stripe } from "../../utils/stripe";
import { env } from "../../config/env";
import logger from "../../utils/logger";

/**
 * Checkout of a basket from several branches (at most 3): ONE ORDER PER
 * BRANCH - each cooked in its own kitchen, carried by its own driver, priced
 * with its own delivery fee and checked against its own zone minimum - placed
 * and paid together, sharing a `group`.
 *
 *  - The coupon belongs to one part: its restaurant's, or (platform-wide) the
 *    first branch's. A tip is shared out evenly; the wallet pays the parts in
 *    basket order as far as it goes. Paying part in cash (`cashAmount`) is for
 *    single orders.
 *  - CASH: every order is placed - stock, coupon, wallet, order - and if any
 *    one cannot be, the ones already written are taken back (stock, coupon use
 *    and wallet returned, order removed) before anyone hears of them. All or
 *    nothing; then each restaurant is told.
 *  - CARD: every order is saved unpaid and ONE Stripe session charges their
 *    sum. Settlement (order.settlement.ts) checks the sum and settles each
 *    order on its own: one whose stock is gone by then is cancelled and its
 *    own part refunded, the others go ahead.
 */

/** A tip shared out evenly over the parts, the cents left over to the first. */
function shareTip(tip: number, parts: number): number[] {
    if (tip <= 0) return Array(parts).fill(0);
    const each = Math.floor((tip / parts) * 100) / 100;
    return Array.from({ length: parts }, (_, i) => (i === 0 ? money(tip - each * (parts - 1)) : each));
}

/** Which part the basket's coupon belongs to: its restaurant's, or the first. */
async function couponPartOf(cart: CartRecord, branchIds: string[]): Promise<number> {
    if (!cart.coupon) return -1;
    const coupon = cart.coupon.couponId ? await couponRepository.findById(String(cart.coupon.couponId)) : await couponRepository.findActiveByCode(cart.coupon.code);
    if (!coupon?.restaurantId) return 0;
    const branches = await restaurantRepository.findBranchesByIds(branchIds);
    const index = branchIds.findIndex((id) => String(branches.find((b) => String(b._id) === id)?.restaurantId) === String(coupon.restaurantId));
    return index;
}

export async function groupCheckout(userId: string, cart: CartRecord, input: CheckoutInput): Promise<{ status: number; body: CardCheckoutResponse | CashCheckoutResponse }> {
    if (input.cashAmount) {
        throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [{ field: "cashAmount", message: "A basket from several restaurants is paid all by card or all in cash" }]);
    }
    const branchIds = branchesOf(cart);
    const couponAt = await couponPartOf(cart, branchIds);
    if (cart.coupon && couponAt < 0) throw AppError.badRequest("This coupon is not valid at these restaurants", "COUPON_NOT_APPLICABLE");
    const tips = shareTip(input.fulfillment === "pickup" ? 0 : input.tip ?? 0, branchIds.length);
    const wallet = { left: input.useWallet ? await spendableFor(userId, Number.MAX_SAFE_INTEGER) : 0 };

    const prepared: Prepared[] = [];
    for (const [index, branchId] of branchIds.entries()) {
        const part = { ...partOf(cart, branchId), ...(index === couponAt ? {} : { coupon: undefined }) } as CartRecord;
        prepared.push(await prepare(userId, part, input, { inGroup: true, tip: tips[index], wallet }));
    }
    // The real basket, for the lock and its revision.
    for (const p of prepared) p.cart = cart;
    const due = money(prepared.reduce((sum, p) => sum + p.totals.totalPrice - p.walletApplied, 0));
    if (input.paymentMethod === "card" && due <= 0) {
        throw AppError.conflict("Your wallet covers these orders - choose cash; nothing will be collected at the door", "NOTHING_TO_CHARGE");
    }

    const groupId = new Types.ObjectId();
    const group = (index: number) => ({ group: { id: groupId, size: prepared.length, index } });
    return input.paymentMethod === "cash" ? placeGroupCash(userId, cart, prepared, input, group) : startGroupCard(userId, cart, prepared, input, groupId, group);
}

/* -------------------------------------------------------------------- cash */

async function placeGroupCash(
    userId: string,
    cart: CartRecord,
    prepared: Prepared[],
    input: CheckoutInput,
    group: (index: number) => Record<string, unknown>
): Promise<{ status: number; body: CashCheckoutResponse }> {
    const placed: Array<{ order: OrderRecord; reserved: Reservation[] }> = [];
    try {
        for (const [index, p] of prepared.entries()) {
            const reserved = await reserveStock(p.items);
            const orderId = new Types.ObjectId();
            let couponTaken = false;
            let walletTaken = false;
            try {
                if (p.coupon) {
                    await redeemCouponRef(p.coupon, userId);
                    couponTaken = true;
                }
                walletTaken = await payFromWallet({ _id: orderId, userId, walletApplied: p.walletApplied });
                const now = new Date();
                const order = await orderRepository.create({
                    _id: orderId,
                    ...orderAttributes(userId, p, input),
                    ...group(index),
                    paymentStatus: "unpaid",
                    orderStatus: "pending",
                    placedAt: now,
                    timeline: [{ status: "pending", at: now, byRole: "customer" }],
                });
                placed.push({ order, reserved });
            } catch (error) {
                await releaseStock(reserved);
                if (couponTaken) await giveCouponBack(p.coupon?.couponId, userId, "group cash order could not be written");
                if (walletTaken) await undoWalletPayment(orderId);
                throw error;
            }
        }
    } catch (error) {
        // All or nothing: the orders this checkout already wrote are taken back before anyone hears of them.
        for (const done of placed.reverse()) {
            await orderRepository.deleteUnannounced(done.order._id);
            await releaseStock(done.reserved);
            if (done.order.coupon) await giveCouponBack(done.order.coupon.couponId, userId, "another order of the same checkout failed");
            await undoWalletPayment(done.order._id);
        }
        throw error;
    }

    try {
        await cartRepository.clear(userId, cart.revision);
    } catch (error) {
        logger.error(`Group of ${placed.length} orders placed but the basket of ${userId} was not emptied: ${(error as Error).message}`);
    }
    for (const { order } of placed) await notifyOrderEvent(order, "placed");
    const orders = placed.map(({ order }) => order);
    logger.info(`Group cash checkout by ${userId}: ${orders.map((o) => o._id).join(", ")}`);
    return {
        status: 201,
        body: {
            message: `${orders.length} orders placed`,
            paymentMethod: "cash",
            order: toCustomerOrder(orders[0]),
            orders: orders.map(toCustomerOrder),
            groupId: String(orders[0].group!.id),
            duplicate: false,
        },
    };
}

/* -------------------------------------------------------------------- card */

/** One Stripe session for every order of the group: each order's lines, delivery and tip; one discount for coupon and wallet. */
async function groupSession(groupId: string, userId: string, prepared: Prepared[]) {
    const currency = prepared[0].currency.toLowerCase();
    const lineItems = prepared.flatMap((p) => {
        const items = p.items.map((line) => {
            const picks = line.selections.flatMap((s) => s.options.map((o) => o.name));
            return {
                price_data: { currency, product_data: { name: `${p.branch.restaurantName}: ${picks.length ? `${line.name} (${picks.join(", ")})` : line.name}` }, unit_amount: toMinorUnits(line.unitPrice) },
                quantity: line.quantity,
            };
        });
        if (p.totals.deliveryFee > 0) items.push({ price_data: { currency, product_data: { name: `Delivery - ${p.branch.restaurantName}` }, unit_amount: toMinorUnits(p.totals.deliveryFee) }, quantity: 1 });
        if (p.totals.tip > 0) items.push({ price_data: { currency, product_data: { name: `Tip - ${p.branch.restaurantName}` }, unit_amount: toMinorUnits(p.totals.tip) }, quantity: 1 });
        return items;
    });
    const off = money(prepared.reduce((sum, p) => sum + p.totals.discount + p.walletApplied, 0));
    const label = [prepared.find((p) => p.coupon)?.coupon?.code, prepared.some((p) => p.walletApplied > 0) ? "WALLET" : null].filter(Boolean).join(" + ") || "DISCOUNT";
    const discounts =
        off > 0 ? [{ coupon: (await stripe.coupons.create({ amount_off: toMinorUnits(off), currency, duration: "once", name: label }, { idempotencyKey: `coupon-group-${groupId}` })).id }] : undefined;
    return stripe.checkout.sessions.create(
        {
            mode: "payment",
            payment_method_types: ["card"],
            line_items: lineItems,
            ...(discounts ? { discounts } : {}),
            success_url: `${env.CLIENT_URL}/checkout/success?session_id={CHECKOUT_SESSION_ID}&group=${groupId}`,
            cancel_url: `${env.CLIENT_URL}/checkout/cancelled?group=${groupId}`,
            client_reference_id: groupId,
            metadata: { groupId, userId },
        } as never,
        { idempotencyKey: `checkout-group-${groupId}` }
    );
}

async function startGroupCard(
    userId: string,
    cart: CartRecord,
    prepared: Prepared[],
    input: CheckoutInput,
    groupId: Types.ObjectId,
    group: (index: number) => Record<string, unknown>
): Promise<{ status: number; body: CardCheckoutResponse }> {
    const orders: OrderRecord[] = [];
    for (const [index, p] of prepared.entries()) {
        orders.push(await orderRepository.create({ ...orderAttributes(userId, p, input), ...group(index), paymentStatus: "unpaid", orderStatus: "pending", timeline: [], cartRevision: cart.revision }));
    }
    let session: { id: string; url: string | null };
    try {
        session = await groupSession(String(groupId), userId, prepared);
    } catch (error) {
        await orderRepository.deleteUnpaidGroup(groupId);
        logger.error(`Stripe session creation failed for group ${groupId}: ${(error as Error).message}`);
        throw new AppError("Card payments are unavailable right now. Try again, or pay cash on delivery.", 502, "PAYMENT_PROVIDER_UNAVAILABLE");
    }
    await orderRepository.setGroupPaymentRef(groupId, session.id);
    await expireSuperseded(userId, orders.map((o) => String(o._id)));
    const totalPrice = money(prepared.reduce((sum, p) => sum + p.totals.totalPrice, 0));
    const walletApplied = money(prepared.reduce((sum, p) => sum + p.walletApplied, 0));
    return {
        status: 200,
        body: {
            message: `Complete the payment to place your ${orders.length} orders`,
            paymentMethod: "card",
            url: session.url ?? "",
            sessionId: session.id,
            orderId: String(orders[0]._id),
            orderIds: orders.map((o) => String(o._id)),
            groupId: String(groupId),
            totalPrice,
            walletApplied,
            amountDue: money(totalPrice - walletApplied),
            cashAmount: 0,
            currency: prepared[0].currency,
        },
    };
}
