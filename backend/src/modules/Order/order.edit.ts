import { Types } from "mongoose";
import { orderRepository, OrderRecord } from "./order.repository";
import { cardChargeOf, orderNumberOf, toCustomerOrder } from "./order.mapper";
import { CustomerOrderResponse, InlineAddressInput } from "./order.types";
import { IDeliveryAddress, IOrderLine } from "./order.model";
import { aggregate, releaseStock, reserveStock, Reservation } from "./order.stock";
import { deliveryAddressFor, driverPayFor, toOrderLines } from "./order.checkout";
import { cardRefundable, listCardRefunds, refundStatusOf } from "./order.refunds";
import { randomUUID } from "crypto";
import { priceLines } from "../Cart/cart.pricing";
import { couponRepository } from "../Coupon/coupon.repository";
import { quoteDelivery } from "../Delivery/delivery.service";
import { getPlatformSettings } from "../Settings/settings.service";
import { splitOrder, CouponFunding } from "../Finance/finance.split";
import { authRepository } from "../Auth/auth.repository";
import { creditOrderDifference, payOrderDifference, undoOrderDifference } from "../Wallet/wallet.service";
import { notifyOrderChanged } from "../Notification/notification.service";
import { computeTotals, money, toMinorUnits } from "../../common/money/totals";
import { AppError } from "../../common/errors/app-error";
import { stripe } from "../../utils/stripe";
import logger from "../../utils/logger";

/**
 * The customer changes an order before the restaurant accepts it: the lines
 * and quantities, the notes, the contact phone, the delivery address.
 *
 * Everything is checked first - the lines are priced again at today's terms
 * (counting the stock the order already holds as theirs), the coupon's
 * minimum and the zone's minimum still hold, a new address is in a zone the
 * branch delivers to (its fee and the driver's pay follow it). Then:
 *
 *  - stock the change needs more of is reserved; stock it no longer needs is
 *    released once the change is saved;
 *  - the money follows the new total. Cheaper: a split order's cash part
 *    shrinks first, then the card gets an explicit refund, then the wallet;
 *    a cash order's wallet part comes back only beyond the new total. Dearer:
 *    a cash order collects more at the door; a card order pays the difference
 *    from the wallet or in cash at the door - the customer chooses
 *    (`payDifferenceWith`).
 *  - the change is saved only if the order is still pending and nobody else
 *    changed it meanwhile; otherwise everything taken is handed back.
 *
 * The restaurant's team is told; every open screen hears `order.updated`
 * with event `changed`.
 */

export const MAX_EDITS = 5;

export interface EditOrderInput {
    items?: Array<{ productId: string; quantity: number; selections?: Array<{ groupId: string; optionIds: string[] }>; note?: string }>;
    notes?: string;
    phone?: string;
    addressId?: string;
    address?: InlineAddressInput;
    payDifferenceWith?: "wallet" | "cash";
}

export interface EditOrderResult {
    message: string;
    order: CustomerOrderResponse;
    /** New total less old: positive costs more, negative costs less. */
    difference: number;
    /** Where a cheaper order's money went. */
    returned: { cash: number; card: number; wallet: number };
}

const NOT_EDITABLE = () => AppError.conflict("The restaurant has accepted your order - it can no longer be changed", "ORDER_NOT_EDITABLE");

/** The lines as asked, priced at today's terms, the order's own stock counted as available. */
async function newLines(order: OrderRecord, items: NonNullable<EditOrderInput["items"]>): Promise<IOrderLine[]> {
    const held = new Map(aggregate(order.items).map((r) => [String(r.productId), r.quantity]));
    const records = items.map((l) => ({
        lineId: new Types.ObjectId(),
        productId: new Types.ObjectId(l.productId),
        name: "",
        quantity: l.quantity,
        selections: (l.selections ?? []).map((s) => ({ groupId: new Types.ObjectId(s.groupId), optionIds: s.optionIds.map((o) => new Types.ObjectId(o)) })),
        ...(l.note?.trim() ? { note: l.note.trim() } : {}),
    }));
    const priced = await priceLines({ branchId: order.branchId, items: records }, held);
    const broken = priced.map((line, index) => ({ line, index })).filter(({ line }) => !line.priced);
    if (broken.length) {
        throw new AppError(
            "Some items need your attention",
            409,
            "CART_NEEDS_ATTENTION",
            broken.map(({ line, index }) => ({ field: `items.${index}`, message: line.response.issue!.message }))
        );
    }
    return toOrderLines(priced);
}

