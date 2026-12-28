import { notificationRepository, NotificationRecord } from "./notification.repository";
import { restaurantTeamOfBranch } from "../Restaurant/restaurant.owner";
import { authRepository } from "../Auth/auth.repository";
import { orderNumberOf, amountDueOf } from "../Order/order.mapper";
import { textOrderEvent } from "./order-sms";
import type { OrderRecord } from "../Order/order.repository";
import type { OrderStatus } from "../Order/order.model";
import { PaginationMeta, PaginationParams } from "../../common/http/pagination";
import { AppError } from "../../common/errors/app-error";
import logger from "../../utils/logger";
import { pushEnabled, pushToUsers } from "./push.service";
import { deviceRepository } from "./device.repository";
import type { DevicePlatform } from "./device.model";
import { publish, rooms } from "../Realtime/realtime.hub";
import { announceOrder } from "../Realtime/realtime.events";
import { Localized, orderMessages, OrderContext } from "./notification.messages";

/**
 * Who hears about what happens to an order (the words are in
 * notification.messages.ts, in English and Arabic):
 *
 *  - placed            -> the restaurant owner ("new order"), and the customer;
 *  - processing / out_for_delivery / delivered -> the customer;
 *  - ready             -> the customer of a pickup, or the delivery's driver;
 *  - cancelled         -> the customer (unless they cancelled it), the owner
 *                         (unless they did), and the driver if one was assigned;
 *  - driver_assigned   -> the driver, and the customer.
 *
 * Notifying never fails an order change: a notification that cannot be
 * written is logged and dropped.
 */

export type OrderEvent = "placed" | OrderStatus | "driver_assigned" | "driver_confirmed" | "driver_offered" | "driver_taken";

export interface NotificationResponse {
    _id: string;
    type: string;
    title: string;
    body: string;
    data: { orderId?: string; orderNumber?: string; status?: string; entryId?: string; amount?: number; issueId?: string; restaurantId?: string };
    isRead: boolean;
    readAt?: string;
    createdAt: string;
}

/** The sentence in the reader's language: the stored translations when we have them, else what was written. */
const toResponse = (n: NotificationRecord, lang: "ar" | "en" = "en"): NotificationResponse => {
    const text = n.translations?.[lang] ?? { title: n.title, body: n.body };
    return {
    _id: String(n._id),
    type: n.type,
    title: text.title,
    body: text.body,
    data: n.data ?? {},
    isRead: Boolean(n.readAt),
    ...(n.readAt ? { readAt: n.readAt.toISOString() } : {}),
    createdAt: n.createdAt.toISOString(),
    };
};

type Row = Omit<NotificationRecord, "_id" | "createdAt" | "readAt">;

/** A notification before its recipient's language is known. */
interface Draft {
    userId: unknown;
    type: string;
    text: Localized;
    data: Row["data"];
}

/**
 * Every notification goes out three ways: stored for the in-app feed (written
 * in the recipient's language), sent to the recipient's open sockets as
 * `notification.created`, and pushed to their registered devices (when push is
 * configured).
 */
async function deliver(drafts: Draft[]): Promise<void> {
    if (drafts.length === 0) return;
    const people = await authRepository.findManyByIds([...new Set(drafts.map((d) => String(d.userId)))]);
    const languageOf = new Map(people.map((u) => [String(u._id), u.language ?? "en"]));
    const rows: Row[] = drafts.map((d) => {
        const lang = languageOf.get(String(d.userId)) ?? "en";
        const en = d.text("en");
        const ar = d.text("ar");
        const { title, body } = lang === "ar" ? ar : en;
        return { userId: d.userId, type: d.type, title, body, translations: { en, ar }, data: d.data } as Row;
    });
    const created = await notificationRepository.createMany(rows);
    for (const n of created) publish([rooms.user(n.userId)], "notification.created", toResponse(n));
    pushToUsers(
        created.map((n) => ({ userId: String(n.userId), title: n.title, body: n.body, data: { notificationId: String(n._id), type: n.type, ...n.data } }))
    );
}

const lastBy = (order: OrderRecord) => order.timeline?.[order.timeline.length - 1]?.byRole;

