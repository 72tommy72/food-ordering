import { randomUUID } from "crypto";
import { Types } from "mongoose";
import { orderRepository, OrderRecord } from "./order.repository";
import { toCustomerOrder } from "./order.mapper";
import { CardCheckoutResponse, CashCheckoutResponse, CheckoutInput } from "./order.types";
import { Fulfillment, IDeliveryAddress, IOrderLine } from "./order.model";
import { giveCouponBack, releaseStock, reserveStock, Reservation } from "./order.stock";
import { cartRepository, CartRecord } from "../Cart/cart.repository";
import { branchesOf, PricedLine, priceLines } from "../Cart/cart.pricing";
import { groupCheckout } from "./order.group";
import { resolveOrderableBranch } from "../Restaurant/restaurant.service";
import { resolveDeliveryAddress, zoneForAddress } from "../Address/address.service";
import { ZoneRecord } from "../Delivery/delivery.repository";
import { quoteDelivery } from "../Delivery/delivery.service";
import { assertPlatformAcceptingOrders, DEFAULT_COMMISSION_RATE } from "../Settings/settings.service";
import { CommissionSnapshot, CouponFunding, splitOrder } from "../Finance/finance.split";
import { assertCouponRefUsable, redeemCouponRef } from "../Coupon/coupon.service";
import { authRepository } from "../Auth/auth.repository";
import { computeTotals, money, toMinorUnits, Totals } from "../../common/money/totals";
import { AppError } from "../../common/errors/app-error";
import { stripe } from "../../utils/stripe";
import { env } from "../../config/env";
import logger from "../../utils/logger";
import { notifyOrderEvent } from "../Notification/notification.service";
import { payFromWallet, spendableFor, undoWalletPayment } from "../Wallet/wallet.service";
import { distanceKm } from "../../common/geo";

/**
 * Checkout: turns the customer's basket into an order.
 *
 * Everything is checked before anything is taken - the platform is open, the
 * branch can cook now, the address is in a zone the branch serves, every line
 * can still be ordered at today's prices, the coupon still applies and the
 * basket reaches the zone's minimum. Then:
 *
 *  - CASH: stock is reserved and the coupon redeemed atomically, the order is
 *    written, and the basket emptied. Anything failing after the reservation
 *    hands the stock and the coupon back.
 *  - CARD: the order's terms are written as an unpaid snapshot, a Stripe
 *    session is created for exactly that total, and the customer is sent to
 *    pay. Nothing is reserved until Stripe says the money is taken (see
 *    order.settlement.ts), so an abandoned payment holds no stock.
 *
 * A checkout lock on the basket makes a double-tapped "Place order" one
 * checkout, and an optional idempotency key makes a retried cash order answer
 * the order it already placed.
 */

/**
 * How long a checkout holds its basket: longer than the worst Stripe round trip
 * (the client is capped at 20 s per attempt, one retry), short enough that a
 * crashed request does not wedge a basket for long. The lock carries a token,
 * so a request that outlives its hold can never release someone else's.
 */
const CHECKOUT_HOLD_MS = 90_000;

/** How far ahead an order may be placed. */
const MAX_SCHEDULE_DAYS = 7;

export interface Prepared {
    cart: CartRecord;
    lines: PricedLine[];
    items: IOrderLine[];
    totals: Totals;
    coupon: { couponId?: Types.ObjectId; code: string; discountType: "percentage" | "fixed"; discountValue: number; fundedBy: CouponFunding } | null;
    commission: CommissionSnapshot;
    branch: {
        _id: Types.ObjectId;
        name: string;
        nameAr: string | null;
        restaurantId: Types.ObjectId;
        restaurantName: string;
        restaurantNameAr: string | null;
        address: { line1: string; area?: string; city: string; location?: { lat: number; lng: number } };
        phone: string;
    };
    fulfillment: Fulfillment;
    /** Delivery orders only. */
    address: IDeliveryAddress | null;
    zone: ZoneRecord | null;
    contactPhone: string;
    scheduledFor?: Date;
    etaMinutes: number;
    currency: string;
    /** The part of the total the wallet pays. */
    walletApplied: number;
    /** A split card order: the part paid in cash at the hand-over. */
    cashAmount: number;
    /** Delivery orders, when the platform pays drivers per delivery. */
    driverPay: { base: number; perKm: number; distanceKm: number | null; amount: number } | null;
}

