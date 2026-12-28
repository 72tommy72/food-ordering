import { User } from "../Auth/auth.model";
import { orderRepository, OrderRecord, ACTIVE_STATUSES, FINISHED_STATUSES } from "./order.repository";
import { toCustomerOrder, toManagedOrder } from "./order.mapper";
import {
    CustomerOrderResponse,
    ListManagedOrdersQuery,
    ListMyOrdersQuery,
    ManagedOrderResponse,
    OrderPage,
    OrderScope,
    OrderStatus,
    RateOrderInput,
    TrackingResponse,
} from "./order.types";
import { acceptDeadline, DRIVER_ASSIGNABLE, fitsFulfillment, mayMove, needsDriver, isTransition, isFinished } from "./order.lifecycle";
import { answerAssignment, assignmentOf, closeOpenPlaces, dropAssignment, isStaffed, liveDrivers, planAssignments, staffingOf } from "./order.staffing";
import { aggregate, giveCouponBack, releaseStock } from "./order.stock";
import { refreshRefund, refundOrder } from "./order.settlement";
import { ActorRole } from "./order.model";
import { branchScope, vendorRestaurantIds } from "../Restaurant/restaurant.service";
import { resolveAssignableDriver } from "../Driver/driver.service";
import { driverRepository } from "../Driver/driver.repository";
import { authRepository } from "../Auth/auth.repository";
import { recordAudit } from "../Audit/audit.service";
import { notifyOrderEvent, notifyUser } from "../Notification/notification.service";
import { Localized, orderMessages } from "../Notification/notification.messages";
import { announceOrder, orderSignal } from "../Realtime/realtime.events";
import { leaveRoom, publish, rooms } from "../Realtime/realtime.hub";
import { amountDueOf, canRate, orderNumberOf, toOrderResponse } from "./order.mapper";
import { PartialRefundInput, refundPart } from "./order.refunds";
import { toLocationResponse } from "../Driver/driver.mapper";
import { recordDelivery } from "../Finance/finance.service";
import { refillFromOrder } from "../Cart/cart.service";
import { dispatchIfAutomatic, dispatchOrder } from "../Dispatch/dispatch.service";
import { submitRatings } from "../Rating/rating.service";
import { refundToWallet, rewardDelivered } from "../Wallet/wallet.service";
import { getPlatformSettings } from "../Settings/settings.service";
import { restaurantTeamOfBranch } from "../Restaurant/restaurant.owner";
import { AppError } from "../../common/errors/app-error";
import { Actor, SYSTEM_ACTOR } from "../../common/types/actor";
import logger from "../../utils/logger";

/**
 * Orders after checkout: who can see them, and who can move them.
 *
 * Reach is always a filter, never a check after the fact - a customer's own
 * orders, a vendor's branches, a driver's assignments - so an order outside the
 * caller's reach answers 404 exactly like one that does not exist.
 *
 * Moves follow the table in order.lifecycle.ts. Each is one conditional
 * update on the status and version the caller read, so two people pressing
 * buttons on the same order cannot both win; the loser is told to refresh.
 */

const ORDER_NOT_FOUND = () => AppError.notFound("Order not found", "ORDER_NOT_FOUND");
const CHANGED = () =>
    AppError.conflict("This order was just updated by someone else. Refresh and try again.", "CONCURRENT_MODIFICATION");

const statusesFor = (scope?: OrderScope): OrderStatus[] | undefined =>
    scope === "active" ? ACTIVE_STATUSES : scope === "past" ? FINISHED_STATUSES : undefined;

async function customersOf(orders: OrderRecord[]) {
    const users = await authRepository.findManyByIds([...new Set(orders.map((o) => String(o.userId)))]);
    const byId = new Map(users.map((u) => [String(u._id), u]));
    return (o: OrderRecord) => {
        const u = byId.get(String(o.userId));
        return { _id: String(o.userId), userName: u?.userName ?? null, phone: u?.phone ?? o.deliveryAddress?.phone ?? null };
    };
}

async function managed(orders: OrderRecord[], viewer: ActorRole | Actor): Promise<ManagedOrderResponse[]> {
    const role = typeof viewer === "string" ? viewer : viewer.role;
    const [customer, settings] = await Promise.all([customersOf(orders), getPlatformSettings()]);
    // The money split is the owner's: a restaurant's staff see its orders without it.
    const owned = typeof viewer !== "string" && viewer.role === "vendor" ? new Set(await vendorRestaurantIds(viewer.id, "own")) : null;
    return orders.map((o) => {
        const full = toManagedOrder(o, role, customer(o));
        const { earnings: _hidden, ...withoutEarnings } = full;
        const view = owned && !owned.has(String(o.restaurantId)) ? (withoutEarnings as ManagedOrderResponse) : full;
        // Restaurants see by when they must accept before the platform cancels it.
        if (role === "driver") return view;
        const deadline = acceptDeadline(o, settings.acceptanceTimeoutMinutes);
        return { ...view, acceptBy: deadline ? deadline.toISOString() : null };
    });
}

