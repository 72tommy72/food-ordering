import { Types } from "mongoose";
import { issueRepository, IssueMessageRecord, IssueRecord, MAX_MESSAGES } from "./issue.repository";
import { CostBearer, IssueAuthorRole, IssueCategory, IssueStatus, ResolutionType } from "./issue.model";
import { orderRepository, OrderRecord } from "../Order/order.repository";
import { orderNumberOf, reportableUntil } from "../Order/order.mapper";
import { cardRefundable, stillHeld } from "../Order/order.refunds";
import { restaurantRepository } from "../Restaurant/restaurant.repository";
import { restaurantTeamOfBranch, vendorOwnerOfBranch } from "../Restaurant/restaurant.owner";
import { restaurantInReach, vendorRestaurantIds } from "../Restaurant/restaurant.service";
import { authRepository } from "../Auth/auth.repository";
import { walletRepository } from "../Wallet/wallet.repository";
import { financeRepository } from "../Finance/finance.repository";
import { getPlatformSettings } from "../Settings/settings.service";
import { notifyUser } from "../Notification/notification.service";
import { issueMessages, walletMessages } from "../Notification/notification.messages";
import { recordAudit } from "../Audit/audit.service";
import { AppError } from "../../common/errors/app-error";
import { Actor } from "../../common/types/actor";
import { money, toMinorUnits } from "../../common/money/totals";
import { PaginationMeta, PaginationParams } from "../../common/http/pagination";
import { stripe } from "../../utils/stripe";
import { destroyImage, uploadImage } from "../../utils/cloud";
import { IssuePhoto, MAX_ISSUE_PHOTOS } from "./issue.model";
import logger from "../../utils/logger";

/**
 * Order issues: a customer reports a problem with an order, the restaurant
 * and support answer in a thread, and an administrator settles it - a wallet
 * credit, a (partial) refund to the card, or nothing - charging the cost to
 * the restaurant (a negative adjustment on its balance) or to the platform.
 *
 * Every money movement has a key tied to the issue, so it can never happen
 * twice; resolving is claimed with one conditional write, so two
 * administrators cannot settle the same issue two different ways.
 */

const NOT_FOUND = () => AppError.notFound("Issue not found", "ISSUE_NOT_FOUND");

/* ---------------------------------------------------------------- views */

export interface IssueResponse {
    _id: string;
    orderId: string;
    orderNumber: string;
    restaurantId: string;
    restaurant: { _id: string; name: string; nameAr: string | null } | null;
    branchId: string;
    /** Restaurants and administrators only: who reported it. */
    customer?: { _id: string; userName: string | null; phone: string | null };
    category: IssueCategory;
    description: string;
    items: Array<{ productId: string; name: string; quantity: number }>;
    /** Up to 3 photos of the problem, sent with the report. */
    photos: IssuePhoto[];
    status: IssueStatus;
    resolution: {
        type: ResolutionType;
        amount: number;
        /** Who bore the cost; null for a restaurant's staff (it is the owner's to know). */
        chargedTo: CostBearer | null;
        note: string | null;
        at: string;
        refundStatus: "pending" | "succeeded" | "failed" | null;
    } | null;
    rejection: { note: string; at: string } | null;
    lastMessageAt: string;
    createdAt: string;
}

export interface IssueMessageResponse {
    _id: string;
    authorRole: IssueAuthorRole;
    /** Whether the caller wrote it. */
    mine: boolean;
    /** "" for a photos-only message. */
    body: string;
    photos: IssuePhoto[];
    at: string;
}

interface IssueNames {
    restaurants: Map<string, { _id: string; name: string; nameAr: string | null }>;
    customers: Map<string, { _id: string; userName: string | null; phone: string | null }>;
}

