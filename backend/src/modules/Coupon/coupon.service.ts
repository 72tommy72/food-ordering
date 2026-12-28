import { CouponRecord, CouponRef, UserRef, couponRepository } from "./coupon.repository";
import { toCouponResponse, toCouponResponseList } from "./coupon.mapper";
import { CouponResponse, CreateCouponInput, UpdateCouponInput } from "./coupon.types";
import { AppError } from "../../common/errors/app-error";
import { restaurantRepository } from "../Restaurant/restaurant.repository";
import { vendorRestaurantIds } from "../Restaurant/restaurant.service";
import { Actor } from "../../common/types/actor";
import logger from "../../utils/logger";

/**
 * Coupon business layer.
 *
 * Knows nothing about Express and nothing about Mongoose - it composes the
 * repository, the module's rules, and hands back either the API contract (the
 * admin endpoints) or a record (the redemption calls that Cart and Order make).
 *
 * The module has two audiences and they are kept apart on purpose:
 *
 *  - the admin CRUD below returns `CouponResponse`, mapped;
 *  - the redemption API at the bottom returns `CouponRecord`, unmapped, because
 *    it is an internal contract between modules rather than an HTTP response.
 *    Cart reads three scalar fields from it; Order ignores the return entirely
 *    and depends only on the throw behaviour.
 */

/* -------------------------------------------------------------------------- */
/* Administration - administrators, and restaurant owners for their own       */
/* -------------------------------------------------------------------------- */

/**
 * Administrators manage every coupon. A restaurant's OWNER manages coupons
 * limited to their own restaurants - which their restaurant funds (see
 * `splitOrder`) - and nothing else: a vendor's coupon must name one of their
 * restaurants, can never be made platform-wide, and somebody else's coupon
 * does not exist for them (404). Staff are not owners: coupons are money.
 *
 * Vendors do not see `usage`, the per-customer redemption ledger.
 */

const COUPON_NOT_FOUND = () => AppError.notFound("Coupon not found", "COUPON_NOT_FOUND");
const present = (actor: Actor) => (record: CouponRecord): CouponResponse => toCouponResponse(record, { forVendor: actor.role === "vendor" });

/** A coupon the caller may manage, or 404. */
async function manageable(actor: Actor, id: string): Promise<CouponRecord> {
    const coupon = await couponRepository.findById(id);
    if (!coupon) throw COUPON_NOT_FOUND();
    if (actor.role === "admin") return coupon;
    if (actor.role === "vendor" && coupon.restaurantId && (await vendorRestaurantIds(actor.id, "own")).includes(String(coupon.restaurantId))) return coupon;
    throw COUPON_NOT_FOUND();
}

/**
 * Unpaginated, as it has always been. Administrators may narrow it to one
 * restaurant; a vendor gets their own restaurants' coupons, newest first.
 */
export async function listCoupons(actor: Actor, query: { restaurantId?: string } = {}): Promise<CouponResponse[]> {
    if (actor.role === "vendor") {
        const own = await vendorRestaurantIds(actor.id, "own");
        return (await couponRepository.findForRestaurants(query.restaurantId ? own.filter((id) => id === query.restaurantId) : own)).map(present(actor));
    }
    return toCouponResponseList(await couponRepository.findAll(query));
}

export async function getCoupon(actor: Actor, id: string): Promise<CouponResponse> {
    return present(actor)(await manageable(actor, id));
}

/**
 * Usage counters are absent from the input type on purpose: `usedCount` and
 * `usage` are written by redemption alone, never by an administrator, so there is
 * no path from a request body to either of them.
 */
async function assertRestaurantExists(restaurantId: string | null | undefined): Promise<void> {
    if (!restaurantId) return;
    if (!(await restaurantRepository.existsById(restaurantId))) {
        throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [
            { field: "restaurantId", message: "No restaurant has this id" },
        ]);
    }
}

/** A vendor's coupon must stay on one of the restaurants they own. */
async function assertVendorRestaurant(actor: Actor, restaurantId: string | null | undefined): Promise<void> {
    if (actor.role !== "vendor") return;
    if (!restaurantId || !(await vendorRestaurantIds(actor.id, "own")).includes(restaurantId)) {
        throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [
            { field: "restaurantId", message: "Choose one of the restaurants you own" },
        ]);
    }
}

export async function createCoupon(actor: Actor, input: CreateCouponInput): Promise<CouponResponse> {
    await assertVendorRestaurant(actor, input.restaurantId);
    await assertRestaurantExists(input.restaurantId);
    const coupon = await couponRepository.create({
        code: input.code,
        discountType: input.discountType,
        discountValue: input.discountValue,
        minAmount: input.minAmount,
        expiresAt: input.expiresAt,
        maxUses: input.maxUses ?? null,
        maxUsesPerUser: input.maxUsesPerUser ?? 1,
        ...(input.restaurantId ? { restaurantId: input.restaurantId } : {}),
    });
    return present(actor)(coupon);
}