/**
 * What the platform will pay the driver who carries this delivery: a base
 * amount plus a rate per kilometre from the branch to the door (as the crow
 * flies - when either end has no map position, the base alone). Frozen on the
 * order, so a later change of the rules never changes what a driver was promised.
 */
export function driverPayFor(
    settings: { driverPayPerDelivery: number; driverPayPerKm: number },
    from: { lat: number; lng: number } | undefined,
    to: { lat: number; lng: number } | undefined
): Prepared["driverPay"] {
    const base = settings.driverPayPerDelivery ?? 0;
    const perKm = settings.driverPayPerKm ?? 0;
    if (base <= 0 && perKm <= 0) return null;
    const km = from && to ? Math.round(distanceKm(from, to) * 100) / 100 : null;
    return { base, perKm, distanceKm: km, amount: money(base + (km !== null ? perKm * km : 0)) };
}

/** The phone the restaurant and driver call: the one given, or the account's. */
function phoneFrom(own: string | undefined, input: Pick<CheckoutInput, "phone">, accountPhone: string | undefined, forWhom: string): string {
    const phone = own || input.phone || accountPhone;
    if (!phone) {
        throw new AppError(`A phone number is needed for the ${forWhom}`, 422, "PHONE_REQUIRED", [
            { field: "phone", message: "Add a phone number to the address or send one with the order" },
        ]);
    }
    return phone;
}

/**
 * When a scheduled order is wanted: at least the time it takes (preparation,
 * plus travel for a delivery) from now, and within a week.
 */
function scheduleWindow(input: CheckoutInput, minutesNeeded: number): Date | undefined {
    if (!input.scheduledFor) return undefined;
    const at = new Date(input.scheduledFor);
    const earliest = Date.now() + minutesNeeded * 60_000;
    if (at.getTime() < earliest) {
        throw new AppError("That time is too soon for this order", 422, "SCHEDULE_TOO_SOON", [
            { field: "scheduledFor", message: `Choose a time at least ${minutesNeeded} minutes from now` },
        ]);
    }
    if (at.getTime() > Date.now() + MAX_SCHEDULE_DAYS * 86_400_000) {
        throw new AppError("That time is too far ahead", 422, "SCHEDULE_TOO_FAR", [
            { field: "scheduledFor", message: `Orders can be placed up to ${MAX_SCHEDULE_DAYS} days ahead` },
        ]);
    }
    return at;
}

export async function deliveryAddressFor(userId: string, input: Pick<CheckoutInput, "addressId" | "address" | "phone">, accountPhone?: string): Promise<{ address: IDeliveryAddress; zone: ZoneRecord }> {
    const phoneOf = (own?: string) => phoneFrom(own, input, accountPhone, "driver");

    if (input.addressId) {
        const { address, zone } = await resolveDeliveryAddress(userId, input.addressId);
        return {
            zone,
            address: {
                label: address.title || address.label,
                line1: address.line1,
                building: address.building,
                floor: address.floor,
                apartment: address.apartment,
                area: address.area,
                areaAr: address.areaAr,
                city: address.city,
                cityAr: address.cityAr,
                zoneId: zone._id,
                zoneName: zone.name,
                zoneNameAr: zone.nameAr ?? null,
                phone: phoneOf(address.phone),
                notes: address.notes,
                location: address.location,
            },
        };
    }

    const typed = input.address!;
    // The zone named (its drawn area must contain the pin), or the zone the pin falls in.
    const zone = await zoneForAddress(typed.zoneId, typed.location, "address.zoneId");
    return {
        zone,
        address: {
            label: typed.label,
            line1: typed.line1,
            building: typed.building,
            floor: typed.floor,
            apartment: typed.apartment,
            area: typed.area,
            city: typed.city,
            zoneId: zone._id,
            zoneName: zone.name,
            zoneNameAr: zone.nameAr ?? null,
            phone: phoneOf(typed.phone),
            notes: typed.notes,
            location: typed.location,
        },
    };
}