/** The names an issue list shows, in two reads whatever its length. */
async function namesFor(issues: IssueRecord[], role: Actor["role"]): Promise<IssueNames> {
    const [restaurants, users] = await Promise.all([
        restaurantRepository.findManyByIds([...new Set(issues.map((i) => String(i.restaurantId)))]),
        role === "customer" ? Promise.resolve([]) : authRepository.findManyByIds([...new Set(issues.map((i) => String(i.userId)))]),
    ]);
    return {
        restaurants: new Map(restaurants.map((r) => [String(r._id), { _id: String(r._id), name: r.name, nameAr: r.nameAr ?? null }])),
        customers: new Map(users.map((u) => [String(u._id), { _id: String(u._id), userName: u.deletedAt ? null : u.userName, phone: u.deletedAt ? null : u.phone ?? null }])),
    };
}

const toIssue = (i: IssueRecord, role: Actor["role"], names: IssueNames): IssueResponse => ({
    _id: String(i._id),
    orderId: String(i.orderId),
    orderNumber: orderNumberOf(i.orderId),
    restaurantId: String(i.restaurantId),
    restaurant: names.restaurants.get(String(i.restaurantId)) ?? null,
    branchId: String(i.branchId),
    ...(role !== "customer"
        ? { customer: names.customers.get(String(i.userId)) ?? { _id: String(i.userId), userName: null, phone: null } }
        : {}),
    category: i.category,
    description: i.description,
    items: (i.items ?? []).map((it) => ({ productId: String(it.productId), name: it.name, quantity: it.quantity })),
    photos: (i.photos ?? []).map((p) => ({ url: p.url, id: p.id })),
    status: i.status,
    resolution: i.resolution
        ? {
              type: i.resolution.type,
              amount: i.resolution.amount,
              // Who bore the cost is between the platform and the restaurant.
              chargedTo: role === "customer" ? "platform" : i.resolution.chargedTo,
              note: i.resolution.note ?? null,
              at: i.resolution.at.toISOString(),
              refundStatus: i.resolution.refundStatus ?? null,
          }
        : null,
    rejection: i.rejection ? { note: i.rejection.note, at: i.rejection.at.toISOString() } : null,
    lastMessageAt: i.lastMessageAt.toISOString(),
    createdAt: i.createdAt.toISOString(),
});

async function presentIssues(issues: IssueRecord[], viewer: Actor | "customer"): Promise<IssueResponse[]> {
    const role = viewer === "customer" ? "customer" : viewer.role;
    const names = await namesFor(issues, role);
    // Who bore a complaint's cost is the owner's news: a restaurant's staff do not see it.
    const owned = viewer !== "customer" && viewer.role === "vendor" ? new Set(await vendorRestaurantIds(viewer.id, "own")) : null;
    return issues.map((i) => {
        const view = toIssue(i, role, names);
        return owned && !owned.has(String(i.restaurantId)) && view.resolution ? { ...view, resolution: { ...view.resolution, chargedTo: null } } : view;
    });
}

const presentIssue = async (issue: IssueRecord, viewer: Actor | "customer"): Promise<IssueResponse> => (await presentIssues([issue], viewer))[0];


const toMessage = (m: IssueMessageRecord, actor: Actor): IssueMessageResponse => ({
    _id: String(m._id),
    authorRole: m.authorRole,
    mine: String(m.authorId) === actor.id,
    body: m.body ?? "",
    photos: (m.photos ?? []).map((p) => ({ url: p.url, id: p.id })),
    at: m.at.toISOString(),
});

/** An uploaded photo, as multer hands it over. */
export interface PhotoUpload {
    buffer: Buffer;
}

const ISSUE_PHOTOS = "issues/photos";

/** Stores up to 3 photos; if one fails, the ones already stored are removed and the error stands. */
async function storePhotos(files: PhotoUpload[]): Promise<IssuePhoto[]> {
    if (files.length > MAX_ISSUE_PHOTOS) {
        throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [{ field: "photos", message: `At most ${MAX_ISSUE_PHOTOS} photos` }]);
    }
    const stored: IssuePhoto[] = [];
    try {
        for (const file of files) stored.push(await uploadImage(file.buffer, ISSUE_PHOTOS));
        return stored;
    } catch (error) {
        await discardPhotos(stored);
        throw error;
    }
}

const discardPhotos = async (photos: IssuePhoto[]) => {
    for (const photo of photos) await destroyImage(photo.id);
};