function contextOf(order: OrderRecord): OrderContext {
    return {
        number: orderNumberOf(order),
        restaurant: { en: order.restaurantName, ar: order.restaurantNameAr },
        branch: { en: order.branchName, ar: order.branchNameAr },
        items: order.items.reduce((n, l) => n + l.quantity, 0),
        total: order.totalPrice,
        due: amountDueOf(order),
        ...(order.cashAmount ? { cashPart: order.cashAmount } : {}),
        currency: order.currency,
        paymentMethod: order.paymentMethod,
        fulfillment: order.fulfillment ?? "delivery",
        ...(order.delivery ? { driverName: order.delivery.driverName } : {}),
        ...(order.deliveryAddress ? { zoneName: order.deliveryAddress.zoneName } : {}),
        ...(order.cancellation?.reason ? { reason: order.cancellation.reason } : {}),
        ...(order.refund ? { refund: { amount: order.refund.amount, status: order.refund.status } } : {}),
        cancelledBy: lastBy(order) ?? "platform",
    };
}

export async function notifyOrderEvent(order: OrderRecord, event: OrderEvent): Promise<void> {
    try {
        const o = contextOf(order);
        const data = { orderId: String(order._id), orderNumber: o.number, status: order.orderStatus };
        const drafts: Draft[] = [];
        const to = (userId: unknown, type: string, text: Localized) => drafts.push({ userId, type, text, data });
        const toCustomer = (text: Localized) => to(order.userId, `order.${event}`, text);
        // The restaurant's owner and staff hear about orders only while they still hold the vendor role.
        const team = () => restaurantTeamOfBranch(String(order.branchId));

        switch (event) {
            case "placed": {
                toCustomer(orderMessages.placed(o));
                for (const member of await team()) to(member, "order.new", orderMessages.newForRestaurant(o));
                break;
            }
            case "processing":
                toCustomer(orderMessages.accepted(o));
                break;
            case "ready":
                if (order.fulfillment === "pickup") toCustomer(orderMessages.readyToCollect(o));
                else if (order.delivery) to(order.delivery.driverId, "delivery.ready", orderMessages.readyForDriver(o));
                break;
            case "out_for_delivery":
                toCustomer(orderMessages.onTheWay(o));
                break;
            case "delivered":
                toCustomer(orderMessages.delivered(o, order.fulfillment === "pickup"));
                break;
            case "cancelled": {
                const by = lastBy(order);
                if (by !== "customer") toCustomer(orderMessages.cancelledForCustomer(o));
                if (by !== "vendor") {
                    for (const member of await team()) to(member, "order.cancelled", orderMessages.cancelledForRestaurant(o));
                }
                if (order.delivery) to(order.delivery.driverId, "order.cancelled", orderMessages.cancelledForDriver(o));
                break;
            }
            case "driver_assigned":
                if (order.delivery) {
                    to(order.delivery.driverId, "delivery.assigned", orderMessages.assignedToDriver(o));
                    toCustomer(orderMessages.driverAssigned(o));
                }
                break;
            case "driver_confirmed":
                // A driver took their place: the customer hears, the driver already knows.
                to(order.userId, "order.driver_assigned", orderMessages.driverAssigned(o));
                break;
            case "driver_offered":
                // A delivery put in front of drivers: each of them hears about
                // their own place. The customer hears once somebody accepts.
                for (const a of order.driverAssignments ?? []) {
                    if (a.status === "offered") to(a.driverId, "delivery.assigned", orderMessages.assignedToDriver(o));
                }
                break;
            case "driver_taken":
                // Somebody else took the last place: the drivers still holding an
                // offer hear that it is gone, so their screen never shows a dead offer.
                for (const a of order.driverAssignments ?? []) {
                    if (a.status === "cancelled" && !a.respondedAt) to(a.driverId, "delivery.taken", orderMessages.takenByOthers(o));
                }
                break;
            default:
                break;
        }
        await deliver(drafts);
        // The customer's own message, also by SMS when the platform texts this event.
        const forCustomer = drafts.find((d) => String(d.userId) === String(order.userId) && d.type === `order.${event}`);
        if (forCustomer) textOrderEvent(order.userId, event, forCustomer.text);
    } catch (error) {
        logger.warn(`Notification for order ${order._id} (${event}) was not written: ${(error as Error).message}`);
    }
    await announceOrder(order, event);
}

