import { FilterQuery, Types } from "mongoose";
import { DriverLocation, DriverProfile, IDriverProfile, Vehicle } from "./driver.model";
import { ListDriversQuery, ProfileUpdateAttributes } from "./driver.types";
import { Page, PaginationParams, buildPaginationMeta, skipFor } from "../../common/http/pagination";

/**
 * The only Driver layer that talks to Mongoose.
 *
 * Profiles are keyed by USER id throughout - the id an operator names when they
 * assign, and the id every order-side filter carries. The profile's own `_id`
 * is never published.
 */

/** The user behind a profile, as the rota shows them. */
export interface DriverUserRef {
    _id: Types.ObjectId;
    userName: string;
    email: string;
    role: string;
    phone?: string;
}

export interface DriverProfileRecord {
    _id: Types.ObjectId;
    /** The bare id, or the user when the read populated it. */
    userId: Types.ObjectId | DriverUserRef;
    isActive: boolean;
    onShift: boolean;
    vehicle?: Vehicle;
    shiftChangedAt?: Date;
    location?: DriverLocation;
    ratingAverage?: number;
    ratingCount?: number;
    ratingStars?: number[];
    createdAt: Date;
    updatedAt: Date;
}

const asProfile = (doc: unknown): DriverProfileRecord => doc as DriverProfileRecord;
const asProfiles = (docs: unknown[]): DriverProfileRecord[] => docs as DriverProfileRecord[];

const oid = (value: Types.ObjectId | string) => new Types.ObjectId(String(value));

/** What the rota needs to know about the person, and nothing else. */
const USER_FOR_ROTA = "userName email role phone";

export const driverRepository = {
    /**
     * The profile for a driver account, created on first sight.
     *
     * An upsert with `$setOnInsert`, so two first requests racing each other -
     * a driver opening the app on two devices - cannot create two profiles: the
     * unique index refuses the second insert and the update matches instead.
     * Existing values are never touched by this call.
     */
    async ensureProfile(userId: Types.ObjectId | string): Promise<DriverProfileRecord> {
        const profile = await DriverProfile.findOneAndUpdate(
            { userId: oid(userId) },
            { $setOnInsert: { userId: oid(userId), isActive: true, onShift: false } },
            { new: true, upsert: true }
        ).lean();
        return asProfile(profile);
    },

    async findByUserId(userId: Types.ObjectId | string): Promise<DriverProfileRecord | null> {
        const found = await DriverProfile.findOne({ userId: oid(userId) }).lean();
        return found ? asProfile(found) : null;
    },

    /** With the user resolved, for the driver's own profile screen. */
    async findByUserIdWithUser(userId: Types.ObjectId | string): Promise<DriverProfileRecord | null> {
        const found = await DriverProfile.findOne({ userId: oid(userId) })
            .populate("userId", USER_FOR_ROTA)
            .lean();
        return found ? asProfile(found) : null;
    },

    async updateByUserId(
        userId: Types.ObjectId | string,
        attributes: ProfileUpdateAttributes
    ): Promise<DriverProfileRecord | null> {
        const updated = await DriverProfile.findOneAndUpdate(
            { userId: oid(userId) },
            { $set: attributes as FilterQuery<IDriverProfile> },
            { new: true, runValidators: true }
        )
            .populate("userId", USER_FOR_ROTA)
            .lean();
        return updated ? asProfile(updated) : null;
    },

    /**
     * The administrator's switch. Deactivating also takes the driver OFF SHIFT,
     * in the same write: an inactive driver who was mid-shift must not reappear
     * on the rota the moment somebody reactivates them without their say.
     */
    async setActive(userId: Types.ObjectId | string, isActive: boolean): Promise<DriverProfileRecord | null> {
        const updated = await DriverProfile.findOneAndUpdate(
            { userId: oid(userId) },
            // A driver switched off stops being tracked, too.
            isActive
                ? { $set: { isActive } }
                : { $set: { isActive, onShift: false, shiftChangedAt: new Date() }, $unset: { location: 1 } },
            { new: true }
        )
            .populate("userId", USER_FOR_ROTA)
            .lean();
        return updated ? asProfile(updated) : null;
    },

    /**
     * Stores where an on-shift, active driver is. The rule is in the filter: a
     * driver who went off shift a moment ago does not get tracked again by a
     * late update. Timestamps are left alone - a location is not an edit.
     */
    async setLocation(userId: Types.ObjectId | string, location: DriverLocation): Promise<boolean> {
        const res = await DriverProfile.updateOne({ userId: oid(userId), isActive: true, onShift: true }, { $set: { location } }, { timestamps: false });
        return res.matchedCount > 0;
    },

    async setRating(userId: Types.ObjectId | string, average: number, count: number, stars: number[]): Promise<void> {
        await DriverProfile.updateOne({ userId: oid(userId) }, { $set: { ratingAverage: average, ratingCount: count, ratingStars: stars } }, { timestamps: false });
    },

    /** Forgets where the driver was - on going off shift. */
    async clearLocation(userId: Types.ObjectId | string): Promise<void> {
        await DriverProfile.updateOne({ userId: oid(userId) }, { $unset: { location: 1 } }, { timestamps: false });
    },

    /** Drivers dispatch may hand an order to: switched on, on shift, and on the map since `freshSince`. */
    async findDispatchable(freshSince: Date): Promise<Array<{ userId: string; location: DriverLocation }>> {
        const docs = await DriverProfile.find({ isActive: true, onShift: true, "location.at": { $gte: freshSince } }).select("userId location").lean();
        return docs.map((d) => ({ userId: String(d.userId), location: d.location as DriverLocation }));
    },

    /** Last known locations, for tracking screens. */
    async locationsFor(userIds: Array<Types.ObjectId | string>): Promise<Map<string, DriverLocation>> {
        if (userIds.length === 0) return new Map();
        const docs = await DriverProfile.find({ userId: { $in: userIds.map(oid) }, location: { $exists: true } }).select("userId location").lean();
        return new Map(docs.map((d) => [String(d.userId), d.location as DriverLocation]));
    },

    /** The rota, one page at a time, on-shift drivers first. */
    /** Active drivers on shift right now - the dashboard's "available" number. */
    async countOnShift(): Promise<number> {
        return DriverProfile.countDocuments({ isActive: true, onShift: true });
    },

    async findPage(query: ListDriversQuery): Promise<Page<DriverProfileRecord>> {
        const filter: FilterQuery<IDriverProfile> = {};
        if (query.onShift !== undefined) filter.onShift = query.onShift;
        if (query.isActive !== undefined) filter.isActive = query.isActive;

        const pagination: PaginationParams = { page: query.page, limit: query.limit };

        const [docs, total] = await Promise.all([
            DriverProfile.find(filter)
                .populate("userId", USER_FOR_ROTA)
                // `_id` last so two profiles created in the same millisecond page
                // deterministically.
                .sort({ onShift: -1, isActive: -1, createdAt: 1, _id: 1 })
                .skip(skipFor(pagination))
                .limit(pagination.limit)
                .lean(),
            DriverProfile.countDocuments(filter),
        ]);

        return { items: asProfiles(docs), meta: buildPaginationMeta(pagination, total) };
    },
};

export type DriverRepository = typeof driverRepository;
