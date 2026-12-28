import { cartViewExample } from "./cart.docs";
import { failure, op, pagingQuery, paginationExample, PUBLIC } from "./builder";

/**
 * Orders: checkout, the customer's history, the restaurant's queue, the
 * driver's runs, and the Stripe webhook that settles card payments.
 */

const STATUSES = ["pending", "processing", "ready", "out_for_delivery", "delivered", "cancelled"];

export const orderExample = {
    _id: "665f4a119a3e4d0012ab4a1b",
    orderNumber: "AB4A1B",
    restaurant: { _id: "665f1a119a3e4d0012ab3601", name: "Nile Burger House", nameAr: "بيت برجر النيل" },
    branch: {
        _id: "665f1a119a3e4d0012ab3701",
        name: "Zamalek",
        nameAr: "الزمالك",
        address: { line1: "26 July Street", area: "Zamalek", city: "Cairo", location: { lat: 30.0609, lng: 31.2194 } },
        phone: "+20 2 2735 0000",
    },
    fulfillment: "delivery",
    items: [
        {
            productId: "665f1b2c9a3e4d0012ab34cd",
            name: "Classic Smash Burger",
            nameAr: "برجر سماش كلاسيك",
            image: "https://res.cloudinary.com/demo/image/upload/v1/burger.png",
            basePrice: 185,
            selections: [{ groupId: "665f1b2c9a3e4d0012ab3500", groupName: "Size", groupNameAr: "الحجم", options: [{ optionId: "665f1b2c9a3e4d0012ab3502", name: "Double", nameAr: "دبل", priceDelta: 60 }] }],
            unitPrice: 245,
            quantity: 2,
            lineTotal: 490,
            note: "No pickles",
        },
    ],
    coupon: { code: "SAVE10", discountType: "percentage", discountValue: 10, discount: 49 },
    totalBefore: 490,
    discount: 49,
    deliveryFee: 25,
    tip: 10,
    totalPrice: 476,
    walletApplied: 0,
    amountDue: 476,
    currency: "EGP",
    deliveryAddress: {
        label: "home",
        line1: "12 Brazil Street",
        floor: "4",
        apartment: "8",
        area: "Zamalek",
        city: "Cairo",
        zoneId: "665f1a119a3e4d0012ab3501",
        zoneName: "Zamalek",
        phone: "+20 100 000 0000",
    },
    contactPhone: "+20 100 000 0000",
    notes: "Ring twice",
    etaMinutes: 45,
    estimatedDeliveryAt: "2026-03-01T12:45:00.000Z",
    paymentMethod: "cash",
    paymentStatus: "unpaid",
    orderStatus: "processing",
    cashToCollect: 476,
    payment: { wallet: 0, card: 0, cash: 476 },
    timeline: [
        { status: "pending", at: "2026-03-01T12:00:00.000Z", byRole: "customer" },
        { status: "processing", at: "2026-03-01T12:02:00.000Z", byRole: "vendor" },
    ],
    delivery: { driverId: "665f1a119a3e4d0012ab3401", driverName: "rider1", assignedAt: "2026-03-01T12:05:00.000Z" },
    afterTip: null,
    partialRefunds: [],
    editedAt: null,
    group: null,
    rating: null,
    placedAt: "2026-03-01T12:00:00.000Z",
    createdAt: "2026-03-01T12:00:00.000Z",
    updatedAt: "2026-03-01T12:05:00.000Z",
};

const customerOrder = { ...orderExample, canCancel: false, canRate: false, canReport: false };
const managedOrder = {
    ...orderExample,
    customer: { _id: "665f1a119a3e4d0012ab3402", userName: "amina", phone: "+20 100 000 0000" },
    nextStatuses: ["out_for_delivery", "delivered", "cancelled"],
    earnings: { commissionRate: 0.15, commission: 73.5, vendorEarnings: 416.5, restaurantFundedDiscount: 0 },
    driverPay: { amount: 26.2, base: 20, perKm: 2, distanceKm: 3.1 },
    acceptBy: null,
};
/** Drivers see the same order without the money split; vendors without the driver's pay. */
const { earnings: _earnings, acceptBy: _acceptBy, ...driverOrder } = managedOrder;

const notFound = failure("ORDER_NOT_FOUND - no such order within your reach", "ORDER_NOT_FOUND", "Order not found");

const trackingExample = {
    orderId: "665f4a119a3e4d0012ab4a1b",
    orderNumber: "AB4A1B",
    orderStatus: "out_for_delivery",
    fulfillment: "delivery",
    estimatedDeliveryAt: "2026-03-01T12:45:00.000Z",
    pickup: {
        name: "Nile Burger House - Zamalek",
        address: { line1: "26 July Street", area: "Zamalek", city: "Cairo", location: { lat: 30.0609, lng: 31.2194 } },
        phone: "+20 2 2735 0000",
    },
    dropoff: { line1: "12 Brazil Street", area: "Zamalek", city: "Cairo", location: { lat: 30.0652, lng: 31.2211 } },
    driver: { _id: "665f1a119a3e4d0012ab3401", name: "rider1", phone: "+20 100 000 0001", vehicle: "motorcycle", rating: { average: 4.8, count: 214 } },
    driverLocation: { lat: 30.0631, lng: 31.2201, heading: 45, speed: 7.9, at: "2026-03-01T12:31:10.000Z", stale: false },
};
const trackingNote =
    "Pins for the branch (`pickup`) and the customer's address (`dropoff`, null for a pickup) when they have a `location`, the " +
    "driver while one is on an active order, and `driverLocation` - `stale` when older than two minutes. Follow it live with " +
    "the realtime `driver.location` event.";