/**
 * A percentage discount may not exceed 100 — the same rule creation enforces.
 *
 * It has to be checked here as well as in the schema because an update need not
 * restate the type: `PATCH { discountValue: 150 }` against a percentage coupon
 * says nothing Joi can act on, and the model's path validator cannot help either,
 * since `this` is the query rather than the document during an update. Before
 * this check a coupon could be edited into a state the API refuses to create.
 *
 * The extra read happens only when the value is above 100, which is the only case
 * that can be wrong.
 */
async function assertPercentageCap(id: string, input: UpdateCouponInput): Promise<void> {
    if (input.discountValue === undefined || input.discountValue <= 100) return;

    const effectiveType = input.discountType ?? (await couponRepository.findById(id))?.discountType;
    if (effectiveType !== "percentage") return;

    throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [
        { field: "discountValue", message: '"discountValue" must be less than or equal to 100' },
    ]);
}

export async function updateCoupon(actor: Actor, id: string, input: UpdateCouponInput): Promise<CouponResponse> {
    if (actor.role === "vendor") {
        await manageable(actor, id);
        if (input.restaurantId !== undefined) await assertVendorRestaurant(actor, input.restaurantId);
    }
    await assertPercentageCap(id, input);
    await assertRestaurantExists(input.restaurantId);

    const attributes: UpdateCouponInput = {};
    if (input.code !== undefined) attributes.code = input.code;
    if (input.discountType !== undefined) attributes.discountType = input.discountType;
    if (input.discountValue !== undefined) attributes.discountValue = input.discountValue;
    if (input.minAmount !== undefined) attributes.minAmount = input.minAmount;
    if (input.expiresAt !== undefined) attributes.expiresAt = input.expiresAt;
    if (input.isActive !== undefined) attributes.isActive = input.isActive;
    if (input.maxUses !== undefined) attributes.maxUses = input.maxUses;
    if (input.maxUsesPerUser !== undefined) attributes.maxUsesPerUser = input.maxUsesPerUser;
    if (input.restaurantId !== undefined) attributes.restaurantId = input.restaurantId;

    const coupon = await couponRepository.updateById(id, attributes);
    if (!coupon) throw COUPON_NOT_FOUND();
    return present(actor)(coupon);
}

export async function deleteCoupon(actor: Actor, id: string): Promise<void> {
    if (actor.role === "vendor") await manageable(actor, id);
    const deleted = await couponRepository.deleteById(id);
    if (!deleted) throw COUPON_NOT_FOUND();
}

/* -------------------------------------------------------------------------- */
/* Redemption - the contract Cart and Order depend on (SEC-03)                 */
/* -------------------------------------------------------------------------- */

const usedByUser = (coupon: CouponRecord, userId: UserRef): number =>
    coupon.usage?.[String(userId)] ?? 0;

const assertNotExpired = (coupon: CouponRecord) => {
    if (coupon.expiresAt && coupon.expiresAt.getTime() < Date.now()) {
        throw AppError.badRequest("Coupon has expired", "COUPON_EXPIRED");
    }
};

/**
 * Read-only check, used when a coupon is attached to a cart so the customer is
 * told immediately rather than at checkout. It is deliberately *not* the
 * authority - the atomic redemption below is. Attaching a coupon to a cart must
 * not consume a use, or an abandoned cart would burn one.
 */
export async function assertCouponUsable(
    code: string,
    userId: UserRef,
    subtotal: number,
    context: { restaurantId?: string } = {}
): Promise<CouponRecord> {
    const coupon = await couponRepository.findActiveByCode(code);
    if (!coupon) throw AppError.notFound("Coupon not found or inactive", "COUPON_NOT_FOUND");

    assertNotExpired(coupon);

    if (coupon.restaurantId && String(coupon.restaurantId) !== String(context.restaurantId ?? "")) {
        throw AppError.badRequest("This coupon is not valid at this restaurant", "COUPON_NOT_APPLICABLE");
    }

    if (coupon.minAmount && subtotal < coupon.minAmount) {
        throw AppError.badRequest(
            `Coupon requires a minimum order of ${coupon.minAmount}`,
            "COUPON_MIN_AMOUNT"
        );
    }
    if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) {
        throw AppError.conflict("Coupon usage limit reached", "COUPON_EXHAUSTED");
    }
    if (usedByUser(coupon, userId) >= coupon.maxUsesPerUser) {
        throw AppError.conflict("You have already used this coupon", "COUPON_ALREADY_USED");
    }

    return coupon;
}

/**
 * Consumes one redemption for `userId`. The repository performs the check and the
 * increment as one atomic operation; if it comes back empty a cap was genuinely
 * reached, and the only work left here is saying which one.
 */
