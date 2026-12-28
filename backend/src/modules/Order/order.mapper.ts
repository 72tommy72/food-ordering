import { OrderRecord } from "./order.repository";
import { CustomerOrderResponse, DeliveryAddressResponse, ManagedOrderResponse, OrderResponse } from "./order.types";
import { ActorRole } from "./order.model";
import { nextStatusesFor } from "./order.lifecycle";
import { isStaffed, staffingOf } from "./order.staffing";
import { money } from "../../common/money/totals";

/** The order number people read out: the last six characters of the id. */
/**
 * The number people read and say out loud: the sequential number stored on the
 * order. Rows that predate it (and the few places that only hold an id) fall back
 * to the old id tail.
 */
export const orderNumberOf = (order: unknown): string => {
    const record = order && typeof order === "object" ? (order as { number?: number | null; _id?: unknown }) : null;
    if (typeof record?.number === "number" && record.number > 0) return String(record.number);
    return String(record?._id ?? order ?? "").slice(-6).toUpperCase();
};

const iso = (d?: Date) => (d ? new Date(d).toISOString() : undefined);

const toAddress = (a: NonNullable<OrderRecord["deliveryAddress"]>): DeliveryAddressResponse => ({
    ...(a.label ? { label: a.label } : {}),
    line1: a.line1,
    ...(a.building ? { building: a.building } : {}),
    ...(a.floor ? { floor: a.floor } : {}),
    ...(a.apartment ? { apartment: a.apartment } : {}),
    ...(a.area ? { area: a.area } : {}),
    city: a.city,
    zoneId: String(a.zoneId),
    zoneName: a.zoneName,
    ...(a.zoneNameAr ? { zoneNameAr: a.zoneNameAr } : {}),
    ...(a.areaAr ? { areaAr: a.areaAr } : {}),
    ...(a.cityAr ? { cityAr: a.cityAr } : {}),
    phone: a.phone,
    ...(a.notes ? { notes: a.notes } : {}),
    ...(a.location ? { location: { lat: a.location.lat, lng: a.location.lng } } : {}),
});

/**
 * When the order should arrive (or be ready to collect): the time asked for,
 * for a scheduled order; otherwise placement plus the quoted minutes.
 */
export const expectedAt = (o: Pick<OrderRecord, "scheduledFor" | "placedAt" | "createdAt" | "etaMinutes">): Date =>
    o.scheduledFor ? new Date(o.scheduledFor) : new Date(new Date(o.placedAt ?? o.createdAt).getTime() + o.etaMinutes * 60_000);