/* ------------------------------------------------------------ customers */

export async function listMyOrders(userId: string, query: ListMyOrdersQuery): Promise<OrderPage<CustomerOrderResponse>> {
    const page = await orderRepository.pageForCustomer(userId, statusesFor(query.scope), query);
    return { orders: page.items.map(toCustomerOrder), pagination: page.meta };
}

/** What the public sees of a customer's review: the first name and the initial of the last. */
const publicName = (userName: string | null | undefined): string => {
    const parts = (userName ?? "").trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "Guest";
    return parts.length === 1 ? parts[0] : `${parts[0]} ${parts[parts.length - 1].charAt(0)}.`;
};

/** Guest reviews of a restaurant: the comments customers left with their order rating, newest first. */
export async function listRestaurantReviews(restaurantId: string, limit = 6): Promise<{ reviews: Array<{ rating: number; comment: string; author: string; at: string }> }> {
    const rows = await orderRepository.recentRatingsWithComment(restaurantId, Math.min(Math.max(limit, 1), 20));
    const users = await User.find({ _id: { $in: rows.map((x) => x.userId) } }).select("userName").lean();
    const names = new Map(users.map((u) => [String(u._id), (u as { userName?: string }).userName]));
    return { reviews: rows.map((x) => ({ rating: x.rating.restaurant, comment: x.rating.comment ?? "", author: publicName(names.get(String(x.userId))), at: x.rating.at.toISOString() })) };
}

/** Prices include VAT: VAT_RATE (default 14%) and the company's TAX_REGISTRATION_NUMBER come from the environment. */
function receiptTax(total: number): NonNullable<CustomerOrderResponse["receipt"]> {
    const parsed = Number(process.env.VAT_RATE);
    const vatRate = Number.isFinite(parsed) && parsed >= 0 && parsed < 1 ? parsed : 0.14;
    const vatAmount = Math.round((total - total / (1 + vatRate)) * 100) / 100;
    return { vatRate, vatAmount, taxRegistration: process.env.TAX_REGISTRATION_NUMBER?.trim() || null };
}

export async function getMyOrder(userId: string, orderId: string): Promise<{ order: CustomerOrderResponse }> {
    const order = await orderRepository.findForCustomer(userId, orderId);
    if (!order) throw ORDER_NOT_FOUND();
    const view = { ...toCustomerOrder(order), receipt: receiptTax(order.totalPrice) };
    if (!view.canEdit) return { order: view };
    const deadline = acceptDeadline(order, (await getPlatformSettings()).acceptanceTimeoutMinutes);
    return { order: { ...view, acceptBy: deadline ? deadline.toISOString() : null } };
}

/** A customer may withdraw an order until the restaurant accepts it. */
export async function cancelMyOrder(actor: Actor, orderId: string, reason?: string): Promise<{ message: string; order: CustomerOrderResponse }> {
    const order = await orderRepository.findForCustomer(actor.id, orderId);
    if (!order) throw ORDER_NOT_FOUND();
    if (!mayMove("customer", order.orderStatus, "cancelled")) {
        throw AppError.conflict(
            order.orderStatus === "cancelled" ? "This order is already cancelled" : "The restaurant has already started on this order - contact support to cancel it",
            "ORDER_NOT_CANCELLABLE"
        );
    }
    const updated = await move(actor, order, "cancelled", reason);
    return { message: "Order cancelled", order: toCustomerOrder(updated) };
}

/* ------------------------------------------------------------ operators */

export async function listManagedOrders(actor: Actor, query: ListManagedOrdersQuery): Promise<OrderPage<ManagedOrderResponse>> {
    const scope = await branchScope(actor, "operate");
    const page = await orderRepository.pageForOperators(
        scope,
        {
            status: query.status,
            branchId: query.branchId,
            paymentMethod: query.paymentMethod,
            fulfillment: query.fulfillment,
            scheduled: query.scheduled,
            rated: query.rated,
            from: query.from,
            to: query.to,
            idSuffix: query.number,
            restaurantId: query.restaurantId,
            // One customer's orders: an administrator's question, never a restaurant's.
            customerId: actor.role === "admin" ? query.customerId : undefined,
            refundStatus: query.refundStatus,
            scheduledFrom: query.scheduledFrom,
            scheduledTo: query.scheduledTo,
        },
        query
    );
    return { orders: await managed(page.items, actor), pagination: page.meta };
}

async function findManaged(actor: Actor, orderId: string): Promise<OrderRecord> {
    const order = await orderRepository.findForOperators(orderId, await branchScope(actor, "operate"));
    if (!order) throw ORDER_NOT_FOUND();
    return order;
}

export async function getManagedOrder(actor: Actor, orderId: string): Promise<{ order: ManagedOrderResponse }> {
    const [order] = await managed([await findManaged(actor, orderId)], actor);
    return { order };
}

