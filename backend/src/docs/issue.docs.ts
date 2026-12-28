import { failure, op, paginationExample, pagingQuery } from "./builder";

/** Order issues: a customer's complaint and how support settles it. */

const issue = {
    _id: "665f5a119a3e4d0012ab6001",
    orderId: "665f4a119a3e4d0012ab4a1b",
    orderNumber: "AB4A1B",
    restaurantId: "665f1a119a3e4d0012ab3601",
    restaurant: { _id: "665f1a119a3e4d0012ab3601", name: "Nile Burger House", nameAr: "بيت برجر النيل" },
    branchId: "665f1a119a3e4d0012ab3701",
    customer: { _id: "665f1a119a3e4d0012ab3402", userName: "amina", phone: "+20 100 000 0000" },
    category: "missing_item",
    description: "The fries were not in the bag",
    items: [{ productId: "665f1a119a3e4d0012ab3901", name: "Fries", quantity: 1 }],
    photos: [{ url: "https://res.cloudinary.com/demo/image/upload/issues/photos/bag.jpg", id: "app/issues/photos/bag" }],
    status: "open",
    resolution: null,
    rejection: null,
    lastMessageAt: "2026-03-01T13:10:00.000Z",
    createdAt: "2026-03-01T13:10:00.000Z",
};
const resolved = {
    ...issue,
    status: "resolved",
    resolution: { type: "wallet_credit", amount: 45, chargedTo: "restaurant", note: "Refunded the fries", at: "2026-03-01T14:00:00.000Z", refundStatus: null },
};
const message = { _id: "665f5a119a3e4d0012ab6101", authorRole: "vendor", mine: false, body: "Sorry - we will send them now", photos: [], at: "2026-03-01T13:20:00.000Z" };
const photoErrors = {
    400: failure("UPLOAD_REJECTED - more than 3 photos, or a file in a field other than `photos`", "UPLOAD_REJECTED", 'Too many files ("photos")'),
    413: failure("FILE_TOO_LARGE - a photo is over 5 MB", "FILE_TOO_LARGE", "File too large"),
    415: failure("UNSUPPORTED_MEDIA_TYPE - photos must be PNG, JPEG or WebP", "UNSUPPORTED_MEDIA_TYPE", "Unsupported file type"),
};
const photosNote =
    "Send JSON, or `multipart/form-data` with up to 3 `photos` (PNG / JPEG / WebP, 5 MB each) alongside the same fields.";
const notFound = failure("ISSUE_NOT_FOUND - no such issue within your reach", "ISSUE_NOT_FOUND", "Issue not found");
const closed = failure("ISSUE_CLOSED - already resolved or rejected", "ISSUE_CLOSED", "This issue is closed");

