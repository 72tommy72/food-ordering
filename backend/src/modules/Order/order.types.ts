import type { ActorRole, Fulfillment, OrderStatus, PaymentMethod, PaymentStatus } from "./order.model";
import type { PaginationMeta, PaginationParams } from "../../common/http/pagination";
import type { SelectionSnapshot } from "../Product/selection";

export type { ActorRole, Fulfillment, OrderStatus, PaymentMethod, PaymentStatus };

/* ------------------------------------------------------------------ inputs */

/** An address typed at checkout instead of one from the address book. */
export interface InlineAddressInput {
    label?: string;
    line1: string;
    building?: string;
    floor?: string;
    apartment?: string;
    area?: string;
    city: string;
    /** Optional when `location` falls in a zone drawn on the map. */
    zoneId?: string;
    phone?: string;
    notes?: string;
    location?: { lat: number; lng: number };
}

export interface CheckoutInput {
    /** Default `delivery`. A pickup order takes no address and no tip. */
    fulfillment?: Fulfillment;
    addressId?: string;
    address?: InlineAddressInput;
    paymentMethod: PaymentMethod;
    /** Used when the address carries no phone of its own, and for pickup orders. */
    phone?: string;
    /** For the driver (delivery orders only). */
    tip?: number;
    /** Order ahead: when the food should arrive (delivery) or be ready (pickup). */
    scheduledFor?: Date;
    /** For the restaurant. */
    notes?: string;
    /** Napkins and cutlery with the order; `false` = the customer does not want them. Default true. */
    cutlery?: boolean;
    /** Makes the request safe to retry: the same key answers the order it already placed. */
    idempotencyKey?: string;
    /** Pay what the wallet balance covers first; the rest by the chosen method. */
    useWallet?: boolean;
    /** Card orders: pay this much in cash at the hand-over and the rest by card. */
    cashAmount?: number;
}

/** Customer list filter: what is still happening, or what is finished. */
export const ORDER_SCOPES = ["active", "past"] as const;
export type OrderScope = (typeof ORDER_SCOPES)[number];

export interface ListMyOrdersQuery extends PaginationParams {
    scope?: OrderScope;
}

export interface ListManagedOrdersQuery extends PaginationParams {
    status?: OrderStatus;
    branchId?: string;
    paymentMethod?: PaymentMethod;
    fulfillment?: Fulfillment;
    /** Only orders placed for later (true) or for now (false). */
    scheduled?: boolean;
    /** Only orders the customer rated (true) or did not (false). */
    rated?: boolean;
    from?: Date;
    to?: Date;
    /** The order number as shown on screen (the last 6 characters of the id). */
    number?: string;
    restaurantId?: string;
    /** Administrators only: one customer's orders. */
    customerId?: string;
    /** Orders whose refund is pending, succeeded or failed. */
    refundStatus?: "pending" | "succeeded" | "failed";
    /** Orders placed ahead for this window. */
    scheduledFrom?: Date;
    scheduledTo?: Date;
}

export interface ChangeStatusInput {
    status: OrderStatus;
    reason?: string;
}

/* ----------------------------------------------------------------- outputs */

export interface OrderLineResponse {
    productId: string;
    name: string;
    nameAr: string | null;
    image: string | null;
    basePrice: number;
    selections: SelectionSnapshot[];
    unitPrice: number;
    quantity: number;
    lineTotal: number;
    note?: string;
}

export interface DeliveryAddressResponse {
    label?: string;
    line1: string;
    building?: string;
    floor?: string;
    apartment?: string;
    area?: string;
    areaAr?: string;
    city: string;
    cityAr?: string;
    zoneId: string;
    zoneName: string;
    zoneNameAr?: string | null;
    phone: string;
    notes?: string;
    location?: { lat: number; lng: number };
}

export interface OrderResponse {
    /** Napkins and cutlery included (default true; false when the customer opted out at checkout). */
    cutlery: boolean;
    _id: string;
    /** Short, human-readable reference for screens and phone calls. */
    orderNumber: string;
    restaurant: { _id: string; name: string; nameAr: string | null };
    branch: { _id: string; name: string; nameAr: string | null; address: { line1: string; line1Ar?: string; area?: string; areaAr?: string; city: string; cityAr?: string; location?: { lat: number; lng: number } }; phone: string };
    fulfillment: Fulfillment;
    items: OrderLineResponse[];
    coupon?: { code: string; discountType: "percentage" | "fixed"; discountValue: number; discount: number };
    totalBefore: number;
    discount: number;
    deliveryFee: number;
    tip: number;
    totalPrice: number;
    /** Paid from the customer's wallet. */
    walletApplied: number;
    /** What is charged to the card or paid in cash: `totalPrice - walletApplied`. */
    amountDue: number;
    currency: string;
    /** `null` for a pickup order. */
    deliveryAddress: DeliveryAddressResponse | null;
    contactPhone: string;
    /** Set for an order placed ahead of time. */
    scheduledFor?: string;
    notes?: string;
    etaMinutes: number;
    /** When it should arrive (delivery) or be ready to collect (pickup). */
    estimatedDeliveryAt: string;
    paymentMethod: PaymentMethod;
    paymentStatus: PaymentStatus;
    orderStatus: OrderStatus;
    /** What is collected at the door or counter now: the amount due on an unpaid cash order, the cash part of a paid split order, otherwise 0. */
    cashToCollect: number;
    /** How the total is paid: from the wallet, by card (charged at checkout), in cash (at the hand-over). */
    payment: { wallet: number; card: number; cash: number };
    timeline: Array<{ status: OrderStatus; at: string; byRole: ActorRole; note?: string }>;
    delivery: { driverId: string; driverName: string; assignedAt: string; pickedUpAt?: string; deliveredAt?: string } | null;
    cancellation?: { byRole: ActorRole; reason?: string; at: string };
    refund?: { status: "pending" | "succeeded" | "failed"; amount: number; at: string };
    /** A tip given after delivery; `pending` while a card payment for it is open. */
    afterTip: { amount: number; method: "wallet" | "card"; status: "pending" | "paid"; at: string } | null;
    /** Parts of the card payment an administrator gave back. */
    partialRefunds: Array<{ amount: number; reason: string; status: "pending" | "succeeded" | "failed"; at: string }>;
    /** When the customer last changed the order (before it was accepted); null if never. */
    editedAt: string | null;
    /** One of the orders a basket from several restaurants became: which group, how many, and this one's place. */
    group: { id: string; size: number; index: number } | null;
    /** The customer's rating, once given. */
    rating: { restaurant: number; driver: number | null; comment: string | null; at: string } | null;
    placedAt: string;
    createdAt: string;
    updatedAt: string;
}

