import { chatRepository, ChatMessageRecord } from "./chat.repository";
import { ChatSenderRole, MAX_CHAT_MESSAGES } from "./chat.model";
import { findWatchableOrder } from "../Order/order.service";
import { OrderRecord } from "../Order/order.repository";
import { orderNumberOf } from "../Order/order.mapper";
import { OrderStatus } from "../Order/order.model";
import { notifyUser } from "../Notification/notification.service";
import { chatMessages } from "../Notification/notification.messages";
import { publish, rooms } from "../Realtime/realtime.hub";
import { takeOnce } from "../../common/redis";
import { AppError } from "../../common/errors/app-error";
import { Actor } from "../../common/types/actor";

/**
 * Customer <-> driver chat on one order.
 *
 *  - READ: the customer, the driver assigned now, the restaurant's owner and
 *    staff, administrators - whoever may read the order itself.
 *  - WRITE: the customer and the assigned driver, while a driver is on the
 *    order and it is not yet delivered or cancelled. After that the thread is
 *    read-only (it stays as a record for complaints).
 *  - Every message goes live to both of them (and to anyone watching the
 *    order) as `chat.message`; the other side also gets a notification - at
 *    most one a minute per order, so a quick back-and-forth does not flood
 *    the notification feed.
 */

const OPEN: OrderStatus[] = ["pending", "processing", "ready", "out_for_delivery"];
const NOTIFY_EVERY_MS = 60_000;
const lastNotified = new Map<string, number>();

const ORDER_NOT_FOUND = () => AppError.notFound("Order not found", "ORDER_NOT_FOUND");

export interface ChatMessageResponse {
    _id: string;
    senderRole: ChatSenderRole;
    /** Whether the caller wrote it. */
    mine: boolean;
    body: string;
    at: string;
    /** When the other side saw it; null while unseen. */
    readAt: string | null;
}

export interface ChatResponse {
    orderId: string;
    orderNumber: string;
    /** Whether the customer and driver can still write. */
    open: boolean;
    driver: { _id: string; name: string } | null;
    messages: ChatMessageResponse[];
    /** Messages from the other side the caller has not seen (customer and driver only; 0 for everyone else). */
    unread: number;
}

const toMessage = (m: ChatMessageRecord, actor: Actor): ChatMessageResponse => ({
    _id: String(m._id),
    senderRole: m.senderRole,
    mine: String(m.senderId) === actor.id,
    body: m.body,
    at: m.at.toISOString(),
    readAt: m.readAt ? m.readAt.toISOString() : null,
});

const isOpen = (order: OrderRecord) => Boolean(order.delivery?.driverId) && OPEN.includes(order.orderStatus);

/** The caller's side of the conversation, when they are one of the two people in it. */
function sideOf(actor: Actor, order: OrderRecord): ChatSenderRole | null {
    if (actor.role === "customer" && String(order.userId) === actor.id) return "customer";
    if (actor.role === "driver" && order.delivery && String(order.delivery.driverId) === actor.id) return "driver";
    return null;
}

async function readableOrder(actor: Actor, orderId: string): Promise<OrderRecord> {
    const order = await findWatchableOrder(actor, orderId);
    if (!order) throw ORDER_NOT_FOUND();
    return order;
}

/** The thread, oldest first. Opening it as the customer or the driver marks the other side's messages seen. */
export async function getChat(actor: Actor, orderId: string): Promise<{ chat: ChatResponse }> {
    const order = await readableOrder(actor, orderId);
    const side = sideOf(actor, order);
    if (side) await chatRepository.markRead(order._id, side);
    const messages = await chatRepository.thread(order._id);
    return {
        chat: {
            orderId: String(order._id),
            orderNumber: orderNumberOf(order),
            open: isOpen(order),
            driver: order.delivery ? { _id: String(order.delivery.driverId), name: order.delivery.driverName } : null,
            messages: messages.map((m) => toMessage(m, actor)),
            unread: 0,
        },
    };
}

/** How many unseen messages the customer or driver has on an order - for a badge, without opening the thread. */
export async function unreadCount(actor: Actor, orderId: string): Promise<{ unread: number; open: boolean }> {
    const order = await readableOrder(actor, orderId);
    const side = sideOf(actor, order);
    return { unread: side ? await chatRepository.countUnread(order._id, side) : 0, open: isOpen(order) };
}

export async function sendMessage(actor: Actor, orderId: string, body: string): Promise<{ message: string; sent: ChatMessageResponse }> {
    const order = await readableOrder(actor, orderId);
    const side = sideOf(actor, order);
    if (!side) throw ORDER_NOT_FOUND();
    if (!OPEN.includes(order.orderStatus)) throw AppError.conflict("This order is finished - the chat is closed", "CHAT_CLOSED");
    if (!order.delivery?.driverId) {
        throw AppError.conflict(order.fulfillment === "pickup" ? "A pickup order has no driver to talk to" : "No driver is on this order yet", "CHAT_UNAVAILABLE");
    }
    if ((await chatRepository.count(order._id)) >= MAX_CHAT_MESSAGES) throw AppError.conflict("This conversation is full", "CHAT_FULL");

    const saved = await chatRepository.add(order._id, actor.id, side, body.trim());
    const number = orderNumberOf(order);
    publish(
        [rooms.user(order.userId), rooms.user(order.delivery.driverId), rooms.order(order._id)],
        "chat.message",
        { orderId: String(order._id), orderNumber: number, message: { _id: String(saved._id), senderRole: side, senderId: actor.id, body: saved.body, at: saved.at.toISOString() } }
    );

    const recipient = side === "customer" ? String(order.delivery.driverId) : String(order.userId);
    if (lastNotified.size > 10_000) {
        const cutoff = Date.now() - NOTIFY_EVERY_MS;
        for (const [key, at] of lastNotified) if (at < cutoff) lastNotified.delete(key);
    }
    if (await takeOnce(`chat:${order._id}:${recipient}`, NOTIFY_EVERY_MS, lastNotified)) {
        await notifyUser(recipient, "chat.message", chatMessages.received(number, side, saved.body), { orderId: String(order._id), orderNumber: number });
    }
    return { message: "Sent", sent: toMessage(saved, actor) };
}
