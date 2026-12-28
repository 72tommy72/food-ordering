import { containsPattern } from "../Search/search.query";
import { FilterQuery, Types } from "mongoose";
import { IProduct, Product } from "./product.model";
import {
    ListProductsQuery,
    OptionGroupInput,
    ProductCreateAttributes,
    ProductFilters,
    ProductSort,
    ProductUpdateAttributes,
} from "./product.types";
import { Page, PaginationParams, buildPaginationMeta, skipFor } from "../../common/http/pagination";

/**
 * The only place in the Product module that talks to Mongoose.
 *
 * Every method returns a plain object, never a hydrated document: nothing in
 * Product's flows needs document methods or instance hooks (the schema defines
 * none), everything read is mapped straight to a response, and returning one
 * consistent shape means the mapper never has to ask what it was handed. That is
 * also why `.lean()` is used on reads rather than sprinkled by habit.
 */

/**
 * A category after `populate` replaced the reference with the document. Named
 * and exported here rather than restated in the mapper, so the mapper can
 * describe what it was handed without importing Mongoose itself.
 */
export interface PopulatedCategory {
    _id: Types.ObjectId;
    name: string;
    nameAr?: string | null;
}

/** A product as it comes back from this repository: plain, possibly populated. */
export interface OptionRecord {
    _id: Types.ObjectId;
    name: string;
    nameAr?: string | null;
    priceDelta: number;
    available: boolean;
}

export interface OptionGroupRecord {
    _id: Types.ObjectId;
    name: string;
    nameAr?: string | null;
    minSelect: number;
    maxSelect: number;
    options: OptionRecord[];
}

export interface ProductRecord {
    _id: Types.ObjectId;
    branchId: Types.ObjectId;
    name: string;
    nameAr?: string | null;
    description: string;
    descriptionAr?: string | null;
    price: number;
    quantity: number;
    available: boolean;
    chefPick?: boolean;
    image: { url: string; id: string };
    category?: Types.ObjectId | PopulatedCategory | null;
    sectionId?: Types.ObjectId | null;
    optionGroups?: OptionGroupRecord[];
    ratingAverage?: number;
    ratingCount?: number;
    createdBy?: Types.ObjectId | null;
    createdAt: Date;
    updatedAt: Date;
}

/**
 * `.lean()` returns `FlattenMaps<IProduct>`, whose `category` type does not
 * express "may have been replaced by a populated document". This one cast, in
 * one place, is that knowledge - it is not a way to silence the compiler
 * elsewhere.
 */
const asRecord = (doc: unknown): ProductRecord => doc as ProductRecord;
const asRecords = (docs: unknown[]): ProductRecord[] => docs as ProductRecord[];

/** Only the category's names are ever rendered, so only they are fetched. */
const CATEGORY_PROJECTION = "name nameAr";

const oid = (value: string | Types.ObjectId) => new Types.ObjectId(String(value));

/**
 * `branchIds` is the reader's reach (listed restaurants for the public, owned
 * branches for a vendor); `branchId` narrows within it. An explicit branch
 * outside the reach matches nothing - `$in` of an empty intersection.
 */
const toMongoFilter = (filters: ProductFilters): FilterQuery<IProduct> => {
    const filter: FilterQuery<IProduct> = {};
    if (filters.category) filter.category = oid(filters.category);
    if (filters.available !== undefined) filter.available = filters.available;
    if (filters.q) {
        const pattern = containsPattern(filters.q);
        filter.$or = [{ name: pattern }, { nameAr: pattern }];
    }
    if (filters.sectionId === "none") filter.sectionId = null;
    else if (filters.sectionId) filter.sectionId = oid(filters.sectionId);
    if (filters.branchIds !== undefined) {
        const reach = filters.branchId ? filters.branchIds.filter((id) => id === filters.branchId) : filters.branchIds;
        filter.branchId = { $in: reach.map(oid) };
    } else if (filters.branchId) {
        filter.branchId = oid(filters.branchId);
    }
    return filter;
};

