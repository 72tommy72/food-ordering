import { Types } from "mongoose";
import { MenuSection } from "./section.model";
import { Product } from "../Product/product.model";

export interface SectionRecord {
    _id: Types.ObjectId;
    restaurantId: Types.ObjectId;
    name: string;
    nameAr?: string | null;
    sortOrder: number;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
}

const oid = (v: unknown) => new Types.ObjectId(String(v));

export const sectionRepository = {
    async listFor(restaurantId: string, activeOnly: boolean): Promise<SectionRecord[]> {
        return (await MenuSection.find({ restaurantId: oid(restaurantId), ...(activeOnly ? { isActive: true } : {}) })
            .sort({ sortOrder: 1, name: 1 })
            .lean()) as unknown as SectionRecord[];
    },

    async findById(id: string): Promise<SectionRecord | null> {
        if (!Types.ObjectId.isValid(id)) return null;
        return (await MenuSection.findById(oid(id)).lean()) as SectionRecord | null;
    },

    async count(restaurantId: string): Promise<number> {
        return MenuSection.countDocuments({ restaurantId: oid(restaurantId) });
    },

    /** Null when the restaurant already has a section of that name. */
    async create(attributes: { restaurantId: string; name: string; nameAr?: string | null; sortOrder: number; isActive?: boolean }): Promise<SectionRecord | null> {
        try {
            return (await MenuSection.create({ ...attributes, restaurantId: oid(attributes.restaurantId) })).toObject() as unknown as SectionRecord;
        } catch (error) {
            if ((error as { code?: number }).code === 11000) return null;
            throw error;
        }
    },

    async update(id: string, set: Record<string, unknown>): Promise<SectionRecord | "taken" | null> {
        try {
            return (await MenuSection.findByIdAndUpdate(oid(id), { $set: set }, { new: true, runValidators: true }).lean()) as SectionRecord | null;
        } catch (error) {
            if ((error as { code?: number }).code === 11000) return "taken";
            throw error;
        }
    },

    async setOrder(restaurantId: string, orderedIds: string[]): Promise<void> {
        for (const [index, id] of orderedIds.entries()) {
            await MenuSection.updateOne({ _id: oid(id), restaurantId: oid(restaurantId) }, { $set: { sortOrder: index } });
        }
    },

    /** Removes the section and takes it off every product that used it. */
    async remove(id: string): Promise<number> {
        const moved = await Product.updateMany({ sectionId: oid(id) }, { $unset: { sectionId: 1 } });
        await MenuSection.deleteOne({ _id: oid(id) });
        return moved.modifiedCount;
    },

    async removeAllFor(restaurantId: string): Promise<void> {
        await MenuSection.deleteMany({ restaurantId: oid(restaurantId) });
    },
};
