import { orderRepository } from "../Order/order.repository";
import { cancelBySystem } from "../Order/order.service";
import { notifyScheduledReminder } from "../Notification/notification.service";
import { SYSTEM_REASONS } from "../Notification/notification.messages";
import { deviceRepository } from "../Notification/device.repository";
import { reconcile } from "../Finance/finance.service";
import { acceptDeadline } from "../Order/order.lifecycle";
import { getPlatformSettings } from "../Settings/settings.service";
import { SYSTEM_ACTOR } from "../../common/types/actor";
import { dispatchWaiting } from "../Dispatch/dispatch.service";

/**
 * The work the platform does on its own, on a clock. Each job answers a short
 * summary of what it did, kept on its state for the administrators' job page.
 */

export interface JobDefinition {
    name: string;
    description: string;
    everyMs: number;
    run: (now: Date) => Promise<string>;
}

const MINUTE = 60_000;
/** How long before a scheduled order must start that its restaurant is reminded. */
export const REMINDER_LEAD_MS = 15 * MINUTE;

/**
 * A restaurant that has not accepted an order within the acceptance timeout
 * loses it: the customer is told, and a paid card order is refunded. An order
 * placed ahead is late once it should already be in preparation (its time
 * minus the quoted preparation-and-travel time), and never sooner than the
 * timeout after it was placed.
 */
async function expireUnaccepted(now: Date): Promise<string> {
    const { acceptanceTimeoutMinutes } = await getPlatformSettings();
    if (!acceptanceTimeoutMinutes) return "Off (acceptance timeout is 0)";
    const timeout = acceptanceTimeoutMinutes * MINUTE;
    const candidates = await orderRepository.findUnacceptedCandidates(new Date(now.getTime() - timeout), new Date(now.getTime() + 24 * 60 * MINUTE));

    let cancelled = 0;
    for (const order of candidates) {
        const deadline = acceptDeadline(order, acceptanceTimeoutMinutes);
        if (!deadline || deadline.getTime() > now.getTime()) continue;
        if (await cancelBySystem(order, SYSTEM_REASONS.notAccepted)) cancelled += 1;
    }
    return `Cancelled ${cancelled} unaccepted order(s)`;
}

/** Reminds a restaurant, once, to start on an order placed ahead - a quarter of an hour before it must. */
async function remindScheduled(now: Date): Promise<string> {
    const { timezone } = await getPlatformSettings();
    const candidates = await orderRepository.findScheduledToRemind(new Date(now.getTime() + 6 * 60 * MINUTE));
    let reminded = 0;
    for (const order of candidates) {
        const startBy = new Date(order.scheduledFor!).getTime() - order.etaMinutes * MINUTE;
        if (startBy - REMINDER_LEAD_MS > now.getTime()) continue;
        if (!(await orderRepository.markReminderSent(order._id))) continue;
        await notifyScheduledReminder(order, new Date(order.scheduledFor!), timezone);
        reminded += 1;
    }
    return `Reminded ${reminded} restaurant(s)`;
}

async function retryDispatch(now: Date): Promise<string> {
    const { tried, assigned } = await dispatchWaiting(SYSTEM_ACTOR, now);
    return tried === 0 ? "Nothing waiting (or automatic dispatch is off)" : `Assigned ${assigned} of ${tried} waiting deliver${tried === 1 ? "y" : "ies"}`;
}

async function reconcileLedger(): Promise<string> {
    const { entriesBooked, ordersChecked } = await reconcile(SYSTEM_ACTOR);
    return `Checked ${ordersChecked} delivered order(s), booked ${entriesBooked} missing entr${entriesBooked === 1 ? "y" : "ies"}`;
}

async function forgetStaleDevices(now: Date): Promise<string> {
    const removed = await deviceRepository.removeNotSeenSince(new Date(now.getTime() - 180 * 24 * 60 * MINUTE));
    return `Forgot ${removed} device(s) not seen for 180 days`;
}

export const JOBS: JobDefinition[] = [
    { name: "orders.expire-unaccepted", description: "Cancel orders a restaurant did not accept in time", everyMs: MINUTE, run: expireUnaccepted },
    { name: "orders.remind-scheduled", description: "Remind restaurants to start on orders placed ahead", everyMs: MINUTE, run: remindScheduled },
    { name: "dispatch.retry", description: "Find drivers for accepted deliveries still without one", everyMs: MINUTE, run: retryDispatch },
    { name: "finance.reconcile", description: "Book any delivered order missing from the ledger", everyMs: 60 * MINUTE, run: reconcileLedger },
    { name: "devices.forget-stale", description: "Forget push devices not seen for 180 days", everyMs: 24 * 60 * MINUTE, run: forgetStaleDevices },
];
