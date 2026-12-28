import { Types } from "mongoose";
import { InvitationKind, RestaurantInvitation, RestaurantMember } from "./team.model";

/**
 * The only Team layer that talks to Mongoose: memberships and invitations.
 * Ownership itself stays on the restaurant (`Restaurant.ownerId`).
 */

export interface MemberRecord {
    _id: Types.ObjectId;
    restaurantId: Types.ObjectId;
    userId: Types.ObjectId;
    addedBy?: Types.ObjectId;
    createdAt: Date;
}

export interface InvitationRecord {
    _id: Types.ObjectId;
    restaurantId: Types.ObjectId;
    email: string;
    kind: InvitationKind;
    expiresAt: Date;
    invitedBy: Types.ObjectId;
    joinRequestId?: Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
}

const oid = (value: unknown) => new Types.ObjectId(String(value));
const valid = (value: unknown) => Types.ObjectId.isValid(String(value));
const asMembers = (docs: unknown[]) => docs as MemberRecord[];
const asInvitation = (doc: unknown) => doc as InvitationRecord;

/** Never select the digest back out: nothing above this layer needs it. */
const PUBLIC_INVITATION = "-codeDigest";

export const teamRepository = {
    /* ------------------------------------------------------------- members */

    /** False when the person is already on the team. */
    async addMember(restaurantId: string, userId: string, addedBy?: string): Promise<boolean> {
        try {
            await RestaurantMember.create({ restaurantId: oid(restaurantId), userId: oid(userId), ...(addedBy ? { addedBy: oid(addedBy) } : {}) });
            return true;
        } catch (error) {
            if ((error as { code?: number }).code === 11000) return false;
            throw error;
        }
    },

    async removeMember(restaurantId: string, userId: string): Promise<boolean> {
        if (!valid(restaurantId) || !valid(userId)) return false;
        return (await RestaurantMember.deleteOne({ restaurantId: oid(restaurantId), userId: oid(userId) })).deletedCount === 1;
    },

    async isMember(restaurantId: string, userId: string): Promise<boolean> {
        if (!valid(restaurantId) || !valid(userId)) return false;
        return (await RestaurantMember.exists({ restaurantId: oid(restaurantId), userId: oid(userId) })) !== null;
    },

    async membersOf(restaurantId: string): Promise<MemberRecord[]> {
        return asMembers(await RestaurantMember.find({ restaurantId: oid(restaurantId) }).sort({ createdAt: 1, _id: 1 }).lean());
    },

    async memberIdsOf(restaurantId: string): Promise<string[]> {
        const docs = await RestaurantMember.find({ restaurantId: oid(restaurantId) }).select("userId").lean();
        return docs.map((d) => String(d.userId));
    },

    /** The restaurants a person staffs (not the ones they own). */
    async restaurantIdsOf(userId: string): Promise<string[]> {
        if (!valid(userId)) return [];
        const docs = await RestaurantMember.find({ userId: oid(userId) }).select("restaurantId").lean();
        return docs.map((d) => String(d.restaurantId));
    },

    async countMembers(restaurantId: string): Promise<number> {
        return RestaurantMember.countDocuments({ restaurantId: oid(restaurantId) });
    },

    async removeAllForRestaurant(restaurantId: string): Promise<void> {
        await RestaurantMember.deleteMany({ restaurantId: oid(restaurantId) });
        await RestaurantInvitation.deleteMany({ restaurantId: oid(restaurantId) });
    },

    async removeAllForUser(userId: string, email?: string): Promise<void> {
        await RestaurantMember.deleteMany({ userId: oid(userId) });
        if (email) await RestaurantInvitation.deleteMany({ email: email.toLowerCase() });
    },

    /* --------------------------------------------------------- invitations */

    /**
     * Opens an invitation, or - for an address already invited to the same
     * restaurant in the same capacity - replaces its link and expiry, so the
     * old link stops working.
     */
    async saveInvitation(attributes: {
        restaurantId: string;
        email: string;
        kind: InvitationKind;
        codeDigest: string;
        expiresAt: Date;
        invitedBy: string;
        joinRequestId?: string;
    }): Promise<{ invitation: InvitationRecord; previous: { codeDigest: string; expiresAt: Date; invitedBy: Types.ObjectId } | null }> {
        const key = { restaurantId: oid(attributes.restaurantId), email: attributes.email.toLowerCase(), kind: attributes.kind };
        const fields = {
            codeDigest: attributes.codeDigest,
            expiresAt: attributes.expiresAt,
            invitedBy: oid(attributes.invitedBy),
            ...(attributes.joinRequestId ? { joinRequestId: oid(attributes.joinRequestId) } : {}),
        };
        for (let attempt = 0; attempt < 2; attempt += 1) {
            // The previous link's digest comes back, so a send that fails can put it back.
            const before = await RestaurantInvitation.findOneAndUpdate(key, { $set: fields }, { new: false }).lean();
            if (before) {
                const { codeDigest: _new, ...rest } = { ...before, ...fields };
                return { invitation: asInvitation(rest), previous: { codeDigest: before.codeDigest, expiresAt: before.expiresAt, invitedBy: before.invitedBy } };
            }
            try {
                const created = await RestaurantInvitation.create({ ...key, ...fields });
                const { codeDigest: _digest, ...rest } = created.toObject();
                return { invitation: asInvitation(rest), previous: null };
            } catch (error) {
                // Another request created it a moment ago: update that one instead.
                if ((error as { code?: number }).code !== 11000) throw error;
            }
        }
        throw new Error("Could not save the invitation");
    },

    /** Puts an invitation's earlier link back (its new email could not be sent). */
    async restoreInvitation(id: unknown, previous: { codeDigest: string; expiresAt: Date; invitedBy: Types.ObjectId }): Promise<void> {
        await RestaurantInvitation.updateOne({ _id: oid(id) }, { $set: previous });
    },

    async findInvitationByDigest(codeDigest: string): Promise<InvitationRecord | null> {
        const found = await RestaurantInvitation.findOne({ codeDigest }).select(PUBLIC_INVITATION).lean();
        return found ? asInvitation(found) : null;
    },

    /**
     * Takes the invitation behind a link out of circulation and returns it -
     * exactly once: of two requests racing with the same link, one gets it.
     */
    async consumeInvitation(codeDigest: string): Promise<InvitationRecord | null> {
        const taken = await RestaurantInvitation.findOneAndDelete({ codeDigest }).select(PUBLIC_INVITATION).lean();
        return taken ? asInvitation(taken) : null;
    },

    async invitationsOf(restaurantId: string): Promise<InvitationRecord[]> {
        const docs = await RestaurantInvitation.find({ restaurantId: oid(restaurantId) }).select(PUBLIC_INVITATION).sort({ createdAt: -1, _id: -1 }).lean();
        return docs.map(asInvitation);
    },

    async countOpenInvitations(restaurantId: string, kind: InvitationKind): Promise<number> {
        return RestaurantInvitation.countDocuments({ restaurantId: oid(restaurantId), kind, expiresAt: { $gt: new Date() } });
    },

    async deleteInvitation(id: string, restaurantId: string): Promise<InvitationRecord | null> {
        if (!valid(id)) return null;
        const deleted = await RestaurantInvitation.findOneAndDelete({ _id: oid(id), restaurantId: oid(restaurantId) }).select(PUBLIC_INVITATION).lean();
        return deleted ? asInvitation(deleted) : null;
    },

    async findOpenOwnerInvitation(restaurantId: string): Promise<InvitationRecord | null> {
        const found = await RestaurantInvitation.findOne({ restaurantId: oid(restaurantId), kind: "owner" }).select(PUBLIC_INVITATION).lean();
        return found ? asInvitation(found) : null;
    },
};

export type TeamRepository = typeof teamRepository;
