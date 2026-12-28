import { OptionGroupRecord, PopulatedCategory, ProductRecord } from "./product.repository";
import { OptionGroupResponse, ProductCategoryResponse, ProductResponse } from "./product.types";
import { ar } from "../../common/i18n/arabic";

/**
 * Turns a stored product into the API contract.
 *
 * Its reason to exist is not ceremony: the stored document and the contract had
 * genuinely drifted apart. `__v` was being published, and `category` came back
 * as a populated object from the read endpoints but as a bare id string from
 * create/update, so no client could parse it with one code path. Mapping in one
 * place makes the response shape a decision rather than a side effect of
 * whichever query happened to run.
 */

const isPopulatedCategory = (value: ProductRecord["category"]): value is PopulatedCategory =>
    typeof value === "object" && value !== null && "name" in value;

const toCategoryResponse = (value: ProductRecord["category"]): ProductCategoryResponse | null => {
    if (!value) return null;
    // Not populated (create/update paths): the id is known, the name is not, and
    // inventing one would be worse than saying so.
    if (!isPopulatedCategory(value)) return null;
    return { _id: String(value._id), name: value.name, nameAr: ar(value.nameAr) };
};

const toOptionGroups = (groups: OptionGroupRecord[] = []): OptionGroupResponse[] =>
    groups.map((group) => ({
        _id: String(group._id),
        name: group.name,
        nameAr: ar(group.nameAr),
        minSelect: group.minSelect,
        maxSelect: group.maxSelect,
        required: group.minSelect >= 1,
        options: group.options.map((option) => ({
            _id: String(option._id),
            name: option.name,
            nameAr: ar(option.nameAr),
            priceDelta: option.priceDelta,
            available: option.available,
        })),
    }));

/**
 * `createdBy` (the account that added the item - a vendor's user id) is
 * published only on management responses: customers never learn who owns a
 * restaurant, the same rule the restaurant mapper applies to `ownerId`.
 */
export const toProductResponse = (record: ProductRecord, options: { forManagement?: boolean } = {}): ProductResponse => ({
    _id: String(record._id),
    branchId: record.branchId ? String(record.branchId) : "",
    name: record.name,
    nameAr: ar(record.nameAr),
    description: record.description,
    descriptionAr: ar(record.descriptionAr),
    price: record.price,
    quantity: record.quantity,
    available: record.available,
    chefPick: record.chefPick === true,
    isOrderable: record.available && record.quantity > 0,
    image: { url: record.image.url, id: record.image.id },
    category: toCategoryResponse(record.category),
    sectionId: record.sectionId ? String(record.sectionId) : null,
    optionGroups: toOptionGroups(record.optionGroups),
    rating: { average: record.ratingAverage ?? 0, count: record.ratingCount ?? 0 },
    ...(options.forManagement ? { createdBy: record.createdBy ? String(record.createdBy) : null } : {}),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
});

export const toProductResponseList = (records: ProductRecord[], options: { forManagement?: boolean } = {}): ProductResponse[] =>
    records.map((record) => toProductResponse(record, options));
