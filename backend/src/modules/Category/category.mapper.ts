import { CategoryRecord } from "./category.repository";
import { CategoryImageResponse, CategoryResponse } from "./category.types";
import { ar } from "../../common/i18n/arabic";

/**
 * Stored document -> API contract.
 *
 * Justified by measured behaviour, not by symmetry with Product: the baseline
 * capture taken before this migration showed every Category response carrying
 * `__v`, because the Mongoose document was being serialised straight onto the
 * wire. Mapping in one place makes the published shape a decision instead of a
 * side effect of the schema.
 *
 * Everything else is deliberately identical to the previous response - the same
 * field names, `_id` rather than `id`, the same image object, the same ISO
 * timestamps. This is an architecture migration, not an API redesign.
 */

const toImageResponse = (image: CategoryRecord["image"]): CategoryImageResponse | null => {
    if (!image?.url || !image?.id) return null;
    return { url: image.url, id: image.id };
};

export const toCategoryResponse = (record: CategoryRecord): CategoryResponse => ({
    _id: String(record._id),
    name: record.name,
    nameAr: ar(record.nameAr),
    image: toImageResponse(record.image),
    createdBy: record.createdBy ? String(record.createdBy) : null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
});

export const toCategoryResponseList = (records: CategoryRecord[]): CategoryResponse[] =>
    records.map(toCategoryResponse);