export async function changeManagedStatus(
    actor: Actor,
    orderId: string,
    to: OrderStatus,
    reason?: string
): Promise<{ message: string; order: ManagedOrderResponse }> {
    const updated = await move(actor, await findManaged(actor, orderId), to, reason);
    const [order] = await managed([updated], actor);
    return { message: `Order moved to ${to}`, order };
}

/** Puts a driver on an order the restaurant has not yet sent out. */
/**
 * Puts one or more on-shift drivers forward for a delivery, and sets how many
 * drivers it needs.
 *
 * The restaurant is choosing who to ASK: every driver named gets an offer of
 * their own, and the delivery is staffed when enough of them accept. An
 * accepted place is never taken away here - removing a driver is its own
 * action - and drivers whose offer is no longer wanted are told it was
 * withdrawn.
 */
export async function assignDrivers(
    actor: Actor,
    orderId: string,
    driverIds: string[],
    required?: number
): Promise<{ message: string; order: ManagedOrderResponse }> {
    const order = await findManaged(actor, orderId);
    assertDriverChangeable(order);

    const wanted = [...new Set(driverIds.map(String))];
    if (wanted.length === 0) {
        throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [{ field: "driverIds", message: "Name at least one driver" }]);
    }
    const resolved: Array<{ id: string; name: string }> = [];
    for (const id of wanted) resolved.push(await resolveAssignableDriver(id));

    const staffing = staffingOf(order);
    const need = required ?? staffing.required;
    if (need < staffing.accepted) {
        throw AppError.conflict(
            `${staffing.accepted} driver${staffing.accepted === 1 ? " has" : "s have"} already accepted - the delivery cannot need fewer`,
            "DRIVERS_ALREADY_ACCEPTED"
        );
    }

    const now = new Date();
    const assignments = planAssignments(order.driverAssignments ?? [], resolved.map((d) => ({ driverId: d.id, driverName: d.name })), now, actor.role);
    const updated = await orderRepository.setAssignments(order, assignments, { driversRequired: need });
    if (!updated) throw CHANGED();

    await recordAudit(actor, "order.driver.assign", "order", orderId, ["driverAssignments", "driversRequired"]);
    // Whoever lost their place because the restaurant changed its mind hears so.
    const stillLive = new Set(liveDrivers(updated));
    for (const gone of liveDrivers(order).filter((id) => !stillLive.has(id))) {
        await tellRemovedDriver(updated, gone);
    }
    await notifyOrderEvent(updated, "driver_offered");
    if (isStaffed(updated)) await notifyOrderEvent(updated, "driver_taken");

    const [view] = await managed([updated], actor);
    return { message: driversMessage(updated, resolved), order: view };
}

/** One driver, the old single-assign route: the same offer, for one place. */
export async function assignDriver(actor: Actor, orderId: string, driverId: string): Promise<{ message: string; order: ManagedOrderResponse }> {
    return assignDrivers(actor, orderId, [driverId]);
}

/** How many drivers the delivery needs - the restaurant's decision, changed on its own. */
export async function setDriversRequired(actor: Actor, orderId: string, required: number): Promise<{ message: string; order: ManagedOrderResponse }> {
    const order = await findManaged(actor, orderId);
    assertDriverChangeable(order);
    const staffing = staffingOf(order);
    if (required < staffing.accepted) {
        throw AppError.conflict(`${staffing.accepted} driver${staffing.accepted === 1 ? " has" : "s have"} already accepted this delivery`, "DRIVERS_ALREADY_ACCEPTED");
    }
    const updated = await orderRepository.setAssignments(order, order.driverAssignments ?? [], { driversRequired: required });
    if (!updated) throw CHANGED();
    await recordAudit(actor, "order.driver.required", "order", orderId, ["driversRequired"]);
    // More places than before: the open ones go back out to the next free drivers.
    if (!isStaffed(updated)) await dispatchIfAutomatic(updated, SYSTEM_ACTOR);
    const [view] = await managed([updated], actor);
    return { message: `This delivery needs ${required} driver${required === 1 ? "" : "s"}`, order: view };
}

function assertDriverChangeable(order: OrderRecord): void {
    if (order.fulfillment === "pickup") {
        throw AppError.conflict("This order is collected by the customer - it has no driver", "NOT_A_DELIVERY");
    }
    if (!DRIVER_ASSIGNABLE.includes(order.orderStatus)) {
        throw AppError.conflict(`A driver cannot be changed on an order that is ${order.orderStatus.replace(/_/g, " ")}`, "DRIVER_LOCKED");
    }
}

const driversMessage = (order: OrderRecord, asked: Array<{ name: string }>): string => {
    const staffing = staffingOf(order);
    const names = asked.map((d) => d.name).join(", ");
    return `${names} ${asked.length === 1 ? "has" : "have"} the offer - ${staffing.accepted}/${staffing.required} accepted`;
};

