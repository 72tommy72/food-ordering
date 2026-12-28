import { Document, Model, Schema, Types, model } from "mongoose";

/**
 * The conversation between a customer and the driver carrying their order -
 * "I'm at the gate", "third floor, the green door". One thread per order; the
 * restaurant and administrators can read it, only the two of them write.
 */

export type ChatSenderRole = "customer" | "driver";
export const MAX_CHAT_MESSAGES = 200;

export interface IOrderChatMessage extends Document {
    orderId: Types.ObjectId;
    senderId: Types.ObjectId;
    senderRole: ChatSenderRole;
    body: string;
    at: Date;
    /** When the other side first saw it. */
    readAt?: Date;
}

const chatSchema = new Schema<IOrderChatMessage>(
    {
        orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true },
        senderId: { type: Schema.Types.ObjectId, ref: "User", required: true },
        senderRole: { type: String, enum: ["customer", "driver"], required: true },
        body: { type: String, required: true, trim: true, maxlength: 500 },
        at: { type: Date, required: true, default: () => new Date() },
        readAt: { type: Date },
    },
    { versionKey: false }
);
chatSchema.index({ orderId: 1, at: 1 });
chatSchema.index({ senderId: 1 });

export const OrderChatMessage: Model<IOrderChatMessage> = model<IOrderChatMessage>("OrderChatMessage", chatSchema);