export const issueDocs = {
    "/issues": {
        post: op({
            tag: "Issues",
            summary: "Report a problem with an order",
            description:
                "For an order that was delivered or cancelled in the last 7 days (`canReport` on the order). One report per order - " +
                "everything after it goes in its conversation. `items` names the lines concerned (at most the quantity ordered). " +
                "Categories: `missing_item`, `wrong_item`, `quality`, `late`, `damaged`, `driver`, `payment`, `other`. The restaurant's owner and staff are notified. " +
                photosNote +
                " In a form `items` is a JSON string: `[{\"productId\":\"...\",\"quantity\":1}]`.",
            roles: ["customer"],
            body: { example: { orderId: issue.orderId, category: "missing_item", description: "The fries were not in the bag", items: [{ productId: "665f1a119a3e4d0012ab3901", quantity: 1 }] } },
            ok: { status: 201, description: "Reported", example: { message: "Thanks - we are looking into it", issue } },
            errors: {
                404: failure("ORDER_NOT_FOUND - not your order", "ORDER_NOT_FOUND", "Order not found"),
                409: failure("ORDER_NOT_REPORTABLE - not delivered or cancelled, or more than 7 days ago; ISSUE_EXISTS - already reported", "ISSUE_EXISTS", "This order already has a report - add to its conversation instead"),
                ...photoErrors,
            },
        }),
        get: op({
            tag: "Issues",
            summary: "Issues",
            description:
                "A customer sees their own, a vendor the restaurants they own or are on the staff of, an administrator all. Each carries `restaurant` (name); " +
                "restaurants and administrators also see `customer` (name, phone).",
            roles: ["customer", "vendor", "admin"],
            query: [
                { name: "status", schema: { type: "string", enum: ["open", "in_review", "resolved", "rejected"] } },
                { name: "category", schema: { type: "string" } },
                { name: "orderId", schema: { type: "string" }, description: "The issue of one order" },
                { name: "customerId", schema: { type: "string" }, description: "Administrators only: one customer's reports" },
                { name: "sort", schema: { type: "string", enum: ["recent", "oldest", "newest"], default: "recent" }, description: "recent = latest activity first; oldest / newest = by when it was reported" },
                { name: "restaurantId", schema: { type: "string" }, description: "Vendors and administrators" },
                ...pagingQuery(),
            ],
            ok: { description: "Issues", example: { issues: [issue], pagination: paginationExample } },
        }),
    },

    "/issues/{id}": {
        get: op({
            tag: "Issues",
            summary: "An issue and its conversation",
            description: "Messages oldest first; `mine` marks the caller's own. A customer sees `chargedTo` as `platform` whoever bore the cost; a restaurant's staff see it as null (who paid is its owner's business).",
            roles: ["customer", "vendor", "admin"],
            params: [{ name: "id" }],
            ok: { description: "The issue", example: { issue, messages: [{ ...message, authorRole: "customer", mine: true, body: "Still hungry!" }, message] } },
            errors: { 404: notFound },
        }),
    },

    "/issues/{id}/messages": {
        post: op({
            tag: "Issues",
            summary: "Reply",
            description: `The first reply from the restaurant or support puts an open issue \`in_review\`. The other side is notified. At most 100 messages. A message is text, photos, or both. ${photosNote}`,
            roles: ["customer", "vendor", "admin"],
            params: [{ name: "id" }],
            body: { example: { body: "Sorry - we will send them now" } },
            ok: { status: 201, description: "Sent", example: { message: "Sent", issue: { ...issue, status: "in_review" }, posted: { ...message, mine: true } } },
            errors: { 404: notFound, 409: failure("ISSUE_CLOSED; THREAD_FULL", "ISSUE_CLOSED", "This issue is closed"), ...photoErrors },
        }),
    },

    "/issues/{id}/resolve": {
        post: op({
            tag: "Issues",
            summary: "Resolve an issue",
            description:
                "`wallet_credit` credits the customer's wallet (at most the order total); `card_refund` refunds part or all of the card " +
                "payment through Stripe (at most what was charged and not yet refunded; the refund's later state arrives by webhook and " +
                "shows as `refundStatus`); `none` closes it without money (send no `amount`). `chargeTo: restaurant` books the amount " +
                "against the restaurant's balance as an ADJUSTMENT (and tells it); `platform` (default) absorbs it. Never more than the " +
                "customer paid for the order and has not had back. Once only; audited. A card refund that later FAILS at the bank reverses " +
                "the restaurant's charge, tells the customer and puts the issue back `in_review`, so it can be settled another way.",
            roles: ["admin"],
            params: [{ name: "id" }],
            body: { example: { type: "wallet_credit", amount: 45, chargeTo: "restaurant", note: "Refunded the fries" } },
            ok: { description: "Resolved", example: { message: "Issue resolved", issue: resolved } },
            errors: {
                404: notFound,
                409: failure(
                    "ISSUE_CLOSED; AMOUNT_TOO_HIGH - more than the customer paid and has not had back (or than the card can still refund); " +
                        "REFUND_NOT_POSSIBLE - not a paid card order; CHARGE_NOT_POSSIBLE - a restaurant is charged only for a delivered order; " +
                        "CUSTOMER_DELETED - no wallet to credit",
                    "AMOUNT_TOO_HIGH",
                    "At most 185 can go back to the card"
                ),
                502: failure("REFUND_FAILED - Stripe could not refund; the issue stays open", "REFUND_FAILED", "The card refund could not be made right now - try again, or credit the wallet"),
            },
        }),
    },

    "/issues/{id}/reject": {
        post: op({
            tag: "Issues",
            summary: "Close an issue without a refund",
            description: "The customer is notified; the note explains why. Audited.",
            roles: ["admin"],
            params: [{ name: "id" }],
            body: { example: { note: "The order was delivered complete - see the driver's photo" } },
            ok: { description: "Closed", example: { message: "Issue closed", issue: { ...issue, status: "rejected", rejection: { note: "The order was delivered complete", at: "2026-03-01T14:00:00.000Z" } } } },
            errors: { 404: notFound, 409: closed },
        }),
    },
};
