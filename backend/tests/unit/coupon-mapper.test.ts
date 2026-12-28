import { Types } from "mongoose";
import { toCouponResponse, toCouponResponseList } from "../../src/modules/Coupon/coupon.mapper";
import { CouponRecord } from "../../src/modules/Coupon/coupon.repository";

const record = (overrides: Partial<CouponRecord> = {}): CouponRecord => ({
    _id: new Types.ObjectId(),
    code: "SAVE20",
    discountType: "percentage",
    discountValue: 20,
    minAmount: 50,
    expiresAt: new Date("2026-12-31T00:00:00.000Z"),
    isActive: true,
    maxUses: 100,
    usedCount: 7,
    maxUsesPerUser: 1,
    usage: { abc: 1 },
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
    ...overrides,
});

describe("coupon mapper", () => {
    it("publishes exactly the documented contract and nothing else", () => {
        expect(Object.keys(toCouponResponse(record())).sort()).toEqual(
            [
                "_id",
                "code",
                "createdAt",
                "discountType",
                "discountValue",
                "expiresAt",
                "isActive",
                "maxUses",
                "maxUsesPerUser",
                "minAmount",
                "updatedAt",
                "usage",
                "restaurantId",
                "usedCount",
            ].sort()
        );
    });

    it("never leaks the internal __v field", () => {
        const withVersion = { ...record(), __v: 3 } as unknown as CouponRecord;
        expect(toCouponResponse(withVersion)).not.toHaveProperty("__v");
    });

    it("turns ids and dates into strings a client can consume", () => {
        const raw = record();
        const response = toCouponResponse(raw);

        expect(response._id).toBe(String(raw._id));
        expect(typeof response._id).toBe("string");
        expect(response.expiresAt).toBe("2026-12-31T00:00:00.000Z");
        expect(response.createdAt).toBe("2026-01-01T00:00:00.000Z");
        expect(response.updatedAt).toBe("2026-01-02T00:00:00.000Z");
    });

    /** `null` means "unlimited" and must not collapse into 0 or disappear. */
    it("preserves an unlimited maxUses as null", () => {
        expect(toCouponResponse(record({ maxUses: null })).maxUses).toBeNull();
        expect(toCouponResponse(record({ maxUses: 5 })).maxUses).toBe(5);
    });

    it("leaves an absent expiry absent rather than inventing one", () => {
        const response = toCouponResponse(record({ expiresAt: undefined }));
        expect(response.expiresAt).toBeUndefined();
        expect(JSON.parse(JSON.stringify(response))).not.toHaveProperty("expiresAt");
    });

    /**
     * `usage` is published deliberately - it was in the contract before this
     * migration and removing it would be an API decision, not a refactor. Pinned
     * so that if it is ever dropped, that is a considered change rather than a
     * silent one.
     */
    it("still publishes the usage ledger, as it always did", () => {
        expect(toCouponResponse(record({ usage: { u1: 2 } })).usage).toEqual({ u1: 2 });
        expect(toCouponResponse(record({ usage: {} })).usage).toEqual({});
    });

    it("maps a list in order", () => {
        expect(toCouponResponseList([record({ code: "A" }), record({ code: "B" })]).map((c) => c.code))
            .toEqual(["A", "B"]);
        expect(toCouponResponseList([])).toEqual([]);
    });
});