/** Stock the change needs more of, and stock it gives back, per product. */
function stockDelta(before: IOrderLine[], after: IOrderLine[]): { more: Reservation[]; less: Reservation[] } {
    const was = new Map(aggregate(before).map((r) => [String(r.productId), r.quantity]));
    const now = new Map(aggregate(after).map((r) => [String(r.productId), r.quantity]));
    const more: Reservation[] = [];
    const less: Reservation[] = [];
    for (const id of new Set([...was.keys(), ...now.keys()])) {
        const delta = (now.get(id) ?? 0) - (was.get(id) ?? 0);
        if (delta > 0) more.push({ productId: id, quantity: delta });
        if (delta < 0) less.push({ productId: id, quantity: -delta });
    }
    return { more, less };
}

const couponFunding = (order: OrderRecord): CouponFunding | null =>
    order.coupon ? ((order.commission?.restaurantFundedDiscount ?? 0) > 0 ? "restaurant" : "platform") : null;

export async function editOrder(userId: string, orderId: string, input: EditOrderInput): Promise<EditOrderResult> {
    const order = await orderRepository.findForCustomer(userId, orderId);
    if (!order) throw AppError.notFound("Order not found", "ORDER_NOT_FOUND");
    if (order.orderStatus !== "pending") throw NOT_EDITABLE();
    if ((order.edits ?? 0) >= MAX_EDITS) throw AppError.conflict(`An order can be changed at most ${MAX_EDITS} times`, "EDIT_LIMIT");
    const pickup = order.fulfillment === "pickup";
    if (pickup && (input.addressId || input.address)) {
        throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [{ field: "address", message: "A pickup order has no address" }]);
    }
    const settings = await getPlatformSettings();
    const user = await authRepository.findById(userId);

    // 1. The lines.
    const items = input.items ? await newLines(order, input.items) : order.items;

    // 2. Where it goes, and what that costs.
    let address: IDeliveryAddress | undefined = order.deliveryAddress;
    let deliveryFee = order.deliveryFee;
    let minimumOrder = 0;
    let etaMinutes = order.etaMinutes;
    let driverPay = order.driverPay;
    const moving = !pickup && Boolean(input.addressId || input.address);
    if (moving) {
        const found = await deliveryAddressFor(userId, { addressId: input.addressId, address: input.address, phone: input.phone }, user?.phone);
        const { quote } = await quoteDelivery(String(order.branchId), String(found.zone._id));
        if (!quote.served) throw AppError.conflict(`${order.restaurantName} does not deliver to ${found.zone.name}`, "ZONE_NOT_SERVED");
        address = found.address;
        deliveryFee = quote.fee;
        minimumOrder = quote.minimumOrder;
        etaMinutes = quote.etaMinutes;
        if (order.driverPay) {
            driverPay = driverPayFor({ driverPayPerDelivery: order.driverPay.base, driverPayPerKm: order.driverPay.perKm }, order.branchAddress?.location, address.location) ?? undefined;
        }
    } else if (!pickup && order.deliveryAddress) {
        try {
            minimumOrder = (await quoteDelivery(String(order.branchId), String(order.deliveryAddress.zoneId))).quote.minimumOrder;
        } catch {
            minimumOrder = 0; // The zone was removed since: the order keeps its terms.
        }
    }

    // 3. The price, on the coupon's terms frozen at checkout.
    const terms = order.coupon ? { discountType: order.coupon.discountType, discountValue: order.coupon.discountValue } : null;
    const totals = computeTotals(items, terms, deliveryFee, order.tip ?? 0);
    if (order.coupon?.couponId && input.items) {
        const coupon = await couponRepository.findById(String(order.coupon.couponId));
        if (coupon?.minAmount && totals.totalBefore < coupon.minAmount) {
            throw AppError.conflict(`Your coupon needs an order of at least ${coupon.minAmount}`, "COUPON_MIN_AMOUNT");
        }
    }
    if (!pickup && money(totals.totalBefore - totals.discount) < minimumOrder) {
        throw AppError.conflict(`The minimum order here is ${minimumOrder} - add ${money(minimumOrder - (totals.totalBefore - totals.discount))} more`, "BELOW_MINIMUM_ORDER");
    }

    // 4. The money.
    const difference = money(totals.totalPrice - order.totalPrice);
    let wallet = order.walletApplied ?? 0;
    let cashPart = order.cashAmount ?? 0;
    const returned = { cash: 0, card: 0, wallet: 0 };
    let walletDebit = 0;
    if (order.paymentMethod === "cash") {
        // Cash at the door follows the total; the wallet part comes back only beyond the new total.
        if (totals.totalPrice < wallet) {
            returned.wallet = money(wallet - totals.totalPrice);
            wallet = totals.totalPrice;
        }
    } else if (difference > 0) {
        if (!input.payDifferenceWith) {
            throw AppError.conflict(`This change costs ${difference} more - pay it from your wallet or in cash at the door (payDifferenceWith)`, "PAYMENT_CHOICE_REQUIRED");
        }
        if (input.payDifferenceWith === "wallet") {
            walletDebit = difference;
            wallet = money(wallet + difference);
        } else {
            if (settings.requireVerifiedPhoneForCash && !(user?.phoneVerifiedAt && user.verifiedPhone)) {
                throw AppError.conflict("Verify your phone number to pay cash - or pay the difference from your wallet", "PHONE_NOT_VERIFIED");
            }
            cashPart = money(cashPart + difference);
        }
    } else if (difference < 0) {
        let owed = -difference;
        returned.cash = Math.min(cashPart, owed);
        cashPart = money(cashPart - returned.cash);
        owed = money(owed - returned.cash);
        // Never more than the card still holds: an administrator may have refunded part of it already.
        returned.card = Math.min(cardChargeOf(order), await cardRefundable(order), owed);
        owed = money(owed - returned.card);
        returned.wallet = Math.min(wallet, owed);
        wallet = money(wallet - returned.wallet);
    }

    // 5. Take what the change needs; save it only if the order is still as it was read.
    const { more, less } = input.items ? stockDelta(order.items, items) : { more: [], less: [] };
    const reserved = await reserveStock(more);
    const n = (order.edits ?? 0) + 1;
    // Each attempt its own key: two changes racing never share (or undo) one debit.
    const debitKey = `order:${orderId}:edit:${n}:${randomUUID()}:wallet`;
    if (walletDebit > 0) {
        try {
            await payOrderDifference(orderId, userId, walletDebit, debitKey);
        } catch (error) {
            await releaseStock(reserved);
            throw error;
        }
    }
    const rate = order.commission?.rate;
    const set: Record<string, unknown> = {
        // What the card was charged, kept for orders paid before it was recorded: refunds draw on it, not on the changed total.
        ...(order.paymentMethod === "card" && order.cardCharged === undefined ? { cardCharged: cardChargeOf(order) } : {}),
        ...(input.items ? { items } : {}),
        totalBefore: totals.totalBefore,
        discount: totals.discount,
        deliveryFee: totals.deliveryFee,
        totalPrice: totals.totalPrice,
        walletApplied: wallet,
        ...(order.coupon ? { coupon: { ...order.coupon, discount: totals.discount } } : {}),
        ...(rate !== undefined ? { commission: splitOrder(totals, rate, couponFunding(order)) } : {}),
        ...(moving && address ? { deliveryAddress: address, contactPhone: address.phone, etaMinutes } : {}),
        ...(!moving && input.phone ? { contactPhone: input.phone, ...(address ? { deliveryAddress: { ...address, phone: input.phone } } : {}) } : {}),
        ...(moving && driverPay ? { driverPay } : {}),
        ...(cashPart > 0 ? { cashAmount: cashPart } : {}),
        ...(input.notes !== undefined && input.notes.trim() ? { notes: input.notes.trim() } : {}),
    };
    const unset = [...(order.paymentMethod === "card" && cashPart <= 0 && order.cashAmount ? ["cashAmount"] : []), ...(input.notes !== undefined && !input.notes.trim() ? ["notes"] : [])];
    const saved = await orderRepository.applyEdit(order, set, unset);
    if (!saved) {
        await releaseStock(reserved);
        if (walletDebit > 0) await undoOrderDifference(debitKey);
        const now = await orderRepository.findById(orderId);
        if (now && now.orderStatus !== "pending") throw NOT_EDITABLE();
        throw AppError.conflict("Your order changed meanwhile - look at it again", "CONCURRENT_MODIFICATION");
    }

    // 6. Give back what it no longer needs. The change is saved: failures here are logged, never undone.
    await releaseStock(less);
    let result = saved;
    if (returned.wallet > 0) {
        await creditOrderDifference(orderId, userId, returned.wallet, `order:${orderId}:edit:${n}:wallet-back`).catch((error: Error) =>
            logger.error(`Order ${orderId}: ${returned.wallet} owed to the wallet after a change was not credited: ${error.message}`)
        );
    }
    if (returned.card > 0) result = (await refundDifference(saved, returned.card, userId)) ?? saved;

    await notifyOrderChanged(result);
    logger.info(`Order ${orderId} changed by its customer (difference ${difference})`);
    return { message: "Order updated", order: toCustomerOrder(result), difference, returned };
}