/** An operator asks dispatch to find a driver now, whether or not automatic dispatch is on. */
export async function dispatchManaged(actor: Actor, orderId: string): Promise<{ message: string; order: ManagedOrderResponse; distanceKm: number | null }> {
    const order = await findManaged(actor, orderId);
    assertDriverChangeable(order);
    if (isStaffed(order)) throw AppError.conflict("Enough drivers have accepted this delivery", "DRIVER_ALREADY_ASSIGNED");
    if ((order.driverAssignments ?? []).some((a) => a.status === "offered")) {
        throw AppError.conflict("A driver already has this delivery and has not answered yet", "DRIVER_ALREADY_ASSIGNED");
    }
    const outcome = await dispatchOrder(order, actor);
    if (!outcome.assigned) throw AppError.conflict(`No driver could be assigned: ${outcome.reason}`, "NO_DRIVER_AVAILABLE");
    const fresh = (await orderRepository.findById(orderId))!;
    const [view] = await managed([fresh], actor);
    return { message: `${outcome.driverName} has the offer`, order: view, distanceKm: outcome.distanceKm };
}

/** Takes every driver off a delivery that has not left the restaurant yet. */
export async function unassignDriver(actor: Actor, orderId: string): Promise<{ message: string; order: ManagedOrderResponse }> {
    const order = await findManaged(actor, orderId);
    if (!order.delivery && !(order.driverAssignments ?? []).some((a) => a.status === "offered" || a.status === "accepted")) {
        throw AppError.conflict("No driver is assigned to this order", "DRIVER_NOT_ASSIGNED");
    }
    if (!DRIVER_ASSIGNABLE.includes(order.orderStatus)) {
        throw AppError.conflict(`A driver cannot be changed on an order that is ${order.orderStatus.replace(/_/g, " ")}`, "DRIVER_LOCKED");
    }
    const before = liveDrivers(order);
    const assignments = (order.driverAssignments ?? []).map((a) => (a.status === "offered" || a.status === "accepted" ? { ...a, status: "cancelled" as const } : a));
    const updated = await orderRepository.setAssignments(order, assignments, {}, ["delivery"]);
    if (!updated) throw CHANGED();
    await recordAudit(actor, "order.driver.unassign", "order", orderId, ["driverAssignments"]);
    // The removed drivers first: out of the order's room before everyone else hears, so they hear it once.
    for (const gone of before) await tellRemovedDriver(updated, gone);
    await announceOrder(updated, "driver_unassigned");
    const [view] = await managed([updated], actor);
    return { message: "Driver removed from this order", order: view };
}

/** Takes one driver off a delivery, leaving the others where they are. */
export async function removeDriver(actor: Actor, orderId: string, driverId: string): Promise<{ message: string; order: ManagedOrderResponse }> {
    const order = await findManaged(actor, orderId);
    assertDriverChangeable(order);
    const mine = assignmentOf(order, driverId);
    if (!mine || (mine.status !== "offered" && mine.status !== "accepted")) {
        throw AppError.conflict("This driver is not on the order", "DRIVER_NOT_ASSIGNED");
    }
    const assignments = dropAssignment(order.driverAssignments ?? [], driverId);
    // The lead driver leaving hands the lead to the next driver who accepted.
    const wasLead = Boolean(order.delivery && String(order.delivery.driverId) === driverId);
    const promoted = wasLead ? assignments.find((a) => a.status === "accepted") : undefined;
    const set = promoted ? { delivery: { driverId: promoted.driverId, driverName: promoted.driverName, assignedAt: promoted.respondedAt ?? promoted.at, assignedBy: promoted.assignedBy } } : {};
    const unset = wasLead && !promoted ? ["delivery"] : [];
    const updated = await orderRepository.setAssignments(order, assignments, set, unset);
    if (!updated) throw CHANGED();
    await recordAudit(actor, "order.driver.remove", "order", orderId, ["driverAssignments"]);
    await tellRemovedDriver(updated, driverId);
    await announceOrder(updated, "driver_unassigned");
    // A place just came free: automatic dispatch looks for somebody else.
    if (!isStaffed(updated)) await dispatchIfAutomatic(updated, SYSTEM_ACTOR);
    const [view] = await managed([updated], actor);
    return { message: `${mine.driverName} is off this delivery`, order: view };
}

/** A driver taken off an order hears so, their screen drops it, and they stop watching it. */
async function tellRemovedDriver(order: OrderRecord, driverId: string, text?: Localized): Promise<void> {
    const number = orderNumberOf(order);
    await leaveRoom(driverId, rooms.order(order._id));
    await notifyUser(driverId, "delivery.unassigned", text ?? orderMessages.unassignedFromDriver(number), {
        orderId: String(order._id),
        orderNumber: number,
        status: order.orderStatus,
    });
    publish([rooms.user(driverId)], "order.updated", orderSignal(order, "driver_unassigned"));
}

