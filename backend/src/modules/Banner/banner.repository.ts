import { FilterQuery, Types } from "mongoose";
import { Banner, BannerLinkType, IBanner } from "./banner.model";
import { BannerStatus, ManageBannersQuery } from "./banner.types";
import { Page, buildPaginationMeta, skipFor } from "../../common/http/pagination";

export interface BannerRecord {
    _id: Types.ObjectId;
    title: string;
    titleAr?: string | null;
    subtitle?: string | null;
    subtitleAr?: string | null;
    image: { url: string; id: string };
    link: { type: BannerLinkType; target?: string };
    zoneIds: Types.ObjectId[];
    everywhere: boolean;
    startsAt: Date;
    endsAt?: Date;
    isActive: boolean;
    sortOrder: number;
    createdAt: Date;
    updatedAt: Date;
}

export interface BannerAttributes {
    title?: string;
    titleAr?: string | null;
    subtitle?: string | null;
    subtitleAr?: string | null;
    image?: { url: string; id: string };
    link?: { type: BannerLinkType; target?: string };
    zoneIds?: string[];
    startsAt?: Date;
    endsAt?: Date | null;
    isActive?: boolean;
    sortOrder?: number;
    createdBy?: string;
}

const asRecord = (doc: unknown): BannerRecord => doc as BannerRecord;
const asRecords = (docs: unknown[]): BannerRecord[] => docs as BannerRecord[];
const oid = (v: unknown) => new Types.ObjectId(String(v));

/** Plain attributes -> what the document stores. `endsAt: null` becomes an unset. */
function toDocument(attributes: BannerAttributes): { set: Record<string, unknown>; unset: Record<string, 1> } {
    const { zoneIds, createdBy, endsAt, ...rest } = attributes;
    const set: Record<string, unknown> = { ...rest };
    const unset: Record<string, 1> = {};
    if (zoneIds !== undefined) {
        set.zoneIds = zoneIds.map(oid);
        set.everywhere = zoneIds.length === 0;
    }
    if (createdBy) set.createdBy = oid(createdBy);
    if (endsAt === null) unset.endsAt = 1;
    else if (endsAt !== undefined) set.endsAt = endsAt;
    return { set, unset };
}

/** The filter behind each managed status, at `now`. */
function statusFilter(status: BannerStatus, now: Date): FilterQuery<IBanner> {
    switch (status) {
        case "inactive":
            return { isActive: false };
        case "scheduled":
            return { isActive: true, startsAt: { $gt: now } };
        case "ended":
            return { isActive: true, endsAt: { $lt: now } };
        case "live":
            return { isActive: true, startsAt: { $lte: now }, $or: [{ endsAt: { $exists: false } }, { endsAt: { $gte: now } }] };
    }
}

export const bannerRepository = {
    async create(attributes: BannerAttributes): Promise<BannerRecord> {
        const { set } = toDocument(attributes);
        const created = await Banner.create(set);
        return asRecord(created.toObject());
    },

    async findById(id: string): Promise<BannerRecord | null> {
        if (!Types.ObjectId.isValid(id)) return null;
        return (await Banner.findById(oid(id)).lean()) as BannerRecord | null;
    },

    async updateById(id: string, attributes: BannerAttributes): Promise<BannerRecord | null> {
        const { set, unset } = toDocument(attributes);
        const update: Record<string, unknown> = {};
        if (Object.keys(set).length) update.$set = set;
        if (Object.keys(unset).length) update.$unset = unset;
        const updated = await Banner.findOneAndUpdate({ _id: oid(id) }, update, { new: true, runValidators: true }).lean();
        return updated ? asRecord(updated) : null;
    },

    async deleteById(id: string): Promise<BannerRecord | null> {
        return (await Banner.findOneAndDelete({ _id: oid(id) }).lean()) as BannerRecord | null;
    },

    async findPage(query: ManageBannersQuery, now = new Date()): Promise<Page<BannerRecord>> {
        const filter: FilterQuery<IBanner> = query.status ? statusFilter(query.status, now) : {};
        const params = { page: query.page, limit: query.limit };
        const [docs, total] = await Promise.all([
            Banner.find(filter).sort({ sortOrder: 1, createdAt: -1, _id: -1 }).skip(skipFor(params)).limit(params.limit).lean(),
            Banner.countDocuments(filter),
        ]);
        return { items: asRecords(docs), meta: buildPaginationMeta(params, total) };
    },

    /** Live now, and shown in this zone (or everywhere). Zone-less reads get only the everywhere banners. */
    async findLive(zoneId: string | undefined, now: Date, limit: number): Promise<BannerRecord[]> {
        const zones: FilterQuery<IBanner> = zoneId ? { $or: [{ everywhere: true }, { zoneIds: oid(zoneId) }] } : { everywhere: true };
        const docs = await Banner.find({
            isActive: true,
            startsAt: { $lte: now },
            $and: [{ $or: [{ endsAt: { $exists: false } }, { endsAt: { $gte: now } }] }, zones],
        })
            .sort({ sortOrder: 1, createdAt: -1, _id: -1 })
            .limit(limit)
            .lean();
        return asRecords(docs);
    },
};
