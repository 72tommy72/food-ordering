import { Document, Model, Schema, Types, model } from "mongoose";

export interface ICategory extends Document {
    name: string;
    /** The Arabic name, when written. */
    nameAr?: string | null;
    /** The interface used to say `userId` / `image: String`; the schema said
     *  `createdBy` / `image: { url, id }`. They now match the schema. */
    image?: { url?: string; id?: string };
    createdBy?: Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
}

const categorySchema = new Schema<ICategory>(
    {
        name: { type: String, required: true, unique: true, trim: true },
        nameAr: { type: String, trim: true, maxlength: 60, default: null },
        image: {
            url: { type: String },
            id: { type: String },
        },
        createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    },
    { timestamps: true }
);

export const Category: Model<ICategory> = model<ICategory>("Category", categorySchema);