/** Retries a refund that failed - administrators only, for a paid card order that was cancelled. */
export async function retryRefund(actor: Actor, orderId: string): Promise<{ message: string; order: ManagedOrderResponse }> {
    const order = await findManaged(actor, orderId);
    if (order.paymentMethod !== "card" || order.paymentStatus !== "paid" || order.orderStatus !== "cancelled") {
        throw AppError.conflict("Only a paid card order that was cancelled can be refunded", "REFUND_NOT_APPLICABLE");
    }
    // A pending refund may have moved on at Stripe: ask before deciding.
    const current = await refreshRefund(order);
    if (current.refund?.status === "succeeded" || current.refund?.status === "pending") {
        const [view] = await managed([current], actor);
        if (current !== order) return { message: `Refund ${current.refund.status}`, order: view };
        throw AppError.conflict(`A refund is already ${current.refund.status}`, "REFUND_NOT_APPLICABLE");
    }
    const refunded = (await refundOrder(current, current.cancellation?.reason ?? "Order cancelled")) ?? current;
    await recordAudit(actor, "order.refund", "order", orderId, ["refund"]);
    const [view] = await managed([refunded], actor);
    return { message: `Refund ${refunded.refund?.status ?? "recorded"}`, order: view };
}

/**
 * Gives part of a card payment back to the customer - administrators only;
 * see `refundPart`. Audited as field names.
 */
export async function refundPartOfOrder(actor: Actor, orderId: string, input: PartialRefundInput): Promise<{ message: string; order: ManagedOrderResponse }> {
    const order = await findManaged(actor, orderId);
    const updated = await refundPart(actor.id, order, input);
    await recordAudit(actor, "order.refund.partial", "order", orderId, ["partialRefunds", "amount", "reason", "chargeTo"]);
    const [view] = await managed([updated], actor);
    const last = updated.partialRefunds?.[updated.partialRefunds.length - 1];
    return { message: `Refund ${last?.status ?? "recorded"}`, order: view };
}

/* --------------------------------------------------------------- drivers */

/** A driver an administrator has switched off no longer sees or moves deliveries. */
async function assertActiveDriver(actor: Actor): Promise<void> {
    const profile = await driverRepository.findByUserId(actor.id);
    if (profile && !profile.isActive) {
        throw AppError.forbidden("This driver account has been deactivated", "DRIVER_INACTIVE");
    }
}

export async function listDriverOrders(actor: Actor, query: ListMyOrdersQuery): Promise<OrderPage<ManagedOrderResponse>> {
    await assertActiveDriver(actor);
    const statuses = query.scope === "past" ? FINISHED_STATUSES : ACTIVE_STATUSES;
    const page = await orderRepository.pageForDriver(actor.id, statuses, query);
    return { orders: await managed(page.items, "driver"), pagination: page.meta };
}

async function findForDriver(actor: Actor, orderId: string): Promise<OrderRecord> {
    await assertActiveDriver(actor);
    const order = await orderRepository.findForDriver(actor.id, orderId);
    if (!order) throw ORDER_NOT_FOUND();
    return order;
}

export async function getDriverOrder(actor: Actor, orderId: string): Promise<{ order: ManagedOrderResponse }> {
    const [order] = await managed([await findForDriver(actor, orderId)], "driver");
    return { order };
}

/**
 * A driver accepts the place they were offered. The order closes to everybody
 * else the moment the last place is filled.
 *
 * The write is guarded by the version the caller read, so of two drivers
 * accepting the last place at the same moment exactly one lands; the other
 * re-reads, sees the place gone, and is told the delivery was taken. That is
 * what makes over-filling impossible, not a check before the write.
 */
export async function acceptDelivery(actor: Actor, orderId: string): Promise<{ message: string; order: ManagedOrderResponse }> {
    await assertActiveDriver(actor);
    const now = new Date();
    for (let attempt = 0; attempt < 5; attempt += 1) {
        // Read it even when the place is gone: a driver whose offer was closed
        // by somebody else's acceptance is told so, not that it never existed.
        const order = await orderRepository.findAnyForDriver(actor.id, orderId);
        if (!order) throw ORDER_NOT_FOUND();
        if (!DRIVER_ASSIGNABLE.includes(order.orderStatus)) {
            throw AppError.conflict("This delivery is already on its way", "DRIVER_LOCKED");
        }
        const mine = assignmentOf(order, actor.id);
        const staffing = staffingOf(order);
        if (mine?.status === "accepted") {
            const [view] = await managed([order], "driver");
            return { message: "This delivery is already yours", order: view };
        }
        if (staffing.staffed) throw AppError.conflict("Another driver took the last place on this delivery", "DELIVERY_TAKEN");
        if (mine?.status !== "offered") throw AppError.conflict("You have no open offer on this delivery", "NOT_OFFERED");

        const filled = staffing.accepted + 1 >= staffing.required;
        const assignments = filled
            ? closeOpenPlaces(answerAssignment(order.driverAssignments ?? [], actor.id, "accepted", now), actor.id)
            : answerAssignment(order.driverAssignments ?? [], actor.id, "accepted", now);
        // The first driver to accept becomes the lead: the order's pickup and
        // delivery steps, its tracking screen and its pay all follow that one.
        const set: Record<string, unknown> = order.delivery
            ? {}
            : { delivery: { driverId: actor.id, driverName: mine.driverName, assignedAt: now, assignedBy: actor.role } };

        const updated = await orderRepository.setAssignments(order, assignments, set);
        if (!updated) continue; // somebody else wrote first: read again and re-decide

        await recordAudit(actor, "order.driver.accept", "order", orderId, ["driverAssignments"]);
        if (!order.delivery) await notifyOrderEvent(updated, "driver_confirmed");
        if (filled) await notifyOrderEvent(updated, "driver_taken");
        const [view] = await managed([updated], "driver");
        return { message: filled ? "You have this delivery - the other drivers were told it is taken" : "You have this delivery", order: view };
    }
    throw CHANGED();
}

