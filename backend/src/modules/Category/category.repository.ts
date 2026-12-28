import { Types } from "mongoose";
import { Category } from "./category.model";
import {
    CategoryCreateAttributes,
    CategorySort,
    CategoryUpdateAttributes,
    ListCategoriesQuery,
} from "./category.types";
import { Page, PaginationParams, buildPaginationMeta, skipFor } from "../../common/http/pagination";

/**
 * The only Category layer that talks to Mongoose.
 *
 * Smaller than ProductRepository on purpose: Category has no relationships to
 * populate and one editable field, so there is no projection or populate story
 * here. Everything comes back as a plain object - nothing in Category's flows
 * needs document methods, and the schema declares no hooks.
 */

export interface CategoryRecord {
    _id: Types.ObjectId;
    name: string;
    nameAr?: string | null;
    image?: { url?: string; id?: string };
    createdBy?: Types.ObjectId | null;
    createdAt: Date;
    updatedAt: Date;
}

/**
 * `.lean()` widens dates and ids into Mongoose's own generic wrappers; this one
 * cast, in one place, states the shape the schema actually guarantees. It is not
 * a licence to cast elsewhere - there is no other assertion in this module.
 */
const asRecord = (doc: unknown): CategoryRecord => doc as CategoryRecord;
const asRecords = (docs: unknown[]): CategoryRecord[] => docs as CategoryRecord[];

const toDocumentAttributes = <T extends { createdBy?: string }>(attributes: T) => ({
    ...attributes,
    ...(attributes.createdBy ? { createdBy: new Types.ObjectId(attributes.createdBy) } : {}),
});

const toMongoSort = ({ field, direction }: CategorySort): Record<string, 1 | -1> => ({
    [field]: direction === "asc" ? 1 : -1,
});

export const categoryRepository = {
    async create(attributes: CategoryCreateAttributes): Promise<CategoryRecord> {
        const created = await Category.create(toDocumentAttributes(attributes));
        return asRecord(created.toObject());
    },

    async findById(id: string): Promise<CategoryRecord | null> {
        const found = await Category.findById(id).lean();
        return found ? asRecord(found) : null;
    },

    /**
     * Returns every category unless the caller asked for a window.
     *
     * `skip`/`limit` are applied only when `page` is given, which is what keeps
     * the default response the complete lookup set. The count runs alongside the
     * query either way, so the meta always describes the same filter as the rows.
     */
    async findMany(query: ListCategoriesQuery): Promise<Page<CategoryRecord>> {
        const paging: PaginationParams | undefined =
            query.page !== undefined || query.limit !== undefined
                ? { page: query.page ?? 1, limit: query.limit ?? 20 }
                : undefined;

        const cursor = Category.find().sort(toMongoSort(query.sort));
        if (paging) cursor.skip(skipFor(paging)).limit(paging.limit);

        const [docs, total] = await Promise.all([cursor.lean(), Category.countDocuments()]);
        const items = asRecords(docs);

        return {
            items,
            // Without paging the single "page" is the whole set, so the meta stays
            // truthful rather than pretending a limit that was never applied.
            meta: buildPaginationMeta(paging ?? { page: 1, limit: Math.max(total, 1) }, total),
        };
    },

    async updateById(id: string, attributes: CategoryUpdateAttributes): Promise<CategoryRecord | null> {
        const updated = await Category.findByIdAndUpdate(id, attributes, {
            new: true,
            runValidators: true,
        }).lean();
        return updated ? asRecord(updated) : null;
    },

    async deleteById(id: string): Promise<CategoryRecord | null> {
        const deleted = await Category.findByIdAndDelete(id).lean();
        return deleted ? asRecord(deleted) : null;
    },

    /**
     * Existence alone, for callers that only need to know a reference is real.
     * Product asks this before storing a `category`, which is the other half of
     * the rule that stops a product ever pointing at a category that is not there.
     */
    /** Ids of categories whose name satisfies a search condition built by Search. */
    async findIdsMatching(condition: Record<string, unknown>): Promise<string[]> {
        const docs = await Category.find(condition).select("_id").limit(50).lean();
        return docs.map((d) => String(d._id));
    },

    async existsById(id: string): Promise<boolean> {
        return (await Category.exists({ _id: id })) !== null;
    },
};

export type CategoryRepository = typeof categoryRepository;