export const toOrderResponse = (o: OrderRecord): OrderResponse => {
    const placed = o.placedAt ?? o.createdAt;
    const fulfillment = o.fulfillment ?? "delivery";
    return {
        _id: String(o._id),
        orderNumber: orderNumberOf(o),
        restaurant: { _id: String(o.restaurantId), name: o.restaurantName, nameAr: o.restaurantNameAr ?? null },
        branch: {
            _id: String(o.branchId),
            name: o.branchName,
            nameAr: o.branchNameAr ?? null,
            address: o.branchAddress
                ? {
                      line1: o.branchAddress.line1,
                      ...(o.branchAddress.line1Ar ? { line1Ar: o.branchAddress.line1Ar } : {}),
                      ...(o.branchAddress.area ? { area: o.branchAddress.area } : {}),
                      ...(o.branchAddress.areaAr ? { areaAr: o.branchAddress.areaAr } : {}),
                      city: o.branchAddress.city,
                      ...(o.branchAddress.cityAr ? { cityAr: o.branchAddress.cityAr } : {}),
                      ...(o.branchAddress.location ? { location: { lat: o.branchAddress.location.lat, lng: o.branchAddress.location.lng } } : {}),
                  }
                : { line1: "", city: "" },
            phone: o.branchPhone ?? "",
        },
        fulfillment,
        items: o.items.map((line) => ({
            productId: String(line.productId),
            name: line.name,
            nameAr: line.nameAr ?? null,
            image: line.image ?? null,
            basePrice: line.basePrice,
            selections: (line.selections ?? []).map((s) => ({
                groupId: String(s.groupId),
                groupName: s.groupName,
                groupNameAr: s.groupNameAr ?? null,
                options: s.options.map((opt) => ({ optionId: String(opt.optionId), name: opt.name, nameAr: opt.nameAr ?? null, priceDelta: opt.priceDelta })),
            })),
            unitPrice: line.unitPrice,
            quantity: line.quantity,
            lineTotal: line.lineTotal,
            ...(line.note ? { note: line.note } : {}),
        })),
        ...(o.coupon
            ? { coupon: { code: o.coupon.code, discountType: o.coupon.discountType, discountValue: o.coupon.discountValue, discount: o.coupon.discount } }
            : {}),
        totalBefore: o.totalBefore,
        discount: o.discount,
        deliveryFee: o.deliveryFee,
        tip: o.tip ?? 0,
        totalPrice: o.totalPrice,
        walletApplied: o.walletApplied ?? 0,
        amountDue: amountDueOf(o),
        currency: o.currency,
        deliveryAddress: fulfillment === "delivery" && o.deliveryAddress ? toAddress(o.deliveryAddress) : null,
        contactPhone: o.contactPhone ?? o.deliveryAddress?.phone ?? "",
        ...(o.scheduledFor ? { scheduledFor: iso(o.scheduledFor) } : {}),
        ...(o.notes ? { notes: o.notes } : {}),
        cutlery: o.cutlery !== false,
        etaMinutes: o.etaMinutes,
        estimatedDeliveryAt: expectedAt(o).toISOString(),
        paymentMethod: o.paymentMethod,
        paymentStatus: o.paymentStatus,
        orderStatus: o.orderStatus,
        // Cash is collected at the hand-over: a cash order's due, or a split order's cash part once its card part is in.
        cashToCollect:
            o.orderStatus === "cancelled" || o.orderStatus === "delivered"
                ? 0
                : o.paymentMethod === "cash"
                  ? o.paymentStatus === "unpaid"
                      ? amountDueOf(o)
                      : 0
                  : o.paymentStatus === "paid"
                    ? cashDueOf(o)
                    : 0,
        payment: { wallet: o.walletApplied ?? 0, card: cardChargeOf(o), cash: cashDueOf(o) },
        timeline: (o.timeline ?? []).map((t) => ({ status: t.status, at: iso(t.at)!, byRole: t.byRole, ...(t.note ? { note: t.note } : {}) })),
        delivery: o.delivery
            ? {
                  driverId: String(o.delivery.driverId),
                  driverName: o.delivery.driverName,
                  assignedAt: iso(o.delivery.assignedAt)!,
                  ...(o.delivery.pickedUpAt ? { pickedUpAt: iso(o.delivery.pickedUpAt) } : {}),
                  ...(o.delivery.deliveredAt ? { deliveredAt: iso(o.delivery.deliveredAt) } : {}),
              }
            : null,
        ...(o.cancellation
            ? { cancellation: { byRole: o.cancellation.byRole, ...(o.cancellation.reason ? { reason: o.cancellation.reason } : {}), at: iso(o.cancellation.at)! } }
            : {}),
        ...(o.refund ? { refund: { status: o.refund.status, amount: o.refund.amount, at: iso(o.refund.at)! } } : {}),
        afterTip: o.afterTip ? { amount: o.afterTip.amount, method: o.afterTip.method, status: o.afterTip.status, at: iso(o.afterTip.paidAt ?? o.afterTip.at)! } : null,
        partialRefunds: (o.partialRefunds ?? []).map((r) => ({ amount: r.amount, reason: r.reason, status: r.status, at: iso(r.at)! })),
        editedAt: o.editedAt ? iso(o.editedAt)! : null,
        group: o.group ? { id: String(o.group.id), size: o.group.size, index: o.group.index } : null,
        rating: o.rating ? { restaurant: o.rating.restaurant, driver: o.rating.driver ?? null, comment: o.rating.comment ?? null, at: iso(o.rating.at)! } : null,
        placedAt: iso(placed)!,
        createdAt: iso(o.createdAt)!,
        updatedAt: iso(o.updatedAt)!,
    };
};

/** What is charged to the card or paid in cash: the total less the wallet part. */
export function amountDueOf(o: { totalPrice: number; walletApplied?: number }): number {
    return money(Math.max(0, o.totalPrice - (o.walletApplied ?? 0)));
}