/**
 * A driver turns down a delivery they have not picked up yet: their place is
 * free again, the restaurant is told, and - with automatic dispatch on - the
 * next nearest driver is offered it (never the one who refused).
 */
export async function declineDelivery(actor: Actor, orderId: string, reason?: string): Promise<{ message: string }> {
    const order = await findForDriver(actor, orderId);
    if (!DRIVER_ASSIGNABLE.includes(order.orderStatus)) {
        throw AppError.conflict("A delivery already on its way cannot be declined", "DRIVER_LOCKED");
    }
    const mine = assignmentOf(order, actor.id);
    if (!mine || (mine.status !== "offered" && mine.status !== "accepted")) {
        throw AppError.conflict("You have no place on this delivery", "NOT_OFFERED");
    }
    const now = new Date();
    const assignments = (order.driverAssignments ?? []).map((a) =>
        String(a.driverId) === actor.id && (a.status === "offered" || a.status === "accepted")
            ? { ...a, status: "rejected" as const, respondedAt: now, ...(reason ? { reason } : {}) }
            : a
    );
    // The lead driver leaving hands the lead to the next driver who accepted, if any.
    const wasLead = order.delivery && String(order.delivery.driverId) === actor.id;
    const nextLead = wasLead ? assignments.find((a) => a.status === "accepted") : undefined;
    const set = nextLead ? { delivery: { driverId: nextLead.driverId, driverName: nextLead.driverName, assignedAt: nextLead.respondedAt ?? nextLead.at, assignedBy: nextLead.assignedBy } } : {};
    const updated = await orderRepository.setAssignments(order, assignments, set, wasLead && !nextLead ? ["delivery"] : []);
    if (!updated) throw CHANGED();
    await orderRepository.rememberDecline(orderId, actor.id);
    await recordAudit(actor, "order.driver.decline", "order", orderId, reason ? ["reason"] : []);
    await leaveRoom(actor.id, rooms.order(order._id));

    const { autoDispatch } = await getPlatformSettings();
    for (const member of await restaurantTeamOfBranch(String(order.branchId))) {
        await notifyUser(member, "delivery.declined", orderMessages.driverDeclined(orderNumberOf(order), mine.driverName, autoDispatch), {
            orderId: String(order._id),
            orderNumber: orderNumberOf(order),
            status: order.orderStatus,
        });
    }
    await announceOrder(updated, "driver_declined", [actor.id]);
    if (autoDispatch) await dispatchOrder(updated, SYSTEM_ACTOR);
    logger.info(`Driver ${actor.id} declined order ${orderId}`);
    return { message: "You are off this delivery" };
}

export async function changeDriverStatus(actor: Actor, orderId: string, to: OrderStatus): Promise<{ message: string; order: ManagedOrderResponse }> {
    const updated = await move(actor, await findForDriver(actor, orderId), to);
    const [order] = await managed([updated], "driver");
    return { message: to === "delivered" ? "Delivered - thank you" : "On the way", order };
}

/* ------------------------------------------------------------ the platform */

/**
 * Cancels an order on the platform's own authority (a restaurant that never
 * accepted it). The same move as anyone's cancel: stock and coupon go back, a
 * paid card order is refunded, and everyone involved is told. Answers false
 * when the order moved on in the meantime - the restaurant accepted it just
 * now - which is not an error.
 */
export async function cancelBySystem(order: OrderRecord, reason: string): Promise<boolean> {
    try {
        await move(SYSTEM_ACTOR, order, "cancelled", reason);
        return true;
    } catch (error) {
        if (error instanceof AppError && (error.code === "CONCURRENT_MODIFICATION" || error.code === "INVALID_TRANSITION")) return false;
        throw error;
    }
}

/* -------------------------------------------------------------- ratings */

/**
 * The customer rates a delivered order - once, within 14 days: the
 * restaurant (1-5), the driver (1-5, only when a driver carried it) and an
 * optional comment. The restaurant's service rating and the driver's rating
 * are folded again from every rating given, and the restaurant is told.
 */