/** Priced basket lines as an order keeps them: names, options and prices copied in. */
export function toOrderLines(lines: PricedLine[]): IOrderLine[] {
    return lines.map(({ record, product, priced, response }) => ({
        productId: record.productId,
        name: product!.name,
        nameAr: product!.nameAr ?? null,
        ...(product!.image?.url ? { image: product!.image.url } : {}),
        basePrice: product!.price,
        selections: priced!.selections.map((s) => ({
            groupId: new Types.ObjectId(s.groupId),
            groupName: s.groupName,
            groupNameAr: s.groupNameAr ?? null,
            options: s.options.map((o) => ({ optionId: new Types.ObjectId(o.optionId), name: o.name, nameAr: o.nameAr ?? null, priceDelta: o.priceDelta })),
        })),
        unitPrice: response.unitPrice,
        quantity: record.quantity,
        lineTotal: response.lineTotal,
        ...(record.note ? { note: record.note } : {}),
    }));
}

/** How one part of a basket from several branches is prepared: its share of the tip, and what is left of the wallet. */
export interface PartOptions {
    inGroup?: boolean;
    tip?: number;
    /** The wallet money not yet given to an earlier part. */
    wallet?: { left: number };
}

/** Every check, in the order a customer would want to hear about them. Takes nothing. */
export async function prepare(userId: string, cart: CartRecord, input: CheckoutInput, part: PartOptions = {}): Promise<Prepared> {
    const settings = await assertPlatformAcceptingOrders();
    if (cart.items.length === 0 || !cart.branchId) throw AppError.badRequest("Cart is empty", "CART_EMPTY");
    const fulfillment: Fulfillment = input.fulfillment ?? "delivery";

    // The branch must be open when the food is wanted: now, or at the chosen time.
    const wantedAt = input.scheduledFor ? new Date(input.scheduledFor) : new Date();
    const { branch, restaurant } = await resolveOrderableBranch(String(cart.branchId), wantedAt);
    const user = await authRepository.findById(userId);

    let address: IDeliveryAddress | null = null;
    let zone: ZoneRecord | null = null;
    let quote = { served: true, fee: 0, minimumOrder: 0, etaMinutes: branch.preparationMinutes };
    let contactPhone: string;

    if (fulfillment === "pickup") {
        if (branch.offersPickup === false) {
            throw AppError.conflict(`${restaurant.name} - ${branch.name} does not offer pickup`, "PICKUP_NOT_AVAILABLE");
        }
        contactPhone = phoneFrom(undefined, input, user?.phone, "restaurant");
    } else {
        ({ address, zone } = await deliveryAddressFor(userId, input, user?.phone));
        ({ quote } = await quoteDelivery(String(branch._id), String(zone._id)));
        if (!quote.served) {
            throw AppError.conflict(`${restaurant.name} does not deliver to ${zone.name}`, "ZONE_NOT_SERVED");
        }
        contactPhone = address.phone;
    }
    const scheduledFor = scheduleWindow(input, quote.etaMinutes);

    const lines = await priceLines(cart);
    const broken = lines.filter((l) => !l.priced);
    if (broken.length) {
        throw new AppError(
            "Some items in your basket need your attention",
            409,
            "CART_NEEDS_ATTENTION",
            broken.map((l) => ({ field: `items.${l.response.lineId}`, message: l.response.issue!.message }))
        );
    }

    // The coupon on its LIVE terms, found by identity: the copy taken when it
    // was attached is only a pointer, never the price.
    let coupon: Prepared["coupon"] = null;
    if (cart.coupon) {
        const itemsBefore = computeTotals(lines.map((l) => l.response)).totalBefore;
        const live = await assertCouponRefUsable(cart.coupon, userId, itemsBefore, { restaurantId: String(restaurant._id) });
        coupon = {
            couponId: live._id,
            code: live.code,
            discountType: live.discountType,
            discountValue: live.discountValue,
            // A coupon limited to one restaurant is that restaurant's promotion.
            fundedBy: live.restaurantId ? "restaurant" : "platform",
        };
    }
    const itemsOnly = computeTotals(lines.map((l) => l.response), coupon);

    const afterDiscount = money(itemsOnly.totalBefore - itemsOnly.discount);
    if (zone && afterDiscount < quote.minimumOrder) {
        throw AppError.conflict(
            `The minimum order for ${zone.name} is ${quote.minimumOrder} - add ${money(quote.minimumOrder - afterDiscount)} more`,
            "BELOW_MINIMUM_ORDER"
        );
    }

    const totals = computeTotals(lines.map((l) => l.response), coupon, quote.fee, fulfillment === "delivery" ? part.tip ?? input.tip ?? 0 : 0);
    // The wallet pays first, as far as it goes; a race with another checkout
    // is caught when the money is actually taken. Parts of one basket share it.
    let walletApplied = input.useWallet ? await spendableFor(userId, totals.totalPrice) : 0;
    if (part.wallet) {
        walletApplied = money(Math.min(walletApplied, part.wallet.left));
        part.wallet.left = money(part.wallet.left - walletApplied);
    }
    // A split payment: part in cash at the hand-over, the rest by card - which must still be charged something.
    const cashAmount = input.paymentMethod === "card" ? money(input.cashAmount ?? 0) : 0;
    if (cashAmount > 0 && cashAmount >= money(totals.totalPrice - walletApplied)) {
        throw new AppError("The cash part must leave something to pay by card", 422, "CASH_AMOUNT_TOO_HIGH", [
            { field: "cashAmount", message: `At most ${money(totals.totalPrice - walletApplied - 0.01)} - or choose cash for the whole order` },
        ]);
    }
    // Cash on delivery can be limited to accounts that proved their phone number.
    const paysCash = input.paymentMethod === "cash" ? money(totals.totalPrice - walletApplied) > 0 : cashAmount > 0;
    if (paysCash && settings.requireVerifiedPhoneForCash && !(user?.phoneVerifiedAt && user.verifiedPhone)) {
        throw AppError.conflict("Verify your phone number to pay cash - or pay by card", "PHONE_NOT_VERIFIED");
    }
    if (!part.inGroup && input.paymentMethod === "card" && money(totals.totalPrice - walletApplied) <= 0) {
        throw AppError.conflict(
            walletApplied > 0
                ? "Your wallet covers this whole order - choose cash; nothing will be collected at the door"
                : "There is nothing to pay by card for this order - choose cash on delivery",
            "NOTHING_TO_CHARGE"
        );
    }
    const items = toOrderLines(lines);

    return {
        cart,
        lines,
        items,
        totals,
        coupon,
        commission: splitOrder(totals, restaurant.commissionRate ?? settings.commissionRate ?? DEFAULT_COMMISSION_RATE, coupon?.fundedBy ?? null),
        branch: {
            _id: branch._id,
            name: branch.name,
            nameAr: branch.nameAr ?? null,
            restaurantId: restaurant._id,
            restaurantName: restaurant.name,
            restaurantNameAr: restaurant.nameAr ?? null,
            address: {
                line1: branch.address.line1,
                ...(branch.address.area ? { area: branch.address.area } : {}),
                city: branch.address.city,
                ...(branch.address.location ? { location: { lat: branch.address.location.lat, lng: branch.address.location.lng } } : {}),
            },
            phone: branch.phone,
        },
        fulfillment,
        address,
        zone,
        contactPhone,
        scheduledFor,
        etaMinutes: quote.etaMinutes,
        currency: settings.currency,
        walletApplied,
        cashAmount,
        driverPay: fulfillment === "delivery" ? driverPayFor(settings, branch.address.location ?? undefined, address?.location ?? undefined) : null,
    };
}

