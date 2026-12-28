import { Types } from "mongoose";
import { Cart, ICartCoupon, ICartLine } from "./cart.model";
import { AppError } from "../../common/errors/app-error";

/**
 * The only Cart layer that talks to Mongoose.
 *
 * Basket edits are read-modify-save on a hydrated document with whole-array
 * replacement (positional array updates and `$pull` are not applied by the
 * engine this project verifies against), guarded by optimistic concurrency so
 * a lost update becomes a 409 rather than a silent overwrite. The checkout lock
 * and the post-payment clear are single atomic updates with their condition in
 * the filter, and bump the version too, so a stale save cannot undo them.
 */

export type UserRef = Types.ObjectId | string;

export interface CartLineRecord {
    lineId: Types.ObjectId;
    productId: Types.ObjectId;
    branchId?: Types.ObjectId;
    name: string;
    quantity: number;
    selections: Array<{ groupId: Types.ObjectId; optionIds: Types.ObjectId[] }>;
    note?: string;
}

export interface CartRecord {
    _id: Types.ObjectId;
    userId: Types.ObjectId;
    branchId?: Types.ObjectId;
    items: CartLineRecord[];
    coupon?: ICartCoupon;
    revision: number;
    checkoutLockedUntil?: Date;
    createdAt: Date;
    updatedAt: Date;
}

export interface CartChanges {
    /** `null` removes the branch (an emptied basket belongs to no branch). */
    branchId?: Types.ObjectId | null;
    items?: CartLineRecord[];
    /** `null` removes the coupon. */
    coupon?: ICartCoupon | null;
}

const asRecord = (doc: unknown): CartRecord => doc as CartRecord;
const oid = (value: UserRef) => new Types.ObjectId(String(value));

const hydrate = (userId: UserRef) =>
    Cart.findOneAndUpdate(
        { userId: oid(userId) },
        { $setOnInsert: { userId: oid(userId), items: [], revision: 0 } },
        { new: true, upsert: true }
    );

const plain = (lines: CartLineRecord[]): ICartLine[] =>
    lines.map((l) => ({
        lineId: l.lineId,
        productId: l.productId,
        ...(l.branchId ? { branchId: l.branchId } : {}),
        name: l.name,
        quantity: l.quantity,
        selections: l.selections.map((s) => ({ groupId: s.groupId, optionIds: [...s.optionIds] })),
        ...(l.note ? { note: l.note } : {}),
    }));

export const cartRepository = {
    /** The caller's basket, created empty on first use (an atomic upsert, so parallel first reads cannot collide). */
    async loadForUser(userId: UserRef): Promise<CartRecord> {
        const cart = await hydrate(userId);
        return asRecord(cart!.toObject());
    },

    async findByUser(userId: UserRef): Promise<CartRecord | null> {
        const found = await Cart.findOne({ userId: oid(userId) }).lean();
        return found ? asRecord(found) : null;
    },

    /**
     * Applies basket changes as one versioned save and bumps the revision.
     *
     * `expectedRevision` is the revision the caller computed its changes from.
     * If the basket moved since, the changes are stale and are refused (409)
     * rather than written over someone else's - and the document version
     * guards the short window between this read and the save.
     */
    async update(userId: UserRef, changes: CartChanges, expectedRevision: number): Promise<CartRecord> {
        const cart = (await hydrate(userId))!;
        if (cart.checkoutLockedUntil && cart.checkoutLockedUntil.getTime() > Date.now()) {
            throw AppError.conflict("Your order is being placed - try again in a moment", "CHECKOUT_IN_PROGRESS");
        }
        if ((cart.revision ?? 0) !== expectedRevision) {
            throw AppError.conflict("Your basket was changed in another window. Refresh and try again.", "CONCURRENT_MODIFICATION");
        }
        if (changes.items !== undefined) cart.items = plain(changes.items) as never;
        if (changes.branchId === null) cart.branchId = undefined;
        else if (changes.branchId !== undefined) cart.branchId = changes.branchId;
        if (changes.coupon === null) cart.coupon = undefined;
        else if (changes.coupon !== undefined) cart.coupon = changes.coupon;
        cart.revision = (cart.revision ?? 0) + 1;
        await cart.save();
        return asRecord(cart.toObject());
    },

    /**
     * Takes the checkout lock, or answers null if another checkout holds it.
     * The lock expires on its own, so a crashed request cannot wedge a basket.
     */
    async claimCheckout(userId: UserRef, holdMs: number, token: string): Promise<CartRecord | null> {
        const now = new Date();
        const claimed = await Cart.findOneAndUpdate(
            {
                userId: oid(userId),
                $or: [{ checkoutLockedUntil: { $exists: false } }, { checkoutLockedUntil: null }, { checkoutLockedUntil: { $lt: now } }],
            },
            // The revision moves too, so an edit computed before the lock was
            // taken can no longer be saved over the basket being ordered.
            { $set: { checkoutLockedUntil: new Date(now.getTime() + holdMs), checkoutLockToken: token }, $inc: { __v: 1, revision: 1 } },
            { new: true }
        ).lean();
        return claimed ? asRecord(claimed) : null;
    },

    /** Releases the lock only if this checkout still holds it. */
    async releaseCheckout(userId: UserRef, token: string): Promise<void> {
        await Cart.updateOne({ userId: oid(userId), checkoutLockToken: token }, { $unset: { checkoutLockedUntil: 1, checkoutLockToken: 1 }, $inc: { __v: 1 } });
    },

    async deleteFor(userId: UserRef): Promise<void> {
        await Cart.deleteOne({ userId: oid(userId) });
    },

    /**
     * Empties the basket - only if it is still at `revision` when a revision is
     * given. Returns whether anything was cleared.
     */
    async clear(userId: UserRef, revision?: number): Promise<boolean> {
        const filter: Record<string, unknown> = { userId: oid(userId) };
        if (revision !== undefined) filter.revision = revision;
        const result = await Cart.updateOne(filter, {
            $set: { items: [] },
            $unset: { branchId: 1, coupon: 1, checkoutLockedUntil: 1, checkoutLockToken: 1 },
            $inc: { revision: 1, __v: 1 },
        });
        return result.modifiedCount > 0;
    },
};

export type CartRepository = typeof cartRepository;
