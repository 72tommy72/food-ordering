import { rankDrivers, Candidate } from "./dispatch.rank";
import { orderRepository, OrderRecord } from "../Order/order.repository";
import { DRIVER_ASSIGNABLE } from "../Order/order.lifecycle";
import { isStaffed, liveDrivers, planAssignments, refusedDrivers } from "../Order/order.staffing";
import { driverRepository } from "../Driver/driver.repository";
import { authRepository } from "../Auth/auth.repository";
import { getPlatformSettings } from "../Settings/settings.service";
import { notifyOrderEvent } from "../Notification/notification.service";
import { recordAudit } from "../Audit/audit.service";
import { Actor } from "../../common/types/actor";
import logger from "../../utils/logger";

/**
 * Automatic dispatch: the nearest free driver is offered a delivery the moment
 * its restaurant accepts it (when `autoDispatch` is on), a job keeps trying for
 * deliveries still short of drivers, and an operator can ask for it on any
 * accepted delivery. Who is chosen is decided in dispatch.rank.ts.
 *
 * Automatic dispatch offers one driver at a time and waits for their answer: a
 * delivery that needs two drivers gets a second offer only after the first is
 * answered, so a restaurant's own multi-assign (see order.service) stays the
 * way to put several drivers forward at once.
 *
 * A driver is a candidate while switched on, on shift, still holding the
 * driver role, and on the map within the last few minutes - a phone that
 * stopped reporting is not sent anywhere.
 */

const MINUTE = 60_000;
/** A position older than this does not count: the driver may be anywhere. */
export const FRESH_POSITION_MS = 5 * MINUTE;
/** An order placed ahead is dispatched this long before it must start. */
const SCHEDULED_LEAD_MS = 10 * MINUTE;

export type DispatchOutcome = { assigned: true; driverId: string; driverName: string; distanceKm: number | null } | { assigned: false; reason: string };

/** Why this order cannot take another driver right now, or null when it can. */
function dispatchable(order: OrderRecord, now: Date): string | null {
    if (order.fulfillment === "pickup") return "a pickup order has no driver";
    if (isStaffed(order)) return "enough drivers already accepted";
    if ((order.driverAssignments ?? []).some((a) => a.status === "offered")) return "a driver already has it and has not answered";
    if (!DRIVER_ASSIGNABLE.includes(order.orderStatus) || order.orderStatus === "pending") return "the restaurant has not accepted it";
    if (order.scheduledFor) {
        const startBy = new Date(order.scheduledFor).getTime() - order.etaMinutes * MINUTE;
        if (startBy - SCHEDULED_LEAD_MS > now.getTime()) return "it is placed ahead and not due yet";
    }
    return null;
}

async function candidates(now: Date): Promise<Candidate[]> {
    const fixes = await driverRepository.findDispatchable(new Date(now.getTime() - FRESH_POSITION_MS));
    if (fixes.length === 0) return [];
    const [users, loads] = await Promise.all([authRepository.findManyByIds(fixes.map((f) => f.userId)), orderRepository.countActiveByDriver(fixes.map((f) => f.userId))]);
    const drivers = new Map(users.filter((u) => u.role === "driver" && !u.deletedAt).map((u) => [String(u._id), u.userName]));
    return fixes
        .filter((f) => drivers.has(f.userId))
        .map((f) => ({ driverId: f.userId, name: drivers.get(f.userId)!, location: { lat: f.location.lat, lng: f.location.lng, at: f.location.at }, load: loads.get(f.userId) ?? 0 }));
}

/**
 * Puts the best driver on the order, if there is one. Never throws: a
 * delivery that finds nobody now is tried again by the dispatch job.
 * `actor` is who asked - the platform itself, or an operator.
 */
export async function dispatchOrder(order: OrderRecord, actor: Actor, now = new Date()): Promise<DispatchOutcome> {
    try {
        const blocked = dispatchable(order, now);
        if (blocked) return { assigned: false, reason: blocked };

        const settings = await getPlatformSettings();
        const branch = order.branchAddress?.location ?? null;
        const ranked = rankDrivers(await candidates(now), branch, {
            maxLoad: settings.maxDeliveriesPerDriver,
            radiusKm: settings.dispatchRadiusKm,
            // Never the drivers who turned it down, and never one who already
            // holds a place on it.
            exclude: [...new Set([...(order.declinedBy ?? []).map(String), ...refusedDrivers(order), ...liveDrivers(order)])],
        });
        const best = ranked[0];
        if (!best) return { assigned: false, reason: "no free driver nearby" };

        const assignments = planAssignments(order.driverAssignments ?? [], [{ driverId: best.driverId, driverName: best.name }], now, actor.role);
        const updated = await orderRepository.setAssignments(order, assignments);
        if (!updated) return { assigned: false, reason: "the order changed meanwhile" };

        await recordAudit(actor, "order.driver.dispatch", "order", String(order._id), ["driverAssignments"]);
        await notifyOrderEvent(updated, "driver_offered");
        logger.info(`Order ${order._id} offered to driver ${best.driverId}${best.distanceKm !== null ? ` (${best.distanceKm} km)` : ""}`);
        return { assigned: true, driverId: best.driverId, driverName: best.name, distanceKm: best.distanceKm };
    } catch (error) {
        logger.warn(`Dispatch of order ${order._id} failed: ${(error as Error).message}`);
        return { assigned: false, reason: "dispatch failed - it will be retried" };
    }
}

/** After a restaurant accepts a delivery (or marks it ready), when automatic dispatch is on. */
export async function dispatchIfAutomatic(order: OrderRecord, actor: Actor): Promise<void> {
    if (order.fulfillment === "pickup" || isStaffed(order)) return;
    const { autoDispatch } = await getPlatformSettings();
    if (autoDispatch) await dispatchOrder(order, actor);
}

/** The dispatch job: every accepted delivery still without a driver gets another try. */
export async function dispatchWaiting(actor: Actor, now = new Date()): Promise<{ tried: number; assigned: number }> {
    const { autoDispatch } = await getPlatformSettings();
    if (!autoDispatch) return { tried: 0, assigned: 0 };
    const waiting = await orderRepository.findAwaitingDriver(new Date(now.getTime() + 6 * 60 * MINUTE));
    let tried = 0;
    let assigned = 0;
    for (const order of waiting) {
        if (dispatchable(order, now)) continue;
        tried += 1;
        if ((await dispatchOrder(order, actor, now)).assigned) assigned += 1;
    }
    return { tried, assigned };
}