/** Customers see only their own; vendors only their restaurants'; administrators all. Anything else is 404. */
async function reachable(actor: Actor, id: string): Promise<IssueRecord> {
    const issue = await issueRepository.findById(id);
    if (!issue) throw NOT_FOUND();
    if (actor.role === "admin") return issue;
    if (actor.role === "customer" && String(issue.userId) === actor.id) return issue;
    // The restaurant's owner and staff.
    if (actor.role === "vendor" && (await restaurantInReach(actor, String(issue.restaurantId), "operate"))) return issue;
    throw NOT_FOUND();
}

/* ---------------------------------------------------------------- report */

export async function reportIssue(
    userId: string,
    input: { orderId: string; category: IssueCategory; description: string; items?: Array<{ productId: string; quantity: number }> },
    files: PhotoUpload[] = []
): Promise<{ message: string; issue: IssueResponse }> {
    const order = await orderRepository.findById(input.orderId);
    // An unpaid card checkout never became an order the customer can see.
    if (!order || String(order.userId) !== userId || !order.placedAt) throw AppError.notFound("Order not found", "ORDER_NOT_FOUND");
    const until = reportableUntil(order);
    if (!until || until.getTime() < Date.now()) {
        throw AppError.conflict("Problems can be reported for 7 days after an order is delivered or cancelled", "ORDER_NOT_REPORTABLE");
    }

    const items = (input.items ?? []).map((pickd, index) => {
        const line = order.items.find((l) => String(l.productId) === pickd.productId);
        if (!line || pickd.quantity > line.quantity) {
            throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [{ field: `items.${index}`, message: "Name an item on this order, at most the quantity ordered" }]);
        }
        return { productId: line.productId, name: line.name, quantity: pickd.quantity };
    });

    // One report per order: refuse a second before anything is uploaded.
    if ((await issueRepository.page({ orderId: input.orderId }, { page: 1, limit: 1 })).meta.total > 0) {
        throw AppError.conflict("This order already has a report - add to its conversation instead", "ISSUE_EXISTS");
    }
    const photos = await storePhotos(files);
    const now = new Date();
    let issue: IssueRecord | null;
    try {
        issue = await issueRepository.create({
            orderId: order._id,
            userId: order.userId,
            restaurantId: order.restaurantId,
            branchId: order.branchId,
            category: input.category,
            description: input.description,
            items,
            photos,
            status: "open",
            lastMessageAt: now,
        });
    } catch (error) {
        await discardPhotos(photos);
        throw error;
    }
    if (!issue) {
        await discardPhotos(photos);
        throw AppError.conflict("This order already has a report - add to its conversation instead", "ISSUE_EXISTS");
    }

    for (const vendor of await restaurantTeamOfBranch(String(order.branchId))) {
        await notifyUser(vendor, "issue.reported", issueMessages.reported(orderNumberOf(order), input.category), { orderId: String(order._id), issueId: String(issue._id) });
    }
    logger.info(`Issue ${issue._id} reported on order ${order._id}`);
    return { message: "Thanks - we are looking into it", issue: await presentIssue(issue, "customer") };
}

/* ------------------------------------------------------------------ read */

export async function listIssues(
    actor: Actor,
    query: PaginationParams & {
        status?: IssueStatus;
        category?: IssueCategory;
        orderId?: string;
        restaurantId?: string;
        customerId?: string;
        sort?: "recent" | "oldest" | "newest";
    }
): Promise<{ issues: IssueResponse[]; pagination: PaginationMeta }> {
    const { page, limit, customerId, ...rest } = query;
    // One customer's reports: an administrator's question.
    const criteria = { ...rest, ...(actor.role === "admin" && customerId ? { userId: customerId } : {}) };
    const scope =
        actor.role === "customer"
            ? { userId: actor.id, restaurantId: undefined }
            : actor.role === "vendor"
              ? { restaurantIds: await vendorRestaurantIds(actor.id, "operate") }
              : {};
    const found = await issueRepository.page({ ...criteria, ...scope }, { page, limit });
    return { issues: await presentIssues(found.items, actor), pagination: found.meta };
}