const SORT_COLUMN: Record<ProductSort["field"], string> = {
    createdAt: "createdAt",
    price: "price",
    name: "name",
    quantity: "quantity",
    rating: "ratingAverage",
};

/** `_id` last, so equal values page deterministically. */
const toMongoSort = ({ field, direction }: ProductSort): Record<string, 1 | -1> => {
    const order = direction === "asc" ? 1 : -1;
    return { [SORT_COLUMN[field]]: order, _id: order };
};

/**
 * Ids arrive as strings from the service; Mongoose needs ObjectIds. Option
 * group and option ids a client sent back are kept (so carts that reference
 * them stay valid); new ones are minted by Mongoose.
 */
const toDocumentAttributes = <T extends { category?: string; sectionId?: string | null; createdBy?: string; branchId?: string; optionGroups?: OptionGroupInput[] }>(
    attributes: T
) => ({
    ...attributes,
    ...(attributes.category ? { category: oid(attributes.category) } : {}),
    ...(attributes.sectionId !== undefined ? { sectionId: attributes.sectionId ? oid(attributes.sectionId) : null } : {}),
    ...(attributes.createdBy ? { createdBy: oid(attributes.createdBy) } : {}),
    ...(attributes.branchId ? { branchId: oid(attributes.branchId) } : {}),
    ...(attributes.optionGroups
        ? {
              optionGroups: attributes.optionGroups.map((group) => ({
                  ...(group._id ? { _id: oid(group._id) } : {}),
                  name: group.name,
                  nameAr: group.nameAr ?? null,
                  minSelect: group.minSelect,
                  maxSelect: group.maxSelect,
                  options: group.options.map((option) => ({
                      ...(option._id ? { _id: oid(option._id) } : {}),
                      name: option.name,
                      nameAr: option.nameAr ?? null,
                      priceDelta: option.priceDelta,
                      available: option.available,
                  })),
              })),
          }
        : {}),
});

