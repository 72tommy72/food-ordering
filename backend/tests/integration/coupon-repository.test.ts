import { Types } from "mongoose";
import { couponRepository } from "../../src/modules/Coupon/coupon.repository";
import { Coupon } from "../../src/modules/Coupon/coupon.model";

/**
 * Tested against a real database, not a mock. The repository's whole job here is
 * to produce correct queries, and the redemption filter in particular is a
 * property of the query itself - a mock could only confirm that the code calls
 * the functions it was written to call, which is exactly what would NOT catch a
 * broken cap.
 */

const tomorrow = () => new Date(Date.now() + 86_400_000);

const seed = (overrides: Record<string, unknown> = {}) =>
    Coupon.create({
        code: "REPO10",
        discountType: "fixed",
        discountValue: 10,
        minAmount: 0,
        expiresAt: tomorrow(),
        maxUses: null,
        maxUsesPerUser: 1,
        ...overrides,
    });

describe("couponRepository reads", () => {
    it("returns plain objects, not hydrated documents", async () => {
        await seed();
        const [found] = await couponRepository.findAll();

        expect(found).not.toHaveProperty("save");
        expect(found).not.toHaveProperty("$__");
    });

    /**
     * The constraint that shaped this module. On a hydrated document `usage` is a
     * MongooseMap with `.get()`; under `.lean()` it is a plain object without one.
     * Everything above the repository reads it as an object, so this must stay true.
     */
    it("hands `usage` upward as a plain object, never a Map", async () => {
        const coupon = await seed();
        await Coupon.updateOne({ _id: coupon._id }, { $inc: { "usage.user1": 2, usedCount: 2 } });

        const found = await couponRepository.findById(String(coupon._id));

        expect(found?.usage).toEqual({ user1: 2 });
        expect((found?.usage as unknown as { get?: unknown }).get).toBeUndefined();
    });

    it("finds an active coupon by code, case-insensitively", async () => {
        await seed({ code: "MIXEDcase" });

        expect(await couponRepository.findActiveByCode("mixedcase")).toMatchObject({ code: "MIXEDCASE" });
        expect(await couponRepository.findActiveByCode("MIXEDCASE")).not.toBeNull();
    });

    it("does not return an inactive coupon by code", async () => {
        await seed({ code: "RETIRED", isActive: false });
        expect(await couponRepository.findActiveByCode("RETIRED")).toBeNull();
    });

    it("returns null for a coupon that does not exist", async () => {
        expect(await couponRepository.findById(String(new Types.ObjectId()))).toBeNull();
        expect(await couponRepository.findActiveByCode("GHOST")).toBeNull();
    });
});

describe("couponRepository writes", () => {
    it("persists a coupon and returns it", async () => {
        const created = await couponRepository.create({
            code: "NEW5",
            discountType: "fixed",
            discountValue: 5,
            minAmount: 0,
            expiresAt: tomorrow(),
            maxUses: null,
            maxUsesPerUser: 1,
        });

        expect(created.code).toBe("NEW5");
        expect(await Coupon.countDocuments({})).toBe(1);
    });

    /**
     * Path validators run because `runValidators` is set. Note what this does NOT
     * cover: the schema's custom "percentage <= 100" validator reads
     * `this.discountType`, and during an update `this` is the query rather than
     * the document, so it silently passes. That cap is enforced in the service
     * instead - see `assertPercentageCap` and the coupon-api tests.
     */
    it("enforces schema path validators on update", async () => {
        const coupon = await seed({ discountValue: 10 });

        await expect(
            couponRepository.updateById(String(coupon._id), { discountValue: -5 })
        ).rejects.toThrow();
        expect((await Coupon.findById(coupon._id))?.discountValue).toBe(10);
    });

    it("returns null when updating or deleting something that is not there", async () => {
        const ghost = String(new Types.ObjectId());
        expect(await couponRepository.updateById(ghost, { minAmount: 1 })).toBeNull();
        expect(await couponRepository.deleteById(ghost)).toBeNull();
    });
});

