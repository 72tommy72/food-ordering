import { failure, op, pagingQuery, paginationExample } from "./builder";

const notification = {
    _id: "665f5a119a3e4d0012ab5a01",
    type: "order.processing",
    title: "Order #AB4A1B accepted",
    body: "Nile Burger House is preparing your order.",
    data: { orderId: "665f4a119a3e4d0012ab4a1b", orderNumber: "AB4A1B", status: "processing" },
    isRead: false,
    createdAt: "2026-03-01T12:02:00.000Z",
};

const who =
    "Written when something happens to an order you are part of: the restaurant's owner and staff hear about new and cancelled orders, " +
    "the customer about every step, and a driver about assignments, ready orders, reassignments and cancellations; restaurants " +
    "and drivers also hear about payouts and cash handed in, and a restaurant's team about people joining or leaving it (`data.restaurantId`). Kept for 90 days. Every notification is also sent live to your open " +
    "sockets as `notification.created` (see Realtime) and pushed to your registered devices when push is configured. " +
    "Titles and bodies are written in your `language` (PATCH /auth/me: `en` or `ar`), using restaurants' Arabic names when they have them.";

export const REALTIME_GUIDE =
    "**Realtime (Socket.IO 4)** - connect to the API host with `path: \"/realtime\"` and `auth: { token: \"<session jwt>\" }` " +
    "(the same token as the Bearer header). A refused handshake reports `err.data.code`: TOKEN_MISSING, TOKEN_INVALID, " +
    "TOKEN_EXPIRED, SESSION_REVOKED, USER_NOT_FOUND or ACCOUNT_NOT_ACTIVATED. Events you receive without asking: " +
    "`notification.created` (a notification, exactly as `GET /notifications` lists it); `order.updated` for any order you are " +
    "part of - `{ orderId, orderNumber, event, orderStatus, paymentStatus, fulfillment, branchId, driverId, estimatedDeliveryAt, at }` " +
    "(`event`: placed, processing, ready, out_for_delivery, delivered, cancelled, driver_assigned, driver_unassigned, changed - the customer changed a pending order; fetch the " +
    "order for the rest); `session.ended` just before the server closes the socket (sign-out, password or role change, token " +
    "expiry). To watch one order (a tracking screen) emit `order:subscribe` with its id; the acknowledgement is " +
    "`{ ok: true, order: <the same shape, event: \"snapshot\"> }` or `{ ok: false, error: { code: \"ORDER_NOT_FOUND\" } }` for an " +
    "order you may not read. `order:unsubscribe` stops. Administrators hear every order. `driver.location` - " +
    "`{ orderId, driverId, lat, lng, heading?, speed?, at }` - comes to a restaurant's owner and staff for every order a driver carries " +
    "for it, to the customer once their order is out for delivery, and to administrators (with `orderId: null` when the " +
    "driver carries none or several). A driver's app may report its position by emitting `driver:location` " +
    "(`{ lat, lng, heading?, speed?, accuracy? }`, at most once a second; ack `{ ok: true, sharedWithOrders }`). `chat.message` - " +
    "`{ orderId, orderNumber, message: { _id, senderRole, senderId, body, at } }` - a customer-driver chat message on an order, to " +
    "both of them and to anyone watching the order (see Chat).";

export const notificationDocs = {
    "/notifications": {
        get: op({
            tag: "Notifications",
            summary: "My notifications",
            description: `${who} Newest first, with the unread count for the badge.`,
            roles: ["customer", "vendor", "driver", "admin"],
            query: [...pagingQuery(), { name: "unreadOnly", schema: { type: "boolean", default: false } }],
            ok: { description: "One page", example: { notifications: [notification], unreadCount: 3, pagination: paginationExample } },
        }),
    },
    "/notifications/unread-count": {
        get: op({
            tag: "Notifications",
            summary: "Unread count",
            roles: ["customer", "vendor", "driver", "admin"],
            ok: { description: "The badge number", example: { unreadCount: 3 } },
        }),
    },
    "/notifications/read-all": {
        post: op({
            tag: "Notifications",
            summary: "Mark all as read",
            roles: ["customer", "vendor", "driver", "admin"],
            ok: { description: "How many changed", example: { message: "All notifications marked as read", updated: 3 } },
        }),
    },
    "/notifications/devices": {
        post: op({
            tag: "Notifications",
            summary: "Register this device for push",
            description:
                "Send the Firebase Cloud Messaging registration token of this phone or browser. The token belongs to whoever " +
                "registered it last (a shared phone follows the account signed in); an account keeps its 10 most recent devices; " +
                "a token FCM reports gone is forgotten. A device is tied to the sign-in that registered it: signing that session " +
                "out removes it, a password change removes every other session's devices, and signing out everywhere or a password " +
                "reset removes them all. `pushEnabled: false` means this server has no FCM credentials yet - the " +
                "in-app feed and the realtime events still work. Push `data` carries `notificationId`, `type`, and `orderId` / " +
                "`orderNumber` / `status` for order notifications.",
            roles: ["customer", "vendor", "driver", "admin"],
            body: { example: { token: "dXk3J9mZQ0e1:APA91bH2x-EXAMPLE-TOKEN_0123456789abcdef", platform: "android" } },
            ok: {
                status: 201,
                description: "Registered",
                example: { message: "This device will receive notifications", device: { platform: "android", registeredAt: "2026-03-01T12:00:00.000Z" }, pushEnabled: true },
            },
        }),
        delete: op({
            tag: "Notifications",
            summary: "Stop pushes to this device",
            description:
                "Send the token in the body (never in the path, so it stays out of access logs). Idempotent: a token that is not " +
                "registered to you answers `removed: false`, not an error. Signing this session out removes the devices registered " +
                "from it anyway.",
            roles: ["customer", "vendor", "driver", "admin"],
            body: { example: { token: "dXk3J9mZQ0e1:APA91bH2x-EXAMPLE-TOKEN_0123456789abcdef" } },
            ok: { description: "Done", example: { message: "This device will no longer receive notifications", removed: true } },
        }),
    },
    "/notifications/{id}/read": {
        patch: op({
            tag: "Notifications",
            summary: "Mark one as read",
            roles: ["customer", "vendor", "driver", "admin"],
            params: [{ name: "id" }],
            ok: { description: "Done", example: { message: "Marked as read" } },
            errors: { 404: failure("NOTIFICATION_NOT_FOUND - not one of yours", "NOTIFICATION_NOT_FOUND", "Notification not found") },
        }),
    },
};
