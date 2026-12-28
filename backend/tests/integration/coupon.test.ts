import request from "supertest";
import app from "../../src/app";
import { Coupon } from "../../src/modules/Coupon/coupon.model";
import { makeAuthedUser, makeProduct } from "../helpers/factories";

const tomorrow = () => new Date(Date.now() + 86_400_000);

const makeCoupon = (overrides: Record<string, unknown> = {}) =>
    Coupon.create({
        code: "SAVE10",
        discountType: "fixed",
        discountValue: 10,
        minAmount: 0,
        expiresAt: tomorrow(),
        maxUses: null,
        maxUsesPerUser: 1,
        ...overrides,
    });

/*
 * Applying a coupon to a basket and redeeming it at checkout are covered in
 * tests/integration/checkout.test.ts, against the multi-restaurant cart.
 */

describe("coupon administration is admin-only", () => {
    it("refuses a customer and accepts an admin", async () => {
        const customer = await makeAuthedUser({ role: "customer" });
        const admin = await makeAuthedUser({ role: "admin" });

        const payload = {
            code: "ADMIN10",
            discountType: "percentage",
            discountValue: 10,
            expiresAt: tomorrow().toISOString(),
        };

        const denied = await request(app).post("/coupon").set("Authorization", customer.auth).send(payload);
        expect(denied.status).toBe(403);
        expect(await Coupon.countDocuments({})).toBe(0);

        const allowed = await request(app).post("/coupon").set("Authorization", admin.auth).send(payload);
        expect(allowed.status).toBe(201);
        expect(allowed.body.coupon.maxUsesPerUser).toBe(1);
    });

    it("a customer cannot reset a coupon's usage counters", async () => {
        const customer = await makeAuthedUser({ role: "customer" });
        const coupon = await makeCoupon({ maxUses: 1 });
        await Coupon.updateOne({ _id: coupon._id }, { usedCount: 1 });

        const res = await request(app)
            .patch(`/coupon/${coupon._id}`)
            .set("Authorization", customer.auth)
            .send({ maxUses: 999 });

        expect(res.status).toBe(403);
        expect((await Coupon.findById(coupon._id))?.maxUses).toBe(1);
    });

    it("rejects a percentage discount above 100 with 422, not 500", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const res = await request(app)
            .post("/coupon")
            .set("Authorization", admin.auth)
            .send({
                code: "TOOMUCH",
                discountType: "percentage",
                discountValue: 150,
                expiresAt: tomorrow().toISOString(),
            });

        expect(res.status).toBe(422);
    });

    it("404s on a missing coupon instead of answering 200 with an empty array", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const res = await request(app)
            .get("/coupon/64b7f1f1f1f1f1f1f1f1f1f1")
            .set("Authorization", admin.auth);

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe("COUPON_NOT_FOUND");
    });
});
