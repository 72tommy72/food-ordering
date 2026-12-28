import { FilterQuery, Types } from "mongoose";
import { DeliveryZone, IDeliveryZone } from "./delivery.model";
import { ManageZonesQuery, ZoneInput, ZoneUpdateInput } from "./delivery.types";
import { Branch } from "../Restaurant/restaurant.model";
import { Page, PaginationParams, buildPaginationMeta, skipFor } from "../../common/http/pagination";
import { containsPattern } from "../Search/search.query";

/**
 * The only Delivery layer that talks to Mongoose. It reaches Branch for one
 * thing - whether any branch still serves a zone - so a zone cannot be deleted
 * out from under the branches that deliver into it.
 */

export interface ZoneRecord {
    _id: Types.ObjectId;
    name: string;
    nameAr?: string | null;
    city: string;
    cityAr?: string;
    fee: number;
    minimumOrder: number;
    etaMinutes: number;
    isActive: boolean;
    boundary?: Array<{ lat: number; lng: number }>;
    createdAt: Date;
    updatedAt: Date;
}

const asZone = (doc: unknown): ZoneRecord => doc as ZoneRecord;
const asZones = (docs: unknown[]): ZoneRecord[] => docs as ZoneRecord[];

const BY_CITY_THEN_NAME = { city: 1, name: 1, _id: 1 } as const;

export const deliveryRepository = {
    async findActive(city?: string): Promise<ZoneRecord[]> {
        const filter: FilterQuery<IDeliveryZone> = { isActive: true };
        if (city) filter.city = containsPattern(city);
        return asZones(await DeliveryZone.find(filter).sort(BY_CITY_THEN_NAME).lean());
    },

    async findPage(query: ManageZonesQuery): Promise<Page<ZoneRecord>> {
        const filter: FilterQuery<IDeliveryZone> = {};
        if (query.city) filter.city = containsPattern(query.city);
        if (query.isActive !== undefined) filter.isActive = query.isActive;
        const pagination: PaginationParams = { page: query.page, limit: query.limit };
        const [docs, total] = await Promise.all([
            DeliveryZone.find(filter).sort(BY_CITY_THEN_NAME).skip(skipFor(pagination)).limit(pagination.limit).lean(),
            DeliveryZone.countDocuments(filter),
        ]);
        return { items: asZones(docs), meta: buildPaginationMeta(pagination, total) };
    },

    async findById(id: string): Promise<ZoneRecord | null> {
        if (!Types.ObjectId.isValid(id)) return null;
        const found = await DeliveryZone.findById(new Types.ObjectId(id)).lean();
        return found ? asZone(found) : null;
    },

    /** Several zones in one read - for lists (address books, branch pages) that name them. */
    async findManyByIds(ids: Array<string | Types.ObjectId>): Promise<ZoneRecord[]> {
        const valid = ids.map(String).filter((id) => Types.ObjectId.isValid(id));
        if (valid.length === 0) return [];
        return asZones(await DeliveryZone.find({ _id: { $in: valid.map((id) => new Types.ObjectId(id)) } }).lean());
    },

    /** How many of the given ids name a zone that exists - used to validate a branch's list. */
    async countExisting(ids: string[]): Promise<number> {
        if (ids.length === 0) return 0;
        return DeliveryZone.countDocuments({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } });
    },

    async create(attributes: ZoneInput): Promise<ZoneRecord> {
        const { boundary, ...rest } = attributes;
        const created = await DeliveryZone.create({ ...rest, ...(boundary ? { boundary } : {}) });
        return asZone(created.toObject());
    },

    async updateById(id: string, attributes: ZoneUpdateInput): Promise<ZoneRecord | null> {
        const { boundary, ...set } = attributes;
        const updated = await DeliveryZone.findOneAndUpdate(
            { _id: new Types.ObjectId(id) },
            {
                $set: { ...set, ...(boundary ? { boundary } : {}) },
                ...(boundary === null ? { $unset: { boundary: 1 } } : {}),
            },
            { new: true, runValidators: true }
        ).lean();
        return updated ? asZone(updated) : null;
    },

    /** Every active zone that has an area drawn - the candidates for finding a zone from a pin. */
    async findActiveWithBoundary(): Promise<ZoneRecord[]> {
        const docs = asZones(await DeliveryZone.find({ isActive: true, boundary: { $exists: true } }).lean());
        return docs.filter((z) => (z.boundary?.length ?? 0) >= 3);
    },

    async deleteById(id: string): Promise<ZoneRecord | null> {
        const deleted = await DeliveryZone.findOneAndDelete({ _id: new Types.ObjectId(id) }).lean();
        return deleted ? asZone(deleted) : null;
    },

    /** How many branches serve each of these zones - one read for a page of zones. */
    async countBranchesServingMany(zoneIds: string[]): Promise<Map<string, number>> {
        const counts = new Map<string, number>(zoneIds.map((id) => [id, 0]));
        if (zoneIds.length === 0) return counts;
        const branches = await Branch.find({ servesZones: { $in: zoneIds.map((id) => new Types.ObjectId(id)) } }).select("servesZones").lean();
        for (const b of branches) for (const z of b.servesZones ?? []) if (counts.has(String(z))) counts.set(String(z), counts.get(String(z))! + 1);
        return counts;
    },

    async countBranchesServing(zoneId: string): Promise<number> {
        return Branch.countDocuments({ servesZones: new Types.ObjectId(zoneId) });
    },
};

export type DeliveryRepository = typeof deliveryRepository;
