import { failure, op } from "./builder";

/** The customer-driver conversation on an order. */

const message = { _id: "665fc1119a3e4d0012abc101", senderRole: "driver", mine: false, body: "I'm at the gate - which building?", at: "2026-03-01T13:40:00.000Z", readAt: null };
const chat = {
    orderId: "665f4a119a3e4d0012ab4a1b",
    orderNumber: "AB4A1B",
    open: true,
    driver: { _id: "665f1a119a3e4d0012ab3404", name: "Mostafa" },
    messages: [message, { ...message, _id: "665fc1119a3e4d0012abc102", senderRole: "customer", mine: true, body: "Building 12, the green door", at: "2026-03-01T13:41:00.000Z" }],
    unread: 0,
};
const notFound = failure("ORDER_NOT_FOUND - not an order you can read (a driver reads only the orders assigned to them now)", "ORDER_NOT_FOUND", "Order not found");

export const chatDocs = {
    "/chat/orders/{orderId}": {
        get: op({
            tag: "Chat",
            summary: "An order's customer-driver chat",
            description:
                "Oldest first, at most 200 messages. The customer and the driver assigned now read it, and so do the restaurant's " +
                "owner and staff and administrators (to settle complaints). Opening it as the customer or the driver marks the other " +
                "side's messages seen (`readAt`). `open` - whether the two can still write: a driver is on the order and it is not " +
                "delivered or cancelled yet. New messages also arrive live as `chat.message` (see Realtime).",
            roles: ["customer", "driver", "vendor", "admin"],
            params: [{ name: "orderId" }],
            ok: { description: "The conversation", example: { chat } },
            errors: { 404: notFound },
        }),
    },

    "/chat/orders/{orderId}/unread": {
        get: op({
            tag: "Chat",
            summary: "Unseen chat messages, for a badge",
            description: "How many messages from the other side you have not opened yet, without marking them seen.",
            roles: ["customer", "driver"],
            params: [{ name: "orderId" }],
            ok: { description: "The count", example: { unread: 2, open: true } },
            errors: { 404: notFound },
        }),
    },

    "/chat/orders/{orderId}/messages": {
        post: op({
            tag: "Chat",
            summary: "Send a chat message",
            description:
                "1-500 characters, from the order's customer or its assigned driver. It goes live to both (`chat.message`) and to anyone " +
                "watching the order; the other side also gets a notification - at most one a minute per order, so a quick exchange does " +
                "not flood their feed.",
            roles: ["customer", "driver"],
            params: [{ name: "orderId" }],
            body: { example: { body: "Building 12, the green door" } },
            ok: { status: 201, description: "Sent", example: { message: "Sent", sent: { ...chat.messages[1] } } },
            errors: {
                404: notFound,
                409: failure(
                    "CHAT_UNAVAILABLE - no driver on the order yet (or a pickup order); CHAT_CLOSED - delivered or cancelled; CHAT_FULL - 200 messages",
                    "CHAT_CLOSED",
                    "This order is finished - the chat is closed"
                ),
            },
        }),
    },
};
