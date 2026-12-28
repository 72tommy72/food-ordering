import { Types } from "mongoose";
import { toCategoryResponse, toCategoryResponseList } from "../../src/modules/Category/category.mapper";
import { CategoryRecord } from "../../src/modules/Category/category.repository";

const record = (overrides: Partial<CategoryRecord> = {}): CategoryRecord => ({
    _id: new Types.ObjectId(),
    name: "Pizzas",
    image: { url: "https://cdn/c.png", id: "cimg" },
    createdBy: new Types.ObjectId(),
    createdAt: new Date("2026-03-01T00:00:00.000Z"),
    updatedAt: new Date("2026-03-02T00:00:00.000Z"),
    ...overrides,
});

describe("category mapper", () => {
    it("publishes exactly the documented contract and nothing else", () => {
        const response = toCategoryResponse(record());

        expect(Object.keys(response).sort()).toEqual(
            ["_id", "createdAt", "createdBy", "image", "name", "nameAr", "updatedAt"].sort()
        );
    });

    it("never publishes the internal __v field", () => {
        const withVersion = { ...record(), __v: 0 } as unknown as CategoryRecord;
        expect(toCategoryResponse(withVersion)).not.toHaveProperty("__v");
    });

    it("serialises ids and dates into strings", () => {
        const raw = record();
        const response = toCategoryResponse(raw);

        expect(response._id).toBe(String(raw._id));
        expect(response.createdBy).toBe(String(raw.createdBy));
        expect(response.createdAt).toBe("2026-03-01T00:00:00.000Z");
        expect(response.updatedAt).toBe("2026-03-02T00:00:00.000Z");
    });

    it("returns the image object when it is complete", () => {
        expect(toCategoryResponse(record()).image).toEqual({ url: "https://cdn/c.png", id: "cimg" });
    });

    it("returns null rather than a half image when a part is missing", () => {
        expect(toCategoryResponse(record({ image: undefined })).image).toBeNull();
        expect(toCategoryResponse(record({ image: {} })).image).toBeNull();
        expect(toCategoryResponse(record({ image: { url: "u" } })).image).toBeNull();
        expect(toCategoryResponse(record({ image: { id: "i" } })).image).toBeNull();
    });

    it("returns null for a category with no recorded author", () => {
        expect(toCategoryResponse(record({ createdBy: null })).createdBy).toBeNull();
        expect(toCategoryResponse(record({ createdBy: undefined })).createdBy).toBeNull();
    });

    it("maps a list in order and handles an empty one", () => {
        const a = record({ name: "A" });
        const b = record({ name: "B" });
        expect(toCategoryResponseList([a, b]).map((c) => c.name)).toEqual(["A", "B"]);
        expect(toCategoryResponseList([])).toEqual([]);
    });
});