export async function rateOrder(userId: string, orderId: string, input: RateOrderInput): Promise<{ message: string; order: CustomerOrderResponse }> {
    const order = await orderRepository.findForCustomer(userId, orderId);
    if (!order) throw ORDER_NOT_FOUND();
    if (order.orderStatus !== "delivered") throw AppError.conflict("Only a delivered order can be rated", "ORDER_NOT_RATEABLE");
    if (order.rating) throw AppError.conflict("You have already rated this order", "ALREADY_RATED");
    if (!canRate(order)) throw AppError.conflict("The time to rate this order has passed", "ORDER_NOT_RATEABLE");

    const carried = Boolean(order.delivery?.driverId) && (order.timeline ?? []).some((t) => t.status === "out_for_delivery");
    if (input.driver !== undefined && !carried) {
        throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [{ field: "driver", message: "No driver delivered this order" }]);
    }
    const comment = input.comment?.trim() || undefined;
    const rated = await orderRepository.setRating(orderId, userId, {
        restaurant: input.restaurant,
        ...(input.driver !== undefined ? { driver: input.driver } : {}),
        ...(comment ? { comment } : {}),
        at: new Date(),
    });
    if (!rated) throw AppError.conflict("You have already rated this order", "ALREADY_RATED");

    // The rating itself goes through the mutual-rating module: it writes this
    // side's rows (once per side per order) and folds every aggregate from them.
    // The order keeps a snapshot so its own screens and the guest reviews still
    // have something to read.
    await submitRatings({ id: userId, role: "customer" }, orderId, {
        restaurant: input.restaurant,
        ...(input.driver !== undefined ? { driver: input.driver } : {}),
        ...(comment ? { comment } : {}),
    });

    for (const member of await restaurantTeamOfBranch(String(order.branchId))) {
        await notifyUser(member, "order.rated", orderMessages.rated(orderNumberOf(order), input.restaurant, comment), {
            orderId: String(order._id),
            orderNumber: orderNumberOf(order),
            status: order.orderStatus,
        });
    }
    return { message: "Thanks for your rating", order: toCustomerOrder(rated) };
}

/* -------------------------------------------------------------- reorder */

/** Puts a past order back in the basket, as it can be ordered now (see Cart's `refillFromOrder`). */
export async function reorder(userId: string, orderId: string, replaceCart: boolean) {
    const order = await orderRepository.findForCustomer(userId, orderId);
    if (!order) throw ORDER_NOT_FOUND();
    return refillFromOrder(
        userId,
        {
            branchId: String(order.branchId),
            restaurantName: order.restaurantName,
            lines: order.items.map((line) => ({
                productId: String(line.productId),
                name: line.name,
                quantity: line.quantity,
                selections: (line.selections ?? []).map((s) => ({ groupId: String(s.groupId), optionIds: s.options.map((o) => String(o.optionId)) })),
                ...(line.note ? { note: line.note } : {}),
            })),
        },
        replaceCart
    );
}

/* ------------------------------------------------------------- tracking */

async function tracking(order: OrderRecord, showLocation: boolean): Promise<TrackingResponse> {
    const active = ACTIVE_STATUSES.includes(order.orderStatus);
    const driverId = active && order.delivery?.driverId ? String(order.delivery.driverId) : null;
    const [user, profile, locations] = driverId
        ? await Promise.all([authRepository.findById(driverId), driverRepository.findByUserId(driverId), driverRepository.locationsFor(showLocation ? [driverId] : [])])
        : [null, null, new Map()];
    const location = driverId && profile?.onShift ? locations.get(driverId) : undefined;
    const view = toOrderResponse(order);
    return {
        orderId: view._id,
        orderNumber: view.orderNumber,
        orderStatus: order.orderStatus,
        fulfillment: view.fulfillment,
        estimatedDeliveryAt: view.estimatedDeliveryAt,
        pickup: { name: `${order.restaurantName} - ${order.branchName}`, address: view.branch.address, phone: view.branch.phone },
        dropoff: view.deliveryAddress
            ? {
                  line1: view.deliveryAddress.line1,
                  ...(view.deliveryAddress.area ? { area: view.deliveryAddress.area } : {}),
                  city: view.deliveryAddress.city,
                  ...(order.deliveryAddress?.location ? { location: { lat: order.deliveryAddress.location.lat, lng: order.deliveryAddress.location.lng } } : {}),
              }
            : null,
        driver: driverId
            ? {
                  _id: driverId,
                  name: order.delivery?.driverName ?? user?.userName ?? "Driver",
                  phone: user?.phone ?? null,
                  vehicle: profile?.vehicle ?? null,
                  rating: { average: profile?.ratingAverage ?? 0, count: profile?.ratingCount ?? 0 },
              }
            : null,
        driverLocation: location ? toLocationResponse(location) : null,
    };
}

/**
 * The customer's map: the branch, their address, the driver once assigned,
 * and the driver's position once the order is on its way - never before.
 * Live updates of the position arrive over the socket as `driver.location`.
 */
export async function trackMyOrder(userId: string, orderId: string): Promise<{ tracking: TrackingResponse }> {
    const order = await orderRepository.findForCustomer(userId, orderId);
    if (!order) throw ORDER_NOT_FOUND();
    return { tracking: await tracking(order, order.orderStatus === "out_for_delivery") };
}

/** The restaurant's (or an administrator's) map: the driver's position whenever one is on the order. */
export async function trackManagedOrder(actor: Actor, orderId: string): Promise<{ tracking: TrackingResponse }> {
    const order = await findManaged(actor, orderId);
    return { tracking: await tracking(order, true) };
}

