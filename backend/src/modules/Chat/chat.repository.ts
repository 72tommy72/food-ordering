import { Types } from "mongoose";
import { ChatSenderRole, MAX_CHAT_MESSAGES, OrderChatMessage } from "./chat.model";

export interface ChatMessageRecord {
    _id: Types.ObjectId;
    orderId: Types.ObjectId;
    senderId: Types.ObjectId;
    senderRole: ChatSenderRole;
    body: string;
    at: Date;
    readAt?: Date;
}

const oid = (v: unknown) => new Types.ObjectId(String(v));
const other = (role: ChatSenderRole): ChatSenderRole => (role === "customer" ? "driver" : "customer");

export const chatRepository = {
    async add(orderId: unknown, senderId: string, senderRole: ChatSenderRole, body: string): Promise<ChatMessageRecord> {
        return (await OrderChatMessage.create({ orderId: oid(orderId), senderId: oid(senderId), senderRole, body, at: new Date() })).toObject() as unknown as ChatMessageRecord;
    },

    async thread(orderId: unknown): Promise<ChatMessageRecord[]> {
        return (await OrderChatMessage.find({ orderId: oid(orderId) }).sort({ at: 1, _id: 1 }).limit(MAX_CHAT_MESSAGES).lean()) as unknown as ChatMessageRecord[];
    },

    async count(orderId: unknown): Promise<number> {
        return OrderChatMessage.countDocuments({ orderId: oid(orderId) });
    },

    /** The reader has seen everything the other side sent. */
    async markRead(orderId: unknown, reader: ChatSenderRole): Promise<void> {
        await OrderChatMessage.updateMany({ orderId: oid(orderId), senderRole: other(reader), readAt: { $exists: false } }, { $set: { readAt: new Date() } });
    },

    async countUnread(orderId: unknown, reader: ChatSenderRole): Promise<number> {
        return OrderChatMessage.countDocuments({ orderId: oid(orderId), senderRole: other(reader), readAt: { $exists: false } });
    },

    /** Account deletion: what the person wrote goes; that a conversation happened stays. */
    async scrubSender(userId: string): Promise<void> {
        await OrderChatMessage.updateMany({ senderId: oid(userId) }, { $set: { body: "[deleted]" } });
    },
};
