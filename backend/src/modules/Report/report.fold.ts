import { money } from "../../common/money/totals";
import type { OrderStatus, PaymentMethod, PaymentStatus } from "../Order/order.model";
import type { CommissionSnapshot } from "../Finance/finance.split";

/**
 * The report arithmetic, as pure folds over orders already read.
 *
 * Folded in the application rather than with an aggregation pipeline because
 * the engine this project is verified against does not evaluate aggregation
 * expressions - and because keeping the rules here makes them testable and
 * explicit. The one rule every figure depends on:
 *
 *   an order COUNTS AS REVENUE unless it was cancelled, or it is a card order
 *   nobody paid for. An unpaid cash order does count: it is a real order the
 *   restaurant is cooking, and the cash is collected at the door.
 */

export interface ReportOrder {
    _id: unknown;
    branchId: unknown;
    branchName: string;
    restaurantId: unknown;
    restaurantName: string;
    items: Array<{ productId: unknown; name: string; quantity: number; lineTotal: number }>;
    totalBefore: number;
    discount: number;
    deliveryFee: number;
    tip?: number;
    totalPrice: number;
    fulfillment?: "delivery" | "pickup";
    /** Frozen at checkout; absent on orders imported from the single-restaurant version, which carry no commission. */
    commission?: CommissionSnapshot;
    paymentMethod: PaymentMethod;
    paymentStatus: PaymentStatus;
    orderStatus: OrderStatus;
    createdAt: Date;
}

export const countsAsRevenue = (o: Pick<ReportOrder, "orderStatus" | "paymentMethod" | "paymentStatus">): boolean =>
    o.orderStatus !== "cancelled" && !(o.paymentMethod === "card" && o.paymentStatus === "unpaid");

/** An unpaid card checkout never became an order: it is not counted anywhere. */
export const isRealOrder = (o: Pick<ReportOrder, "paymentMethod" | "paymentStatus">): boolean =>
    !(o.paymentMethod === "card" && o.paymentStatus === "unpaid");

export interface Summary {
    orders: number;
    byStatus: Record<OrderStatus, number>;
    revenue: number;
    itemSales: number;
    deliveryFees: number;
    /** Passed to drivers in full. */
    tips: number;
    discounts: number;
    /** The platform's commission on these orders (the part not yet delivered is what it will be). */
    commission: number;
    /** The restaurants' share: item sales after the discounts they fund, less commission. */
    vendorEarnings: number;
    averageOrderValue: number;
    cancelled: number;
    cancellationRate: number;
    byPaymentMethod: Record<PaymentMethod, { orders: number; revenue: number }>;
    byFulfillment: { delivery: number; pickup: number };
}

export function summarise(orders: ReportOrder[]): Summary {
    const real = orders.filter(isRealOrder);
    const counted = real.filter(countsAsRevenue);
    const byStatus: Record<OrderStatus, number> = { pending: 0, processing: 0, ready: 0, out_for_delivery: 0, delivered: 0, cancelled: 0 };
    for (const o of real) byStatus[o.orderStatus] += 1;

    const revenue = money(counted.reduce((s, o) => s + o.totalPrice, 0));
    const byPaymentMethod = { card: { orders: 0, revenue: 0 }, cash: { orders: 0, revenue: 0 } };
    for (const o of counted) {
        byPaymentMethod[o.paymentMethod].orders += 1;
        byPaymentMethod[o.paymentMethod].revenue = money(byPaymentMethod[o.paymentMethod].revenue + o.totalPrice);
    }

    return {
        orders: real.length,
        byStatus,
        revenue,
        itemSales: money(counted.reduce((s, o) => s + o.totalBefore - o.discount, 0)),
        deliveryFees: money(counted.reduce((s, o) => s + o.deliveryFee, 0)),
        tips: money(counted.reduce((s, o) => s + (o.tip ?? 0), 0)),
        discounts: money(counted.reduce((s, o) => s + o.discount, 0)),
        commission: money(counted.reduce((s, o) => s + (o.commission?.amount ?? 0), 0)),
        vendorEarnings: money(counted.reduce((s, o) => s + (o.commission ? o.commission.vendorEarnings : o.totalBefore - o.discount), 0)),
        averageOrderValue: counted.length ? money(revenue / counted.length) : 0,
        cancelled: byStatus.cancelled,
        cancellationRate: real.length ? Math.round((byStatus.cancelled / real.length) * 1000) / 1000 : 0,
        byPaymentMethod,
        byFulfillment: {
            delivery: counted.filter((o) => (o.fulfillment ?? "delivery") === "delivery").length,
            pickup: counted.filter((o) => o.fulfillment === "pickup").length,
        },
    };
}

