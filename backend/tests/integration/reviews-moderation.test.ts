import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Product } from "../../src/modules/Product/product.model";
import { Restaurant } from "../../src/modules/Restaurant/restaurant.model";
import { AuditEvent } from "../../src/modules/Audit/audit.model";
import { makeAuthedUser, makeBranch, makeProduct, makeVendorBranch } from "../helpers/factories";

/**
 * Ratings are folded from VISIBLE reviews on every change, product first and
 * then its restaurant; administrators moderate, vendors read their own.
 */

const oid = (v: unknown) => v as Types.ObjectId;

const review = async (auth: string, productId: unknown, rating: number) =>
    request(app).post(`/reviews/product/${productId}`).set("Authorization", auth).send({ rating, comment: "ok" });

describe("rating aggregates", () => {
    it("fold product and restaurant ratings on create, edit and delete", async () => {
        const { restaurant, branch } = await makeVendorBranch();
        const second = await makeBranch({ restaurantId: oid(restaurant._id) });
        const burger = await makeProduct({ branchId: oid(branch._id) });
        const fries = await makeProduct({ branchId: oid(second._id) });
        const a = await makeAuthedUser();
        const b = await makeAuthedUser();

        await review(a.auth, burger._id, 5);
        const bReview = await review(b.auth, burger._id, 2);
        await review(a.auth, fries._id, 4);

        expect(await Product.findById(burger._id).lean()).toMatchObject({ ratingAverage: 3.5, ratingCount: 2 });
        // (5 + 2 + 4) / 3 = 3.67 -> 3.7, weighted across both branches
        expect(await Restaurant.findById(restaurant._id).lean()).toMatchObject({ ratingAverage: 3.7, ratingCount: 3 });

        await request(app).patch(`/reviews/${bReview.body.review._id}`).set("Authorization", b.auth).send({ rating: 4 });
        expect(await Product.findById(burger._id).lean()).toMatchObject({ ratingAverage: 4.5, ratingCount: 2 });

        await request(app).delete(`/reviews/${bReview.body.review._id}`).set("Authorization", b.auth);
        expect(await Product.findById(burger._id).lean()).toMatchObject({ ratingAverage: 5, ratingCount: 1 });
        expect(await Restaurant.findById(restaurant._id).lean()).toMatchObject({ ratingAverage: 4.5, ratingCount: 2 });

        const published = await request(app).get(`/products/${burger._id}`);
        expect(published.body.product.rating).toEqual({ average: 5, count: 1 });
    });

    it("only customers may post a review", async () => {
        const product = await makeProduct();
        const vendor = await makeAuthedUser({ role: "vendor" });
        expect((await review(vendor.auth, product._id, 5)).status).toBe(403);
    });
});

describe("moderation", () => {
    it("an administrator hides a review: out of the public list, out of the rating, audited", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const product = await makeProduct();
        const a = await makeAuthedUser();
        const b = await makeAuthedUser();
        await review(a.auth, product._id, 5);
        const abusive = await review(b.auth, product._id, 1);

        const hide = await request(app)
            .patch(`/reviews/${abusive.body.review._id}/visibility`)
            .set("Authorization", admin.auth)
            .send({ isHidden: true });

        expect(hide.status).toBe(200);
        expect(hide.body.review).toMatchObject({ isHidden: true, product: { _id: String(product._id) } });
        expect(hide.body.review.hiddenAt).toEqual(expect.any(String));

        const publicList = await request(app).get(`/reviews/product/${product._id}`);
        expect(publicList.body.count).toBe(1);
        expect(await Product.findById(product._id).lean()).toMatchObject({ ratingAverage: 5, ratingCount: 1 });
        expect(await AuditEvent.findOne({ entity: "review" }).lean()).toMatchObject({ action: "review.hide", fields: ["isHidden"] });

        await request(app).patch(`/reviews/${abusive.body.review._id}/visibility`).set("Authorization", admin.auth).send({ isHidden: false });
        expect(await Product.findById(product._id).lean()).toMatchObject({ ratingAverage: 3, ratingCount: 2 });
    });

    it("hiding is for administrators only, and 404s an unknown review", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const vendor = await makeAuthedUser({ role: "vendor" });
        const product = await makeProduct();
        const a = await makeAuthedUser();
        const posted = await review(a.auth, product._id, 3);

        expect((await request(app).patch(`/reviews/${posted.body.review._id}/visibility`).set("Authorization", vendor.auth).send({ isHidden: true })).status).toBe(403);
        const ghost = await request(app).patch(`/reviews/${new Types.ObjectId()}/visibility`).set("Authorization", admin.auth).send({ isHidden: true });
        expect(ghost.status).toBe(404);
        expect(ghost.body.error.code).toBe("REVIEW_NOT_FOUND");
    });

    it("GET /reviews/manage: everything for an admin, own products for a vendor, filters work", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const mine = await makeVendorBranch();
        const theirs = await makeVendorBranch();
        const myProduct = await makeProduct({ branchId: oid(mine.branch._id), name: "Mine" });
        const theirProduct = await makeProduct({ branchId: oid(theirs.branch._id), name: "Theirs" });
        const a = await makeAuthedUser();
        const hidden = await review(a.auth, myProduct._id, 1);
        await review(a.auth, theirProduct._id, 5);
        await request(app).patch(`/reviews/${hidden.body.review._id}/visibility`).set("Authorization", admin.auth).send({ isHidden: true });

        const vendorView = await request(app).get("/reviews/manage").set("Authorization", mine.vendor.auth);
        expect(vendorView.status).toBe(200);
        expect(vendorView.body.reviews).toHaveLength(1);
        expect(vendorView.body.reviews[0]).toMatchObject({ isHidden: true, product: { name: "Mine" } });

        const sneaky = await request(app).get(`/reviews/manage?productId=${theirProduct._id}`).set("Authorization", mine.vendor.auth);
        expect(sneaky.body.reviews).toEqual([]);

        const all = await request(app).get("/reviews/manage").set("Authorization", admin.auth);
        expect(all.body.pagination.total).toBe(2);
        const visible = await request(app).get("/reviews/manage?isHidden=false").set("Authorization", admin.auth);
        expect(visible.body.reviews.map((r: { rating: number }) => r.rating)).toEqual([5]);
        const fives = await request(app).get("/reviews/manage?rating=5").set("Authorization", admin.auth);
        expect(fives.body.reviews).toHaveLength(1);

        const customer = await makeAuthedUser();
        expect((await request(app).get("/reviews/manage").set("Authorization", customer.auth)).status).toBe(403);
    });
});