const lifecycle =
    "Moves: pending -> processing | cancelled; processing -> ready | out_for_delivery | delivered | cancelled; " +
    "ready -> out_for_delivery | delivered | cancelled; out_for_delivery -> delivered | cancelled. Leaving for delivery needs a " +
    "driver (DRIVER_NOT_ASSIGNED); a pickup order is never sent out (ready -> delivered means collected). A delivery the " +
    "restaurant marks delivered before it went out was handed over by the restaurant: an assigned driver comes off it (and is " +
    "told), and any cash is booked to the restaurant. " +
    "Cancelling hands back the stock and the coupon use and refunds a paid card order. Delivering a cash order marks it paid. " +
    "`nextStatuses` on every managed order lists exactly the moves the caller may make now. Administrators and vendors " +
    "also see `earnings` - the commission split frozen at checkout (null on imported legacy orders); drivers and administrators " +
    "see `driverPay` - what the platform pays the driver who carries it (null when it does not pay per delivery). Restaurants and " +
    "administrators see `acceptBy` on a pending order - when the platform cancels it if nobody accepts (null otherwise). Delivering an order " +
    "books it into the finance ledger (see Finance).";

const scopeQuery = [...pagingQuery(), { name: "scope", schema: { type: "string", enum: ["active", "past"] }, description: "active: pending/processing/ready/out for delivery; past: delivered/cancelled" }];

