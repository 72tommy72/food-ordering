import mongoose, { Document, Model, Schema, Types, model } from "mongoose";

export interface IToken extends Document {
    /**
     * SHA-256 hex digest of the JWT - never the JWT itself. A copy of this
     * collection therefore contains no usable bearer token. See
     * `common/security/hash.ts`.
     */
    token: string;
    user: Types.ObjectId;
    isValid: boolean;
    agent?: string;
    expiredAt: Date;
    createdAt: Date;
    updatedAt: Date;
}

const tokenSchema = new Schema<IToken>(
    {
        token: { type: String, required: true, index: true },
        user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
        isValid: { type: Boolean, default: true },
        agent: String,
        // The moment the JWT itself expires. The TTL index below removes the row
        // then, so the session table cleans itself instead of growing forever.
        expiredAt: { type: Date, required: true },
    },
    { timestamps: true }
);

tokenSchema.index({ expiredAt: 1 }, { expireAfterSeconds: 0 });

export const Token: Model<IToken> =
    (mongoose.models.Token as Model<IToken>) || model<IToken>("Token", tokenSchema);

export { tokenSchema };
