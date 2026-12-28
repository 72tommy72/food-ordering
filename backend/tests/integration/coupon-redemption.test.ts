import request from "supertest";
import app from "../../src/app";
import { Coupon } from "../../src/modules/Coupon/coupon.model";
import { Order } from "../../src/modules/Order/order.model";
import { Product } from "../../src/modules/Product/product.model";
import { couponRepository } from "../../src/modules/Coupon/coupon.repository";
import { redeemCoupon, releaseCoupon } from "../../src/modules/Coupon/coupon.service";
import { orderRepository } from "../../src/modules/Order/order.repository";
import { AppError } from "../../src/common/errors/app-error";
import logger from "../../src/utils/logger";
import { makeAuthedUser, makeProduct } from "../helpers/factories";

/**
 * Redemption under concurrency, and the compensation that hands a use back.
 *
 * These go through the coupon SERVICE rather than the repository wherever the
 * question is about what a customer is told, because the error a customer sees
 * is chosen there. The HTTP order route cannot host the per-user race directly:
 * placing an order empties the cart, so two concurrent orders by one customer
 * cannot both carry the same basket. The global-cap race across two customers
 * IS exercised over HTTP, in coupon.test.ts.
 */

const tomorrow = () => new Date(Date.now() + 86_400_000);
const USER_A = "6a8e0000000000000000000a";
const USER_B = "6a8e0000000000000000000b";

const makeCoupon = (overrides: Record<string, unknown> = {}) =>
    Coupon.create({
        code: "RACE10",
        discountType: "fixed",
        discountValue: 10,
        minAmount: 0,
        expiresAt: tomorrow(),
        isActive: true,
        maxUses: null,
        maxUsesPerUser: 1,
        usedCount: 0,
        ...overrides,
    });

/** Resolves every attempt to either "ok" or the error code it was refused with. */
const settleAll = (attempts: Promise<unknown>[]) =>
    Promise.all(attempts.map((p) => p.then(() => "ok", (e: AppError) => e.code)));

describe("two concurrent redemptions a customer is entitled to both succeed", () => {
    /**
     * The bug this closes. `redeemFor` used to ask two questions in sequence -
     * "is your counter below the cap?" then "do you have no counter yet?" - and
     * two concurrent first-time redemptions both failed the first and raced on
     * the second. The loser was told the coupon was exhausted although it had no
     * global cap at all and the customer had used one of two. Reproduced 12/12
     * before the fix; the single `$or` filter is what removes the window.
     */
    it("grants both when maxUsesPerUser is 2 and maxUses is null", async () => {
        const coupon = await makeCoupon({ maxUses: null, maxUsesPerUser: 2 });

        const outcomes = await settleAll([redeemCoupon("RACE10", USER_A), redeemCoupon("RACE10", USER_A)]);

        expect(outcomes).toEqual(["ok", "ok"]);
        const after = await Coupon.findById(coupon._id);
        expect(after?.usedCount).toBe(2);
        expect(after?.usage.get(USER_A)).toBe(2);
    });

    /** One lucky scheduling outcome proves nothing; this is the same race, repeatedly. */
    it("grants both on every one of 25 consecutive races", async () => {
        const refused: string[] = [];

        for (let i = 0; i < 25; i += 1) {
            const code = `STRESS${i}`;
            await makeCoupon({ code, maxUses: null, maxUsesPerUser: 2 });

            const outcomes = await settleAll([redeemCoupon(code, USER_A), redeemCoupon(code, USER_A)]);
            refused.push(...outcomes.filter((o) => o !== "ok"));

            const after = await Coupon.findOne({ code });
            expect(after?.usedCount).toBe(2);
            expect(after?.usage.get(USER_A)).toBe(2);
        }

        expect(refused).toEqual([]);
    });
});