/** What the card is charged: what is due, less the part a split order pays in cash. Zero for a cash order. */
export function cardChargeOf(o: { paymentMethod: string; totalPrice: number; walletApplied?: number; cashAmount?: number }): number {
    return o.paymentMethod === "card" ? money(Math.max(0, amountDueOf(o) - (o.cashAmount ?? 0))) : 0;
}

/** What is paid in cash at the door or counter: all that is due on a cash order, the cash part of a split one. */
export function cashDueOf(o: { paymentMethod: string; totalPrice: number; walletApplied?: number; cashAmount?: number }): number {
    return o.paymentMethod === "cash" ? amountDueOf(o) : money(o.cashAmount ?? 0);
}

/** How long after delivery an order can be rated. */
export const RATING_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

/** When the order was handed over, from its timeline. */
export const deliveredAtOf = (o: Pick<OrderRecord, "timeline" | "delivery">): Date | null => {
    const at = o.delivery?.deliveredAt ?? o.timeline?.find((t) => t.status === "delivered")?.at;
    return at ? new Date(at) : null;
};

export const canRate = (o: OrderRecord, now = new Date()): boolean => {
    if (o.orderStatus !== "delivered" || o.rating) return false;
    const at = deliveredAtOf(o);
    return Boolean(at && now.getTime() - at.getTime() <= RATING_WINDOW_MS);
};

/** How long after delivery (or cancellation) a problem can be reported. */
export const REPORT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** Until when a problem with this order can be reported: delivered or cancelled, for 7 days. */
export function reportableUntil(o: Pick<OrderRecord, "orderStatus" | "timeline" | "delivery" | "cancellation" | "placedAt">): Date | null {
    if (!o.placedAt) return null; // an unpaid card checkout never became an order
    const endedAt = o.orderStatus === "delivered" ? deliveredAtOf(o) : o.orderStatus === "cancelled" ? o.cancellation?.at ?? null : null;
    return endedAt ? new Date(new Date(endedAt).getTime() + REPORT_WINDOW_MS) : null;
}

export const toCustomerOrder = (o: OrderRecord): CustomerOrderResponse => {
    const reportable = reportableUntil(o);
    return {
        ...toOrderResponse(o),
        canCancel: nextStatusesFor("customer", o).includes("cancelled"),
        canRate: canRate(o),
        canReport: !!reportable && reportable.getTime() > Date.now(),
        canEdit: o.orderStatus === "pending" && !!o.placedAt,
    };
};

export const toManagedOrder = (
    o: OrderRecord,
    role: ActorRole,
    customer: { _id: string; userName: string | null; phone: string | null }
): ManagedOrderResponse => {
    const staffing = staffingOf(o);
    return {
    ...toOrderResponse(o),
    customer,
    // Sending it out needs the delivery fully staffed, not merely one driver asked.
    nextStatuses: nextStatusesFor(role, { ...o, delivery: isStaffed(o) ? o.delivery : undefined }),
    driversRequired: staffing.required,
    driversAccepted: staffing.accepted,
    ...(role === "admin" || role === "vendor" || role === "driver"
        ? {
              driverAssignments: (o.driverAssignments ?? []).map((a) => ({
                  driverId: String(a.driverId),
                  driverName: a.driverName,
                  status: a.status,
                  at: iso(a.at)!,
                  respondedAt: a.respondedAt ? iso(a.respondedAt)! : null,
              })),
          }
        : {}),
    // The money split is between the platform and the restaurant: not a driver's business.
    ...(role === "admin" || role === "vendor"
        ? {
              earnings: o.commission
                  ? { commissionRate: o.commission.rate, commission: o.commission.amount, vendorEarnings: o.commission.vendorEarnings, restaurantFundedDiscount: o.commission.restaurantFundedDiscount }
                  : null,
          }
        : {}),
    // What the platform pays the driver who carries it: the driver's and the administrator's business.
    ...(role === "admin" || role === "driver"
        ? { driverPay: o.driverPay ? { amount: o.driverPay.amount, base: o.driverPay.base, perKm: o.driverPay.perKm, distanceKm: o.driverPay.distanceKm ?? null } : null }
        : {}),
    };
};
