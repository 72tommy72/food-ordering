import { Document, Model, Schema, Types, model } from "mongoose";

/**
 * A restaurant's team.
 *
 * The OWNER is still `Restaurant.ownerId` - one account, the one that is paid
 * and that answers for the restaurant. STAFF are the other vendor accounts
 * that run it day to day (orders, menu, branch hours, complaints); they never
 * see money (finance, reports, coupons) and never manage the team.
 *
 * People join by INVITATION: an email with a one-time link. Only the link's
 * digest is stored, so a database read cannot be turned into a way in.
 */

export const INVITATION_KINDS = ["staff", "owner"] as const;
export type InvitationKind = (typeof INVITATION_KINDS)[number];

export interface IRestaurantMember extends Document {
    restaurantId: Types.ObjectId;
    userId: Types.ObjectId;
    addedBy?: Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
}

const memberSchema = new Schema<IRestaurantMember>(
    {
        restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true },
        userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
        addedBy: { type: Schema.Types.ObjectId, ref: "User" },
    },
    { timestamps: true }
);
// One membership per person per restaurant; "which restaurants is this person on" is the hot read.
memberSchema.index({ restaurantId: 1, userId: 1 }, { unique: true });
memberSchema.index({ userId: 1 });

export const RestaurantMember: Model<IRestaurantMember> = model<IRestaurantMember>("RestaurantMember", memberSchema);

export interface IRestaurantInvitation extends Document {
    restaurantId: Types.ObjectId;
    /** Lower-cased. Only an account signed in with this address can accept. */
    email: string;
    kind: InvitationKind;
    /** SHA-256 of the link's token - never the token. */
    codeDigest: string;
    expiresAt: Date;
    invitedBy: Types.ObjectId;
    /** Set when the invitation came from an approved request to join the platform. */
    joinRequestId?: Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
}

const invitationSchema = new Schema<IRestaurantInvitation>(
    {
        restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true },
        email: { type: String, required: true, lowercase: true, trim: true },
        kind: { type: String, enum: INVITATION_KINDS, required: true },
        codeDigest: { type: String, required: true, unique: true },
        expiresAt: { type: Date, required: true },
        invitedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
        joinRequestId: { type: Schema.Types.ObjectId, ref: "JoinRequest" },
    },
    { timestamps: true }
);
// One open invitation per address per restaurant and kind: inviting again sends a fresh link.
invitationSchema.index({ restaurantId: 1, email: 1, kind: 1 }, { unique: true });
// Expired links are swept 30 days after they lapse.
invitationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

export const RestaurantInvitation: Model<IRestaurantInvitation> = model<IRestaurantInvitation>("RestaurantInvitation", invitationSchema);
