import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Coupon } from "../../src/modules/Coupon/coupon.model";
import { redeemCoupon } from "../../src/modules/Coupon/coupon.service";
import { makeAuthedUser } from "../helpers/factories";

/**
 * The HTTP surface of the admin endpoints. `coupon.test.ts` covers redemption
 * through Cart and Order and is left untouched; this file covers the contract and
 * the security properties that nothing was pinning before the migration.
 */

const tomorrow = () => new Date(Date.now() + 86_400_000);

const validPayload = (overrides: Record<string, unknown> = {}) => ({
    code: "SAVE20",
    discountType: "fixed",
    discountValue: 20,
    expiresAt: tomorrow().toISOString(),
    ...overrides,
});

const seed = (overrides: Record<string, unknown> = {}) =>
    Coupon.create({
        code: "SEEDED",
        discountType: "fixed",
        discountValue: 10,
        minAmount: 0,
        expiresAt: tomorrow(),
        maxUses: null,
        maxUsesPerUser: 1,
        ...overrides,
    });

describe("coupon response contract", () => {
    it("never publishes __v, on any endpoint", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });

        const created = await request(app).post("/coupon").set("Authorization", auth).send(validPayload());
        const id = created.body.coupon._id;
        const list = await request(app).get("/coupon").set("Authorization", auth);
        const one = await request(app).get(`/coupon/${id}`).set("Authorization", auth);
        const patched = await request(app)
            .patch(`/coupon/${id}`)
            .set("Authorization", auth)
            .send({ minAmount: 5 });

        expect(created.body.coupon).not.toHaveProperty("__v");
        expect(list.body.coupons[0]).not.toHaveProperty("__v");
        expect(one.body.coupon).not.toHaveProperty("__v");
        expect(patched.body.coupon).not.toHaveProperty("__v");
    });

    it("keeps the envelope each endpoint has always had", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const created = await request(app).post("/coupon").set("Authorization", auth).send(validPayload());
        const id = created.body.coupon._id;

        expect(created.status).toBe(201);
        expect(Object.keys(created.body).sort()).toEqual(["coupon", "message", "success"]);
        expect(created.body.message).toBe("Coupon created successfully");

        const list = await request(app).get("/coupon").set("Authorization", auth);
        // No message, no count, no pagination — those absences are the contract.
        expect(Object.keys(list.body).sort()).toEqual(["coupons", "success"]);

        const one = await request(app).get(`/coupon/${id}`).set("Authorization", auth);
        expect(Object.keys(one.body).sort()).toEqual(["coupon", "success"]);

        const deleted = await request(app).delete(`/coupon/${id}`).set("Authorization", auth);
        expect(Object.keys(deleted.body).sort()).toEqual(["message", "success"]);
        expect(deleted.body.message).toBe("Coupon deleted successfully");
    });

    it("returns the full field set with unlimited maxUses as null", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const res = await request(app).post("/coupon").set("Authorization", auth).send(validPayload());

        expect(Object.keys(res.body.coupon).sort()).toEqual(
            [
                "_id", "code", "createdAt", "discountType", "discountValue", "expiresAt",
                "isActive", "maxUses", "maxUsesPerUser", "minAmount", "restaurantId", "updatedAt", "usage", "usedCount",
            ].sort()
        );
        expect(res.body.coupon.maxUses).toBeNull();
        expect(res.body.coupon.usedCount).toBe(0);
        expect(res.body.coupon.usage).toEqual({});
        expect(res.body.coupon.isActive).toBe(true);
        expect(res.body.coupon.minAmount).toBe(0);
        expect(res.body.coupon.maxUsesPerUser).toBe(1);
    });

    it("stores the code uppercase whatever case was sent", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const res = await request(app).post("/coupon").set("Authorization", auth).send(validPayload({ code: "lower20" }));

        expect(res.body.coupon.code).toBe("LOWER20");
    });

    /** The list has never been paginated, and this migration did not make it so. */
    it("returns every coupon and ignores query parameters", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        await seed({ code: "AAA" });
        await seed({ code: "BBB" });
        await seed({ code: "CCC" });

        const res = await request(app).get("/coupon?page=2&limit=1&sort=-code").set("Authorization", auth);

        expect(res.status).toBe(200);
        expect(res.body.coupons).toHaveLength(3);
        expect(res.body).not.toHaveProperty("pagination");
    });
});

