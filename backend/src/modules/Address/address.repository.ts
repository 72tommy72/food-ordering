import { Types } from "mongoose";
import { Address } from "./address.model";
import { Branch, Restaurant } from "../Restaurant/restaurant.model";
import { AddressLabel, GeoPoint } from "./address.types";

/**
 * The only Address layer that talks to Mongoose. Every read and write is
 * filtered by `userId`, so one customer's address id is simply not found in
 * another customer's book.
 */

export interface AddressRecord {
    _id: Types.ObjectId;
    userId: Types.ObjectId;
    label: AddressLabel;
    title?: string;
    line1: string;
    building?: string;
    floor?: string;
    apartment?: string;
    area?: string;
    areaAr?: string;
    city: string;
    cityAr?: string;
    zoneId: Types.ObjectId;
    phone?: string;
    notes?: string;
    location?: GeoPoint;
    isDefault: boolean;
    createdAt: Date;
    updatedAt: Date;
}

export interface AddressWriteAttributes {
    label?: AddressLabel;
    title?: string;
    line1?: string;
    building?: string;
    floor?: string;
    apartment?: string;
    area?: string;
    city?: string;
    zoneId?: Types.ObjectId;
    phone?: string;
    notes?: string;
    location?: GeoPoint;
    isDefault?: boolean;
}

const asAddress = (doc: unknown): AddressRecord => doc as AddressRecord;
const oid = (value: string | Types.ObjectId) => new Types.ObjectId(String(value));
const DEFAULT_THEN_NEWEST = { isDefault: -1, createdAt: -1, _id: -1 } as const;

export const addressRepository = {
    /** An account's whole address book - on deleting the account. */
    async deleteAllFor(userId: string): Promise<void> {
        await Address.deleteMany({ userId: oid(userId) });
    },

    async listFor(userId: string): Promise<AddressRecord[]> {
        return (await Address.find({ userId: oid(userId) }).sort(DEFAULT_THEN_NEWEST).lean()).map(asAddress);
    },

    async countFor(userId: string): Promise<number> {
        return Address.countDocuments({ userId: oid(userId) });
    },

    async findOwned(userId: string, id: string): Promise<AddressRecord | null> {
        if (!Types.ObjectId.isValid(id)) return null;
        const found = await Address.findOne({ _id: oid(id), userId: oid(userId) }).lean();
        return found ? asAddress(found) : null;
    },

    /** The default address, or - if none is flagged - the newest one. */
    async findDefault(userId: string): Promise<AddressRecord | null> {
        const found = await Address.findOne({ userId: oid(userId) }).sort(DEFAULT_THEN_NEWEST).lean();
        return found ? asAddress(found) : null;
    },

    async create(userId: string, attributes: AddressWriteAttributes): Promise<AddressRecord> {
        const created = await Address.create({ ...attributes, userId: oid(userId) });
        return asAddress(created.toObject());
    },

    async updateOwned(
        userId: string,
        id: string,
        set: AddressWriteAttributes,
        unset: string[] = []
    ): Promise<AddressRecord | null> {
        const update: Record<string, unknown> = {};
        if (Object.keys(set).length) update.$set = set;
        if (unset.length) update.$unset = Object.fromEntries(unset.map((k) => [k, 1]));
        const updated = await Address.findOneAndUpdate({ _id: oid(id), userId: oid(userId) }, update, {
            new: true,
            runValidators: true,
        }).lean();
        return updated ? asAddress(updated) : null;
    },

    /** Clears the flag on every OTHER address of the user. */
    async clearDefaultExcept(userId: string, keepId: string | Types.ObjectId): Promise<void> {
        await Address.updateMany(
            { userId: oid(userId), _id: { $ne: oid(keepId) }, isDefault: true },
            { $set: { isDefault: false } }
        );
    },

    async deleteOwned(userId: string, id: string): Promise<AddressRecord | null> {
        if (!Types.ObjectId.isValid(id)) return null;
        const deleted = await Address.findOneAndDelete({ _id: oid(id), userId: oid(userId) }).lean();
        return deleted ? asAddress(deleted) : null;
    },

    /** How many active restaurants have a branch taking orders for each zone (zone id -> count). */
    async restaurantsPerZone(zoneIds: string[]): Promise<Map<string, number>> {
        if (!zoneIds.length) return new Map();
        const ids = zoneIds.map(oid);
        const rows: { _id: Types.ObjectId; restaurants: Types.ObjectId[] }[] = await Branch.aggregate([
            { $match: { isAcceptingOrders: true, servesZones: { $in: ids } } },
            { $unwind: "$servesZones" },
            { $match: { servesZones: { $in: ids } } },
            { $group: { _id: "$servesZones", restaurants: { $addToSet: "$restaurantId" } } },
        ]);
        const active = new Set((await Restaurant.find({ _id: { $in: rows.flatMap((x) => x.restaurants) }, isActive: true }).select("_id").lean()).map((x) => String(x._id)));
        return new Map(rows.map((x) => [String(x._id), x.restaurants.filter((id) => active.has(String(id))).length]));
    },

    /** Promotes the newest remaining address after the default one was deleted. */
    async promoteNewest(userId: string): Promise<void> {
        const newest = await Address.findOne({ userId: oid(userId) }).sort({ createdAt: -1, _id: -1 }).select("_id").lean();
        if (newest) await Address.updateOne({ _id: newest._id }, { $set: { isDefault: true } });
    },
};

export type AddressRepository = typeof addressRepository;