/** Tells the restaurant's team the customer changed a pending order, and every open screen. Never throws. */
export async function notifyOrderChanged(order: OrderRecord): Promise<void> {
    try {
        const o = contextOf(order);
        const team = await restaurantTeamOfBranch(String(order.branchId));
        await deliver(team.map((member) => ({ userId: member, type: "order.changed", text: orderMessages.changedForRestaurant(o), data: { orderId: String(order._id), orderNumber: o.number, status: order.orderStatus } })));
    } catch (error) {
        logger.warn(`Notification for the change of order ${order._id} was not written: ${(error as Error).message}`);
    }
    await announceOrder(order, "changed");
}

/** Tells a restaurant it is time to start on an order placed ahead. Never throws. */
export async function notifyScheduledReminder(order: OrderRecord, dueAt: Date, timeZone: string): Promise<void> {
    try {
        const team = await restaurantTeamOfBranch(String(order.branchId));
        if (team.length === 0) return;
        const o = contextOf(order);
        await deliver(
            team.map((member) => ({ userId: member, type: "order.scheduled_reminder", text: orderMessages.scheduledReminder(o, dueAt, timeZone), data: { orderId: String(order._id), orderNumber: o.number, status: order.orderStatus } }))
        );
    } catch (error) {
        logger.warn(`Scheduled reminder for order ${order._id} was not written: ${(error as Error).message}`);
    }
}

/**
 * One notification to one person, for events that are not about an order's
 * status (a payout recorded, a delivery reassigned). Written in the person's
 * language. Never throws: a notification that cannot be written is logged and
 * dropped.
 */
export async function notifyUser(userId: string, type: string, text: Localized, data: Row["data"] = {}): Promise<void> {
    try {
        await deliver([{ userId, type, text, data }]);
    } catch (error) {
        logger.warn(`Notification ${type} for user ${userId} was not written: ${(error as Error).message}`);
    }
}

export async function listNotifications(
    userId: string,
    query: PaginationParams & { unreadOnly?: boolean; lang?: "ar" | "en" },
    fallbackLang: "ar" | "en" = "en"
): Promise<{ notifications: NotificationResponse[]; unreadCount: number; pagination: PaginationMeta }> {
    const lang = query.lang ?? fallbackLang;
    const [page, unreadCount] = await Promise.all([
        notificationRepository.pageFor(userId, query.unreadOnly === true, query),
        notificationRepository.countUnread(userId),
    ]);
    return { notifications: page.items.map((n) => toResponse(n, lang)), unreadCount, pagination: page.meta };
}

export async function unreadCount(userId: string): Promise<{ unreadCount: number }> {
    return { unreadCount: await notificationRepository.countUnread(userId) };
}

export async function markRead(userId: string, id: string): Promise<{ message: string }> {
    if (!(await notificationRepository.markRead(userId, id))) throw AppError.notFound("Notification not found", "NOTIFICATION_NOT_FOUND");
    return { message: "Marked as read" };
}

export async function markAllRead(userId: string): Promise<{ message: string; updated: number }> {
    const updated = await notificationRepository.markAllRead(userId);
    return { message: "All notifications marked as read", updated };
}

/* ----------------------------------------------------------------- devices */

/**
 * Registers this phone or browser for push. The token belongs to whoever
 * registered it last, and an account keeps its ten most recent devices. It is
 * tied to the sign-in it came from: signing that session out (or changing the
 * password from another device) stops the pushes.
 * `pushEnabled` says whether the server is configured to send at all.
 */
export async function registerDevice(
    userId: string,
    token: string,
    platform: DevicePlatform,
    sessionDigest?: string
): Promise<{ message: string; device: { platform: DevicePlatform; registeredAt: string }; pushEnabled: boolean }> {
    const device = await deviceRepository.register(userId, token, platform, sessionDigest);
    return {
        message: "This device will receive notifications",
        device: { platform: device.platform, registeredAt: device.lastSeenAt.toISOString() },
        pushEnabled: pushEnabled(),
    };
}

/** Idempotent: removing a device that is not registered (to you) is not an error. */
export async function removeDevice(userId: string, token: string): Promise<{ message: string; removed: boolean }> {
    const removed = await deviceRepository.removeForUser(userId, token);
    return { message: removed ? "This device will no longer receive notifications" : "This device was not registered", removed };
}