export function orderAttributes(userId: string, p: Prepared, input: CheckoutInput) {
    return {
        userId: new Types.ObjectId(userId),
        restaurantId: p.branch.restaurantId,
        restaurantName: p.branch.restaurantName,
        restaurantNameAr: p.branch.restaurantNameAr,
        branchId: p.branch._id,
        branchName: p.branch.name,
        branchNameAr: p.branch.nameAr,
        items: p.items,
        ...(p.coupon
            ? {
                  coupon: {
                      couponId: p.coupon.couponId,
                      code: p.coupon.code,
                      discountType: p.coupon.discountType,
                      discountValue: p.coupon.discountValue,
                      discount: p.totals.discount,
                  },
              }
            : {}),
        totalBefore: p.totals.totalBefore,
        discount: p.totals.discount,
        deliveryFee: p.totals.deliveryFee,
        tip: p.totals.tip,
        totalPrice: p.totals.totalPrice,
        walletApplied: p.walletApplied,
        ...(p.cashAmount > 0 ? { cashAmount: p.cashAmount } : {}),
        ...(p.driverPay ? { driverPay: p.driverPay } : {}),
        currency: p.currency,
        fulfillment: p.fulfillment,
        ...(p.address ? { deliveryAddress: p.address } : {}),
        contactPhone: p.contactPhone,
        branchAddress: p.branch.address,
        branchPhone: p.branch.phone,
        ...(p.scheduledFor ? { scheduledFor: p.scheduledFor } : {}),
        commission: p.commission,
        ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
        ...(input.cutlery === false ? { cutlery: false } : {}),
        etaMinutes: p.etaMinutes,
        paymentMethod: input.paymentMethod,
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    };
}