export async function getIssue(actor: Actor, id: string): Promise<{ issue: IssueResponse; messages: IssueMessageResponse[] }> {
    const issue = await reachable(actor, id);
    const messages = await issueRepository.messages(id);
    return { issue: await presentIssue(issue, actor), messages: messages.map((m) => toMessage(m, actor)) };
}

/* -------------------------------------------------------------- the thread */

export async function postMessage(
    actor: Actor,
    id: string,
    body: string,
    files: PhotoUpload[] = []
): Promise<{ message: string; issue: IssueResponse; posted: IssueMessageResponse }> {
    if (!body.trim() && files.length === 0) {
        throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [{ field: "body", message: "Write a message or attach a photo" }]);
    }
    const issue = await reachable(actor, id);
    if (issue.status === "resolved" || issue.status === "rejected") throw AppError.conflict("This issue is closed", "ISSUE_CLOSED");
    if ((await issueRepository.countMessages(id)) >= MAX_MESSAGES) throw AppError.conflict("This conversation is full - support will follow up", "THREAD_FULL");

    const role = actor.role as IssueAuthorRole;
    const photos = await storePhotos(files);
    const moved = await issueRepository.touch(id, role !== "customer");
    if (!moved) {
        await discardPhotos(photos);
        throw AppError.conflict("This issue is closed", "ISSUE_CLOSED");
    }
    let posted: IssueMessageRecord;
    try {
        posted = await issueRepository.addMessage(id, actor.id, role, body.trim(), photos);
    } catch (error) {
        await discardPhotos(photos);
        throw error;
    }

    // The customer hears from the restaurant and support; the restaurant hears from the customer and support.
    const number = orderNumberOf(issue.orderId);
    const data = { orderId: String(issue.orderId), issueId: id };
    if (role !== "customer") await notifyUser(String(issue.userId), "issue.reply", issueMessages.replied(number, role), data);
    if (role !== "vendor") {
        for (const vendor of await restaurantTeamOfBranch(String(issue.branchId))) await notifyUser(vendor, "issue.reply", issueMessages.replied(number, role), data);
    }
    return { message: "Sent", issue: await presentIssue(moved, actor), posted: toMessage(posted, actor) };
}

/* ------------------------------------------------------------- settling */

export interface ResolveInput {
    type: ResolutionType;
    amount?: number;
    chargeTo: CostBearer;
    note?: string;
}

/** What may still go back to the card: what it was charged, less every refund already made on it. */
async function refundableOnCard(order: OrderRecord): Promise<number> {
    if (order.paymentStatus !== "paid") return 0;
    return cardRefundable(order);
}

/** What the customer paid for this order and has not had back in any way - see `stillHeld`. */
const stillPaid = (order: OrderRecord): Promise<number> => stillHeld(order);

const refundStatusOf = (status: string | null | undefined): "pending" | "succeeded" | "failed" =>
    status === "succeeded" ? "succeeded" : status === "failed" || status === "canceled" ? "failed" : "pending";

/**
 * A refund already made for this issue - by an earlier attempt that Stripe
 * completed even though we never heard back. Best effort: when the lookup
 * fails, the per-attempt idempotency key still protects this attempt.
 */
async function earlierIssueRefund(paymentIntentId: string, issueId: string): Promise<{ id: string; status: string | null; amount: number } | null> {
    try {
        const list = await stripe.refunds.list({ payment_intent: paymentIntentId, limit: 100 });
        const found = list.data.find((r) => r.metadata?.issueId === issueId && r.status !== "failed" && r.status !== "canceled");
        return found ? { id: found.id, status: found.status, amount: found.amount } : null;
    } catch (error) {
        logger.warn(`Could not list refunds of ${paymentIntentId}: ${(error as Error).message}`);
        return null;
    }
}