export async function redeemCoupon(code: string, userId: UserRef): Promise<CouponRecord> {
    const coupon = await couponRepository.findActiveByCode(code);
    if (!coupon) throw AppError.notFound("Coupon not found or inactive", "COUPON_NOT_FOUND");

    assertNotExpired(coupon);

    const redeemed = await couponRepository.redeemFor(String(coupon._id), userId, {
        maxUses: coupon.maxUses,
        maxUsesPerUser: coupon.maxUsesPerUser,
    });
    if (redeemed) return redeemed;

    // Re-read rather than trust the copy we started with: the cap may have been
    // reached by somebody else between the two.
    const fresh = await couponRepository.findById(String(coupon._id));
    if (fresh && usedByUser(fresh, userId) >= fresh.maxUsesPerUser) {
        throw AppError.conflict("You have already used this coupon", "COUPON_ALREADY_USED");
    }
    throw AppError.conflict("Coupon usage limit reached", "COUPON_EXHAUSTED");
}

/**
 * Compensating action when an order fails after the coupon was consumed.
 *
 * Takes the coupon's `_id` rather than its code, because the code is editable
 * and a release that misses is invisible to the customer: their use stays
 * consumed. Returns whether a redemption was actually handed back so the caller
 * can say so out loud - a compensation that quietly does nothing is worse than
 * one that fails, because nobody goes looking for it.
 */
export async function releaseCoupon(couponId: CouponRef, userId: UserRef): Promise<boolean> {
    const released = await couponRepository.releaseFor(couponId, userId);
    if (!released) {
        logger.error(
            `Coupon release found nothing to hand back: coupon ${String(couponId)}, user ${String(userId)}`
        );
    }
    return released;
}

/* -------------------------------------------------------------------------- */
/* Redemption by identity - what baskets and orders use                        */
/* -------------------------------------------------------------------------- */

/**
 * A coupon as a basket or an order refers to it: its stable id, with the code
 * as the fallback for a snapshot that predates ids. Looking it up by id means
 * an administrator renaming a coupon (or re-using its old code for another)
 * can neither break an order that already carries it nor make it consume
 * someone else's coupon.
 */
export interface CouponRefInput {
    couponId?: CouponRef;
    code: string;
}

async function loadLive(ref: CouponRefInput): Promise<CouponRecord> {
    const coupon = ref.couponId ? await couponRepository.findById(String(ref.couponId)) : await couponRepository.findActiveByCode(ref.code);
    if (!coupon || !coupon.isActive) throw AppError.notFound("Coupon not found or inactive", "COUPON_NOT_FOUND");
    return coupon;
}

/**
 * The same rules as `assertCouponUsable`, applied to the coupon the basket
 * actually carries. Returns the LIVE record: callers price the discount from
 * it, never from the copy taken when the coupon was attached, so a correction
 * an administrator makes reaches every basket at once.
 */
export async function assertCouponRefUsable(
    ref: CouponRefInput,
    userId: UserRef,
    subtotal: number,
    context: { restaurantId?: string } = {}
): Promise<CouponRecord> {
    const coupon = await loadLive(ref);
    assertNotExpired(coupon);
    if (coupon.restaurantId && String(coupon.restaurantId) !== String(context.restaurantId ?? "")) {
        throw AppError.badRequest("This coupon is not valid at this restaurant", "COUPON_NOT_APPLICABLE");
    }
    if (coupon.minAmount && subtotal < coupon.minAmount) {
        throw AppError.badRequest(`Coupon requires a minimum order of ${coupon.minAmount}`, "COUPON_MIN_AMOUNT");
    }
    if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) {
        throw AppError.conflict("Coupon usage limit reached", "COUPON_EXHAUSTED");
    }
    if (usedByUser(coupon, userId) >= coupon.maxUsesPerUser) {
        throw AppError.conflict("You have already used this coupon", "COUPON_ALREADY_USED");
    }
    return coupon;
}

/** Consumes one use of exactly the coupon referred to - atomically, like `redeemCoupon`. */
export async function redeemCouponRef(ref: CouponRefInput, userId: UserRef): Promise<CouponRecord> {
    const coupon = await loadLive(ref);
    assertNotExpired(coupon);
    const redeemed = await couponRepository.redeemFor(String(coupon._id), userId, {
        maxUses: coupon.maxUses,
        maxUsesPerUser: coupon.maxUsesPerUser,
    });
    if (redeemed) return redeemed;
    const fresh = await couponRepository.findById(String(coupon._id));
    if (fresh && usedByUser(fresh, userId) >= fresh.maxUsesPerUser) {
        throw AppError.conflict("You have already used this coupon", "COUPON_ALREADY_USED");
    }
    throw AppError.conflict("Coupon usage limit reached", "COUPON_EXHAUSTED");
}
