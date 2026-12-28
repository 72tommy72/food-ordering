import { Types } from "mongoose";
import { toProductResponse, toProductResponseList } from "../../src/modules/Product/product.mapper";
import { ProductRecord } from "../../src/modules/Product/product.repository";
import { buildPaginationMeta } from "../../src/common/http/pagination";

const record = (overrides: Partial<ProductRecord> = {}): ProductRecord => ({
    _id: new Types.ObjectId(),
    branchId: new Types.ObjectId(),
    name: "Margherita",
    description: "Classic",
    price: 10,
    quantity: 3,
    available: true,
    image: { url: "https://cdn/x.png", id: "x" },
    category: { _id: new Types.ObjectId(), name: "Pizza" },
    createdBy: new Types.ObjectId(),
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
    ...overrides,
});

describe("product mapper", () => {
    it("publishes exactly the documented contract and nothing else", () => {
        const response = toProductResponse(record());

        expect(Object.keys(response).sort()).toEqual(
            [
                "_id",
                "available",
                "branchId",
                "chefPick",
                "isOrderable",
                "optionGroups",
                "rating",
                "category",
                "createdAt",
                "description",
                "descriptionAr",
                "image",
                "name",
                "nameAr",
                "price",
                "quantity",
                "sectionId",
                "updatedAt",
            ].sort()
        );
    });

    it("never leaks the internal __v field", () => {
        const withVersion = { ...record(), __v: 0 } as unknown as ProductRecord;
        expect(toProductResponse(withVersion)).not.toHaveProperty("__v");
    });

    it("turns ids and dates into strings a client can consume", () => {
        const raw = record();
        const response = toProductResponse(raw);

        expect(response._id).toBe(String(raw._id));
        expect(typeof response._id).toBe("string");
        expect(response.createdAt).toBe("2026-01-01T00:00:00.000Z");
        expect(response.updatedAt).toBe("2026-01-02T00:00:00.000Z");
    });

    it("renders a populated category as { _id, name, nameAr }", () => {
        const raw = record();
        const category = raw.category as { _id: Types.ObjectId; name: string };
        expect(toProductResponse(raw).category).toEqual({ _id: String(category._id), name: "Pizza", nameAr: null });
    });

    it("renders a missing or deleted category as null rather than guessing", () => {
        expect(toProductResponse(record({ category: null })).category).toBeNull();
        expect(toProductResponse(record({ category: undefined })).category).toBeNull();
    });

    it("publishes createdBy on management responses only, as an id string or null", () => {
        const raw = record();
        expect(toProductResponse(raw)).not.toHaveProperty("createdBy");
        expect(toProductResponse(raw, { forManagement: true }).createdBy).toBe(String(raw.createdBy));
        expect(toProductResponse(record({ createdBy: null }), { forManagement: true }).createdBy).toBeNull();
    });

    it("maps a list in order", () => {
        const a = record({ name: "A" });
        const b = record({ name: "B" });
        expect(toProductResponseList([a, b]).map((p) => p.name)).toEqual(["A", "B"]);
        expect(toProductResponseList([])).toEqual([]);
    });
});

describe("pagination helpers", () => {
    it("computes meta for a middle page", () => {
        expect(buildPaginationMeta({ page: 2, limit: 10 }, 25)).toEqual({
            page: 2,
            limit: 10,
            total: 25,
            totalPages: 3,
            hasNextPage: true,
            hasPrevPage: true,
        });
    });

    it("computes meta for the last page and for an empty result", () => {
        expect(buildPaginationMeta({ page: 3, limit: 10 }, 25)).toMatchObject({
            totalPages: 3,
            hasNextPage: false,
            hasPrevPage: true,
        });
        expect(buildPaginationMeta({ page: 1, limit: 10 }, 0)).toMatchObject({
            total: 0,
            totalPages: 0,
            hasNextPage: false,
            hasPrevPage: false,
        });
    });
});