/* ------------------------------------------------------------- watching */

/**
 * The order, if the caller may watch it live: a customer their own orders, a
 * driver their deliveries, a vendor their branches' orders, an administrator
 * any. Null otherwise - the same reach every read above has.
 */
export async function findWatchableOrder(actor: Actor, orderId: string): Promise<OrderRecord | null> {
    switch (actor.role) {
        case "customer":
            return orderRepository.findForCustomer(actor.id, orderId);
        case "driver": {
            // A driver an administrator switched off reads nothing - as over HTTP.
            const profile = await driverRepository.findByUserId(actor.id);
            return profile && !profile.isActive ? null : orderRepository.findForDriver(actor.id, orderId);
        }
        case "vendor":
        case "admin":
            return orderRepository.findForOperators(orderId, await branchScope(actor, "operate"));
        default:
            return null;
    }
}

/* ------------------------------------------------------------- the move */

/**
 * The one function that changes an order's status. Validates the move against
 * the table and the caller's role, applies its side effects, and on
 * cancellation gives back what the order took: stock, the coupon use, and -
 * for a paid card order - the money.
 */
async function move(actor: Actor, order: OrderRecord, to: OrderStatus, reason?: string): Promise<OrderRecord> {
    const from = order.orderStatus;
    if (!isTransition(from, to)) {
        throw AppError.conflict(
            isFinished(from) ? `This order is already ${from}` : `An order cannot go from ${from.replace(/_/g, " ")} to ${to.replace(/_/g, " ")}`,
            "INVALID_TRANSITION"
        );
    }
    if (!fitsFulfillment(order.fulfillment, to)) {
        throw AppError.conflict("A pickup order is collected at the branch - it is never sent out for delivery", "INVALID_TRANSITION");
    }
    if (!mayMove(actor.role, from, to)) throw AppError.forbidden("You cannot make this change to the order", "FORBIDDEN");
    if (needsDriver(to) && !isStaffed(order)) {
        const staffing = staffingOf(order);
        throw AppError.conflict(
            staffing.accepted === 0 ? "Assign a driver before sending the order out" : `This delivery needs ${staffing.required} drivers and only ${staffing.accepted} accepted`,
            "DRIVER_NOT_ASSIGNED"
        );
    }

    const now = new Date();
    const set: Record<string, unknown> = {};
    const unset: string[] = [];
    let driverNotNeeded: string | null = null;
    if (to === "out_for_delivery" && order.delivery) set.delivery = { ...order.delivery, pickedUpAt: now };
    if (to === "delivered") {
        if (order.delivery && from === "out_for_delivery") {
            set.delivery = { ...order.delivery, ...(order.delivery.pickedUpAt ? {} : { pickedUpAt: now }), deliveredAt: now };
        } else if (order.delivery) {
            // Handed over by the restaurant before a driver took it: the driver
            // carried nothing - they come off the order, and the cash (if any)
            // is the restaurant's to account for, not theirs.
            unset.push("delivery");
            driverNotNeeded = String(order.delivery.driverId);
        }
        if (order.paymentMethod === "cash") set.paymentStatus = "paid";
    }
    if (to === "cancelled") set.cancellation = { byRole: actor.role, ...(reason ? { reason } : {}), at: now };

    const updated = await orderRepository.transition(order, to, { status: to, at: now, byRole: actor.role, ...(reason ? { note: reason } : {}) }, set, unset);
    if (!updated) throw CHANGED();
    if (driverNotNeeded) await tellRemovedDriver(updated, driverNotNeeded, orderMessages.handedOverWithoutDriver(orderNumberOf(updated._id)));

    let result = updated;
    if (to === "cancelled") {
        await releaseStock(aggregate(order.items));
        if (order.coupon?.code) await giveCouponBack(order.coupon.couponId, order.userId, `order ${order._id} cancelled`);
        if (order.paymentMethod === "card" && order.paymentStatus === "paid" && amountDueOf(order) > 0) {
            result = (await refundOrder(updated, reason ?? `Cancelled by ${actor.role}`)) ?? updated;
        }
        await refundToWallet(order);
    }

    // The restaurant's earning, the cash taken at the door and the tip, into the ledger;
    // the customer's loyalty points and any invitation reward.
    if (to === "delivered") {
        await recordDelivery(result);
        await rewardDelivered(result);
    }

    if (actor.role !== "customer") {
        await recordAudit(actor, `order.${to}`, "order", String(order._id), ["orderStatus", ...(reason ? ["reason"] : [])]);
    }
    await notifyOrderEvent(result, to);
    // Accepted, or ready, and still without a driver: the nearest free one goes on it (when automatic dispatch is on).
    if (to === "processing" || to === "ready") await dispatchIfAutomatic(result, SYSTEM_ACTOR);
    logger.info(`Order ${order._id}: ${from} -> ${to} by ${actor.role} ${actor.id}`);
    return result;
}
