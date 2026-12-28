import { Document, Model, Schema, Types, model } from "mongoose";

/**
 * An in-app notification: one row per recipient. Written by the platform when
 * something happens to an order the recipient cares about; read and marked
 * read by the recipient. Stored text is display-ready, so a client renders a
 * list without joining anything.
 */
/** One language's rendering of a notification. */
export interface NotificationText {
    title: string;
    body: string;
}

export interface INotification extends Document {
    userId: Types.ObjectId;
    type: string;
    /** The recipient's language at the time it was written (kept for push and mail). */
    title: string;
    body: string;
    /**
     * The same sentence in both languages, so the in-app feed follows the
     * language the reader is using now rather than the one stored at write time.
     */
    translations?: { ar?: NotificationText; en?: NotificationText };
    data: { orderId?: string; orderNumber?: string; status?: string; entryId?: string; amount?: number; issueId?: string; restaurantId?: string };
    readAt?: Date;
    createdAt: Date;
}

const notificationSchema = new Schema<INotification>(
    {
        userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
        type: { type: String, required: true },
        title: { type: String, required: true, maxlength: 120 },
        body: { type: String, required: true, maxlength: 400 },
        translations: {
            type: new Schema(
                {
                    ar: new Schema({ title: String, body: String }, { _id: false }),
                    en: new Schema({ title: String, body: String }, { _id: false }),
                },
                { _id: false }
            ),
            required: false,
        },
        data: {
            type: new Schema({ orderId: String, orderNumber: String, status: String, entryId: String, amount: Number, issueId: String, restaurantId: String }, { _id: false }),
            default: {},
        },
        readAt: { type: Date },
    },
    { timestamps: { createdAt: true, updatedAt: false } }
);

// A recipient's feed, newest first; the unread badge counts the same index.
notificationSchema.index({ userId: 1, createdAt: -1 });
// Kept for 90 days - a feed, not an archive.
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

export const Notification: Model<INotification> = model<INotification>("Notification", notificationSchema);