/**
 * Sends a cheaper order's difference back to the card, for that exact
 * amount, recorded with the order's partial refunds. A refund that cannot be
 * made is recorded as failed: the card still holds the money, so it comes
 * back if the order is cancelled, and an administrator can refund it.
 */
async function refundDifference(order: OrderRecord, amount: number, userId: string): Promise<OrderRecord | null> {
    if (!order.paymentIntentId) return order;
    // Another refund may be taking a number at the same moment: look again and retry, never skip it quietly.
    let current: OrderRecord = order;
    let seq: number | null = null;
    for (let attempt = 0; attempt < 5 && !seq; attempt += 1) {
        seq = await orderRepository.claimPartialRefundSeq(current._id, current.partialRefundSeq ?? 0);
        if (!seq) current = (await orderRepository.findById(order._id)) ?? current;
    }
    if (!seq) {
        logger.error(`Order ${order._id}: the card refund of ${amount} after a change could not be numbered - an administrator must refund it`);
        // Recorded as failed, so it shows on the order; the card still holds the money.
        return orderRepository.addPartialRefund(order._id, { seq: 0, amount, reason: "The customer changed the order", chargedTo: "platform", status: "failed", byId: new Types.ObjectId(userId), at: new Date() });
    }
    const id = String(order._id);
    const metadata = { orderId: id, kind: "edit", seq: String(seq) };
    const entry = { seq, amount, reason: "The customer changed the order", chargedTo: "platform" as const, byId: new Types.ObjectId(userId), at: new Date() };
    try {
        const made = await stripe.refunds.create(
            { payment_intent: order.paymentIntentId, amount: toMinorUnits(amount), reason: "requested_by_customer", metadata },
            { idempotencyKey: `order-edit-refund-${id}-${seq}` }
        );
        return orderRepository.addPartialRefund(order._id, { ...entry, refundId: made.id, status: refundStatusOf(made.status), amount: typeof made.amount === "number" ? made.amount / 100 : amount });
    } catch (error) {
        const found = (await listCardRefunds(order.paymentIntentId))?.find((r) => r.metadata.kind === "edit" && r.metadata.orderId === id && r.metadata.seq === String(seq));
        if (found) return orderRepository.addPartialRefund(order._id, { ...entry, refundId: found.id, status: refundStatusOf(found.status), amount: found.amount });
        logger.error(`Order ${id} (#${orderNumberOf(order)}): the card refund of ${amount} after a change failed: ${(error as Error).message}`);
        return orderRepository.addPartialRefund(order._id, { ...entry, status: "failed" });
    }
}