describe("coupon validation", () => {
    const adminPost = async (payload: Record<string, unknown>) => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        return request(app).post("/coupon").set("Authorization", auth).send(payload);
    };

    it("rejects a percentage discount above 100", async () => {
        expect((await adminPost(validPayload({ discountType: "percentage", discountValue: 150 }))).status).toBe(422);
    });

    it("requires an expiry, and requires it to be in the future", async () => {
        const missing = validPayload();
        delete (missing as Record<string, unknown>).expiresAt;
        expect((await adminPost(missing)).status).toBe(422);
        expect((await adminPost(validPayload({ expiresAt: new Date(Date.now() - 1000).toISOString() }))).status).toBe(422);
    });

    it("rejects a non-positive discount and a negative minimum", async () => {
        expect((await adminPost(validPayload({ discountValue: 0 }))).status).toBe(422);
        expect((await adminPost(validPayload({ minAmount: -5 }))).status).toBe(422);
    });

    it("rejects an unknown discount type", async () => {
        expect((await adminPost(validPayload({ discountType: "buy-one-get-one" }))).status).toBe(422);
    });

    it("answers 409 for a duplicate code", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        await request(app).post("/coupon").set("Authorization", auth).send(validPayload());
        const again = await request(app).post("/coupon").set("Authorization", auth).send(validPayload({ discountValue: 5 }));

        expect(again.status).toBe(409);
        expect(await Coupon.countDocuments({})).toBe(1);
    });

    it("rejects a malformed id with 422 and a missing coupon with 404", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });

        expect((await request(app).get("/coupon/not-an-id").set("Authorization", auth)).status).toBe(422);

        const missing = await request(app).get(`/coupon/${new Types.ObjectId()}`).set("Authorization", auth);
        expect(missing.status).toBe(404);
        expect(missing.body.error.code).toBe("COUPON_NOT_FOUND");
    });

    it("rejects an update that asks for nothing", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const coupon = await seed();
        expect((await request(app).patch(`/coupon/${coupon._id}`).set("Authorization", auth).send({})).status).toBe(422);
    });

    /**
     * The defect this migration found. Creation refused a discount above 100%,
     * but the update path had no such rule: `PATCH { discountValue: 150 }` on a
     * percentage coupon answered 200, and so did a PATCH that stated
     * `discountType: "percentage", discountValue: 200` outright. A coupon could be
     * edited into a state the API refuses to create.
     */
    describe("a percentage discount cannot exceed 100, on update as well as create", () => {
        const percentageCoupon = async (auth: string) => {
            const res = await request(app)
                .post("/coupon")
                .set("Authorization", auth)
                .send(validPayload({ code: "PCT", discountType: "percentage", discountValue: 10 }));
            return res.body.coupon._id as string;
        };

        it("rejects a value-only update that pushes a percentage coupon over 100", async () => {
            const { auth } = await makeAuthedUser({ role: "admin" });
            const id = await percentageCoupon(auth);

            const res = await request(app)
                .patch(`/coupon/${id}`)
                .set("Authorization", auth)
                .send({ discountValue: 150 });

            expect(res.status).toBe(422);
            expect(res.body.error.code).toBe("VALIDATION_ERROR");
            expect((await Coupon.findById(id))?.discountValue).toBe(10);
        });

        it("rejects an update that states both an over-100 value and the percentage type", async () => {
            const { auth } = await makeAuthedUser({ role: "admin" });
            const id = await percentageCoupon(auth);

            const res = await request(app)
                .patch(`/coupon/${id}`)
                .set("Authorization", auth)
                .send({ discountType: "percentage", discountValue: 200 });

            expect(res.status).toBe(422);
            expect((await Coupon.findById(id))?.discountValue).toBe(10);
        });

        it("still allows a fixed discount above 100, which is a normal amount", async () => {
            const { auth } = await makeAuthedUser({ role: "admin" });
            const coupon = await seed({ code: "FIXEDBIG", discountType: "fixed", discountValue: 10 });

            const res = await request(app)
                .patch(`/coupon/${coupon._id}`)
                .set("Authorization", auth)
                .send({ discountValue: 250 });

            expect(res.status).toBe(200);
            expect(res.body.coupon.discountValue).toBe(250);
        });

        it("allows switching a percentage coupon to fixed and above 100 in one request", async () => {
            const { auth } = await makeAuthedUser({ role: "admin" });
            const id = await percentageCoupon(auth);

            const res = await request(app)
                .patch(`/coupon/${id}`)
                .set("Authorization", auth)
                .send({ discountType: "fixed", discountValue: 250 });

            expect(res.status).toBe(200);
            expect(res.body.coupon).toMatchObject({ discountType: "fixed", discountValue: 250 });
        });

        it("still answers 404 for a coupon that does not exist", async () => {
            const { auth } = await makeAuthedUser({ role: "admin" });
            const res = await request(app)
                .patch(`/coupon/${new Types.ObjectId()}`)
                .set("Authorization", auth)
                .send({ discountValue: 150 });

            expect(res.status).toBe(404);
        });
    });

    /** Retiring a live coupon by moving its expiry into the past is legitimate. */
    /**
     * Retiring a live coupon by ending it in the past is legitimate, which is why
     * `updateCouponSchema` does not require a future date the way creation does.
     * A 200 alone would not prove it: the value has to actually land, and the
     * coupon has to actually behave as expired afterwards.
     */
    it("allows an update to set an expiry in the past, and stores it", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const coupon = await seed();
        const past = new Date(Date.now() - 1000);

        const res = await request(app)
            .patch(`/coupon/${coupon._id}`)
            .set("Authorization", auth)
            .send({ expiresAt: past.toISOString() });

        expect(res.status).toBe(200);
        expect(res.body.coupon.expiresAt).toBe(past.toISOString());
        expect((await Coupon.findById(coupon._id))?.expiresAt?.toISOString()).toBe(past.toISOString());

        // And it is expired for real: redemption refuses it.
        await expect(redeemCoupon(res.body.coupon.code, String(new Types.ObjectId()))).rejects.toMatchObject({
            code: "COUPON_EXPIRED",
        });
    });

    /**
     * 100 is a legal percentage - creation accepts it - so an update must too.
     * The service skips its extra read for anything at or below 100, and this
     * pins the boundary rather than trusting the comparison.
     */
    it("accepts exactly 100 as a percentage discount on update", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        const coupon = await seed({ discountType: "percentage", discountValue: 10 });

        const res = await request(app)
            .patch(`/coupon/${coupon._id}`)
            .set("Authorization", auth)
            .send({ discountValue: 100 });

        expect(res.status).toBe(200);
        expect(res.body.coupon.discountValue).toBe(100);
        expect((await Coupon.findById(coupon._id))?.discountValue).toBe(100);
    });
});