describe("couponRepository.redeemFor - the atomic cap", () => {
    it("starts a counter for a first-time user", async () => {
        const coupon = await seed({ maxUsesPerUser: 2 });

        const out = await couponRepository.redeemFor(String(coupon._id), "userA", {
            maxUses: null,
            maxUsesPerUser: 2,
        });

        expect(out?.usedCount).toBe(1);
        expect(out?.usage).toEqual({ userA: 1 });
    });

    it("increments an existing counter while there is room", async () => {
        const coupon = await seed({ maxUsesPerUser: 3 });
        const limits = { maxUses: null, maxUsesPerUser: 3 };

        await couponRepository.redeemFor(String(coupon._id), "userA", limits);
        const second = await couponRepository.redeemFor(String(coupon._id), "userA", limits);

        expect(second?.usage).toEqual({ userA: 2 });
        expect(second?.usedCount).toBe(2);
    });

    it("returns null once the per-user cap is reached, and writes nothing", async () => {
        const coupon = await seed({ maxUsesPerUser: 1 });
        const limits = { maxUses: null, maxUsesPerUser: 1 };

        await couponRepository.redeemFor(String(coupon._id), "userA", limits);
        expect(await couponRepository.redeemFor(String(coupon._id), "userA", limits)).toBeNull();

        expect((await Coupon.findById(coupon._id))?.usedCount).toBe(1);
    });

    it("returns null once the global cap is reached, even for a new user", async () => {
        const coupon = await seed({ maxUses: 1, maxUsesPerUser: 5 });
        const limits = { maxUses: 1, maxUsesPerUser: 5 };

        await couponRepository.redeemFor(String(coupon._id), "userA", limits);
        expect(await couponRepository.redeemFor(String(coupon._id), "userB", limits)).toBeNull();

        expect((await Coupon.findById(coupon._id))?.usedCount).toBe(1);
    });

    it("treats a null global cap as unlimited", async () => {
        const coupon = await seed({ maxUses: null, maxUsesPerUser: 10 });
        const limits = { maxUses: null, maxUsesPerUser: 10 };

        for (let i = 0; i < 4; i += 1) {
            await couponRepository.redeemFor(String(coupon._id), "userA", limits);
        }
        expect((await Coupon.findById(coupon._id))?.usedCount).toBe(4);
    });

    it("refuses to redeem an inactive coupon", async () => {
        const coupon = await seed({ isActive: false });
        expect(
            await couponRepository.redeemFor(String(coupon._id), "userA", { maxUses: null, maxUsesPerUser: 1 })
        ).toBeNull();
    });

    /** The reason both limits live inside the filter rather than in a prior read. */
    it("does not let concurrent redemptions both take the last use", async () => {
        const coupon = await seed({ maxUses: 1, maxUsesPerUser: 5 });
        const limits = { maxUses: 1, maxUsesPerUser: 5 };

        const results = await Promise.all([
            couponRepository.redeemFor(String(coupon._id), "userA", limits),
            couponRepository.redeemFor(String(coupon._id), "userB", limits),
        ]);

        expect(results.filter(Boolean)).toHaveLength(1);
        expect((await Coupon.findById(coupon._id))?.usedCount).toBe(1);
    });
});

describe("couponRepository.releaseFor", () => {
    it("hands one redemption back and says that it did", async () => {
        const coupon = await seed({ maxUsesPerUser: 2 });
        await couponRepository.redeemFor(String(coupon._id), "userA", { maxUses: null, maxUsesPerUser: 2 });

        const released = await couponRepository.releaseFor(String(coupon._id), "userA");

        expect(released).toBe(true);
        const after = await Coupon.findById(coupon._id);
        expect(after?.usedCount).toBe(0);
        expect(after?.usage.get("userA")).toBe(0);
    });

    it("cannot drive the counters negative, and reports the no-op", async () => {
        const coupon = await seed();

        const first = await couponRepository.releaseFor(String(coupon._id), "userA");
        const second = await couponRepository.releaseFor(String(coupon._id), "userA");

        // Nothing was ever redeemed, so there is nothing to hand back.
        expect(first).toBe(false);
        expect(second).toBe(false);
        expect((await Coupon.findById(coupon._id))?.usedCount).toBe(0);
    });

    /**
     * The reason this is keyed by `_id` at all. Releasing by code silently did
     * nothing once an administrator had renamed the coupon, and the customer's
     * use stayed consumed with nothing to show for it.
     */
    it("still finds the coupon after its code has been changed", async () => {
        const coupon = await seed({ code: "OLDNAME", maxUsesPerUser: 2 });
        await couponRepository.redeemFor(String(coupon._id), "userA", { maxUses: null, maxUsesPerUser: 2 });
        await Coupon.updateOne({ _id: coupon._id }, { code: "NEWNAME" });

        const released = await couponRepository.releaseFor(String(coupon._id), "userA");

        expect(released).toBe(true);
        const after = await Coupon.findById(coupon._id);
        expect(after?.code).toBe("NEWNAME");
        expect(after?.usedCount).toBe(0);
        expect(after?.usage.get("userA")).toBe(0);
    });

    it("refuses to release a redemption belonging to a different user", async () => {
        const coupon = await seed({ maxUsesPerUser: 2 });
        await couponRepository.redeemFor(String(coupon._id), "userA", { maxUses: null, maxUsesPerUser: 2 });

        const released = await couponRepository.releaseFor(String(coupon._id), "userB");

        expect(released).toBe(false);
        expect((await Coupon.findById(coupon._id))?.usedCount).toBe(1);
    });
});