describe("no concurrent redemption may exceed a cap", () => {
    it("grants exactly one when the per-user cap is 1, and names the right reason", async () => {
        const coupon = await makeCoupon({ maxUses: null, maxUsesPerUser: 1 });

        const outcomes = await settleAll([redeemCoupon("RACE10", USER_A), redeemCoupon("RACE10", USER_A)]);

        expect(outcomes.filter((o) => o === "ok")).toHaveLength(1);
        // The customer reached THEIR limit - not the coupon's.
        expect(outcomes.filter((o) => o !== "ok")).toEqual(["COUPON_ALREADY_USED"]);
        expect((await Coupon.findById(coupon._id))?.usedCount).toBe(1);
    });

    /** B-12: the per-user cap under genuine concurrency, not one attempt at a time. */
    it("grants exactly two when the per-user cap is 2 and three attempts race", async () => {
        const coupon = await makeCoupon({ maxUses: null, maxUsesPerUser: 2 });

        const outcomes = await settleAll([
            redeemCoupon("RACE10", USER_A),
            redeemCoupon("RACE10", USER_A),
            redeemCoupon("RACE10", USER_A),
        ]);

        expect(outcomes.filter((o) => o === "ok")).toHaveLength(2);
        expect(outcomes.filter((o) => o !== "ok")).toEqual(["COUPON_ALREADY_USED"]);
        const after = await Coupon.findById(coupon._id);
        expect(after?.usedCount).toBe(2);
        expect(after?.usage.get(USER_A)).toBe(2);
    });

    it("holds the per-user cap over 15 consecutive three-way races", async () => {
        for (let i = 0; i < 15; i += 1) {
            const code = `PERUSER${i}`;
            await makeCoupon({ code, maxUses: null, maxUsesPerUser: 2 });

            const outcomes = await settleAll([
                redeemCoupon(code, USER_A),
                redeemCoupon(code, USER_A),
                redeemCoupon(code, USER_A),
            ]);

            expect(outcomes.filter((o) => o === "ok")).toHaveLength(2);
            expect((await Coupon.findOne({ code }))?.usedCount).toBe(2);
        }
    });

    it("grants exactly one when the global cap is 1 and two customers race", async () => {
        const coupon = await makeCoupon({ maxUses: 1, maxUsesPerUser: 5 });

        const outcomes = await settleAll([redeemCoupon("RACE10", USER_A), redeemCoupon("RACE10", USER_B)]);

        expect(outcomes.filter((o) => o === "ok")).toHaveLength(1);
        // Somebody else took the last one - the coupon itself is finished.
        expect(outcomes.filter((o) => o !== "ok")).toEqual(["COUPON_EXHAUSTED"]);
        expect((await Coupon.findById(coupon._id))?.usedCount).toBe(1);
    });

    it("never over-grants the global cap across 15 consecutive four-way races", async () => {
        for (let i = 0; i < 15; i += 1) {
            const code = `GLOBAL${i}`;
            await makeCoupon({ code, maxUses: 2, maxUsesPerUser: 1 });

            const outcomes = await settleAll([
                redeemCoupon(code, USER_A),
                redeemCoupon(code, USER_B),
                redeemCoupon(code, "6a8e0000000000000000000c"),
                redeemCoupon(code, "6a8e0000000000000000000d"),
            ]);

            expect(outcomes.filter((o) => o === "ok")).toHaveLength(2);
            expect((await Coupon.findOne({ code }))?.usedCount).toBe(2);
        }
    });
});

describe("U6 - an inactive coupon is refused on both redemption branches", () => {
    it("refuses a first-time redeemer", async () => {
        const coupon = await makeCoupon({ isActive: false, maxUsesPerUser: 3 });

        const out = await couponRepository.redeemFor(String(coupon._id), USER_A, {
            maxUses: null,
            maxUsesPerUser: 3,
        });

        expect(out).toBeNull();
        expect((await Coupon.findById(coupon._id))?.usedCount).toBe(0);
    });

    /**
     * The branch the old two-attempt shape left unguarded: a user who already
     * has a counter went through the attempt that had dropped `isActive`.
     */
    it("refuses a returning redeemer who still has room", async () => {
        const coupon = await makeCoupon({ maxUsesPerUser: 3 });
        const limits = { maxUses: null, maxUsesPerUser: 3 };

        expect(await couponRepository.redeemFor(String(coupon._id), USER_A, limits)).not.toBeNull();
        await Coupon.updateOne({ _id: coupon._id }, { isActive: false });

        const after = await couponRepository.redeemFor(String(coupon._id), USER_A, limits);

        expect(after).toBeNull();
        expect((await Coupon.findById(coupon._id))?.usedCount).toBe(1);
    });
});

describe("a consumed redemption is handed back by identity, not by name", () => {
    it("releases the right coupon after an administrator has renamed it", async () => {
        const coupon = await makeCoupon({ code: "BEFORE", maxUsesPerUser: 2 });
        const { auth } = await makeAuthedUser({ role: "admin" });

        await redeemCoupon("BEFORE", USER_A);
        const renamed = await request(app)
            .patch(`/coupon/${String(coupon._id)}`)
            .set("Authorization", auth)
            .send({ code: "AFTER" });
        expect(renamed.status).toBe(200);
        expect(renamed.body.coupon.code).toBe("AFTER");

        const released = await releaseCoupon(String(coupon._id), USER_A);

        expect(released).toBe(true);
        const after = await Coupon.findById(coupon._id);
        expect(after?.code).toBe("AFTER");
        expect(after?.usedCount).toBe(0);
        expect(after?.usage.get(USER_A)).toBe(0);
    });

    it("reports a release that matched nothing instead of swallowing it", async () => {
        const coupon = await makeCoupon();
        const complaint = jest.spyOn(logger, "error").mockImplementation(() => logger);

        // Nothing was ever redeemed for this user, so there is nothing to return.
        const released = await releaseCoupon(String(coupon._id), USER_A);

        expect(released).toBe(false);
        expect(complaint).toHaveBeenCalledWith(expect.stringContaining(String(coupon._id)));
        expect(complaint).toHaveBeenCalledWith(expect.stringContaining(USER_A));
        complaint.mockRestore();
    });
});