export const productRepository = {
    async create(attributes: ProductCreateAttributes): Promise<ProductRecord> {
        const created = await Product.create(toDocumentAttributes(attributes));
        // Populated here as well, so `category` has the same shape on every
        // endpoint. Before this, create answered with a bare id string while the
        // read endpoints answered with an object.
        await created.populate("category", CATEGORY_PROJECTION);
        return asRecord(created.toObject());
    },

    async findById(id: string): Promise<ProductRecord | null> {
        const found = await Product.findById(id).populate("category", CATEGORY_PROJECTION).lean();
        return found ? asRecord(found) : null;
    },

    /**
     * One page of products plus the meta describing it. The count runs alongside
     * the query rather than after it, and both are built from the same filter, so
     * the total always describes the same set the page was drawn from. The two
     * still read independently - a write landing between them can move the total
     * by one - which is the normal, accepted behaviour of a non-transactional
     * list endpoint and not something worth a transaction here.
     */
    async findPage(query: ListProductsQuery): Promise<Page<ProductRecord>> {
        const filter = toMongoFilter(query);
        const pagination: PaginationParams = { page: query.page, limit: query.limit };

        const [docs, total] = await Promise.all([
            Product.find(filter)
                .populate("category", CATEGORY_PROJECTION)
                .sort(toMongoSort(query.sort))
                .skip(skipFor(pagination))
                .limit(pagination.limit)
                .lean(),
            Product.countDocuments(filter),
        ]);

        return { items: asRecords(docs), meta: buildPaginationMeta(pagination, total) };
    },

    async updateById(id: string, attributes: ProductUpdateAttributes): Promise<ProductRecord | null> {
        const updated = await Product.findByIdAndUpdate(id, { $set: toDocumentAttributes(attributes) }, {
            new: true,
            runValidators: true,
        })
            .populate("category", CATEGORY_PROJECTION)
            .lean();
        return updated ? asRecord(updated) : null;
    },

    async deleteById(id: string): Promise<ProductRecord | null> {
        const deleted = await Product.findByIdAndDelete(id).lean();
        return deleted ? asRecord(deleted) : null;
    },

    /**
     * How many products still point at a category. Category asks this before it
     * will delete one, so a product can never be left holding a reference to a
     * row that no longer exists. Counted here rather than in Category because
     * this collection is Product's to query.
     */
    async countByCategory(categoryId: string): Promise<number> {
        return Product.countDocuments({ category: new Types.ObjectId(categoryId) });
    },

    /** A branch's whole menu, category then name - one read for the menu page. */
    async findByBranch(branchId: string, onlyAvailable: boolean): Promise<ProductRecord[]> {
        const filter: FilterQuery<IProduct> = { branchId: oid(branchId) };
        if (onlyAvailable) filter.available = true;
        const docs = await Product.find(filter).populate("category", CATEGORY_PROJECTION).sort({ name: 1, _id: 1 }).lean();
        return asRecords(docs);
    },

    async findManyByIds(ids: string[]): Promise<ProductRecord[]> {
        const valid = ids.filter((id) => Types.ObjectId.isValid(id));
        if (valid.length === 0) return [];
        const docs = await Product.find({ _id: { $in: valid.map(oid) } }).populate("category", CATEGORY_PROJECTION).lean();
        return asRecords(docs);
    },

    /** Text search within the given branches; `condition` comes from Search's builders. */
    async search(
        condition: FilterQuery<IProduct>,
        branchIds: string[],
        params: PaginationParams,
        extra: FilterQuery<IProduct> = {}
    ): Promise<Page<ProductRecord>> {
        const filter: FilterQuery<IProduct> = { ...extra, ...condition, available: true, branchId: { $in: branchIds.map(oid) } };
        const [docs, total] = await Promise.all([
            Product.find(filter)
                .populate("category", CATEGORY_PROJECTION)
                .sort({ ratingAverage: -1, name: 1, _id: 1 })
                .skip(skipFor(params))
                .limit(params.limit)
                .lean(),
            Product.countDocuments(filter),
        ]);
        return { items: asRecords(docs), meta: buildPaginationMeta(params, total) };
    },

    /** The average menu price of each branch (branch id -> price), for the budget level of a restaurant. */
    async averagePriceByBranch(branchIds: string[]): Promise<Map<string, number>> {
        if (branchIds.length === 0) return new Map();
        const rows: { _id: Types.ObjectId; average: number }[] = await Product.aggregate([
            { $match: { available: true, branchId: { $in: branchIds.map(oid) } } },
            { $group: { _id: "$branchId", average: { $avg: "$price" } } },
        ]);
        return new Map(rows.map((r) => [String(r._id), r.average]));
    },

    /** The ids of every product of the given branches - a vendor's reach over reviews. */
    async findIdsByBranches(branchIds: string[]): Promise<string[]> {
        if (branchIds.length === 0) return [];
        const docs = await Product.find({ branchId: { $in: branchIds.map(oid) } }).select("_id").lean();
        return docs.map((d) => String(d._id));
    },

    /** The rating aggregate, written only by Reviews after it recomputes it. */
    async setRating(productId: string, average: number, count: number): Promise<void> {
        await Product.updateOne({ _id: oid(productId) }, { $set: { ratingAverage: average, ratingCount: count } });
    },

    /** Every product of the given branches with its aggregate - for a restaurant's rating. */
    async ratingsForBranches(branchIds: string[]): Promise<Array<{ ratingAverage: number; ratingCount: number }>> {
        if (branchIds.length === 0) return [];
        const docs = await Product.find({ branchId: { $in: branchIds.map(oid) }, ratingCount: { $gt: 0 } })
            .select("ratingAverage ratingCount")
            .lean();
        return docs.map((d) => ({ ratingAverage: d.ratingAverage ?? 0, ratingCount: d.ratingCount ?? 0 }));
    },
};

export type ProductRepository = typeof productRepository;
