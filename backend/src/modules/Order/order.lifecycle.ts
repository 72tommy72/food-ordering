import type { ActorRole, Fulfillment, OrderStatus } from "./order.model";

/**
 * The order lifecycle as data: which moves exist, and who may make each.
 *
 *     pending ──> processing ──> ready ──> out_for_delivery ──> delivered
 *        │            │  │         └──────────────────────────> delivered   (collected / handed over)
 *        │            │  └──> out_for_delivery                            (sent without a "ready" step)
 *        │            └─────> delivered
 *        └──────┬─────┴──────────┴──────────────┘
 *               v
 *           cancelled
 *
 * A PICKUP order never goes out for delivery: it is collected at the counter,
 * so its path is pending -> processing -> ready -> delivered.
 *
 * Pure, so the rules are testable on their own and the mapper can tell each
 * audience which buttons to show from the same table the API enforces.
 */

export const TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
    pending: ["processing", "cancelled"],
    processing: ["ready", "out_for_delivery", "delivered", "cancelled"],
    ready: ["out_for_delivery", "delivered", "cancelled"],
    out_for_delivery: ["delivered", "cancelled"],
    delivered: [],
    cancelled: [],
};

type Move = `${OrderStatus}>${OrderStatus}`;

const ALL: Move[] = (Object.entries(TRANSITIONS) as Array<[OrderStatus, readonly OrderStatus[]]>).flatMap(([from, tos]) =>
    tos.map((to) => `${from}>${to}` as Move)
);

/**
 * Who may make which move.
 *  - a customer may only withdraw an order the restaurant has not accepted;
 *  - a restaurant accepts, rejects, prepares, marks ready and hands over, but a
 *    run already on the road is cancelled only by an administrator;
 *  - a driver picks up and delivers the orders assigned to them;
 *  - administrators and the platform itself may make any move.
 */
const ROLE_MOVES: Readonly<Record<ActorRole, ReadonlySet<Move>>> = {
    customer: new Set<Move>(["pending>cancelled"]),
    vendor: new Set<Move>([
        "pending>processing",
        "pending>cancelled",
        "processing>ready",
        "processing>out_for_delivery",
        "processing>delivered",
        "processing>cancelled",
        "ready>out_for_delivery",
        "ready>delivered",
        "ready>cancelled",
        "out_for_delivery>delivered",
    ]),
    driver: new Set<Move>(["processing>out_for_delivery", "ready>out_for_delivery", "out_for_delivery>delivered"]),
    admin: new Set<Move>(ALL),
    system: new Set<Move>(ALL),
};

export const isTransition = (from: OrderStatus, to: OrderStatus): boolean => TRANSITIONS[from].includes(to);

export const mayMove = (role: ActorRole, from: OrderStatus, to: OrderStatus): boolean =>
    isTransition(from, to) && ROLE_MOVES[role].has(`${from}>${to}`);

/** Leaving for delivery needs a driver on the order. */
export const needsDriver = (to: OrderStatus): boolean => to === "out_for_delivery";

/** A move that makes sense for how the order is fulfilled: pickup orders are never sent out. */
export const fitsFulfillment = (fulfillment: Fulfillment | undefined, to: OrderStatus): boolean =>
    !(fulfillment === "pickup" && to === "out_for_delivery");

/** The statuses `role` may move this order to right now - the buttons to show. */
export function nextStatusesFor(
    role: ActorRole,
    order: { orderStatus: OrderStatus; delivery?: unknown; fulfillment?: Fulfillment }
): OrderStatus[] {
    return TRANSITIONS[order.orderStatus].filter(
        (to) =>
            mayMove(role, order.orderStatus, to) &&
            fitsFulfillment(order.fulfillment, to) &&
            (!needsDriver(to) || Boolean(order.delivery))
    );
}

export const isFinished = (status: OrderStatus): boolean => status === "delivered" || status === "cancelled";

/** Statuses at which the kitchen has the order but it has not left: a driver may still be (re)assigned. */
export const DRIVER_ASSIGNABLE: readonly OrderStatus[] = ["pending", "processing", "ready"];

/**
 * When a pending order is cancelled for not being accepted: the acceptance
 * timeout after it was placed - or, for an order placed ahead, once it should
 * already be in preparation (never sooner than the timeout). Null when the
 * timeout is switched off or the order is no longer pending.
 */
export function acceptDeadline(
    order: { orderStatus: OrderStatus; placedAt?: Date; createdAt?: Date; scheduledFor?: Date; etaMinutes: number },
    timeoutMinutes: number
): Date | null {
    if (order.orderStatus !== "pending" || !timeoutMinutes) return null;
    const placedAt = order.placedAt ?? order.createdAt;
    if (!placedAt) return null;
    const placed = new Date(placedAt).getTime();
    const byTimeout = placed + timeoutMinutes * 60_000;
    return new Date(order.scheduledFor ? Math.max(byTimeout, new Date(order.scheduledFor).getTime() - order.etaMinutes * 60_000) : byTimeout);
}