export type Granularity = "day" | "week" | "month";

/** The calendar date of an instant in the platform's time zone, as YYYY-MM-DD. */
export function localDate(at: Date, timeZone: string): string {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
    const get = (t: string) => parts.find((p) => p.type === t)!.value;
    return `${get("year")}-${get("month")}-${get("day")}`;
}

/** The bucket a local date falls in: itself, the Monday of its week, or the first of its month. */
export function bucketOf(date: string, granularity: Granularity): string {
    if (granularity === "month") return `${date.slice(0, 7)}-01`;
    if (granularity === "week") {
        const d = new Date(`${date}T00:00:00Z`);
        const mondayOffset = (d.getUTCDay() + 6) % 7;
        d.setUTCDate(d.getUTCDate() - mondayOffset);
        return d.toISOString().slice(0, 10);
    }
    return date;
}

function nextBucket(bucket: string, granularity: Granularity): string {
    const d = new Date(`${bucket}T00:00:00Z`);
    if (granularity === "month") d.setUTCMonth(d.getUTCMonth() + 1);
    else d.setUTCDate(d.getUTCDate() + (granularity === "week" ? 7 : 1));
    return d.toISOString().slice(0, 10);
}

export interface SeriesPoint {
    period: string;
    orders: number;
    revenue: number;
    cancelled: number;
}

/**
 * Orders and revenue per period, with EVERY period in the range present - a
 * day with no orders is a zero, not a gap, so a chart draws it honestly.
 */
export function series(orders: ReportOrder[], from: Date, to: Date, timeZone: string, granularity: Granularity): SeriesPoint[] {
    const points = new Map<string, SeriesPoint>();
    const last = bucketOf(localDate(to, timeZone), granularity);
    for (let b = bucketOf(localDate(from, timeZone), granularity); b <= last; b = nextBucket(b, granularity)) {
        points.set(b, { period: b, orders: 0, revenue: 0, cancelled: 0 });
    }
    for (const o of orders.filter(isRealOrder)) {
        const point = points.get(bucketOf(localDate(o.createdAt, timeZone), granularity));
        if (!point) continue;
        point.orders += 1;
        if (o.orderStatus === "cancelled") point.cancelled += 1;
        if (countsAsRevenue(o)) point.revenue = money(point.revenue + o.totalPrice);
    }
    return [...points.values()];
}

export interface ProductFigure {
    productId: string;
    name: string;
    quantity: number;
    revenue: number;
    orders: number;
}

/** Best sellers by quantity, then revenue. Counted orders only. */
export function topProducts(orders: ReportOrder[], limit: number): ProductFigure[] {
    const byProduct = new Map<string, ProductFigure>();
    for (const o of orders.filter(countsAsRevenue)) {
        const seen = new Set<string>();
        for (const line of o.items) {
            const id = String(line.productId);
            const figure = byProduct.get(id) ?? { productId: id, name: line.name, quantity: 0, revenue: 0, orders: 0 };
            figure.quantity += line.quantity;
            figure.revenue = money(figure.revenue + line.lineTotal);
            if (!seen.has(id)) figure.orders += 1;
            seen.add(id);
            byProduct.set(id, figure);
        }
    }
    return [...byProduct.values()].sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue || a.name.localeCompare(b.name)).slice(0, limit);
}

export interface PlaceFigure {
    _id: string;
    name: string;
    orders: number;
    revenue: number;
    cancelled: number;
}

/** Orders and revenue per branch, or per restaurant. */
export function byPlace(orders: ReportOrder[], key: "branch" | "restaurant"): PlaceFigure[] {
    const places = new Map<string, PlaceFigure>();
    for (const o of orders.filter(isRealOrder)) {
        const id = String(key === "branch" ? o.branchId : o.restaurantId);
        const name = key === "branch" ? o.branchName : o.restaurantName;
        const figure = places.get(id) ?? { _id: id, name, orders: 0, revenue: 0, cancelled: 0 };
        figure.orders += 1;
        if (o.orderStatus === "cancelled") figure.cancelled += 1;
        if (countsAsRevenue(o)) figure.revenue = money(figure.revenue + o.totalPrice);
        places.set(id, figure);
    }
    return [...places.values()].sort((a, b) => b.revenue - a.revenue || b.orders - a.orders);
}
