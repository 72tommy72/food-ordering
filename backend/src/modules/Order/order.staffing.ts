import type { Types } from "mongoose";
import type { ActorRole, DriverAssignmentStatus, IDriverAssignment } from "./order.model";

/**
 * Who is on a delivery, as arithmetic - pure, so the rule that closes an order
 * to further drivers is pinned by unit tests and read the same way by the
 * service, the repository and the mapper.
 *
 * A delivery needs `driversRequired` drivers (default 1). It is STAFFED once
 * that many have accepted; until then it is still open, and a place is free
 * again the moment a driver rejects theirs.
 */

export interface Staffing {
    /** How many drivers the delivery needs. */
    required: number;
    accepted: number;
    offered: number;
    rejected: number;
    cancelled: number;
    /** Places still to fill: required - accepted. */
    placesLeft: number;
    /** Enough drivers accepted: nobody else is taken on. */
    staffed: boolean;
    /** Still short of drivers and somebody is already offered a place. */
    awaitingAnswer: boolean;
}

type WithAssignments = {
    driversRequired?: number;
    driverAssignments?: Array<Pick<IDriverAssignment, "status" | "driverId">>;
    /** The lead driver. Counted as an accepted place on orders that predate per-driver records. */
    delivery?: { driverId?: unknown };
};

const countOf = (list: Array<Pick<IDriverAssignment, "status">>, status: DriverAssignmentStatus) =>
    list.filter((a) => a.status === status).length;

export function staffingOf(order: WithAssignments): Staffing {
    const list = order.driverAssignments ?? [];
    const required = Math.max(1, Math.min(10, Math.round(order.driversRequired ?? 1)));
    // The lead driver counts as a place: an order written before a delivery
    // could need more than one driver carries only that record.
    const acceptedIds = new Set(list.filter((a) => a.status === "accepted").map((a) => String(a.driverId)));
    const lead = order.delivery?.driverId ? String(order.delivery.driverId) : null;
    const accepted = acceptedIds.size + (lead && !acceptedIds.has(lead) ? 1 : 0);
    const offered = countOf(list, "offered");
    const placesLeft = Math.max(0, required - accepted);
    return {
        required,
        accepted,
        offered,
        rejected: countOf(list, "rejected"),
        cancelled: countOf(list, "cancelled"),
        placesLeft,
        staffed: accepted >= required,
        awaitingAnswer: placesLeft > 0 && offered > 0,
    };
}

/** Enough drivers accepted - the order closes for anyone else. */
export const isStaffed = (order: WithAssignments): boolean => staffingOf(order).staffed;

/** The caller's own place on the order, if they have one. */
export function assignmentOf(order: { driverAssignments?: IDriverAssignment[] }, driverId: string): IDriverAssignment | null {
    return (order.driverAssignments ?? []).find((a) => String(a.driverId) === String(driverId)) ?? null;
}

/** Drivers whose place is live (offered or accepted) - who the order belongs to right now. */
export const liveDrivers = (order: { driverAssignments?: IDriverAssignment[] }): string[] =>
    (order.driverAssignments ?? []).filter((a) => a.status === "offered" || a.status === "accepted").map((a) => String(a.driverId));

/** Drivers who already turned this order down - never offered it again by dispatch. */
export const refusedDrivers = (order: { driverAssignments?: IDriverAssignment[] }): string[] =>
    (order.driverAssignments ?? []).filter((a) => a.status === "rejected").map((a) => String(a.driverId));

/**
 * The next assignment list after putting `wanted` drivers forward.
 *
 * An accepted place is never taken away here (removing an accepted driver is
 * its own deliberate action); drivers who already have a live place keep it, a
 * driver who rejected or lost theirs is offered it again, and an offer that is
 * no longer wanted is cancelled.
 */
export function planAssignments(
    existing: IDriverAssignment[],
    wanted: Array<{ driverId: Types.ObjectId | string; driverName: string }>,
    at: Date,
    assignedBy: ActorRole
): IDriverAssignment[] {
    const byId = new Map(existing.map((a) => [String(a.driverId), a]));
    const keep = new Set(wanted.map((w) => String(w.driverId)));
    const next: IDriverAssignment[] = existing.map((a) => {
        if (a.status === "accepted") return a;
        if (keep.has(String(a.driverId))) return a.status === "offered" ? a : { ...a, status: "offered" as const, at, assignedBy, respondedAt: undefined, reason: undefined };
        return a.status === "offered" ? { ...a, status: "cancelled" as const } : a;
    });
    for (const driver of wanted) {
        const current = byId.get(String(driver.driverId));
        if (current) {
            if (current.status !== "offered" && current.status !== "accepted") {
                const index = next.findIndex((a) => String(a.driverId) === String(driver.driverId));
                next[index] = { ...current, status: "offered", at, assignedBy, respondedAt: undefined, reason: undefined };
            }
            continue;
        }
        next.push({ driverId: driver.driverId as Types.ObjectId, driverName: driver.driverName, status: "offered", at, assignedBy });
    }
    return next;
}

/** One driver's answer, applied to the list - `accepted`, `rejected`. */
export function answerAssignment(
    existing: IDriverAssignment[],
    driverId: string,
    status: Extract<DriverAssignmentStatus, "accepted" | "rejected">,
    at: Date,
    reason?: string
): IDriverAssignment[] {
    return existing.map((a) =>
        String(a.driverId) === String(driverId) && a.status === "offered"
            ? { ...a, status, respondedAt: at, ...(status === "rejected" && reason ? { reason } : {}) }
            : a
    );
}

/** Closes every place still open - what happens when the last place is filled or the restaurant withdraws. */
export const closeOpenPlaces = (existing: IDriverAssignment[], exceptDriverId?: string): IDriverAssignment[] =>
    existing.map((a) =>
        a.status === "offered" && String(a.driverId) !== String(exceptDriverId ?? "") ? { ...a, status: "cancelled" as const } : a
    );

/** The list after the restaurant takes one driver off the order. */
export const dropAssignment = (existing: IDriverAssignment[], driverId: string): IDriverAssignment[] =>
    existing.map((a) =>
        String(a.driverId) === String(driverId) && (a.status === "offered" || a.status === "accepted") ? { ...a, status: "cancelled" as const } : a
    );