export async function resolveIssue(actor: Actor, id: string, input: ResolveInput): Promise<{ message: string; issue: IssueResponse }> {
    const issue = await reachable(actor, id);
    if (issue.status === "resolved" || issue.status === "rejected") throw AppError.conflict("This issue is already closed", "ISSUE_CLOSED");
    const order = await orderRepository.findById(String(issue.orderId));
    if (!order) throw AppError.notFound("Order not found", "ORDER_NOT_FOUND");

    const amount = input.type === "none" ? 0 : money(input.amount ?? 0);
    if (input.type !== "none" && amount <= 0) {
        throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [{ field: "amount", message: "A credit or a refund needs an amount above 0" }]);
    }
    if (amount > 0) {
        // Never more than the customer paid and has not had back already.
        const cap = await stillPaid(order);
        if (amount > cap) {
            throw AppError.conflict(cap > 0 ? `At most ${cap} can be given back on this order` : "Everything paid for this order has already been given back", "AMOUNT_TOO_HIGH");
        }
        // A restaurant is charged only for an order it was paid for.
        if (input.chargeTo === "restaurant" && order.orderStatus !== "delivered") {
            throw AppError.conflict("The restaurant earned nothing on an order that was not delivered - charge the platform", "CHARGE_NOT_POSSIBLE");
        }
    }
    if (input.type === "wallet_credit") {
        const customer = await authRepository.findById(String(order.userId));
        if (!customer || customer.deletedAt) throw AppError.conflict("The customer deleted their account - there is no wallet to credit", "CUSTOMER_DELETED");
    }
    if (input.type === "card_refund") {
        const refundable = await refundableOnCard(order);
        if (refundable <= 0) throw AppError.conflict("Nothing on this order can go back to a card - credit the wallet instead", "REFUND_NOT_POSSIBLE");
        if (amount > refundable) throw AppError.conflict(`At most ${refundable} can go back to the card`, "AMOUNT_TOO_HIGH");
    }

    const at = new Date();
    const previous = issue.status;
    const claimed = await issueRepository.claimResolution(id, {
        type: input.type,
        amount,
        chargedTo: input.chargeTo,
        ...(input.note ? { note: input.note } : {}),
        byId: new Types.ObjectId(actor.id),
        at,
    });
    if (!claimed) throw AppError.conflict("This issue is already closed", "ISSUE_CLOSED");

    // Every attempt to settle has its own keys: one whose refund failed can be settled again.
    const attempt = claimed.resolutionAttempts ?? 1;
    let resolved: IssueRecord = claimed;
    let given = amount;
    const { currency: platformCurrency } = await getPlatformSettings();
    const currency = order.currency ?? platformCurrency;
    const number = orderNumberOf(order);

    // 1. The customer's money - the step that can fail, so it goes first; a failure reopens the issue.
    if (input.type === "card_refund") {
        let refund: { id: string; status: string | null; amount?: number };
        try {
            refund =
                (await earlierIssueRefund(order.paymentIntentId!, id)) ??
                (await stripe.refunds.create(
                    { payment_intent: order.paymentIntentId!, amount: toMinorUnits(amount), reason: "requested_by_customer", metadata: { orderId: String(order._id), issueId: id } },
                    // Deterministic per attempt: a retried call inside it cannot refund twice.
                    { idempotencyKey: `issue-refund-${id}-${attempt}` }
                ));
        } catch (error) {
            await issueRepository.releaseResolution(id, previous);
            logger.error(`Issue ${id}: card refund failed: ${(error as Error).message}`);
            throw new AppError("The card refund could not be made right now - try again, or credit the wallet", 502, "REFUND_FAILED");
        }
        // The money has moved: from here nothing reopens the issue.
        if (typeof refund.amount === "number") given = refund.amount / 100;
        try {
            resolved = (await issueRepository.setRefund(id, refund.id, refundStatusOf(refund.status), given)) ?? resolved;
        } catch (error) {
            logger.error(`Issue ${id}: refund ${refund.id} made but not recorded: ${(error as Error).message}`);
        }
    } else if (input.type === "wallet_credit") {
        try {
            await walletRepository.book([{ userId: String(order.userId), asset: "money", type: "issue_credit", amount, key: `issue:${id}:${attempt}:credit`, orderId: String(order._id), createdBy: actor.id }]);
        } catch (error) {
            await issueRepository.releaseResolution(id, previous);
            throw error;
        }
    }

    // 2. Who bears it. The money has reached the customer: a failure here is logged, not undone.
    if (given > 0 && input.chargeTo === "restaurant") {
        try {
            await financeRepository.book(
                [{ party: "restaurant", partyId: String(order.restaurantId), orderId: String(order._id), type: "adjustment", amount: -given, key: `issue:${id}:${attempt}:charge`, note: `Complaint on order #${number}` }],
                currency,
                { createdBy: actor.id }
            );
            const vendor = await vendorOwnerOfBranch(String(order.branchId));
            if (vendor) await notifyUser(vendor, "issue.charged", issueMessages.charged(number, given, currency), { orderId: String(order._id), issueId: id, amount: given });
        } catch (error) {
            logger.error(`Issue ${id}: the restaurant charge of ${given} was not booked: ${(error as Error).message}`);
        }
    }

    await recordAudit(actor, `issue.resolve.${input.type}`, "issue", id, ["status", "resolution.type", "resolution.amount", "resolution.chargedTo", ...(input.note ? ["resolution.note"] : [])]);
    await notifyUser(
        String(order.userId),
        "issue.resolved",
        input.type === "wallet_credit" ? walletMessages.issueCredit(number, given, currency) : issueMessages.resolved(number, input.type, given, currency),
        { orderId: String(order._id), issueId: id, ...(given ? { amount: given } : {}) }
    );
    logger.info(`Issue ${id} resolved (${input.type} ${given}, charged to ${input.chargeTo}) by ${actor.id}`);
    return { message: "Issue resolved", issue: await presentIssue(resolved, actor) };
}