/* -------------------------------------------------------------------- cash */

async function placeCashOrder(userId: string, p: Prepared, input: CheckoutInput): Promise<OrderRecord> {
    const reserved: Reservation[] = await reserveStock(p.items);
    // The id is chosen first so the wallet payment can name the order it pays for.
    const orderId = new Types.ObjectId();
    let couponTaken = false;
    let walletTaken = false;
    let order: OrderRecord;
    try {
        if (p.coupon) {
            await redeemCouponRef(p.coupon, userId);
            couponTaken = true;
        }
        walletTaken = await payFromWallet({ _id: orderId, userId, walletApplied: p.walletApplied });
        const now = new Date();
        order = await orderRepository.create({
            _id: orderId,
            ...orderAttributes(userId, p, input),
            paymentStatus: "unpaid",
            orderStatus: "pending",
            placedAt: now,
            timeline: [{ status: "pending", at: now, byRole: "customer" }],
        });
    } catch (error) {
        // Only failures BEFORE the order exists are compensated: once it is
        // written, the stock and the coupon use are the order's.
        await releaseStock(reserved);
        if (couponTaken) await giveCouponBack(p.coupon?.couponId, userId, "cash order could not be written");
        if (walletTaken) await undoWalletPayment(orderId);
        throw error;
    }

    // Best effort from here: the order is placed whatever happens next.
    try {
        await cartRepository.clear(userId, p.cart.revision);
    } catch (error) {
        logger.error(`Order ${order._id} placed but the basket of ${userId} was not emptied: ${(error as Error).message}`);
    }
    logger.info(`Cash order ${order._id} placed by ${userId} at branch ${p.branch._id}`);
    await notifyOrderEvent(order, "placed");
    return order;
}

/* -------------------------------------------------------------------- card */

/** Stripe line items for exactly the snapshot: lines, delivery, and the discount as a coupon. */
async function stripeSession(orderId: string, userId: string, p: Prepared) {
    const currency = p.currency.toLowerCase();
    const lineItems = p.items.map((line) => {
        const picks = line.selections.flatMap((s) => s.options.map((o) => o.name));
        return {
            price_data: {
                currency,
                product_data: { name: picks.length ? `${line.name} (${picks.join(", ")})` : line.name },
                unit_amount: toMinorUnits(line.unitPrice),
            },
            quantity: line.quantity,
        };
    });
    if (p.totals.deliveryFee > 0) {
        lineItems.push({
            price_data: { currency, product_data: { name: `Delivery - ${p.zone?.name ?? "delivery"}` }, unit_amount: toMinorUnits(p.totals.deliveryFee) },
            quantity: 1,
        });
    }
    if (p.totals.tip > 0) {
        lineItems.push({ price_data: { currency, product_data: { name: "Tip for your driver" }, unit_amount: toMinorUnits(p.totals.tip) }, quantity: 1 });
    }

    // Stripe takes one discount per session: the coupon, the wallet part and a split order's cash part together.
    const off = money(p.totals.discount + p.walletApplied + p.cashAmount);
    const label = [p.coupon?.code, p.walletApplied > 0 ? "WALLET" : null, p.cashAmount > 0 ? "CASH ON DELIVERY" : null].filter(Boolean).join(" + ") || "DISCOUNT";
    const discounts =
        off > 0
            ? [
                  {
                      coupon: (
                          await stripe.coupons.create(
                              { amount_off: toMinorUnits(off), currency, duration: "once", name: label },
                              { idempotencyKey: `coupon-${orderId}` }
                          )
                      ).id,
                  },
              ]
            : undefined;

    return stripe.checkout.sessions.create(
        {
            mode: "payment",
            payment_method_types: ["card"],
            line_items: lineItems,
            ...(discounts ? { discounts } : {}),
            success_url: `${env.CLIENT_URL}/checkout/success?session_id={CHECKOUT_SESSION_ID}&order=${orderId}`,
            cancel_url: `${env.CLIENT_URL}/checkout/cancelled?order=${orderId}`,
            client_reference_id: orderId,
            // Identifiers only - settlement reads the order, never these, for money.
            metadata: { orderId, userId },
        } as never,
        // A retried request for the same order gets the same session, not a second charge.
        { idempotencyKey: `checkout-${orderId}` }
    );
}