/** The customer's view adds what they may do next. */
export interface CustomerOrderResponse extends OrderResponse {
    canCancel: boolean;
    /** Delivered, not rated yet, and within the rating window. */
    canRate: boolean;
    /** Delivered or cancelled within the last 7 days: a problem can be reported (POST /issues; GET /issues?orderId= finds an existing one). */
    canReport: boolean;
    /** Still pending: items, notes, phone and address may be changed (PATCH /order/:id). */
    canEdit: boolean;
    /** Single-order reads only: by when the restaurant must accept before the platform cancels it. */
    acceptBy?: string | null;
    /** Single-order reads only: the tax lines of the receipt (prices already include VAT). */
    receipt?: { vatRate: number; vatAmount: number; taxRegistration: string | null };
}

export interface RateOrderInput {
    restaurant: number;
    driver?: number;
    comment?: string;
}

/** One driver's place on a delivery, as the screens show it. */
export interface DriverAssignmentResponse {
    driverId: string;
    driverName: string;
    status: "offered" | "accepted" | "rejected" | "cancelled";
    /** When the place was offered. */
    at: string;
    respondedAt: string | null;
}

/** Operators and drivers also see who ordered, and what the caller may move the order to. */
export interface ManagedOrderResponse extends OrderResponse {
    customer: { _id: string; userName: string | null; phone: string | null };
    nextStatuses: OrderStatus[];
    /** How many drivers the delivery needs. */
    driversRequired: number;
    /** How many accepted so far: the delivery is staffed when they are equal. */
    driversAccepted: number;
    /** Every driver put forward, with their answer - the restaurant's and the drivers' own business. */
    driverAssignments?: DriverAssignmentResponse[];
    /**
     * Administrators and vendors: the split frozen at checkout. Null on orders
     * imported from the single-restaurant version, which carry no commission.
     */
    earnings?: { commissionRate: number; commission: number; vendorEarnings: number; restaurantFundedDiscount: number } | null;
    /**
     * Drivers and administrators: what the platform pays the driver who
     * carries this delivery (base + per km x distance), frozen at checkout.
     * Null when the platform does not pay per delivery.
     */
    driverPay?: { amount: number; base: number; perKm: number; distanceKm: number | null } | null;
    /** Restaurants and administrators, pending orders: when the platform cancels it if nobody accepts. Null otherwise. */
    acceptBy?: string | null;
}

/** Everything a map screen needs for one order. */
export interface TrackingResponse {
    orderId: string;
    orderNumber: string;
    orderStatus: OrderStatus;
    fulfillment: Fulfillment;
    estimatedDeliveryAt: string;
    /** Where the food is cooked (and collected, for a pickup). */
    pickup: { name: string; address: { line1: string; area?: string; city: string; location?: { lat: number; lng: number } }; phone: string };
    /** Where it is going; null for a pickup. */
    dropoff: { line1: string; area?: string; city: string; location?: { lat: number; lng: number } } | null;
    /** While a driver is on the order. */
    driver: { _id: string; name: string; phone: string | null; vehicle: string | null; rating: { average: number; count: number } } | null;
    /** The driver's last position - for the customer only once the order is on its way. */
    driverLocation: { lat: number; lng: number; heading?: number; speed?: number; accuracy?: number; at: string; stale: boolean } | null;
}

export interface OrderPage<T> {
    orders: T[];
    pagination: PaginationMeta;
}

export interface CardCheckoutResponse {
    message: string;
    paymentMethod: "card";
    /** Send the customer here to pay. */
    url: string;
    sessionId: string;
    orderId: string;
    totalPrice: number;
    walletApplied: number;
    /** What the card is charged. */
    amountDue: number;
    /** A split payment: paid in cash at the hand-over (0 otherwise). */
    cashAmount: number;
    currency: string;
    /** A basket from several restaurants: every order the one payment pays for. */
    orderIds?: string[];
    groupId?: string;
}

export interface CashCheckoutResponse {
    message: string;
    paymentMethod: "cash";
    order: CustomerOrderResponse;
    /** A basket from several restaurants: every order placed (`order` is the first). */
    orders?: CustomerOrderResponse[];
    groupId?: string;
    /** True when an earlier request with the same idempotency key already placed this order. */
    duplicate: boolean;
}

export type WebhookResult =
    | { received: true; handled: false; type: string }
    | { received: true; handled: true; duplicate: boolean; orderId: string; orderStatus?: OrderStatus; paymentStatus?: PaymentStatus };
