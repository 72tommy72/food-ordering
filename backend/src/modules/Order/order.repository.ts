import { Document, FilterQuery, Types } from "mongoose";
import { IAfterTip, IDriverAssignment, IOrder, IPartialRefund, IRefund, ITimelineEntry, Order, OrderStatus } from "./order.model";
import { Product } from "../Product/product.model";
import { Page, PaginationParams, buildPaginationMeta, skipFor } from "../../common/http/pagination";

/**
 * The only Order layer that talks to Mongoose - including the two Product
 * writes an order needs (reserve and release stock), which must be single
 * atomic updates with the rule in the filter.
 *
 * Every lifecycle write is a conditional update: the status the caller read is
 * part of the filter, so two people moving the same order at once cannot both
 * win - the second finds nothing and is told the order changed. Arrays
 * (timeline) are written whole, never with positional operators.
 */

export type Ref = Types.ObjectId | string;

/** An order as a plain object - the document's fields without Mongoose's methods. */
export interface OrderRecord extends Omit<IOrder, keyof Document> {
    _id: Types.ObjectId;
    __v?: number;
}

const asOrder = (doc: unknown): OrderRecord => doc as OrderRecord;
const asOrders = (docs: unknown[]): OrderRecord[] => docs as OrderRecord[];
const oid = (value: Ref) => new Types.ObjectId(String(value));

/**
 * What a driver may see: the order's lead driver (orders placed before a
 * delivery could need more than one), or a place of their own - accepted, or
 * offered and waiting for their answer.
 */
const reachOfDriver = (driverId: Ref) => ({
    $or: [
        { "delivery.driverId": oid(driverId) },
        // A withdrawn place stays visible until the delivery finishes: the driver
        // is told the order was taken, not left wondering where it went.
        { driverAssignments: { $elemMatch: { driverId: oid(driverId), status: { $in: ["offered", "accepted", "cancelled"] } } } },
    ],
});

/**
 * A card checkout nobody paid for. It exists so settlement has terms to compare
 * against, not because anyone placed an order - so it is in nobody's list:
 * not the customer's history, not the restaurant's queue.
 */
export const NOT_AN_UNPAID_CARD_CHECKOUT: FilterQuery<IOrder> = {
    $nor: [{ paymentMethod: "card", paymentStatus: "unpaid" }],
};

export const ACTIVE_STATUSES: OrderStatus[] = ["pending", "processing", "ready", "out_for_delivery"];
export const FINISHED_STATUSES: OrderStatus[] = ["delivered", "cancelled"];

const NEWEST_FIRST = { createdAt: -1, _id: -1 } as const;

async function page(filter: FilterQuery<IOrder>, params: PaginationParams): Promise<Page<OrderRecord>> {
    const [docs, total] = await Promise.all([
        Order.find(filter).sort(NEWEST_FIRST).skip(skipFor(params)).limit(params.limit).lean(),
        Order.countDocuments(filter),
    ]);
    return { items: asOrders(docs), meta: buildPaginationMeta(params, total) };
}

