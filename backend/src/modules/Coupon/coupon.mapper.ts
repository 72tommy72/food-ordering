import { CouponRecord } from "./coupon.repository";
import { CouponResponse } from "./coupon.types";

/**
 * Turns a stored coupon into the API contract.
 *
 * Its reason to exist is narrow and proven: the baseline capture showed `__v`
 * being published from create, list and update alike, because the service handed
 * hydrated documents straight to the controller. Mapping in one place makes the
 * response shape a decision rather than a side effect of the query.
 *
 * Everything else the endpoints published is deliberately still published,
 * `usage` included - see the note on `CouponResponse`.
 */
export const toCouponResponse = (record: CouponRecord, options: { forVendor?: boolean } = {}): CouponResponse => ({
    _id: String(record._id),
    code: record.code,
    discountType: record.discountType,
    discountValue: record.discountValue,
    minAmount: record.minAmount,
    // Optional on the schema. An absent expiry serialises to an absent key, which
    // is what the endpoint did before.
    expiresAt: record.expiresAt?.toISOString(),
    isActive: record.isActive,
    // `null` means unlimited and must survive as null, not become 0 or vanish.
    maxUses: record.maxUses ?? null,
    usedCount: record.usedCount,
    maxUsesPerUser: record.maxUsesPerUser,
    // Who redeemed it is the platform's to know, not the restaurant's.
    ...(options.forVendor ? {} : { usage: record.usage ?? {} }),
    restaurantId: record.restaurantId ? String(record.restaurantId) : null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
});

export const toCouponResponseList = (records: CouponRecord[]): CouponResponse[] =>
    records.map((record) => toCouponResponse(record));