/** Earlier unpaid sessions of this customer can no longer be paid once a new one exists. Best effort. */
export async function expireSuperseded(userId: string, orderIds: string | string[]): Promise<void> {
    const stale = await orderRepository.findUnpaidCardCheckouts(userId, orderIds);
    const sessions = [...new Set(stale.map((old) => old.paymentRef ?? old.groupPaymentRef).filter((ref): ref is string => Boolean(ref)))];
    for (const session of sessions) {
        try {
            await stripe.checkout.sessions.expire(session);
        } catch (error) {
            logger.warn(`Could not expire superseded Stripe session ${session}: ${(error as Error).message}`);
        }
    }
}

async function startCardCheckout(userId: string, p: Prepared, input: CheckoutInput): Promise<CardCheckoutResponse> {
    const order = await orderRepository.create({
        ...orderAttributes(userId, p, input),
        paymentStatus: "unpaid",
        orderStatus: "pending",
        timeline: [],
        cartRevision: p.cart.revision,
    });
    const orderId = String(order._id);

    let session: { id: string; url: string | null };
    try {
        session = await stripeSession(orderId, userId, p);
    } catch (error) {
        await orderRepository.deleteUnpaidCardCheckout(orderId);
        logger.error(`Stripe session creation failed for order ${orderId}: ${(error as Error).message}`);
        throw new AppError("Card payments are unavailable right now. Try again, or pay cash on delivery.", 502, "PAYMENT_PROVIDER_UNAVAILABLE");
    }

    await orderRepository.setPaymentRef(orderId, session.id);
    await expireSuperseded(userId, orderId);
    return {
        message: "Complete the payment to place your order",
        paymentMethod: "card",
        url: session.url ?? "",
        sessionId: session.id,
        orderId,
        totalPrice: p.totals.totalPrice,
        walletApplied: p.walletApplied,
        amountDue: money(p.totals.totalPrice - p.walletApplied - p.cashAmount),
        cashAmount: p.cashAmount,
        currency: p.currency,
    };
}

/* ------------------------------------------------------------------- entry */

export async function checkout(userId: string, input: CheckoutInput): Promise<{ status: number; body: CardCheckoutResponse | CashCheckoutResponse }> {
    if (input.idempotencyKey) {
        const earlier = await orderRepository.findByIdempotencyKey(userId, input.idempotencyKey, "cash");
        if (earlier && earlier.paymentMethod === "cash") {
            const all = earlier.group ? await orderRepository.findGroup(earlier.group.id) : [earlier];
            return {
                status: 200,
                body: {
                    message: all.length > 1 ? "These orders were already placed" : "This order was already placed",
                    paymentMethod: "cash",
                    order: toCustomerOrder(all[0]),
                    ...(all.length > 1 ? { orders: all.map(toCustomerOrder), groupId: String(earlier.group!.id) } : {}),
                    duplicate: true,
                },
            };
        }
    }

    await cartRepository.loadForUser(userId);
    const lockToken = randomUUID();
    const cart = await cartRepository.claimCheckout(userId, CHECKOUT_HOLD_MS, lockToken);
    if (!cart) throw AppError.conflict("Your order is already being placed", "CHECKOUT_IN_PROGRESS");

    try {
        // A basket from several branches: one order per branch, placed and paid together.
        if (branchesOf(cart).length > 1) return await groupCheckout(userId, cart, input);
        const prepared = await prepare(userId, cart, input);
        if (input.paymentMethod === "cash") {
            const order = await placeCashOrder(userId, prepared, input);
            return { status: 201, body: { message: "Order placed", paymentMethod: "cash", order: toCustomerOrder(order), duplicate: false } };
        }
        return { status: 200, body: await startCardCheckout(userId, prepared, input) };
    } finally {
        // A cash order has already emptied (and unlocked) the basket; this
        // covers every refusal and the card path, which keeps the basket until paid.
        await cartRepository.releaseCheckout(userId, lockToken);
    }
}
