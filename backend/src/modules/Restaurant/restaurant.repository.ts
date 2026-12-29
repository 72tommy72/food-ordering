import { FilterQuery, Types } from "mongoose";
import { Branch, IRestaurant, Restaurant } from "./restaurant.model";
import { Product } from "../Product/product.model";
import {
    AddressInput,
    BranchCreateAttributes,
    BranchUpdateAttributes,
    Cuisine,
    ImageRef,
    ListRestaurantsQuery,
    OpeningHoursEntry,
    RestaurantCreateAttributes,
    RestaurantUpdateAttributes,
} from "./restaurant.types";
import { Page, buildPaginationMeta, skipFor } from "../../common/http/pagination";
import { containsPattern } from "../Search/search.query";

/**
 * The only Restaurant layer that talks to Mongoose.
 *
 * It reaches into Product for exactly one thing - counting the products a branch
 * still owns, so a branch cannot be deleted out from under a live menu. That is
 * the same shape as `productRepository.countByCategory`, which Category already
 * uses to protect the other end of its relationship, and the coupling is named
 * here rather than disguised.
 *
 * Vendor ownership is a FILTER, never a check the caller could forget. A vendor
 * asking for somebody else's restaurant does not match, so the API answers 404
 * and cannot leak "this exists but is not yours" - the rule Reviews established.
 */

export interface RestaurantRecord {
    _id: Types.ObjectId;
    name: string;
    nameAr?: string | null;
    slug: string;
    description?: string;
    descriptionAr?: string | null;
    highlights?: Array<{ icon?: string; title: string; titleAr?: string | null; text?: string; textAr?: string | null }>;
    logo?: ImageRef;
    cover?: ImageRef;
    cuisines: Cuisine[];
    ownerId?: Types.ObjectId;
    isActive: boolean;
    commissionRate?: number | null;
    ratingAverage?: number;
    ratingCount?: number;
    serviceRatingAverage?: number;
    serviceRatingCount?: number;
    serviceRatingStars?: number[];
    createdAt: Date;
    updatedAt: Date;
}

export interface BranchRecord {
    _id: Types.ObjectId;
    restaurantId: Types.ObjectId;
    name: string;
    nameAr?: string | null;
    address: AddressInput;
    phone: string;
    openingHours: OpeningHoursEntry[];
    isAcceptingOrders: boolean;
    offersPickup?: boolean;
    preparationMinutes: number;
    servesZones: Types.ObjectId[];
    createdAt: Date;
    updatedAt: Date;
}

const asRestaurant = (doc: unknown): RestaurantRecord => doc as RestaurantRecord;
const asRestaurants = (docs: unknown[]): RestaurantRecord[] => docs as RestaurantRecord[];
const asBranch = (doc: unknown): BranchRecord => doc as BranchRecord;
const asBranches = (docs: unknown[]): BranchRecord[] => docs as BranchRecord[];

const oid = (value: Types.ObjectId | string) => new Types.ObjectId(String(value));

/** Newest first, `_id` last so equal timestamps page deterministically. */
const NEWEST_FIRST = { createdAt: -1, _id: -1 } as const;

const SORTS = {
    newest: NEWEST_FIRST,
    rating: { ratingAverage: -1, ratingCount: -1, _id: -1 },
    name: { name: 1, _id: 1 },
} as const;

/** A vendor sees only their own; an administrator sees everything. */
const ownershipFilter = (ownerId?: string): FilterQuery<IRestaurant> =>
    ownerId ? { ownerId: oid(ownerId) } : {};

