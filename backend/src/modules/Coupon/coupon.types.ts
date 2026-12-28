/* -------------------------------------------------------------------------- */
/* Inputs - what the application accepts                                       */
/* -------------------------------------------------------------------------- */

export type DiscountType = "percentage" | "fixed";

export interface CreateCouponInput {
    code: string;
    discountType: DiscountType;
    discountValue: number;
    minAmount: number;
    expiresAt: Date;
    maxUses: number | null;
    maxUsesPerUser: number;
    /** Restrict the coupon to one restaurant; omit for a platform-wide coupon. */
    restaurantId?: string | null;
}

/**
 * Every field optional - a PATCH may carry any subset. `isActive` appears here
 * but not on create: a coupon is always created active, and deactivating one is
 * an edit.
 */
export type UpdateCouponInput = Partial<Omit<CreateCouponInput, "expiresAt">> & {
    expiresAt?: Date;
    isActive?: boolean;
};

/* -------------------------------------------------------------------------- */
/* Outputs - the API contract                                                  */
/* -------------------------------------------------------------------------- */

/**
 * What admins receive. Every field the endpoints published before this migration
 * is still here, including `usage`; the only thing removed is `__v`, which the
 * baseline capture proved was leaking from all three coupon-returning endpoints.
 *
 * `usage` is published deliberately rather than by accident. It is a per-user
 * redemption ledger keyed by user id, it grows by one key per redeeming account,
 * and nothing in this application reads it from an HTTP response - only the
 * redemption logic uses it, and that reads it from the database. It is kept
 * because removing it would be an API design decision this phase has no evidence
 * to make, not because it is a good thing to publish. See the report.
 */
export interface CouponResponse {
    _id: string;
    code: string;
    discountType: DiscountType;
    discountValue: number;
    minAmount: number;
    expiresAt?: string;
    isActive: boolean;
    /** null = unlimited redemptions overall. */
    maxUses: number | null;
    usedCount: number;
    maxUsesPerUser: number;
    /** Administrators only: redemptions per customer id. */
    usage?: Record<string, number>;
    /** null: valid at every restaurant. */
    restaurantId: string | null;
    createdAt: string;
    updatedAt: string;
}

/* -------------------------------------------------------------------------- */
/* Persistence-facing shapes                                                   */
/* -------------------------------------------------------------------------- */

/**
 * What the repository is asked to write. Unlike Product and Reviews there is no
 * string-to-ObjectId translation here, because a coupon holds no references to
 * other collections - so the create and update attributes are the inputs
 * themselves, and a `toDocumentAttributes` helper would convert nothing.
 */
export type CouponCreateAttributes = CreateCouponInput;
export type CouponUpdateAttributes = UpdateCouponInput;

/** The two caps a redemption has to satisfy, passed together because they are checked together. */
export interface RedemptionLimits {
    maxUses: number | null;
    maxUsesPerUser: number;
}
