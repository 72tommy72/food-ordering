import { Document, Model, Schema, Types, model } from "mongoose";

/**
 * A customer's complaint about an order - something missing, wrong, cold,
 * late - and the conversation that settles it. One per order: everything
 * after the first report goes in its thread.
 */

export const ISSUE_CATEGORIES = ["missing_item", "wrong_item", "quality", "late", "damaged", "driver", "payment", "other"] as const;
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];

/** open -> in_review (someone answered) -> resolved | rejected. */
export const ISSUE_STATUSES = ["open", "in_review", "resolved", "rejected"] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];

/** How the customer is made whole: wallet credit, money back to the card, or nothing (an apology, a replacement arranged outside the app). */
export const RESOLUTION_TYPES = ["wallet_credit", "card_refund", "none"] as const;
export type ResolutionType = (typeof RESOLUTION_TYPES)[number];

/** Who bears the cost: the restaurant (booked against its balance) or the platform. */
export const COST_BEARERS = ["restaurant", "platform"] as const;
export type CostBearer = (typeof COST_BEARERS)[number];

export type IssueAuthorRole = "customer" | "vendor" | "admin";

/** A photo of the problem - on the report and on any message: at most 3 each. */
export const MAX_ISSUE_PHOTOS = 3;
export interface IssuePhoto {
    url: string;
    id: string;
}
const photoSchema = new Schema<IssuePhoto>({ url: { type: String, required: true }, id: { type: String, required: true } }, { _id: false });
const photos = { type: [photoSchema], default: [], validate: { validator: (v: unknown[]) => v.length <= MAX_ISSUE_PHOTOS, message: `At most ${MAX_ISSUE_PHOTOS} photos` } };

export interface IIssueResolution {
    type: ResolutionType;
    amount: number;
    chargedTo: CostBearer;
    note?: string;
    byId: Types.ObjectId;
    at: Date;
    /** A card refund at Stripe. */
    refundId?: string;
    refundStatus?: "pending" | "succeeded" | "failed";
}

export interface IOrderIssue extends Document {
    orderId: Types.ObjectId;
    userId: Types.ObjectId;
    restaurantId: Types.ObjectId;
    branchId: Types.ObjectId;
    category: IssueCategory;
    description: string;
    /** The lines the complaint is about, when it is about particular items. */
    items: Array<{ productId: Types.ObjectId; name: string; quantity: number }>;
    photos: IssuePhoto[];
    status: IssueStatus;
    resolution?: IIssueResolution;
    /** Why it was turned down. */
    rejection?: { note: string; byId: Types.ObjectId; at: Date };
    lastMessageAt: Date;
    /** Each attempt to settle it gets its own money keys - a refund that failed can be settled again. */
    resolutionAttempts: number;
    createdAt: Date;
    updatedAt: Date;
}

const issueSchema = new Schema<IOrderIssue>(
    {
        orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true, unique: true },
        userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
        restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true },
        branchId: { type: Schema.Types.ObjectId, ref: "Branch", required: true },
        category: { type: String, enum: ISSUE_CATEGORIES, required: true },
        description: { type: String, required: true, trim: true, maxlength: 1000 },
        items: {
            type: [new Schema({ productId: { type: Schema.Types.ObjectId, required: true }, name: { type: String, required: true }, quantity: { type: Number, min: 1, required: true } }, { _id: false })],
            default: [],
        },
        photos,
        status: { type: String, enum: ISSUE_STATUSES, required: true, default: "open" },
        resolution: {
            type: new Schema(
                {
                    type: { type: String, enum: RESOLUTION_TYPES, required: true },
                    amount: { type: Number, min: 0, required: true },
                    chargedTo: { type: String, enum: COST_BEARERS, required: true },
                    note: { type: String, trim: true, maxlength: 500 },
                    byId: { type: Schema.Types.ObjectId, ref: "User", required: true },
                    at: { type: Date, required: true },
                    refundId: { type: String },
                    refundStatus: { type: String, enum: ["pending", "succeeded", "failed"] },
                },
                { _id: false }
            ),
            required: false,
        },
        rejection: {
            type: new Schema({ note: { type: String, trim: true, maxlength: 500, required: true }, byId: { type: Schema.Types.ObjectId, required: true }, at: { type: Date, required: true } }, { _id: false }),
            required: false,
        },
        lastMessageAt: { type: Date, required: true, default: () => new Date() },
        resolutionAttempts: { type: Number, required: true, default: 0 },
    },
    { timestamps: true }
);

issueSchema.index({ userId: 1, createdAt: -1 });
issueSchema.index({ restaurantId: 1, status: 1, lastMessageAt: -1 });
issueSchema.index({ status: 1, lastMessageAt: -1 });
issueSchema.index({ "resolution.refundId": 1 }, { sparse: true });

export const OrderIssue: Model<IOrderIssue> = model<IOrderIssue>("OrderIssue", issueSchema);

/** One message in an issue's thread. */
export interface IIssueMessage extends Document {
    issueId: Types.ObjectId;
    authorId: Types.ObjectId;
    authorRole: IssueAuthorRole;
    /** May be empty when the message is photos only. */
    body: string;
    photos: IssuePhoto[];
    at: Date;
}

const messageSchema = new Schema<IIssueMessage>(
    {
        issueId: { type: Schema.Types.ObjectId, ref: "OrderIssue", required: true },
        authorId: { type: Schema.Types.ObjectId, ref: "User", required: true },
        authorRole: { type: String, enum: ["customer", "vendor", "admin"], required: true },
        body: { type: String, default: "", trim: true, maxlength: 1000 },
        photos,
        at: { type: Date, required: true, default: () => new Date() },
    },
    { versionKey: false }
);

messageSchema.index({ issueId: 1, at: 1 });

export const IssueMessage: Model<IIssueMessage> = model<IIssueMessage>("IssueMessage", messageSchema);