export const restaurantRepository = {
    async create(attributes: RestaurantCreateAttributes): Promise<RestaurantRecord> {
        const created = await Restaurant.create({
            ...attributes,
            ...(attributes.ownerId ? { ownerId: oid(attributes.ownerId) } : {}),
            createdBy: oid(attributes.createdBy),
        });
        return asRestaurant(created.toObject());
    },

    async findById(id: string, ownerId?: string): Promise<RestaurantRecord | null> {
        if (!Types.ObjectId.isValid(id)) return null;
        const found = await Restaurant.findOne({ _id: oid(id), ...ownershipFilter(ownerId) }).lean();
        return found ? asRestaurant(found) : null;
    },

    /** The public read: only a listed restaurant exists for customers. */
    async findActiveById(id: string): Promise<RestaurantRecord | null> {
        if (!Types.ObjectId.isValid(id)) return null;
        const found = await Restaurant.findOne({ _id: oid(id), isActive: true }).lean();
        return found ? asRestaurant(found) : null;
    },

    async existsById(id: string): Promise<boolean> {
        if (!Types.ObjectId.isValid(id)) return false;
        return (await Restaurant.exists({ _id: oid(id) })) !== null;
    },

    async countRestaurants(onlyListed = false): Promise<number> {
        return Restaurant.countDocuments(onlyListed ? { isActive: true } : {});
    },

    async slugExists(slug: string): Promise<boolean> {
        return (await Restaurant.exists({ slug })) !== null;
    },

    async findPage(query: ListRestaurantsQuery, onlyIds?: string[]): Promise<Page<RestaurantRecord>> {
        const filter: FilterQuery<IRestaurant> = { ...ownershipFilter(query.ownerId) };
        // One value filters by membership; several have to all be on the
        // restaurant, so a food type and a kitchen can be picked together.
        const wanted: Cuisine[] = query.cuisines?.length ? query.cuisines : query.cuisine ? [query.cuisine] : [];
        if (wanted.length === 1) filter.cuisines = wanted[0];
        else if (wanted.length > 1) filter.cuisines = { $all: wanted };
        if (query.isActive !== undefined) filter.isActive = query.isActive;
        if (query.q) {
            const pattern = containsPattern(query.q);
            filter.$or = [{ name: pattern }, { nameAr: pattern }];
        }
        if (onlyIds) filter._id = { $in: onlyIds.map(oid) };

        const params = { page: query.page, limit: query.limit };
        const [docs, total] = await Promise.all([
            Restaurant.find(filter).sort(SORTS[query.sort ?? "newest"]).skip(skipFor(params)).limit(params.limit).lean(),
            Restaurant.countDocuments(filter),
        ]);
        return { items: asRestaurants(docs), meta: buildPaginationMeta(params, total) };
    },

    /** Every restaurant one owner holds. */
    async findOwnedBy(ownerId: string): Promise<RestaurantRecord[]> {
        return asRestaurants(await Restaurant.find({ ownerId: oid(ownerId) }).sort({ name: 1 }).lean());
    },

    /** Several restaurants by id, in one read - for lists that name them. */
    async findManyByIds(ids: Array<Types.ObjectId | string>): Promise<RestaurantRecord[]> {
        if (ids.length === 0) return [];
        return asRestaurants(await Restaurant.find({ _id: { $in: ids.map(oid) } }).lean());
    },

    async updateById(
        id: string,
        attributes: RestaurantUpdateAttributes,
        ownerId?: string
    ): Promise<RestaurantRecord | null> {
        const { ownerId: newOwner, ...rest } = attributes;
        const update: Record<string, unknown> = { $set: rest };
        if (newOwner === null) update.$unset = { ownerId: 1 };
        else if (newOwner !== undefined) (update.$set as Record<string, unknown>).ownerId = newOwner;

        const updated = await Restaurant.findOneAndUpdate(
            { _id: oid(id), ...ownershipFilter(ownerId) },
            update,
            { new: true, runValidators: true }
        ).lean();
        return updated ? asRestaurant(updated) : null;
    },

    async deleteById(id: string, ownerId?: string): Promise<RestaurantRecord | null> {
        const deleted = await Restaurant.findOneAndDelete({ _id: oid(id), ...ownershipFilter(ownerId) }).lean();
        return deleted ? asRestaurant(deleted) : null;
    },

    async countBranches(restaurantId: string): Promise<number> {
        return Branch.countDocuments({ restaurantId: oid(restaurantId) });
    },

    /* ------------------------------------------------------------ Branch --- */

    async createBranch(attributes: BranchCreateAttributes): Promise<BranchRecord> {
        const created = await Branch.create({
            ...attributes,
            restaurantId: oid(attributes.restaurantId),
            servesZones: attributes.servesZones.map(oid),
        });
        return asBranch(created.toObject());
    },

    async findBranchById(id: string): Promise<BranchRecord | null> {
        if (!Types.ObjectId.isValid(id)) return null;
        const found = await Branch.findById(oid(id)).lean();
        return found ? asBranch(found) : null;
    },

    async branchExists(id: string): Promise<boolean> {
        if (!Types.ObjectId.isValid(id)) return false;
        return (await Branch.exists({ _id: oid(id) })) !== null;
    },

    async findBranchesFor(restaurantId: string): Promise<BranchRecord[]> {
        const docs = await Branch.find({ restaurantId: oid(restaurantId) }).sort({ name: 1, _id: 1 }).lean();
        return asBranches(docs);
    },

    /** The branches of several restaurants in one read, for list pages. */
    async findBranchesForMany(restaurantIds: Array<Types.ObjectId | string>): Promise<BranchRecord[]> {
        if (restaurantIds.length === 0) return [];
        const docs = await Branch.find({ restaurantId: { $in: restaurantIds.map(oid) } })
            .sort({ name: 1, _id: 1 })
            .lean();
        return asBranches(docs);
    },

    async findBranchesByIds(ids: Array<Types.ObjectId | string>): Promise<BranchRecord[]> {
        if (ids.length === 0) return [];
        return asBranches(await Branch.find({ _id: { $in: ids.map(oid) } }).lean());
    },

    /**
     * A branch and the restaurant that owns it, so the service can check vendor
     * ownership without ever trusting a branch id on its own.
     */
    async findBranchWithRestaurant(
        id: string
    ): Promise<{ branch: BranchRecord; restaurant: RestaurantRecord } | null> {
        if (!Types.ObjectId.isValid(id)) return null;
        const branch = await Branch.findById(oid(id)).lean();
        if (!branch) return null;
        const restaurant = await Restaurant.findById(asBranch(branch).restaurantId).lean();
        if (!restaurant) return null;
        return { branch: asBranch(branch), restaurant: asRestaurant(restaurant) };
    },

    async updateBranchById(
        id: string,
        attributes: BranchUpdateAttributes | { openingHours: OpeningHoursEntry[] }
    ): Promise<BranchRecord | null> {
        const updated = await Branch.findOneAndUpdate(
            { _id: oid(id) },
            { $set: attributes },
            { new: true, runValidators: true }
        ).lean();
        return updated ? asBranch(updated) : null;
    },

    async deleteBranchById(id: string): Promise<BranchRecord | null> {
        const deleted = await Branch.findOneAndDelete({ _id: oid(id) }).lean();
        return deleted ? asBranch(deleted) : null;
    },

    /** Guards branch deletion, the way `countByCategory` guards category deletion. */
    async countProductsInBranch(branchId: string): Promise<number> {
        return Product.countDocuments({ branchId: oid(branchId) });
    },

    /**
     * Every branch a vendor owns, as ids, through the one relationship that
     * defines ownership: Restaurant.ownerId -> Branch.restaurantId.
     *
     * This is the SCOPE the operator-facing order and report reads are filtered
     * by. It is resolved from these two collections and never from anything the
     * caller sent, which is what makes "a vendor cannot see another vendor's
     * data by changing a branchId" a property of the query rather than of a
     * check. An owner with no restaurants gets an empty list, and an empty
     * `$in` matches nothing - the correct answer.
     */
    async findBranchIdsOwnedBy(ownerId: string): Promise<string[]> {
        const restaurants = await Restaurant.find({ ownerId: oid(ownerId) }).select("_id").lean();
        if (restaurants.length === 0) return [];

        const branches = await Branch.find({
            restaurantId: { $in: restaurants.map((restaurant) => restaurant._id) },
        })
            .select("_id")
            .lean();
        return branches.map((branch) => String(branch._id));
    },

    /** Every branch of these restaurants, as ids - a vendor's scope once their restaurants are known. */
    async findBranchIdsOfRestaurants(restaurantIds: string[]): Promise<string[]> {
        const ids = restaurantIds.filter((id) => Types.ObjectId.isValid(id));
        if (ids.length === 0) return [];
        const branches = await Branch.find({ restaurantId: { $in: ids.map(oid) } }).select("_id").lean();
        return branches.map((branch) => String(branch._id));
    },

    /**
     * Every branch of every LISTED restaurant - the public's reach. Menus,
     * product lists and search are filtered by it, so unlisting a restaurant
     * hides its whole menu in one write.
     */
    async findListedBranchIds(): Promise<string[]> {
        const restaurants = await Restaurant.find({ isActive: true }).select("_id").lean();
        if (restaurants.length === 0) return [];
        const branches = await Branch.find({ restaurantId: { $in: restaurants.map((r) => r._id) } })
            .select("_id")
            .lean();
        return branches.map((branch) => String(branch._id));
    },

    /** Restaurants with at least one branch delivering into a zone. */
    async findRestaurantIdsServingZone(zoneId: string): Promise<string[]> {
        if (!Types.ObjectId.isValid(zoneId)) return [];
        const branches = await Branch.find({ servesZones: oid(zoneId) }).select("restaurantId").lean();
        return [...new Set(branches.map((b) => String(b.restaurantId)))];
    },

    /** Text search over listed restaurants; `condition` comes from Search's builders. */
    async search(condition: FilterQuery<IRestaurant>, params: { page: number; limit: number }): Promise<Page<RestaurantRecord>> {
        const filter: FilterQuery<IRestaurant> = { ...condition, isActive: true };
        const [docs, total] = await Promise.all([
            Restaurant.find(filter).sort(SORTS.rating).skip(skipFor(params)).limit(params.limit).lean(),
            Restaurant.countDocuments(filter),
        ]);
        return { items: asRestaurants(docs), meta: buildPaginationMeta(params, total) };
    },

    async setServiceRating(restaurantId: string, average: number, count: number, stars: number[]): Promise<void> {
        await Restaurant.updateOne({ _id: oid(restaurantId) }, { $set: { serviceRatingAverage: average, serviceRatingCount: count, serviceRatingStars: stars } });
    },

    async setRating(restaurantId: string, average: number, count: number): Promise<void> {
        await Restaurant.updateOne({ _id: oid(restaurantId) }, { $set: { ratingAverage: average, ratingCount: count } });
    },

    /** The owners of the restaurant a branch belongs to - who to notify about its orders. */
    async findOwnerIdOfBranch(branchId: string): Promise<string | null> {
        const pair = await this.findBranchWithRestaurant(branchId);
        return pair?.restaurant.ownerId ? String(pair.restaurant.ownerId) : null;
    },

    /** Name lookup for branch-level figures; ids in, `{ id -> name }` out. */
    async findBranchNames(branchIds: string[]): Promise<Map<string, string>> {
        const names = new Map<string, string>();
        if (branchIds.length === 0) return names;
        const docs = await Branch.find({ _id: { $in: branchIds.map(oid) } }).select("name").lean();
        for (const doc of docs) names.set(String(doc._id), (doc as { name: string }).name);
        return names;
    },
};

export type RestaurantRepository = typeof restaurantRepository;
