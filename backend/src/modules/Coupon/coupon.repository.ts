import { Types } from "mongoose";
import { Coupon } from "./coupon.model";
import {
    CouponCreateAttributes,
    CouponUpdateAttributes,
    DiscountType,
    RedemptionLimits,
} from "./coupon.types";

/**
 * The only Coupon layer that talks to Mongoose.
 *
 * This repository carries more weight than Product's or Reviews' because the
 * module's hardest rule - two redemption caps enforced without a race - is
 * expressed entirely as a query. `redeemFor` below is the whole of it, and
 * keeping it here is what lets the service state the rules in plain terms.
 *
 * Reads are `.lean()`, which for this schema is a decision with a consequence
 * worth naming: `usage` is a Mongoose `Map` on a hydrated document and a plain
 * object on a lean one, so `.get()` does not survive. Every layer above
 * therefore sees `Record<string, number>` and nothing calls `.get()` anywhere.
 */

/**
 * Callers hold user ids as ObjectIds (Cart and Order both do). Accepting either
 * form here is what lets the service stay free of Mongoose types while those two
 * modules keep compiling unchanged.
 */
export type UserRef = Types.ObjectId | string;

/**
 * A coupon's stable identity. Cart and Order both snapshot one so a redemption
 * can be handed back later even if the coupon has since been renamed.
 */
export type CouponRef = Types.ObjectId | string;

/** A coupon as it comes back from this repository: plain, `usage` as an object. */
export interface CouponRecord {
    _id: Types.ObjectId;
    code: string;
    discountType: DiscountType;
    discountValue: number;
    minAmount: number;
    expiresAt?: Date;
    isActive: boolean;
    maxUses: number | null;
    usedCount: number;
    maxUsesPerUser: number;
    usage: Record<string, number>;
    restaurantId?: Types.ObjectId | null;
    createdAt: Date;
    updatedAt: Date;
}

/**
 * `.lean()` types `usage` as Mongoose's Map wrapper rather than the plain object
 * it actually returns. This one cast, in one place, is that knowledge.
 */
const asRecord = (doc: unknown): CouponRecord => doc as CouponRecord;
const asRecords = (docs: unknown[]): CouponRecord[] => docs as CouponRecord[];

/** Codes are stored uppercase by the schema, so every lookup must match that form. */
const normalise = (code: string) => code.toUpperCase();

/** Dotted path to one user's counter inside the `usage` map. */
const usageKey = (userId: UserRef) => `usage.${String(userId)}`;

/** Filter fragment asserting the global cap still has room. `null` = unlimited. */
const globalRoom = (maxUses: number | null) => (maxUses === null ? {} : { usedCount: { $lt: maxUses } });

export const couponRepository = {
    async findAll(filter: { restaurantId?: string } = {}): Promise<CouponRecord[]> {
        return asRecords(await Coupon.find(filter.restaurantId ? { restaurantId: new Types.ObjectId(filter.restaurantId) } : {}).lean());
    },

    /** The coupons of these restaurants - a vendor's own. */
    async findForRestaurants(restaurantIds: string[]): Promise<CouponRecord[]> {
        if (restaurantIds.length === 0) return [];
        return asRecords(await Coupon.find({ restaurantId: { $in: restaurantIds.map((id) => new Types.ObjectId(id)) } }).sort({ createdAt: -1, _id: -1 }).lean());
    },

    async findById(id: string): Promise<CouponRecord | null> {
        const found = await Coupon.findById(id).lean();
        return found ? asRecord(found) : null;
    },

    /** Used by the redemption paths, which only ever care about live coupons. */
    async findActiveByCode(code: string): Promise<CouponRecord | null> {
        const found = await Coupon.findOne({ code: normalise(code), isActive: true }).lean();
        return found ? asRecord(found) : null;
    },

    async create(attributes: CouponCreateAttributes): Promise<CouponRecord> {
        const created = await Coupon.create(attributes);
        return asRecord(created.toObject());
    },

    async updateById(id: string, attributes: CouponUpdateAttributes): Promise<CouponRecord | null> {
        const updated = await Coupon.findByIdAndUpdate(id, attributes, {
            new: true,
            runValidators: true,
        }).lean();
        return updated ? asRecord(updated) : null;
    },

    async deleteById(id: string): Promise<CouponRecord | null> {
        const deleted = await Coupon.findByIdAndDelete(id).lean();
        return deleted ? asRecord(deleted) : null;
    },

    /**
     * Consumes one redemption for `userId`, or returns null if a cap is full.
     *
     * Every rule lives inside the update's own filter, so MongoDB evaluates them
     * and applies the `$inc` as ONE atomic document operation. Two simultaneous
     * checkouts cannot both pass a cap; a read-then-write check would let them,
     * which is the bug this shape exists to prevent.
     *
     * The `$or` is what makes a single operation possible. `{ $lt: n }` does not
     * match a field that does not exist, so a user redeeming for the first time
     * needs the `$exists: false` branch. Asking both questions in one filter is
     * not a stylistic choice: with two sequential attempts, two concurrent
     * first-time redemptions by a user entitled to both would each fail the
     * `$lt` attempt, then race on the `$exists` attempt, and the loser was told
     * the coupon was exhausted when it was not. Reproduced 12/12 before this.
     *
     * `isActive` guards both branches for the same reason - as two attempts it
     * only ever guarded the first-time one.
     */
    async redeemFor(
        couponId: string,
        userId: UserRef,
        limits: RedemptionLimits
    ): Promise<CouponRecord | null> {
        const key = usageKey(userId);
        const perUserRoom = [{ [key]: { $lt: limits.maxUsesPerUser } }, { [key]: { $exists: false } }];

        const bumped = await Coupon.findOneAndUpdate(
            { _id: couponId, isActive: true, ...globalRoom(limits.maxUses), $or: perUserRoom },
            { $inc: { usedCount: 1, [key]: 1 } },
            { new: true }
        ).lean();

        return bumped ? asRecord(bumped) : null;
    },

    /**
     * Hands one redemption back, and says whether it found one to hand back.
     *
     * Keyed by `_id`, not by code. A coupon's code is editable, so releasing by
     * code silently did nothing whenever an administrator had renamed the coupon
     * between the redemption and the compensating release - the use stayed
     * consumed forever and no caller could tell. Reproduced before this change.
     *
     * The `$gt: 0` guards keep a double release from driving either counter
     * negative, and are also why this can legitimately return false: a second
     * release of the same redemption matches nothing.
     */
    async releaseFor(couponId: CouponRef, userId: UserRef): Promise<boolean> {
        const key = usageKey(userId);
        const result = await Coupon.updateOne(
            { _id: couponId, [key]: { $gt: 0 }, usedCount: { $gt: 0 } },
            { $inc: { usedCount: -1, [key]: -1 } }
        );
        return result.modifiedCount > 0;
    },
};

export type CouponRepository = typeof couponRepository;