export async function rejectIssue(actor: Actor, id: string, note: string): Promise<{ message: string; issue: IssueResponse }> {
    await reachable(actor, id);
    const rejected = await issueRepository.reject(id, { note, byId: actor.id, at: new Date() });
    if (!rejected) throw AppError.conflict("This issue is already closed", "ISSUE_CLOSED");
    await recordAudit(actor, "issue.reject", "issue", id, ["status", "rejection.note"]);
    await notifyUser(String(rejected.userId), "issue.rejected", issueMessages.rejected(orderNumberOf(rejected.orderId)), { orderId: String(rejected.orderId), issueId: id });
    return { message: "Issue closed", issue: await presentIssue(rejected, actor) };
}

/**
 * A refund made for an issue changed state at Stripe. Answers null when the
 * refund is not an issue's (it may be an order's own refund). A refund that
 * FAILED gives back what the restaurant was charged for it and reopens the
 * issue, so support can settle it another way; the customer is told.
 */
export async function issueRefundUpdated(refundId: string, stripeStatus: string | null | undefined): Promise<{ orderId: string; changed: boolean } | null> {
    const issue = await issueRepository.findByRefundId(refundId);
    if (!issue?.resolution) return null;
    const status = refundStatusOf(stripeStatus);
    if (status === issue.resolution.refundStatus) return { orderId: String(issue.orderId), changed: false };
    await issueRepository.setRefund(String(issue._id), undefined, status);
    if (status !== "failed") return { orderId: String(issue.orderId), changed: true };

    const id = String(issue._id);
    const attempt = issue.resolutionAttempts ?? 1;
    const order = await orderRepository.findById(String(issue.orderId));
    if (issue.resolution.chargedTo === "restaurant" && issue.resolution.amount > 0) {
        const { currency } = await getPlatformSettings();
        await financeRepository.book(
            [
                {
                    party: "restaurant",
                    partyId: String(issue.restaurantId),
                    orderId: String(issue.orderId),
                    type: "adjustment",
                    amount: issue.resolution.amount,
                    key: `issue:${id}:${attempt}:charge-reversed`,
                    note: `Refund failed - complaint charge on order #${orderNumberOf(issue.orderId)} reversed`,
                },
            ],
            order?.currency ?? currency
        );
    }
    await issueRepository.reopenAfterFailedRefund(id);
    await notifyUser(String(issue.userId), "issue.refund_failed", issueMessages.refundFailed(orderNumberOf(issue.orderId)), { orderId: String(issue.orderId), issueId: id });
    logger.error(`Issue refund ${refundId} (issue ${id}) failed at Stripe - the issue is back in review`);
    return { orderId: String(issue.orderId), changed: true };
}
