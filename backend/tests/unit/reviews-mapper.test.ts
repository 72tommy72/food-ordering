import { Types } from "mongoose";
import { toReviewResponse, toReviewResponseList } from "../../src/modules/Reviews/reviews.mapper";
import { ReviewRecord } from "../../src/modules/Reviews/reviews.repository";

const record = (overrides: Partial<ReviewRecord> = {}): ReviewRecord => ({
    _id: new Types.ObjectId(),
    productId: new Types.ObjectId(),
    userId: { _id: new Types.ObjectId(), userName: "amina" },
    rating: 4,
    comment: "Good",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
    ...overrides,
});

describe("reviews mapper", () => {
    it("publishes exactly the documented contract and nothing else", () => {
        expect(Object.keys(toReviewResponse(record())).sort()).toEqual(
            ["_id", "comment", "createdAt", "productId", "rating", "updatedAt", "userId"].sort()
        );
    });

    it("never leaks the internal __v field", () => {
        const withVersion = { ...record(), __v: 0 } as unknown as ReviewRecord;
        expect(toReviewResponse(withVersion)).not.toHaveProperty("__v");
    });

    it("turns ids and dates into strings a client can consume", () => {
        const raw = record();
        const response = toReviewResponse(raw);

        expect(response._id).toBe(String(raw._id));
        expect(response.productId).toBe(String(raw.productId));
        expect(typeof response.productId).toBe("string");
        expect(response.createdAt).toBe("2026-01-01T00:00:00.000Z");
        expect(response.updatedAt).toBe("2026-01-02T00:00:00.000Z");
    });

    it("renders a populated author as { _id, userName }", () => {
        const raw = record();
        const author = raw.userId as { _id: Types.ObjectId; userName: string };
        expect(toReviewResponse(raw).userId).toEqual({ _id: String(author._id), userName: "amina" });
    });

    it("renders an unpopulated or deleted author as null rather than guessing", () => {
        expect(toReviewResponse(record({ userId: new Types.ObjectId() })).userId).toBeNull();
        expect(toReviewResponse(record({ userId: null })).userId).toBeNull();
        expect(toReviewResponse(record({ userId: undefined })).userId).toBeNull();
    });

    /** An absent comment must serialise to an absent key, as it did before the migration. */
    it("leaves an absent comment absent rather than defaulting it", () => {
        const response = toReviewResponse(record({ comment: undefined }));
        expect(response.comment).toBeUndefined();
        expect(JSON.parse(JSON.stringify(response))).not.toHaveProperty("comment");
    });

    it("keeps an empty-string comment, which is a real value", () => {
        expect(toReviewResponse(record({ comment: "" })).comment).toBe("");
    });

    it("maps a list in order", () => {
        const a = record({ rating: 1 });
        const b = record({ rating: 5 });
        expect(toReviewResponseList([a, b]).map((r) => r.rating)).toEqual([1, 5]);
        expect(toReviewResponseList([])).toEqual([]);
    });
});
