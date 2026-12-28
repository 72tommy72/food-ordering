import { Document, Model, Schema, Types, model } from "mongoose";
import type { UserRole } from "../Auth/auth.model";

/**
 * An order: an immutable commercial snapshot (what was bought, at what price,
 * delivered where, from which branch) plus a small, controlled lifecycle
 * (status, driver, timeline, payment, refund).
 *
 * Everything a customer, a restaurant or a driver needs to read later is
 * copied in at checkout - branch and restaurant names, option names and prices,
 * the delivery address and zone - so renaming a product, editing an address or
 * deleting a zone never rewrites history.
 */

/**
 * `ready`: cooked and packed - waiting for the driver, or for the customer to
 * collect it. `delivered` means handed over, whether at the door or the counter.
 */
export const ORDER_STATUSES = ["pending", "processing", "ready", "out_for_delivery", "delivered", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_METHODS = ["card", "cash"] as const;

/** Delivered to an address by a driver, or collected by the customer at the branch. */
export const FULFILLMENTS = ["delivery", "pickup"] as const;
export type Fulfillment = (typeof FULFILLMENTS)[number];
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = ["unpaid", "paid", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Who moved an order: the four account roles, or the platform itself (payments, expiry). */
export type ActorRole = UserRole | "system";

export interface IOrderLine {
    productId: Types.ObjectId;
    name: string;
    nameAr?: string | null;
    image?: string;
    basePrice: number;
    selections: Array<{
        groupId: Types.ObjectId;
        groupName: string;
        groupNameAr?: string | null;
        options: Array<{ optionId: Types.ObjectId; name: string; nameAr?: string | null; priceDelta: number }>;
    }>;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
    note?: string;
}

export interface IOrderCoupon {
    couponId?: Types.ObjectId;
    code: string;
    discountType: "percentage" | "fixed";
    discountValue: number;
    discount: number;
}

export interface IDeliveryAddress {
    label?: string;
    line1: string;
    building?: string;
    floor?: string;
    apartment?: string;
    area?: string;
    areaAr?: string;
    city: string;
    cityAr?: string;
    zoneId: Types.ObjectId;
    zoneName: string;
    /** Arabic name of the zone, copied at checkout so an Arabic receipt prints Arabic. */
    zoneNameAr?: string | null;
    phone: string;
    notes?: string;
    location?: { lat: number; lng: number };
}

/**
 * One driver's place on a delivery. A delivery can need more than one driver
 * (two bikes for a big order), so every driver the restaurant - or automatic
 * dispatch - puts forward has a record of their own here.
 *
 * `offered`   the driver has it on their screen and has not answered yet
 * `accepted`  they took their place
 * `rejected`  they turned it down - the place is free again
 * `cancelled` the restaurant withdrew it, or enough other drivers accepted
 *             first and the order closed
 *
 * The order's `delivery` block still names the lead driver (the first to
 * accept): the pickup/delivery steps, the tracking screen and the driver's pay
 * all hang off it, and with one required driver - the default - the lead is the
 * only one.
 */
export const DRIVER_ASSIGNMENT_STATUSES = ["offered", "accepted", "rejected", "cancelled"] as const;
export type DriverAssignmentStatus = (typeof DRIVER_ASSIGNMENT_STATUSES)[number];

export interface IDriverAssignment {
    driverId: Types.ObjectId;
    driverName: string;
    status: DriverAssignmentStatus;
    /** When the place was offered. */
    at: Date;
    assignedBy: ActorRole;
    respondedAt?: Date;
    /** A rejection's reason, when the driver gave one. */
    reason?: string;
}

export interface IOrderDelivery {
    driverId: Types.ObjectId;
    driverName: string;
    assignedAt: Date;
    assignedBy: ActorRole;
    pickedUpAt?: Date;
    deliveredAt?: Date;
}

export interface ITimelineEntry {
    status: OrderStatus;
    at: Date;
    byRole: ActorRole;
    note?: string;
}

export interface IRefund {
    status: "pending" | "succeeded" | "failed";
    amount: number;
    reason: string;
    refundId?: string;
    /** How many refund requests have been made - each attempt gets its own Stripe idempotency key. */
    attempts: number;
    at: Date;
}

/** A tip the customer gives after the order arrived - from the wallet, or by card through its own Stripe session. */
export interface IAfterTip {
    amount: number;
    method: "wallet" | "card";
    status: "pending" | "paid";
    /** Card tips: the Stripe session, and when it stops being payable. */
    sessionId?: string;
    paymentIntentId?: string;
    expiresAt?: Date;
    at: Date;
    paidAt?: Date;
}

/** Part of a card payment given back by an administrator. */
export interface IPartialRefund {
    seq: number;
    amount: number;
    reason: string;
    /** Who bears it: the restaurant (an adjustment on its balance) or the platform. */
    chargedTo: "restaurant" | "platform";
    refundId?: string;
    status: "pending" | "succeeded" | "failed";
    byId: Types.ObjectId;
    at: Date;
}

export interface IOrder extends Document {
    /** The readable, sequential number people see (#1001, #1002 ...). */
    number?: number | null;
    userId: Types.ObjectId;
    restaurantId: Types.ObjectId;
    restaurantName: string;
    restaurantNameAr?: string | null;
    branchId: Types.ObjectId;
    branchName: string;
    branchNameAr?: string | null;
    items: IOrderLine[];
    coupon?: IOrderCoupon;
    totalBefore: number;
    discount: number;
    deliveryFee: number;
    /** For the driver; never discounted. */
    tip: number;
    totalPrice: number;
    /** The part of `totalPrice` paid from the customer's wallet; the rest is charged (card) or collected (cash). */
    walletApplied: number;
    /**
     * Split payment: on a CARD order, the part paid in cash at the door (or
     * counter). The card is charged the rest of what is due.
     */
    cashAmount?: number;
    /** What Stripe charged the card when the order was paid - what refunds draw on, whatever changes later. */
    cardCharged?: number;
    /** A tip given after delivery (on top of `tip`, which was given at checkout). */
    afterTip?: IAfterTip;
    /**
     * One checkout of a basket from several branches places one order per
     * branch, sharing a group (paid together: one card payment, or cash).
     */
    group?: { id: Types.ObjectId; size: number; index: number };
    /** A group's card checkout: the Stripe session paying every order of it. */
    groupPaymentRef?: string;
    /** Changes the customer made before the restaurant accepted the order. */
    edits?: number;
    editedAt?: Date;
    /** Partial card refunds made by administrators; `partialRefundSeq` numbers them. */
    partialRefunds?: IPartialRefund[];
    partialRefundSeq?: number;
    /**
     * What the platform pays the driver who carries this delivery, frozen at
     * checkout from the rules of the day. Delivery orders only.
     */
    driverPay?: { base: number; perKm: number; distanceKm: number | null; amount: number };
    currency: string;
    fulfillment: Fulfillment;
    /** Delivery orders only. */
    deliveryAddress?: IDeliveryAddress;
    /** Who the restaurant or driver calls about this order. */
    contactPhone: string;
    /** Where the food is cooked - the pickup point for drivers and collecting customers. */
    branchAddress: { line1: string; line1Ar?: string; area?: string; areaAr?: string; city: string; cityAr?: string; location?: { lat: number; lng: number } };
    branchPhone: string;
    /** A scheduled order: when the customer wants it (delivered, or ready to collect). */
    scheduledFor?: Date;
    /** Who gets what, frozen at checkout with the commission rate of the day. */
    commission?: import("../Finance/finance.split").CommissionSnapshot;
    /** For the restaurant ("no cutlery"). Per-item notes live on the lines. */
    notes?: string;
    /** Napkins and cutlery wanted; absent on orders placed before the option existed (read as true). */
    cutlery?: boolean;
    /** Preparation plus travel, as quoted at checkout. */
    etaMinutes: number;
    paymentMethod: PaymentMethod;
    paymentStatus: PaymentStatus;
    orderStatus: OrderStatus;
    timeline: ITimelineEntry[];
    /**
     * How many drivers this delivery needs. Set by the restaurant (default 1);
     * the order is staffed once this many drivers have accepted.
     */
    driversRequired?: number;
    /** Every driver put forward for this delivery, with their answer. */
    driverAssignments?: IDriverAssignment[];
    /** The lead driver: the first to accept. Null until somebody does. */
    delivery?: IOrderDelivery;
    cancellation?: { byRole: ActorRole; reason?: string; at: Date };
    refund?: IRefund;
    /** Stripe checkout session id - the webhook's key. Card orders only. */
    paymentRef?: string;
    paymentIntentId?: string;
    /** The basket revision a card checkout was built from - settlement clears only that basket. */
    cartRevision?: number;
    /** A payment being settled right now: whoever holds the token finishes it; it expires on its own. */
    settlingToken?: string;
    settlingUntil?: Date;
    /** A client-chosen key that makes placing a cash order safe to retry. */
    idempotencyKey?: string;
    placedAt?: Date;
    /** A scheduled order: when the restaurant was reminded to start on it. */
    reminderSentAt?: Date;
    /** The customer's verdict after delivery: the restaurant, the driver (when one carried it), a comment. */
    rating?: { restaurant: number; driver?: number; comment?: string; at: Date };
    /** Drivers who turned this delivery down - automatic dispatch does not offer it to them again. */
    declinedBy?: Types.ObjectId[];
    createdAt: Date;
    updatedAt: Date;
}

const lineSchema = new Schema<IOrderLine>(
    {
        productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
        name: { type: String, required: true },
        nameAr: { type: String, default: null },
        image: { type: String },
        basePrice: { type: Number, required: true, min: 0 },
        selections: {
            type: [
                new Schema(
                    {
                        groupId: { type: Schema.Types.ObjectId, required: true },
                        groupName: { type: String, required: true },
                        groupNameAr: { type: String, default: null },
                        options: {
                            type: [
                                new Schema(
                                    {
                                        optionId: { type: Schema.Types.ObjectId, required: true },
                                        name: { type: String, required: true },
                                        nameAr: { type: String, default: null },
                                        priceDelta: { type: Number, required: true, min: 0 },
                                    },
                                    { _id: false }
                                ),
                            ],
                            default: [],
                        },
                    },
                    { _id: false }
                ),
            ],
            default: [],
        },
        unitPrice: { type: Number, required: true, min: 0 },
        quantity: { type: Number, required: true, min: 1 },
        lineTotal: { type: Number, required: true, min: 0 },
        note: { type: String },
    },
    { _id: false }
);

/**
 * Readable order numbers. One counter document is incremented atomically, so two
 * checkouts never take the same number; the order stores the number it got.
 */
const counterSchema = new Schema(
    { _id: { type: String, required: true }, seq: { type: Number, required: true, default: 0 } },
    { versionKey: false }
);
const Counter = model<{ _id: string; seq: number }>("Counter", counterSchema);

const FIRST_ORDER_NUMBER = 1001;

export async function nextOrderNumber(): Promise<number> {
    const doc = await Counter.findOneAndUpdate(
        { _id: "order" },
        { $inc: { seq: 1 } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
    return FIRST_ORDER_NUMBER - 1 + (doc?.seq ?? 1);
}

const actorRoles = ["customer", "vendor", "driver", "admin", "system"];

const orderSchema = new Schema<IOrder>(
    {
        number: { type: Number, default: null },
        userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
        restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true },
        restaurantName: { type: String, required: true },
        restaurantNameAr: { type: String, default: null },
        branchId: { type: Schema.Types.ObjectId, ref: "Branch", required: true },
        branchName: { type: String, required: true },
        branchNameAr: { type: String, default: null },
        items: { type: [lineSchema], required: true },
        coupon: {
            type: new Schema<IOrderCoupon>(
                {
                    couponId: { type: Schema.Types.ObjectId, ref: "Coupon" },
                    code: { type: String, required: true },
                    discountType: { type: String, enum: ["percentage", "fixed"], required: true },
                    discountValue: { type: Number, required: true },
                    discount: { type: Number, required: true },
                },
                { _id: false }
            ),
            required: false,
        },
        totalBefore: { type: Number, required: true, min: 0 },
        discount: { type: Number, required: true, min: 0, default: 0 },
        deliveryFee: { type: Number, required: true, min: 0, default: 0 },
        tip: { type: Number, required: true, min: 0, default: 0 },
        totalPrice: { type: Number, required: true, min: 0 },
        walletApplied: { type: Number, min: 0, default: 0 },
        cashAmount: { type: Number, min: 0 },
        cardCharged: { type: Number, min: 0 },
        edits: { type: Number, min: 0 },
        group: {
            type: new Schema({ id: { type: Schema.Types.ObjectId, required: true }, size: { type: Number, required: true, min: 2 }, index: { type: Number, required: true, min: 0 } }, { _id: false }),
            required: false,
        },
        groupPaymentRef: { type: String },
        editedAt: { type: Date },
        afterTip: {
            type: new Schema<IAfterTip>(
                {
                    amount: { type: Number, required: true, min: 0 },
                    method: { type: String, enum: ["wallet", "card"], required: true },
                    status: { type: String, enum: ["pending", "paid"], required: true },
                    sessionId: { type: String },
                    paymentIntentId: { type: String },
                    expiresAt: { type: Date },
                    at: { type: Date, required: true },
                    paidAt: { type: Date },
                },
                { _id: false }
            ),
            required: false,
        },
        partialRefunds: {
            type: [
                new Schema<IPartialRefund>(
                    {
                        seq: { type: Number, required: true },
                        amount: { type: Number, required: true, min: 0 },
                        reason: { type: String, required: true, maxlength: 300 },
                        chargedTo: { type: String, enum: ["restaurant", "platform"], required: true },
                        refundId: { type: String },
                        status: { type: String, enum: ["pending", "succeeded", "failed"], required: true },
                        byId: { type: Schema.Types.ObjectId, ref: "User", required: true },
                        at: { type: Date, required: true },
                    },
                    { _id: false }
                ),
            ],
            default: undefined,
        },
        partialRefundSeq: { type: Number },
        driverPay: {
            type: new Schema(
                { base: { type: Number, min: 0, required: true }, perKm: { type: Number, min: 0, required: true }, distanceKm: { type: Number, min: 0, default: null }, amount: { type: Number, min: 0, required: true } },
                { _id: false }
            ),
            required: false,
        },
        currency: { type: String, required: true },
        fulfillment: { type: String, enum: FULFILLMENTS, required: true, default: "delivery" },
        contactPhone: { type: String, required: true },
        branchAddress: {
            type: new Schema(
                {
                    line1: { type: String, required: true },
                    line1Ar: String,
                    area: String,
                    areaAr: String,
                    city: { type: String, required: true },
                    cityAr: String,
                    location: { type: new Schema({ lat: Number, lng: Number }, { _id: false }), required: false },
                },
                { _id: false }
            ),
            required: true,
        },
        branchPhone: { type: String, required: true },
        scheduledFor: { type: Date },
        commission: {
            type: new Schema(
                {
                    rate: { type: Number, required: true, min: 0, max: 1 },
                    base: { type: Number, required: true },
                    amount: { type: Number, required: true },
                    restaurantFundedDiscount: { type: Number, required: true },
                    platformFundedDiscount: { type: Number, required: true },
                    vendorEarnings: { type: Number, required: true },
                    platformEarnings: { type: Number, required: true },
                },
                { _id: false }
            ),
            required: false,
        },
        deliveryAddress: {
            type: new Schema<IDeliveryAddress>(
                {
                    label: { type: String },
                    line1: { type: String, required: true },
                    building: { type: String },
                    floor: { type: String },
                    apartment: { type: String },
                    area: { type: String },
                    areaAr: { type: String },
                    city: { type: String, required: true },
                    cityAr: { type: String },
                    zoneId: { type: Schema.Types.ObjectId, ref: "DeliveryZone", required: true },
                    zoneName: { type: String, required: true },
                    zoneNameAr: { type: String, default: null },
                    phone: { type: String, required: true },
                    notes: { type: String },
                    location: { type: new Schema({ lat: Number, lng: Number }, { _id: false }), required: false },
                },
                { _id: false }
            ),
            required: false,
        },
        notes: { type: String, maxlength: 300 },
        cutlery: { type: Boolean },
        etaMinutes: { type: Number, required: true, min: 0 },
        paymentMethod: { type: String, enum: PAYMENT_METHODS, required: true },
        paymentStatus: { type: String, enum: PAYMENT_STATUSES, required: true, default: "unpaid" },
        orderStatus: { type: String, enum: ORDER_STATUSES, required: true, default: "pending" },
        timeline: {
            type: [
                new Schema<ITimelineEntry>(
                    {
                        status: { type: String, enum: ORDER_STATUSES, required: true },
                        at: { type: Date, required: true },
                        byRole: { type: String, enum: actorRoles, required: true },
                        note: { type: String },
                    },
                    { _id: false }
                ),
            ],
            default: [],
        },
        driversRequired: { type: Number, min: 1, max: 10, default: 1 },
        driverAssignments: {
            type: [
                new Schema<IDriverAssignment>(
                    {
                        driverId: { type: Schema.Types.ObjectId, ref: "User", required: true },
                        driverName: { type: String, required: true },
                        status: { type: String, enum: DRIVER_ASSIGNMENT_STATUSES, required: true },
                        at: { type: Date, required: true },
                        assignedBy: { type: String, enum: actorRoles, required: true },
                        respondedAt: { type: Date },
                        reason: { type: String },
                    },
                    { _id: false }
                ),
            ],
            default: undefined,
        },
        delivery: {
            type: new Schema<IOrderDelivery>(
                {
                    driverId: { type: Schema.Types.ObjectId, ref: "User", required: true },
                    driverName: { type: String, required: true },
                    assignedAt: { type: Date, required: true },
                    assignedBy: { type: String, enum: actorRoles, required: true },
                    pickedUpAt: { type: Date },
                    deliveredAt: { type: Date },
                },
                { _id: false }
            ),
            required: false,
        },
        cancellation: {
            type: new Schema(
                { byRole: { type: String, enum: actorRoles, required: true }, reason: { type: String }, at: { type: Date, required: true } },
                { _id: false }
            ),
            required: false,
        },
        refund: {
            type: new Schema<IRefund>(
                {
                    status: { type: String, enum: ["pending", "succeeded", "failed"], required: true },
                    amount: { type: Number, required: true, min: 0 },
                    reason: { type: String, required: true },
                    refundId: { type: String },
                    attempts: { type: Number, required: true, default: 1 },
                    at: { type: Date, required: true },
                },
                { _id: false }
            ),
            required: false,
        },
        paymentRef: { type: String },
        paymentIntentId: { type: String },
        cartRevision: { type: Number },
        settlingToken: { type: String },
        settlingUntil: { type: Date },
        idempotencyKey: { type: String },
        placedAt: { type: Date },
        reminderSentAt: { type: Date },
        declinedBy: { type: [Schema.Types.ObjectId], default: undefined },
        rating: {
            type: new Schema(
                {
                    restaurant: { type: Number, required: true, min: 1, max: 5 },
                    driver: { type: Number, min: 1, max: 5 },
                    comment: { type: String, trim: true, maxlength: 500 },
                    at: { type: Date, required: true },
                },
                { _id: false }
            ),
            required: false,
        },
    },
    // Lifecycle writes are versioned: two operators moving one order at once
    // get 409 CONCURRENT_MODIFICATION instead of one silently undoing the other.
    { timestamps: true, optimisticConcurrency: true }
);

// One order per number. Sparse: orders created before the counter existed have none.
orderSchema.index({ number: 1 }, { unique: true, sparse: true });

// Every order gets its number once, whatever path created it (checkout, seed, test).
orderSchema.pre("save", async function (next) {
    if (this.number == null) this.number = await nextOrderNumber();
    next();
});

// Stripe retries a webhook until it gets a 2xx: one session, one order.
orderSchema.index({ paymentRef: 1 }, { unique: true, sparse: true });
// A retried checkout with the same key finds the order it already placed. Not
// unique on purpose: the basket's checkout lock already serialises one
// customer's checkouts, and a partial unique index is not portable to every
// engine this project runs its tests against.
orderSchema.index({ userId: 1, idempotencyKey: 1 });
// The customer's history, newest first.
orderSchema.index({ userId: 1, createdAt: -1 });
// The restaurant's queue and reports: a branch's orders by status and date.
orderSchema.index({ branchId: 1, orderStatus: 1, createdAt: -1 });
// A driver's current and past runs.
orderSchema.index({ "delivery.driverId": 1, orderStatus: 1 });
// A driver's offers and places on multi-driver deliveries.
orderSchema.index({ "driverAssignments.driverId": 1, orderStatus: 1 });
// The orders of one group checkout, and its card payment.
orderSchema.index({ "group.id": 1 }, { sparse: true });
orderSchema.index({ groupPaymentRef: 1 }, { sparse: true });
// The webhooks of tips paid after delivery, and of administrators' partial refunds.
orderSchema.index({ "afterTip.sessionId": 1 }, { sparse: true });
orderSchema.index({ "partialRefunds.refundId": 1 }, { sparse: true });

export const Order: Model<IOrder> = model<IOrder>("Order", orderSchema);