export const orderRepository = {
    /* ------------------------------------------------------------- create */

    async create(attributes: Record<string, unknown>): Promise<OrderRecord> {
        const created = await Order.create(attributes);
        return asOrder(created.toObject());
    },

    async setPaymentRef(orderId: Ref, paymentRef: string): Promise<void> {
        await Order.updateOne({ _id: oid(orderId) }, { $set: { paymentRef } });
    },

    /** Removes a card checkout whose payment session could not even be created. */
    async deleteUnpaidCardCheckout(orderId: Ref): Promise<void> {
        await Order.deleteOne({ _id: oid(orderId), paymentMethod: "card", paymentStatus: "unpaid" });
    },

    /* -------------------------------------------------------------- reads */

    async findById(orderId: Ref): Promise<OrderRecord | null> {
        if (!Types.ObjectId.isValid(String(orderId))) return null;
        const found = await Order.findById(oid(orderId)).lean();
        return found ? asOrder(found) : null;
    },

    async findManyByIds(orderIds: Ref[]): Promise<OrderRecord[]> {
        if (orderIds.length === 0) return [];
        return asOrders(await Order.find({ _id: { $in: orderIds.map(oid) } }).lean());
    },

    /**
     * Delivered orders that carry a commission split, in id order after
     * `afterId` - the batches the ledger reconciliation walks.
     */
    async findSettledBatch(afterId: Ref | null, limit: number): Promise<OrderRecord[]> {
        const filter: FilterQuery<IOrder> = { orderStatus: "delivered", commission: { $exists: true } };
        if (afterId) filter._id = { $gt: oid(afterId) };
        const docs = await Order.find(filter)
            .sort({ _id: 1 })
            .limit(limit)
            .select("restaurantId userId totalPrice walletApplied cashAmount afterTip driverPay tip currency paymentMethod fulfillment delivery commission timeline updatedAt")
            .lean();
        return asOrders(docs);
    },

    async findByPaymentRef(paymentRef: string): Promise<OrderRecord | null> {
        const found = await Order.findOne({ paymentRef }).lean();
        return found ? asOrder(found) : null;
    },

    async findByIdempotencyKey(userId: Ref, key: string, paymentMethod?: "cash" | "card"): Promise<OrderRecord | null> {
        const found = await Order.findOne({ userId: oid(userId), idempotencyKey: key, ...(paymentMethod ? { paymentMethod } : {}) }).lean();
        return found ? asOrder(found) : null;
    },

    /** One of the customer's own orders; anything else - including an unpaid card checkout - is not found. */
    async findForCustomer(userId: Ref, orderId: string): Promise<OrderRecord | null> {
        if (!Types.ObjectId.isValid(orderId)) return null;
        const found = await Order.findOne({ _id: oid(orderId), userId: oid(userId), ...NOT_AN_UNPAID_CARD_CHECKOUT }).lean();
        return found ? asOrder(found) : null;
    },

    /** The newest ratings of a restaurant that came with a written comment (public "guest reviews"). */
    async recentRatingsWithComment(restaurantId: Ref, limit: number): Promise<Array<{ userId: Types.ObjectId; rating: { restaurant: number; comment?: string; at: Date } }>> {
        if (!Types.ObjectId.isValid(String(restaurantId))) return [];
        const docs = await Order.find({ restaurantId: oid(restaurantId), "rating.comment": { $exists: true, $ne: "" } })
            .sort({ "rating.at": -1 })
            .limit(limit)
            .select("userId rating")
            .lean();
        return docs as unknown as Array<{ userId: Types.ObjectId; rating: { restaurant: number; comment?: string; at: Date } }>;
    },

    async pageForCustomer(userId: Ref, statuses: OrderStatus[] | undefined, params: PaginationParams): Promise<Page<OrderRecord>> {
        const filter: FilterQuery<IOrder> = { userId: oid(userId), ...NOT_AN_UNPAID_CARD_CHECKOUT };
        if (statuses) filter.orderStatus = { $in: statuses };
        return page(filter, params);
    },

    /** Operators' list. `branchIds` undefined = every branch (administrators). */
    async pageForOperators(
        branchIds: string[] | undefined,
        criteria: {
            status?: OrderStatus;
            branchId?: string;
            paymentMethod?: string;
            fulfillment?: string;
            scheduled?: boolean;
            rated?: boolean;
            from?: Date;
            to?: Date;
            idSuffix?: string;
            restaurantId?: string;
            customerId?: string;
            refundStatus?: string;
            scheduledFrom?: Date;
            scheduledTo?: Date;
        },
        params: PaginationParams
    ): Promise<Page<OrderRecord>> {
        const filter: FilterQuery<IOrder> = { ...NOT_AN_UNPAID_CARD_CHECKOUT };
        if (branchIds !== undefined) {
            const reach = criteria.branchId ? branchIds.filter((id) => id === criteria.branchId) : branchIds;
            filter.branchId = { $in: reach.map(oid) };
        } else if (criteria.branchId) {
            filter.branchId = oid(criteria.branchId);
        }
        if (criteria.status) filter.orderStatus = criteria.status;
        if (criteria.paymentMethod) filter.paymentMethod = criteria.paymentMethod;
        if (criteria.fulfillment) filter.fulfillment = criteria.fulfillment;
        if (criteria.scheduled !== undefined) filter.scheduledFor = { $exists: criteria.scheduled };
        if (criteria.rated !== undefined) filter.rating = { $exists: criteria.rated };
        if (criteria.from || criteria.to) {
            filter.createdAt = { ...(criteria.from ? { $gte: criteria.from } : {}), ...(criteria.to ? { $lte: criteria.to } : {}) };
        }
        if (criteria.restaurantId) filter.restaurantId = oid(criteria.restaurantId);
        if (criteria.customerId) filter.userId = oid(criteria.customerId);
        if (criteria.refundStatus) filter["refund.status"] = criteria.refundStatus;
        if (criteria.scheduledFrom || criteria.scheduledTo) {
            filter.scheduledFor = {
                ...(criteria.scheduledFrom ? { $gte: criteria.scheduledFrom } : {}),
                ...(criteria.scheduledTo ? { $lte: criteria.scheduledTo } : {}),
            };
        }
        if (criteria.idSuffix) {
            // The order number is the id's tail; ids are hex, so a validated
            // hex suffix is matched against the candidates in memory.
            const candidates = asOrders(await Order.find(filter).select("_id").lean());
            const ids = candidates.filter((o) => String(o._id).toUpperCase().endsWith(criteria.idSuffix!.toUpperCase())).map((o) => o._id);
            filter._id = { $in: ids };
        }
        return page(filter, params);
    },

    /** One order within the operator's reach, or null. */
    async findForOperators(orderId: string, branchIds: string[] | undefined): Promise<OrderRecord | null> {
        if (!Types.ObjectId.isValid(orderId)) return null;
        const filter: FilterQuery<IOrder> = { _id: oid(orderId), ...NOT_AN_UNPAID_CARD_CHECKOUT };
        if (branchIds !== undefined) filter.branchId = { $in: branchIds.map(oid) };
        const found = await Order.findOne(filter).lean();
        return found ? asOrder(found) : null;
    },

    /* --------------------------------------------------------------- jobs */

    /**
     * Pending orders a restaurant has sat on: placed for now and older than
     * `cutoff`, or placed ahead (the caller decides which of those are late).
     */
    async findUnacceptedCandidates(cutoff: Date, scheduledHorizon: Date): Promise<OrderRecord[]> {
        const docs = await Order.find({
            orderStatus: "pending",
            placedAt: { $exists: true },
            $or: [
                { scheduledFor: { $exists: false }, placedAt: { $lte: cutoff } },
                { scheduledFor: { $lte: scheduledHorizon } },
            ],
        })
            .limit(500)
            .lean();
        return asOrders(docs);
    },

    /** Orders placed ahead, not yet reminded about, wanted before `horizon`. */
    async findScheduledToRemind(horizon: Date): Promise<OrderRecord[]> {
        const docs = await Order.find({
            orderStatus: { $in: ["pending", "processing"] },
            scheduledFor: { $lte: horizon },
            reminderSentAt: { $exists: false },
        })
            .limit(500)
            .lean();
        return asOrders(docs);
    },

    /**
     * Accepted deliveries still without a driver - what automatic dispatch
     * looks at. Orders placed ahead are included only once they are due to start.
     */
    async findAwaitingDriver(startBy: Date): Promise<OrderRecord[]> {
        const docs = await Order.find({
            orderStatus: { $in: ["processing", "ready"] },
            fulfillment: "delivery",
            $or: [{ scheduledFor: { $exists: false } }, { scheduledFor: { $lte: startBy } }],
        })
            .sort({ placedAt: 1, _id: 1 })
            .limit(200)
            .lean();
        return asOrders(docs);
    },

    /**
     * Writes the whole driver list back - the one way a place is offered,
     * accepted, rejected or withdrawn.
     *
     * Guarded by the version the caller read: of two drivers answering the last
     * place at the same moment, one write lands and the other finds nothing, so
     * the caller re-reads and sees the place already taken. That guard, not a
     * check before the write, is what stops an order being over-filled.
     */
    async setAssignments(order: OrderRecord, assignments: IDriverAssignment[], set: Record<string, unknown> = {}, unset: string[] = []): Promise<OrderRecord | null> {
        const updated = await Order.findOneAndUpdate(
            { _id: order._id, __v: order.__v ?? 0 },
            {
                $set: { ...set, driverAssignments: assignments },
                ...(unset.length ? { $unset: Object.fromEntries(unset.map((field) => [field, 1])) } : {}),
                $inc: { __v: 1 },
            },
            { new: true }
        ).lean();
        return updated ? asOrder(updated) : null;
    },

    /** Remembers that a driver turned this order down, so dispatch never offers it to them again. */
    async rememberDecline(orderId: Ref, driverId: Ref): Promise<void> {
        await Order.updateOne({ _id: oid(orderId) }, { $addToSet: { declinedBy: oid(driverId) } });
    },

    /* ------------------------------------------------------------- ratings */

    /** Records the customer's rating - once: the filter refuses a second one. */
    async setRating(orderId: Ref, userId: Ref, rating: { restaurant: number; driver?: number; comment?: string; at: Date }): Promise<OrderRecord | null> {
        const updated = await Order.findOneAndUpdate(
            { _id: oid(orderId), userId: oid(userId), orderStatus: "delivered", rating: { $exists: false } },
            { $set: { rating } },
            { new: true }
        ).lean();
        return updated ? asOrder(updated) : null;
    },

    /** Every restaurant score given to one restaurant's orders - folded into its service rating. */
    async restaurantScores(restaurantId: Ref): Promise<number[]> {
        const docs = await Order.find({ restaurantId: oid(restaurantId), "rating.restaurant": { $exists: true } }).select("rating.restaurant").lean();
        return docs.map((d) => (d as { rating?: { restaurant: number } }).rating!.restaurant);
    },

    async driverScores(driverId: Ref): Promise<number[]> {
        const docs = await Order.find({ "delivery.driverId": oid(driverId), "rating.driver": { $exists: true } }).select("rating.driver").lean();
        return docs.map((d) => (d as { rating?: { driver: number } }).rating!.driver);
    },

    /** Marks the reminder sent - once: a second run finds it already set. */
    async markReminderSent(orderId: Ref): Promise<boolean> {
        const res = await Order.updateOne({ _id: oid(orderId), reminderSentAt: { $exists: false } }, { $set: { reminderSentAt: new Date() } });
        return res.modifiedCount > 0;
    },

    /** A customer's orders still in progress (unpaid card checkouts are not orders). */
    async countActiveForCustomer(userId: Ref): Promise<number> {
        return Order.countDocuments({ userId: oid(userId), orderStatus: { $in: ACTIVE_STATUSES }, ...NOT_AN_UNPAID_CARD_CHECKOUT });
    },

    /**
     * Removes a deleted customer's contact details from their past orders. The
     * orders stay (restaurants' books and the ledger need them); the address
     * keeps only its city and zone, and the phone numbers are gone.
     */
    async scrubCustomerDetails(userId: Ref): Promise<number> {
        const filter = { userId: oid(userId) };
        const removed = "Removed";
        const result = await Order.collection.updateMany(filter, {
            $set: { contactPhone: removed, notes: "" },
            $unset: { idempotencyKey: "" },
        });
        await Order.collection.updateMany(
            { ...filter, deliveryAddress: { $exists: true } },
            {
                $set: { "deliveryAddress.line1": removed, "deliveryAddress.phone": removed },
                $unset: {
                    "deliveryAddress.label": "",
                    "deliveryAddress.building": "",
                    "deliveryAddress.floor": "",
                    "deliveryAddress.apartment": "",
                    "deliveryAddress.area": "",
                    "deliveryAddress.notes": "",
                    "deliveryAddress.location": "",
                },
            }
        );
        return result.modifiedCount;
    },

    /** The orders a driver is carrying right now - who should see where the driver is. */
    async findActiveForDriver(driverId: Ref): Promise<OrderRecord[]> {
        const docs = await Order.find({ ...reachOfDriver(driverId), orderStatus: { $in: ACTIVE_STATUSES } })
            .select("userId branchId orderStatus fulfillment")
            .lean();
        return asOrders(docs);
    },

    /** A driver's own orders - a place accepted, or an offer still waiting for an answer. */
    async pageForDriver(driverId: Ref, statuses: OrderStatus[], params: PaginationParams): Promise<Page<OrderRecord>> {
        return page({ ...reachOfDriver(driverId), orderStatus: { $in: statuses } }, params);
    },

    /** The order if the driver ever had a place on it, whatever became of it - what an acceptance reads. */
    async findAnyForDriver(driverId: Ref, orderId: string): Promise<OrderRecord | null> {
        if (!Types.ObjectId.isValid(orderId)) return null;
        const found = await Order.findOne({
            _id: oid(orderId),
            $or: [{ "delivery.driverId": oid(driverId) }, { driverAssignments: { $elemMatch: { driverId: oid(driverId) } } }],
        }).lean();
        return found ? asOrder(found) : null;
    },

    async findForDriver(driverId: Ref, orderId: string): Promise<OrderRecord | null> {
        if (!Types.ObjectId.isValid(orderId)) return null;
        const found = await Order.findOne({ _id: oid(orderId), ...reachOfDriver(driverId) }).lean();
        return found ? asOrder(found) : null;
    },

    /** Every order created in a window, for the report folds. Projection keeps it lean. */
    async findForReport(branchIds: string[] | undefined, from: Date, to: Date): Promise<OrderRecord[]> {
        const filter: FilterQuery<IOrder> = { createdAt: { $gte: from, $lte: to } };
        if (branchIds !== undefined) filter.branchId = { $in: branchIds.map(oid) };
        const docs = await Order.find(filter)
            .select(
                "branchId branchName restaurantId restaurantName items coupon totalBefore discount deliveryFee tip totalPrice commission fulfillment paymentMethod paymentStatus orderStatus delivery createdAt"
            )
            .lean();
        return asOrders(docs);
    },

    /**
     * How many live deliveries each driver is carrying, for the rota. Counted
     * in the application rather than with `$group`, which the verification
     * engine does not evaluate.
     */
    async countActiveByDriver(driverIds: Array<Types.ObjectId | string>): Promise<Map<string, number>> {
        const counts = new Map<string, number>();
        if (driverIds.length === 0) return counts;
        const ids = driverIds.map((id) => oid(id));
        const docs = await Order.find({
            $or: [
                { "delivery.driverId": { $in: ids } },
                { driverAssignments: { $elemMatch: { driverId: { $in: ids }, status: "accepted" } } },
            ],
            orderStatus: { $in: ["processing", "ready", "out_for_delivery"] },
        })
            .select("delivery.driverId driverAssignments")
            .lean();
        // Counted per driver: a two-driver delivery is one run for each of them.
        for (const doc of docs as Array<{ delivery?: { driverId?: unknown }; driverAssignments?: Array<{ driverId?: unknown; status?: string }> }>) {
            const carried = new Set<string>();
            if (doc.delivery?.driverId) carried.add(String(doc.delivery.driverId));
            for (const a of doc.driverAssignments ?? []) if (a.status === "accepted" && a.driverId) carried.add(String(a.driverId));
            for (const id of carried) counts.set(id, (counts.get(id) ?? 0) + 1);
        }
        return counts;
    },

    /**
     * Takes a driver off every order not yet on the road - used when a driver
     * is deactivated or leaves the role, so nothing waits on a courier who is
     * no longer coming. Orders already out for delivery stay with them.
     */
    /** Takes a driver off every order not yet on the road; answers the orders released, as they are now. */
    async unassignDriverFromOpenOrders(driverId: Ref): Promise<OrderRecord[]> {
        const filter = { "delivery.driverId": oid(driverId), orderStatus: { $in: ["pending", "processing", "ready"] } };
        const ids = (await Order.find(filter).select("_id").lean()).map((d) => d._id);
        if (ids.length === 0) return [];
        await Order.updateMany({ ...filter, _id: { $in: ids } }, { $unset: { delivery: 1 }, $inc: { __v: 1 } });
        // Their place, if they had one, is withdrawn too.
        await Order.updateMany(
            { _id: { $in: ids }, driverAssignments: { $elemMatch: { driverId: oid(driverId), status: { $in: ["offered", "accepted"] } } } },
            { $set: { "driverAssignments.$[place].status": "cancelled" }, $inc: { __v: 1 } },
            { arrayFilters: [{ "place.driverId": oid(driverId), "place.status": { $in: ["offered", "accepted"] } }] }
        );
        return asOrders(await Order.find({ _id: { $in: ids }, delivery: { $exists: false } }).lean());
    },

    /* ----------------------------------------------------------- payments */

    /**
     * Takes the right to settle an unpaid card order, atomically: only one
     * delivery of a Stripe event at a time holds it, and the order stays
     * unpaid - so invisible to everyone - while its stock and coupon are
     * taken. The lease expires on its own, so a crash cannot strand a payment.
     */
    async claimSettlement(orderId: Ref, token: string, holdMs: number): Promise<OrderRecord | null> {
        const now = new Date();
        const claimed = await Order.findOneAndUpdate(
            {
                _id: oid(orderId),
                paymentMethod: "card",
                paymentStatus: "unpaid",
                $or: [{ settlingUntil: { $exists: false } }, { settlingUntil: null }, { settlingUntil: { $lt: now } }],
            },
            { $set: { settlingToken: token, settlingUntil: new Date(now.getTime() + holdMs) }, $inc: { __v: 1 } },
            { new: true }
        ).lean();
        return claimed ? asOrder(claimed) : null;
    },

    /**
     * Finishes a settlement this caller holds: the order becomes paid, and
     * visible, in one write. A cancellation left by an expiry event that raced
     * the payment is cleared unless this write sets its own - payment wins.
     */
    async completeSettlement(orderId: Ref, token: string, set: Record<string, unknown>): Promise<OrderRecord | null> {
        const done = await Order.findOneAndUpdate(
            { _id: oid(orderId), settlingToken: token, paymentStatus: "unpaid" },
            {
                $set: { ...set, paymentStatus: "paid" },
                $unset: { settlingToken: 1, settlingUntil: 1, ...("cancellation" in set ? {} : { cancellation: 1 }) },
                $inc: { __v: 1 },
            },
            { new: true }
        ).lean();
        return done ? asOrder(done) : null;
    },

    /** Gives a settlement back after a transient failure, so Stripe's retry can take it. */
    async releaseSettlement(orderId: Ref, token: string): Promise<void> {
        await Order.updateOne({ _id: oid(orderId), settlingToken: token }, { $unset: { settlingToken: 1, settlingUntil: 1 }, $inc: { __v: 1 } });
    },

    async findByRefundId(refundId: string): Promise<OrderRecord | null> {
        const found = await Order.findOne({ "refund.refundId": refundId }).lean();
        return found ? asOrder(found) : null;
    },

    /** Cancels a card checkout Stripe says expired - only while it is still unpaid. */
    async cancelUnpaidCardCheckout(paymentRef: string, at: Date): Promise<OrderRecord | null> {
        const cancelled = await Order.findOneAndUpdate(
            { paymentRef, paymentMethod: "card", paymentStatus: "unpaid", orderStatus: "pending" },
            {
                $set: { orderStatus: "cancelled", cancellation: { byRole: "system", reason: "Payment was not completed", at } },
                $inc: { __v: 1 },
            },
            { new: true }
        ).lean();
        return cancelled ? asOrder(cancelled) : null;
    },

    /** Earlier unpaid card checkouts of this customer - superseded by a new one (a group's by its shared session). */
    async findUnpaidCardCheckouts(userId: Ref, exceptOrderIds: Ref | Ref[]): Promise<OrderRecord[]> {
        const except = (Array.isArray(exceptOrderIds) ? exceptOrderIds : [exceptOrderIds]).map(oid);
        return asOrders(
            await Order.find({
                userId: oid(userId),
                _id: { $nin: except },
                paymentMethod: "card",
                paymentStatus: "unpaid",
                orderStatus: "pending",
                $or: [{ paymentRef: { $exists: true } }, { groupPaymentRef: { $exists: true } }],
            })
                .select("_id paymentRef groupPaymentRef")
                .lean()
        );
    },

    async setRefund(orderId: Ref, refund: IRefund, paymentStatus?: "refunded"): Promise<OrderRecord | null> {
        const updated = await Order.findOneAndUpdate(
            { _id: oid(orderId) },
            { $set: { refund, ...(paymentStatus ? { paymentStatus } : {}) }, $inc: { __v: 1 } },
            { new: true }
        ).lean();
        return updated ? asOrder(updated) : null;
    },

    /* ------------------------------------------- administrators' partial refunds */

    /**
     * Takes the next partial-refund number - once: of two administrators
     * refunding the same order at the same moment, one gets it, the other is
     * told to look again.
     */
    async claimPartialRefundSeq(orderId: Ref, current: number): Promise<number | null> {
        const filter: FilterQuery<IOrder> = current === 0 ? { _id: oid(orderId), $or: [{ partialRefundSeq: { $exists: false } }, { partialRefundSeq: 0 }] } : { _id: oid(orderId), partialRefundSeq: current };
        const claimed = await Order.findOneAndUpdate(filter, { $set: { partialRefundSeq: current + 1 } }, { new: true }).lean();
        return claimed ? current + 1 : null;
    },

    async addPartialRefund(orderId: Ref, entry: IPartialRefund, paymentStatus?: "refunded"): Promise<OrderRecord | null> {
        const updated = await Order.findOneAndUpdate(
            { _id: oid(orderId) },
            { $push: { partialRefunds: entry }, ...(paymentStatus ? { $set: { paymentStatus } } : {}), $inc: { __v: 1 } },
            { new: true }
        ).lean();
        return updated ? asOrder(updated) : null;
    },

    async findByPartialRefundId(refundId: string): Promise<OrderRecord | null> {
        const found = await Order.findOne({ "partialRefunds.refundId": refundId }).lean();
        return found ? asOrder(found) : null;
    },

    /** Rewrites the list after Stripe changed one refund's state (no positional updates: the whole list, guarded by the version). */
    async replacePartialRefunds(order: OrderRecord, refunds: IPartialRefund[], paymentStatus?: "paid" | "refunded"): Promise<OrderRecord | null> {
        const updated = await Order.findOneAndUpdate(
            { _id: oid(order._id), __v: order.__v ?? 0 },
            { $set: { partialRefunds: refunds, ...(paymentStatus ? { paymentStatus } : {}) }, $inc: { __v: 1 } },
            { new: true }
        ).lean();
        return updated ? asOrder(updated) : null;
    },

    /* ------------------------------------------------------------- groups */

    /** Every order of one group checkout, in basket order. */
    async findGroup(groupId: Ref): Promise<OrderRecord[]> {
        if (!Types.ObjectId.isValid(String(groupId))) return [];
        return asOrders(await Order.find({ "group.id": oid(groupId) }).sort({ "group.index": 1 }).lean());
    },

    async setGroupPaymentRef(groupId: Ref, ref: string): Promise<void> {
        await Order.updateMany({ "group.id": oid(groupId) }, { $set: { groupPaymentRef: ref } });
    },

    /** Removes the unpaid card checkouts of a group whose payment could not even start. */
    async deleteUnpaidGroup(groupId: Ref): Promise<void> {
        await Order.deleteMany({ "group.id": oid(groupId), paymentMethod: "card", paymentStatus: "unpaid" });
    },

    /**
     * Takes back an order a group checkout wrote moments ago, before anyone was
     * told about it - another order of the same checkout could not be placed.
     */
    async deleteUnannounced(orderId: Ref): Promise<void> {
        await Order.deleteOne({ _id: oid(orderId), orderStatus: "pending" });
    },

    /** Cancels a group's unpaid card checkouts once Stripe says the payment expired. */
    async cancelUnpaidGroup(groupPaymentRef: string, at: Date): Promise<number> {
        const result = await Order.updateMany(
            { groupPaymentRef, paymentMethod: "card", paymentStatus: "unpaid", orderStatus: "pending" },
            { $set: { orderStatus: "cancelled", cancellation: { byRole: "system", reason: "Payment was not completed", at } }, $inc: { __v: 1 } }
        );
        return result.modifiedCount;
    },

    /* ------------------------------------------------- changes by the customer */

    /** Writes a customer's change - only while the order is still pending and nobody else changed it since it was read. */
    async applyEdit(order: OrderRecord, set: Record<string, unknown>, unset: string[] = []): Promise<OrderRecord | null> {
        const updated = await Order.findOneAndUpdate(
            { _id: oid(order._id), orderStatus: "pending", __v: order.__v ?? 0 },
            { $set: { ...set, editedAt: new Date() }, ...(unset.length ? { $unset: Object.fromEntries(unset.map((k) => [k, 1])) } : {}), $inc: { __v: 1, edits: 1 } },
            { new: true }
        ).lean();
        return updated ? asOrder(updated) : null;
    },

    /* ------------------------------------------------------ tips after delivery */

    /**
     * Opens a tip on a delivered order - only if it has none yet, or its last
     * card attempt has run out. One tip per order.
     */
    async claimAfterTip(orderId: Ref, userId: Ref, tip: IAfterTip, now: Date): Promise<OrderRecord | null> {
        const updated = await Order.findOneAndUpdate(
            {
                _id: oid(orderId),
                userId: oid(userId),
                orderStatus: "delivered",
                $or: [{ afterTip: { $exists: false } }, { afterTip: null }, { "afterTip.status": "pending", "afterTip.expiresAt": { $lt: now } }],
            },
            { $set: { afterTip: tip }, $inc: { __v: 1 } },
            { new: true }
        ).lean();
        return updated ? asOrder(updated) : null;
    },

    async setAfterTipSession(orderId: Ref, sessionId: string): Promise<void> {
        await Order.updateOne({ _id: oid(orderId), "afterTip.status": "pending" }, { $set: { "afterTip.sessionId": sessionId } });
    },

    /** Gives up an open tip - its payment could not start, or its session expired. */
    async dropAfterTip(orderId: Ref, sessionId?: string): Promise<OrderRecord | null> {
        const updated = await Order.findOneAndUpdate(
            { _id: oid(orderId), "afterTip.status": "pending", ...(sessionId ? { "afterTip.sessionId": sessionId } : {}) },
            { $unset: { afterTip: 1 }, $inc: { __v: 1 } },
            { new: true }
        ).lean();
        return updated ? asOrder(updated) : null;
    },

    /** Marks a tip paid - once: a card tip by its session, a wallet tip by its method. */
    async markAfterTipPaid(orderId: Ref, sessionId: string | null, paymentIntentId: string | undefined, at: Date, amount?: number): Promise<OrderRecord | null> {
        const updated = await Order.findOneAndUpdate(
            { _id: oid(orderId), "afterTip.status": "pending", ...(sessionId ? { "afterTip.sessionId": sessionId } : { "afterTip.method": "wallet" }) },
            { $set: { "afterTip.status": "paid", "afterTip.paidAt": at, ...(paymentIntentId ? { "afterTip.paymentIntentId": paymentIntentId } : {}), ...(amount !== undefined ? { "afterTip.amount": amount } : {}) }, $inc: { __v: 1 } },
            { new: true }
        ).lean();
        return updated ? asOrder(updated) : null;
    },

    async findByAfterTipSession(sessionId: string): Promise<OrderRecord | null> {
        const found = await Order.findOne({ "afterTip.sessionId": sessionId }).lean();
        return found ? asOrder(found) : null;
    },

    /* ---------------------------------------------------------- lifecycle */

    /**
     * Moves an order from `from` to `to`, appending one timeline entry and
     * applying `set`. Conditional on the status AND the version the caller
     * read: a concurrent change makes this return null rather than overwrite.
     */
    async transition(
        order: OrderRecord,
        to: OrderStatus,
        entry: ITimelineEntry,
        set: Record<string, unknown> = {},
        unset: string[] = []
    ): Promise<OrderRecord | null> {
        const updated = await Order.findOneAndUpdate(
            { _id: order._id, orderStatus: order.orderStatus, __v: order.__v ?? 0 },
            {
                $set: { ...set, orderStatus: to, timeline: [...(order.timeline ?? []), entry] },
                ...(unset.length ? { $unset: Object.fromEntries(unset.map((field) => [field, 1])) } : {}),
                $inc: { __v: 1 },
            },
            { new: true }
        ).lean();
        return updated ? asOrder(updated) : null;
    },

    /** Replaces (or removes) the driver without changing the status - versioned like a transition. */
    async setDelivery(order: OrderRecord, delivery: Record<string, unknown> | null): Promise<OrderRecord | null> {
        const updated = await Order.findOneAndUpdate(
            { _id: order._id, orderStatus: order.orderStatus, __v: order.__v ?? 0 },
            delivery ? { $set: { delivery }, $inc: { __v: 1 } } : { $unset: { delivery: 1 }, $inc: { __v: 1 } },
            { new: true }
        ).lean();
        return updated ? asOrder(updated) : null;
    },

    /* -------------------------------------------------------------- stock */

    /**
     * Reserves stock for one product atomically: the filter carries the whole
     * rule (exists, on the menu, enough left), so the check and the decrement
     * are one operation and two orders cannot both take the last one.
     */
    async reserveOne(productId: Ref, quantity: number): Promise<boolean> {
        const updated = await Product.findOneAndUpdate(
            { _id: oid(productId), available: true, quantity: { $gte: quantity } },
            { $inc: { quantity: -quantity } },
            { new: true }
        );
        return updated !== null;
    },

    /** Hands stock back - after a failed order, or when an order is cancelled. */
    async releaseOne(productId: Ref, quantity: number): Promise<void> {
        await Product.updateOne({ _id: oid(productId) }, { $inc: { quantity } });
    },

    async findProductStock(productId: Ref): Promise<{ name: string; quantity: number } | null> {
        const found = await Product.findById(oid(productId)).select("name quantity").lean();
        return found ? { name: found.name, quantity: found.quantity } : null;
    },
};

export type OrderRepository = typeof orderRepository;