export const orderDocs = {
    "/order/checkout": {
        post: op({
            tag: "Orders",
            summary: "Place my basket as an order",
            description:
                "`fulfillment` is `delivery` (default) or `pickup`. A delivery takes exactly one of `addressId` (from the address book) or " +
                "`address` (typed, with a `zoneId` or just a `location` pin inside a zone drawn on the map), and may carry a `tip` for the driver. A pickup takes neither: no address, no delivery fee, " +
                "no zone minimum, no tip; the contact phone comes from `phone` or the account. `scheduledFor` orders ahead (at least the " +
                "preparation-plus-travel time from now, at most 7 days): the branch must be open at that time, not now.\n\nEverything is checked before " +
                "anything is taken: ordering is open, the branch can take orders now, it delivers to the zone, every line can still be " +
                "ordered at today's price, the coupon still applies, and the items reach the zone's minimum.\n\n" +
                "**cash**: stock is reserved, the coupon redeemed, the order written (201) and the basket emptied.\n\n" +
                "**card**: the order's terms are saved and a Stripe Checkout session is created for exactly that total (200). Send the " +
                "customer to `url`; the order appears in their history once Stripe confirms the payment (webhook). The basket is kept until then.\n\n" +
                "Send an `Idempotency-Key` header (or `idempotencyKey`) to make a cash order safe to retry: the same key answers the order already placed.\n\n" +
                "**Wallet**: `useWallet: true` pays as much of the total as the wallet balance covers (`walletApplied`); the rest " +
                "(`amountDue`) is charged to the card or collected in cash. A wallet that covers the whole order needs `cash` - nothing " +
                "is collected at the door. Cash takes the wallet part at once; card takes it when Stripe confirms the payment. A " +
                "cancelled order gives the wallet part back to the wallet.\n\n" +
                "**Split card + cash**: with `paymentMethod: card`, `cashAmount` pays that much in cash at the hand-over and the rest " +
                "by card (it must leave something for the card - CASH_AMOUNT_TOO_HIGH otherwise; the cash part needs a verified phone like any " +
                "cash when the platform asks for one). The order's `payment` shows `{ wallet, card, cash }`; `cashToCollect` is the cash part " +
                "once the card part is paid.\n\n" +
                "**A basket from several restaurants** (up to 3 - see POST /cart/items `addToGroup`): ONE ORDER PER BRANCH, each with its own " +
                "delivery fee and zone minimum, sharing a `group` (`{ id, size, index }`). The coupon applies to its restaurant's order (a " +
                "platform-wide one to the first); the `tip` is shared out evenly; the wallet pays the orders in basket order. Cash: all the " +
                "orders are placed or none is (201 with `orders` and `groupId`; `order` is the first). Card: ONE Stripe session for their sum " +
                "(200 with `orderIds` and `groupId`); when it is paid each order is settled on its own - one that can no longer be honoured " +
                "(stock gone) is cancelled and only its part refunded. `cashAmount` is for single orders.",
            roles: ["customer"],
            body: { example: { fulfillment: "delivery", addressId: "665f1a119a3e4d0012ab3801", paymentMethod: "cash", tip: 10, notes: "Ring twice", useWallet: false, idempotencyKey: "c1b7e0d2-6a1f-4c55" } },
            ok: { status: 201, description: "Cash: the order. Card: `{ message, paymentMethod: 'card', url, sessionId, orderId, totalPrice, walletApplied, amountDue (charged to the card), cashAmount (paid in cash at the hand-over, 0 unless split), currency }` with 200.", example: { message: "Order placed", paymentMethod: "cash", order: { ...customerOrder, orderStatus: "pending", canCancel: true }, duplicate: false } },
            errors: {
                400: failure("CART_EMPTY; COUPON_EXPIRED / COUPON_MIN_AMOUNT / COUPON_NOT_APPLICABLE", "CART_EMPTY", "Cart is empty"),
                404: failure("ADDRESS_NOT_FOUND; BRANCH_NOT_FOUND (restaurant unlisted); COUPON_NOT_FOUND", "ADDRESS_NOT_FOUND", "Address not found"),
                409: failure(
                    "ORDERING_PAUSED; BRANCH_CLOSED; ZONE_NOT_AVAILABLE (a saved address's zone was deactivated); OUTSIDE_ZONE (the zone was redrawn and the saved pin is now outside); ZONE_NOT_SERVED; " +
                        "CART_NEEDS_ATTENTION (details name each line); BELOW_MINIMUM_ORDER; INSUFFICIENT_STOCK; COUPON_EXHAUSTED / COUPON_ALREADY_USED; " +
                        "CHECKOUT_IN_PROGRESS; NOTHING_TO_CHARGE (card chosen for a zero total, or a total the wallet covers - use cash); PICKUP_NOT_AVAILABLE; " +
                        "WALLET_INSUFFICIENT (the balance was spent elsewhere meanwhile - try again); PHONE_NOT_VERIFIED (cash needs a verified phone " +
                        "when the platform's `requireVerifiedPhoneForCash` is on - POST /auth/phone/send-code)",
                    "BRANCH_CLOSED",
                    "Nile Burger House - Zamalek is not taking orders right now"
                ),
                422: failure(
                    "VALIDATION_ERROR; ZONE_NOT_AVAILABLE (typed address, or no drawn zone covers its pin); OUTSIDE_ZONE (typed address pin outside the zone named); PHONE_REQUIRED - no phone on the address, the request or the account; " +
                        "SCHEDULE_TOO_SOON / SCHEDULE_TOO_FAR; CASH_AMOUNT_TOO_HIGH - the cash part of a split payment leaves nothing for the card",
                    "PHONE_REQUIRED",
                    "A phone number is needed for the driver"
                ),
                502: failure("PAYMENT_PROVIDER_UNAVAILABLE - Stripe could not be reached; nothing was saved", "PAYMENT_PROVIDER_UNAVAILABLE", "Card payments are unavailable right now. Try again, or pay cash on delivery."),
            },
        }),
    },

    "/order": {
        get: op({
            tag: "Orders",
            summary: "My orders",
            description: "Newest first. A card checkout that was never paid is not an order and is not listed. Orders from one multi-restaurant checkout share `group.id`.",
            roles: ["customer"],
            query: scopeQuery,
            ok: { description: "One page of orders", example: { orders: [customerOrder], pagination: paginationExample } },
        }),
    },

    "/order/{id}": {
        get: op({
            tag: "Orders",
            summary: "One of my orders",
            description: "`canCancel` is true while the restaurant has not accepted it yet - and so is changing it (PATCH).",
            roles: ["customer"],
            params: [{ name: "id" }],
            ok: { description: "The order", example: { order: customerOrder } },
            errors: { 404: notFound },
        }),
        patch: op({
            tag: "Orders",
            summary: "Change my order before it is accepted",
            description:
                "While the order is `pending` (at most 5 times): `items` - the whole new list of lines `{ productId, quantity, selections, note }` " +
                "(priced again at today's terms; the stock the order holds counts as its own), `notes` (\"\" clears), `phone`, and for a delivery " +
                "`addressId` or `address` (must be in a zone the branch serves; the delivery fee follows the new zone). Send only what changes. " +
                "The coupon keeps the terms it had at checkout but its minimum must still be met, and so must the zone's.\n\n" +
                "**Money**: a CASH order collects the new total at the door (a wallet part beyond the new total comes back to the wallet). A " +
                "CARD order that costs less gets the difference back - first off a split order's cash part, then refunded to the card for that " +
                "exact amount, then to the wallet (`returned`); one that costs more is paid from the wallet or in cash at the door: send " +
                "`payDifferenceWith: wallet | cash` (PAYMENT_CHOICE_REQUIRED otherwise). `difference` is new total less old.\n\n" +
                "Saved only if the restaurant has not accepted it meanwhile and nothing else changed it; otherwise nothing is taken. " +
                "The restaurant's team is told, and open screens get `order.updated` with event `changed`.",
            roles: ["customer"],
            params: [{ name: "id" }],
            body: {
                example: {
                    items: [{ productId: "665f1b2c9a3e4d0012ab34cd", quantity: 1, selections: [{ groupId: "665f1b2c9a3e4d0012ab3500", optionIds: ["665f1b2c9a3e4d0012ab3502"] }], note: "No pickles" }],
                    notes: "Ring once",
                    payDifferenceWith: "wallet",
                },
            },
            ok: {
                description: "The changed order",
                example: { message: "Order updated", order: { ...customerOrder, orderStatus: "pending", canCancel: true, editedAt: "2026-03-01T12:03:00.000Z" }, difference: -245, returned: { cash: 245, card: 0, wallet: 0 } },
            },
            errors: {
                404: failure("ORDER_NOT_FOUND; ADDRESS_NOT_FOUND", "ORDER_NOT_FOUND", "Order not found"),
                409: failure(
                    "ORDER_NOT_EDITABLE - the restaurant accepted it; EDIT_LIMIT; CONCURRENT_MODIFICATION; CART_NEEDS_ATTENTION (details name each line by index); " +
                        "INSUFFICIENT_STOCK; COUPON_MIN_AMOUNT; BELOW_MINIMUM_ORDER; ZONE_NOT_SERVED; ZONE_NOT_AVAILABLE / OUTSIDE_ZONE; " +
                        "PAYMENT_CHOICE_REQUIRED; WALLET_INSUFFICIENT; PHONE_NOT_VERIFIED",
                    "ORDER_NOT_EDITABLE",
                    "The restaurant has accepted your order - it can no longer be changed"
                ),
            },
        }),
    },

    "/order/{id}/tip": {
        post: op({
            tag: "Orders",
            summary: "Tip after delivery",
            description:
                "Once per order, within 7 days of delivery, on top of any tip given at checkout - for the driver who brought it (or the " +
                "restaurant, when it handed the order over itself), who is told and credited on their balance (see Finance). " +
                "`paymentMethod: wallet` takes it from the wallet at once (201, the order with `afterTip`). `card` opens a Stripe " +
                "Checkout session of its own (200, `{ url, sessionId, amount, currency, expiresAt }`); the tip shows `pending` until Stripe " +
                "confirms it, and is dropped when the session expires unpaid (Stripe stops taking it after about 30 minutes) - then it can be given again. " +
                "A tip paid on a session that no longer belongs to the order is refunded in full.",
            roles: ["customer"],
            params: [{ name: "id" }],
            body: { example: { amount: 20, paymentMethod: "wallet" } },
            ok: {
                status: 201,
                description: "Wallet: the order. Card: the payment session, with 200.",
                example: {
                    message: "Thank you - your tip is on its way",
                    paymentMethod: "wallet",
                    order: { ...customerOrder, orderStatus: "delivered", paymentStatus: "paid", cashToCollect: 0, afterTip: { amount: 20, method: "wallet", status: "paid", at: "2026-03-01T13:10:00.000Z" } },
                },
            },
            errors: {
                404: notFound,
                409: failure(
                    "TIP_NOT_POSSIBLE - not delivered; TIP_WINDOW_CLOSED - more than 7 days ago; ALREADY_TIPPED; TIP_PENDING - a card payment for a tip is still open; WALLET_INSUFFICIENT",
                    "ALREADY_TIPPED",
                    "You already tipped for this order - thank you!"
                ),
                502: failure("PAYMENT_PROVIDER_UNAVAILABLE - Stripe could not be reached; nothing was saved", "PAYMENT_PROVIDER_UNAVAILABLE", "Card payments are unavailable right now - try again, or tip from your wallet"),
            },
        }),
    },

    "/order/{id}/rating": {
        post: op({
            tag: "Orders",
            summary: "Rate my order",
            description:
                "Once per delivered order, within 14 days of delivery (`canRate` on the order says whether it still can be): " +
                "`restaurant` 1-5, `driver` 1-5 (only when a driver delivered it), and an optional `comment` (500 characters) " +
                "that the restaurant and administrators read. Folded into the restaurant's `serviceRating` and the driver's " +
                "`rating`; the restaurant is notified.",
            roles: ["customer"],
            params: [{ name: "id" }],
            body: { example: { restaurant: 5, driver: 4, comment: "Hot and on time" } },
            ok: {
                description: "The rated order",
                example: { message: "Thanks for your rating", order: { ...customerOrder, orderStatus: "delivered", rating: { restaurant: 5, driver: 4, comment: "Hot and on time", at: "2026-03-01T13:10:00.000Z" } } },
            },
            errors: {
                404: notFound,
                409: failure("ALREADY_RATED; ORDER_NOT_RATEABLE - not delivered, or more than 14 days ago", "ALREADY_RATED", "You have already rated this order"),
                422: failure("VALIDATION_ERROR - scores 1-5; `driver` for an order no driver delivered", "VALIDATION_ERROR", "Validation failed"),
            },
        }),
    },

    "/order/{id}/reorder": {
        post: op({
            tag: "Orders",
            summary: "Order it again",
            description:
                "Puts a past order's lines back in the basket as they can be ordered now: today's prices, the same option picks " +
                "where they still exist, and no more than is in stock. Lines that cannot come back are listed in `skipped` " +
                "(PRODUCT_REMOVED, UNAVAILABLE, OUT_OF_STOCK, OPTIONS_CHANGED) and a line cut down to the stock left is added and " +
                "listed as QUANTITY_REDUCED. A basket that already holds items is replaced only with `replaceCart: true`; a replaced " +
                "basket starts without a coupon. The answer is the basket view (as GET /cart) plus `added` and `skipped`.",
            roles: ["customer"],
            params: [{ name: "id" }],
            body: { required: false, example: { replaceCart: true } },
            ok: {
                description: "The refilled basket",
                example: {
                    message: "Added 2 items - some could not be added",
                    ...cartViewExample,
                    added: 2,
                    skipped: [{ productId: "665f1b2c9a3e4d0012ab34ce", name: "Truffle Fries", reason: "OUT_OF_STOCK", message: "Truffle Fries is sold out" }],
                },
            },
            errors: {
                404: notFound,
                409: failure(
                    "CART_NOT_EMPTY - the basket has items (send replaceCart: true); RESTAURANT_UNAVAILABLE - the restaurant is no longer " +
                        "listed; NOTHING_TO_REORDER - no line can be ordered now; CHECKOUT_IN_PROGRESS",
                    "CART_NOT_EMPTY",
                    "Your basket already has items. Replace them with this order?"
                ),
            },
        }),
    },

    "/order/{id}/tracking": {
        get: op({
            tag: "Orders",
            summary: "Track my order on a map",
            description: `${trackingNote} The customer sees the driver's position only once the order is out for delivery.`,
            roles: ["customer"],
            params: [{ name: "id" }],
            ok: { description: "The map", example: { tracking: trackingExample } },
            errors: { 404: notFound },
        }),
    },

    "/order/{id}/cancel": {
        post: op({
            tag: "Orders",
            summary: "Cancel my order",
            description: "Only while it is pending. A paid card order is refunded in full; the coupon use and stock are given back.",
            roles: ["customer"],
            params: [{ name: "id" }],
            body: { required: false, example: { reason: "Ordered by mistake" } },
            ok: { description: "The cancelled order", example: { message: "Order cancelled", order: { ...customerOrder, orderStatus: "cancelled" } } },
            errors: {
                404: notFound,
                409: failure("ORDER_NOT_CANCELLABLE - the restaurant has already accepted it, or it is already cancelled; CONCURRENT_MODIFICATION", "ORDER_NOT_CANCELLABLE", "The restaurant has already started on this order - contact support to cancel it"),
            },
        }),
    },

    "/order/manage": {
        get: op({
            tag: "Order management",
            summary: "The order queue",
            description: "Administrators see every branch; a vendor sees the branches they own (a `branchId` outside them matches nothing).",
            roles: ["admin", "vendor"],
            query: [
                ...pagingQuery(),
                { name: "status", schema: { type: "string", enum: STATUSES } },
                { name: "branchId", schema: { type: "string" } },
                { name: "paymentMethod", schema: { type: "string", enum: ["card", "cash"] } },
                { name: "fulfillment", schema: { type: "string", enum: ["delivery", "pickup"] } },
                { name: "scheduled", schema: { type: "boolean" }, description: "true: only orders placed ahead; false: only orders for now" },
                { name: "rated", schema: { type: "boolean" }, description: "true: only orders the customer rated (read their `rating`); false: not rated" },
                { name: "from", schema: { type: "string", format: "date-time" } },
                { name: "to", schema: { type: "string", format: "date-time" } },
                { name: "number", schema: { type: "string" }, description: "The order number shown on screen (the id's tail)" },
                { name: "restaurantId", schema: { type: "string" } },
                { name: "customerId", schema: { type: "string" }, description: "Administrators only: one customer's orders (ignored for vendors)" },
                { name: "refundStatus", schema: { type: "string", enum: ["pending", "succeeded", "failed"] }, description: "Orders whose refund is in this state" },
                { name: "scheduledFrom", schema: { type: "string", format: "date-time" }, description: "Orders placed ahead for this window (with scheduledTo)" },
                { name: "scheduledTo", schema: { type: "string", format: "date-time" } },
            ],
            ok: { description: "One page of orders", example: { orders: [managedOrder], pagination: paginationExample } },
        }),
    },

    "/order/manage/{id}": {
        get: op({
            tag: "Order management",
            summary: "One order",
            roles: ["admin", "vendor"],
            params: [{ name: "id" }],
            ok: { description: "The order", example: { order: managedOrder } },
            errors: { 404: notFound },
        }),
    },

    "/order/manage/{id}/tracking": {
        get: op({
            tag: "Orders",
            summary: "Track an order on a map",
            description: `${trackingNote} Operators see the driver's position whenever a driver is on an active order.`,
            roles: ["admin", "vendor"],
            params: [{ name: "id" }],
            ok: { description: "The map", example: { tracking: { ...trackingExample, orderStatus: "ready" } } },
            errors: { 404: notFound },
        }),
    },

    "/order/manage/{id}/status": {
        patch: op({
            tag: "Order management",
            summary: "Move an order",
            description: `${lifecycle} A vendor may not cancel an order that is already out for delivery. \`reason\` is required when cancelling. Recorded in the audit log.`,
            roles: ["admin", "vendor"],
            params: [{ name: "id" }],
            body: { example: { status: "processing" } },
            ok: { description: "The order after the move", example: { message: "Order moved to processing", order: managedOrder } },
            errors: {
                403: failure("FORBIDDEN - your role may not make this move", "FORBIDDEN", "You cannot make this change to the order"),
                404: notFound,
                409: failure("INVALID_TRANSITION; DRIVER_NOT_ASSIGNED; CONCURRENT_MODIFICATION", "DRIVER_NOT_ASSIGNED", "Assign a driver before sending the order out"),
            },
        }),
    },

    "/order/manage/{id}/driver": {
        put: op({
            tag: "Order management",
            summary: "Assign a driver",
            description:
                "While the order is pending, processing or ready. The driver must be active and on shift (pick from GET /driver). " +
                "Replaces any earlier driver. A pickup order has no driver (409 NOT_A_DELIVERY).",
            roles: ["admin", "vendor"],
            params: [{ name: "id" }],
            body: { example: { driverId: "665f1a119a3e4d0012ab3401" } },
            ok: { description: "The order with its driver", example: { message: "rider1 is delivering this order", order: managedOrder } },
            errors: {
                404: failure("ORDER_NOT_FOUND / DRIVER_NOT_FOUND", "DRIVER_NOT_FOUND", "Driver not found"),
                409: failure(
                    "DRIVER_INACTIVE / DRIVER_OFF_SHIFT / DRIVER_LOCKED (order already out or finished) / NOT_A_DELIVERY / CONCURRENT_MODIFICATION",
                    "DRIVER_OFF_SHIFT",
                    "This driver is not on shift"
                ),
            },
        }),
        delete: op({
            tag: "Order management",
            summary: "Remove the driver",
            roles: ["admin", "vendor"],
            params: [{ name: "id" }],
            ok: { description: "The order without a driver", example: { message: "Driver removed from this order", order: { ...managedOrder, delivery: null } } },
            errors: { 404: notFound, 409: failure("DRIVER_NOT_ASSIGNED / DRIVER_LOCKED / CONCURRENT_MODIFICATION", "DRIVER_LOCKED", "A driver cannot be changed on an order that is out for delivery") },
        }),
    },

    "/order/manage/{id}/drivers": {
        put: op({
            tag: "Order management",
            summary: "Offer the delivery to several drivers, and set how many it needs",
            description:
                "A delivery can need more than one driver (two bikes for a big order). `required` is how many places the delivery has " +
                "(default 1, or unchanged when left out). Every driver named gets an offer of their own; each accepts or rejects it, " +
                "and the order closes to everybody else the moment enough of them accept. An accepted place is never taken away here - " +
                "remove that driver on their own with DELETE /order/manage/{id}/drivers/{driverId}.",
            roles: ["admin", "vendor"],
            params: [{ name: "id" }],
            body: { example: { driverIds: ["665f1a119a3e4d0012ab3401", "665f1a119a3e4d0012ab3402"], required: 2 } },
            ok: {
                description: "The order with its drivers and how many accepted",
                example: { message: "rider1, rider2 have the offer - 0/2 accepted", order: { ...managedOrder, driversRequired: 2, driversAccepted: 0 } },
            },
            errors: {
                404: failure("ORDER_NOT_FOUND / DRIVER_NOT_FOUND", "DRIVER_NOT_FOUND", "Driver not found"),
                409: failure(
                    "DRIVER_INACTIVE / DRIVER_OFF_SHIFT / DRIVER_LOCKED / NOT_A_DELIVERY / DRIVERS_ALREADY_ACCEPTED (fewer places than accepted drivers) / CONCURRENT_MODIFICATION",
                    "DRIVERS_ALREADY_ACCEPTED",
                    "2 drivers have already accepted - the delivery cannot need fewer"
                ),
            },
        }),
    },

    "/order/manage/{id}/drivers/required": {
        patch: op({
            tag: "Order management",
            summary: "How many drivers the delivery needs",
            description: "Between 1 and 10. Cannot go below the number of drivers who already accepted. Raising it reopens the delivery for dispatch.",
            roles: ["admin", "vendor"],
            params: [{ name: "id" }],
            body: { example: { required: 2 } },
            ok: { description: "The order with its new requirement", example: { message: "This delivery needs 2 drivers", order: { ...managedOrder, driversRequired: 2 } } },
            errors: {
                404: notFound,
                409: failure("DRIVER_LOCKED / NOT_A_DELIVERY / DRIVERS_ALREADY_ACCEPTED / CONCURRENT_MODIFICATION", "DRIVERS_ALREADY_ACCEPTED", "2 drivers have already accepted this delivery"),
            },
        }),
    },

    "/order/manage/{id}/drivers/{driverId}": {
        delete: op({
            tag: "Order management",
            summary: "Take one driver off the delivery",
            description: "The other drivers stay. The lead driver leaving hands the lead to the next driver who accepted, and a freed place goes back to dispatch.",
            roles: ["admin", "vendor"],
            params: [{ name: "id" }, { name: "driverId" }],
            ok: { description: "The order without that driver", example: { message: "rider1 is off this delivery", order: managedOrder } },
            errors: { 404: notFound, 409: failure("DRIVER_NOT_ASSIGNED / DRIVER_LOCKED / CONCURRENT_MODIFICATION", "DRIVER_NOT_ASSIGNED", "This driver is not on the order") },
        }),
    },

    "/order/manage/{id}/dispatch": {
        post: op({
            tag: "Orders",
            summary: "Find a driver now",
            description:
                "Puts the best free driver on an accepted delivery, whether or not automatic dispatch is on. The rule: drivers " +
                "switched on, on shift and on the map within the last 5 minutes, with fewer than `maxDeliveriesPerDriver` " +
                "deliveries in hand and who have not declined this order; with the branch pinned on the map, only those within " +
                "`dispatchRadiusKm`, nearest first; without a pin, the lightest load first. With `autoDispatch` on this happens " +
                "by itself when the restaurant accepts (or marks ready), and a job retries every minute.",
            roles: ["admin", "vendor"],
            params: [{ name: "id" }],
            ok: { description: "The order with its driver", example: { message: "rider1 is delivering this order", order: managedOrder, distanceKm: 1.8 } },
            errors: {
                404: notFound,
                409: failure(
                    "NO_DRIVER_AVAILABLE - nobody free nearby (the reason says why); DRIVER_ALREADY_ASSIGNED; NOT_A_DELIVERY - a pickup order",
                    "NO_DRIVER_AVAILABLE",
                    "No driver could be assigned: no free driver nearby"
                ),
            },
        }),
    },

    "/order/manage/{id}/refund": {
        post: op({
            tag: "Order management",
            summary: "Retry a failed refund",
            description: "For a cancelled, paid card order whose automatic refund failed. Refunds an explicit amount - what the card still holds after any partial refund - and records a refund an earlier attempt made while its reply was lost instead of making it again.",
            roles: ["admin"],
            params: [{ name: "id" }],
            ok: { description: "The order with its refund", example: { message: "Refund succeeded", order: { ...managedOrder, orderStatus: "cancelled", paymentMethod: "card", paymentStatus: "refunded" } } },
            errors: { 404: notFound, 409: failure("REFUND_NOT_APPLICABLE", "REFUND_NOT_APPLICABLE", "Only a paid card order that was cancelled can be refunded") },
        }),
    },

    "/order/manage/{id}/refunds": {
        post: op({
            tag: "Order management",
            summary: "Refund part of a card payment",
            description:
                "Gives `amount` back to the customer's card - any time after payment, delivered or not - never more than the card still holds " +
                "after every earlier refund (the order's own, earlier partial refunds, a complaint's). `chargeTo: restaurant` books it " +
                "against the restaurant's balance as an ADJUSTMENT (delivered orders only; the owner is told), `platform` (default) absorbs it. " +
                "The customer is told. Each refund is numbered on the order (`partialRefunds`), made once (two administrators at the same " +
                "moment: one gets CONCURRENT_MODIFICATION), and its later state arrives by webhook; one that fails at the bank reverses the " +
                "restaurant's charge. When everything charged has gone back the order is `refunded`. Audited as field names.",
            roles: ["admin"],
            params: [{ name: "id" }],
            body: { example: { amount: 45, reason: "Fries missing from the bag", chargeTo: "restaurant" } },
            ok: {
                description: "The order with its partial refunds",
                example: {
                    message: "Refund succeeded",
                    order: { ...managedOrder, orderStatus: "delivered", paymentMethod: "card", paymentStatus: "paid", partialRefunds: [{ amount: 45, reason: "Fries missing from the bag", status: "succeeded", at: "2026-03-01T14:00:00.000Z" }] },
                },
            },
            errors: {
                404: notFound,
                409: failure(
                    "REFUND_NOT_POSSIBLE - not a paid card order; AMOUNT_TOO_HIGH - more than the card still holds; CHARGE_NOT_POSSIBLE - a restaurant is charged only for a delivered order; CONCURRENT_MODIFICATION",
                    "AMOUNT_TOO_HIGH",
                    "At most 431 can go back to the card"
                ),
                502: failure("REFUND_FAILED - Stripe could not refund; recorded as failed, try again", "REFUND_FAILED", "The card refund could not be made right now - try again"),
            },
        }),
    },

    "/order/driver": {
        get: op({
            tag: "Driver orders",
            summary: "My deliveries",
            description:
                "Orders assigned to me - active by default, `scope=past` for delivered and cancelled. `cashToCollect` is what to collect at the door. " +
                "A driver an administrator has deactivated gets 403 DRIVER_INACTIVE on every driver order route.",
            roles: ["driver"],
            query: scopeQuery,
            ok: { description: "One page of deliveries", example: { orders: [{ ...driverOrder, nextStatuses: ["out_for_delivery"] }], pagination: paginationExample } },
        }),
    },

    "/order/driver/{id}": {
        get: op({
            tag: "Driver orders",
            summary: "One of my deliveries",
            roles: ["driver"],
            params: [{ name: "id" }],
            ok: { description: "The delivery", example: { order: { ...driverOrder, nextStatuses: ["out_for_delivery"] } } },
            errors: { 404: notFound },
        }),
    },

    "/order/driver/{id}/accept": {
        post: op({
            tag: "Orders",
            summary: "Accept a delivery you were offered",
            description:
                "Takes your place on a delivery the restaurant (or automatic dispatch) put in front of you. The order closes to everybody " +
                "else the moment the last place is filled: of two drivers accepting at the same moment exactly one lands, and the other is " +
                "told DELIVERY_TAKEN.",
            roles: ["driver"],
            params: [{ name: "id" }],
            ok: { description: "The delivery, now yours", example: { message: "You have this delivery", order: { ...driverOrder, driversRequired: 1, driversAccepted: 1 } } },
            errors: {
                404: notFound,
                409: failure("DRIVER_LOCKED - already on its way; DELIVERY_TAKEN - somebody filled the last place; NOT_OFFERED - no open offer; CONCURRENT_MODIFICATION", "DELIVERY_TAKEN", "Another driver took the last place on this delivery"),
            },
        }),
    },

    "/order/driver/{id}/decline": {
        post: op({
            tag: "Orders",
            summary: "Decline a delivery",
            description:
                "A driver turns down a delivery they have not picked up. They come off it, the restaurant is told, and with " +
                "automatic dispatch on the next driver is found - never offering it to them again. An optional `reason` is kept " +
                "in the audit log as a field name only.",
            roles: ["driver"],
            params: [{ name: "id" }],
            body: { required: false, example: { reason: "Motorbike broke down" } },
            ok: { description: "Off the delivery", example: { message: "You are off this delivery" } },
            errors: {
                404: notFound,
                409: failure("DRIVER_LOCKED - already out for delivery; CONCURRENT_MODIFICATION", "DRIVER_LOCKED", "A delivery already on its way cannot be declined"),
            },
        }),
    },

    "/order/driver/{id}/status": {
        patch: op({
            tag: "Driver orders",
            summary: "Picked up / delivered",
            description: "`out_for_delivery` when you collect the order from the restaurant (it must be processing or ready), `delivered` at the door.",
            roles: ["driver"],
            params: [{ name: "id" }],
            body: { example: { status: "out_for_delivery" } },
            ok: { description: "The delivery after the move", example: { message: "On the way", order: { ...driverOrder, orderStatus: "out_for_delivery", nextStatuses: ["delivered"] } } },
            errors: {
                404: notFound,
                409: failure(
                    "INVALID_TRANSITION - the order is not ready for this step; CONCURRENT_MODIFICATION - it changed meanwhile",
                    "INVALID_TRANSITION",
                    "An order cannot go from pending to out for delivery"
                ),
            },
        }),
    },

    "/order/webhook": {
        post: {
            ...op({
                tag: "Payments",
                summary: "Stripe webhook",
                description:
                    "Called by Stripe, authenticated by the `stripe-signature` header over the raw body. `checkout.session.completed` / " +
                    "`async_payment_succeeded` settle the order: the amount and currency must match the order exactly (PAYMENT_INTEGRITY_FAILED " +
                    "otherwise), the claim is atomic so a redelivery settles once, and an order that cannot be fulfilled after payment " +
                    "(stock gone, coupon exhausted) is cancelled and refunded. The order only becomes visible once fully settled. " +
                    "`checkout.session.expired` / `async_payment_failed` cancel the unpaid checkout. A session opened for a tip after delivery " +
                    "(`metadata.kind: tip`) settles that tip instead - amount checked, booked once - and its expiry drops the unpaid tip. " +
                    "`refund.updated` / `refund.failed` / `charge.refund.updated` keep an order's refund, an administrator's partial refunds and " +
                    "a complaint's refund true to Stripe.",
                body: { example: { id: "evt_123", type: "checkout.session.completed", data: { object: { id: "cs_test_123" } } } },
                ok: { description: "Acknowledged", example: { received: true, handled: true, duplicate: false, orderId: orderExample._id, orderStatus: "pending", paymentStatus: "paid" } },
                errors: {
                    400: failure("MISSING_SIGNATURE / INVALID_SIGNATURE / PAYMENT_INTEGRITY_FAILED", "INVALID_SIGNATURE", "Webhook signature verification failed"),
                    409: failure("SETTLEMENT_IN_PROGRESS - another delivery of this event is settling it; Stripe retries", "SETTLEMENT_IN_PROGRESS", "This payment is being settled by another delivery"),
                    500: failure("RAW_BODY_UNAVAILABLE / WEBHOOK_NOT_CONFIGURED - a deployment fault; a transient failure is also 500 so Stripe retries", "WEBHOOK_NOT_CONFIGURED", "STRIPE_WEBHOOK_SECRET is not configured"),
                },
            }),
            ...PUBLIC,
        },
    },
};

export default orderDocs;