describe("coupon authorization", () => {
    const routes = (id: string) => [
        { method: "get" as const, path: "/coupon" },
        { method: "get" as const, path: `/coupon/${id}` },
        { method: "post" as const, path: "/coupon" },
        { method: "patch" as const, path: `/coupon/${id}` },
        { method: "delete" as const, path: `/coupon/${id}` },
    ];

    it("refuses every endpoint without a token", async () => {
        const coupon = await seed();
        for (const route of routes(String(coupon._id))) {
            const res = await request(app)[route.method](route.path).send(validPayload());
            expect([route.path, res.status]).toEqual([route.path, 401]);
        }
    });

    it("refuses every endpoint to a customer", async () => {
        const { auth } = await makeAuthedUser({ role: "customer" });
        const coupon = await seed();

        for (const route of routes(String(coupon._id))) {
            const res = await request(app)[route.method](route.path).set("Authorization", auth).send(validPayload());
            expect([route.path, res.status]).toEqual([route.path, 403]);
        }
        expect(await Coupon.countDocuments({})).toBe(1);
    });
});

describe("hostile input", () => {
    /**
     * The property that makes usage limits worth anything: an administrator can
     * change a coupon's rules but cannot rewrite how many times it has been used.
     */
    it("will not let a create or update write the usage counters", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });

        const created = await request(app)
            .post("/coupon")
            .set("Authorization", auth)
            .send(validPayload({ usedCount: 99, usage: { someone: 7 }, isActive: false, _id: new Types.ObjectId() }));

        expect(created.status).toBe(201);
        const afterCreate = await Coupon.findOne({ code: "SAVE20" }).lean();
        expect(afterCreate?.usedCount).toBe(0);
        expect(afterCreate?.usage).toEqual({});
        expect(afterCreate?.isActive).toBe(true);

        await Coupon.updateOne({ code: "SAVE20" }, { $inc: { usedCount: 3, "usage.victim": 3 } });

        const patched = await request(app)
            .patch(`/coupon/${created.body.coupon._id}`)
            .set("Authorization", auth)
            .send({ minAmount: 1, usedCount: 0, usage: {} });

        expect(patched.status).toBe(200);
        const afterPatch = await Coupon.findOne({ code: "SAVE20" }).lean();
        expect(afterPatch?.usedCount).toBe(3);
        expect(afterPatch?.usage).toEqual({ victim: 3 });
        expect(afterPatch?.minAmount).toBe(1);
    });

    it("rejects query operators in the id instead of passing them to the database", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });

        for (const id of ["not-an-id", "%7B%22$ne%22:null%7D"]) {
            const res = await request(app).get(`/coupon/${id}`).set("Authorization", auth);
            expect(res.status).toBe(422);
            expect(res.body.error.code).toBe("VALIDATION_ERROR");
        }
    });

    it("cannot be steered by extra query parameters on the list", async () => {
        const { auth } = await makeAuthedUser({ role: "admin" });
        await seed({ code: "ONE" });
        await seed({ code: "TWO", isActive: false });

        const res = await request(app)
            .get("/coupon?isActive[$ne]=false&code[$regex]=.*")
            .set("Authorization", auth);

        expect(res.status).toBe(200);
        expect(res.body.coupons).toHaveLength(2);
    });
});
