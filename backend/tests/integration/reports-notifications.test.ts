import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Order } from "../../src/modules/Order/order.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { AuditEvent } from "../../src/modules/Audit/audit.model";
import { makeAuthedUser, makeBurger, makeStorefront, pick } from "../helpers/factories";

/**
 * Dashboards read what orders say, scoped like order lists; notifications are
 * the recipient's own feed. Also: administrator changes to coupons and
 * categories now reach the audit log as field names.
 */

const oid = (v: unknown) => v as Types.ObjectId;

async function cashOrder(store: Awaited<ReturnType<typeof makeStorefront>>, quantity = 1) {
    const burger = await makeBurger(oid(store.branch._id), { price: 100 });
    await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), quantity, selections: pick(burger, { Size: ["Single"] }) });
    const res = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
    return res.body.order._id as string;
}

describe("GET /reports/dashboard", () => {
    it("a vendor sees their own branches' figures; an administrator sees the platform", async () => {
        const mine = await makeStorefront({ fee: 20 });
        const theirs = await makeStorefront({ fee: 20 });
        const admin = await makeAuthedUser({ role: "admin" });
        await cashOrder(mine, 2); // 200 + 20
        const cancelled = await cashOrder(mine, 1);
        await request(app).patch(`/order/manage/${cancelled}/status`).set("Authorization", mine.vendor.auth).send({ status: "cancelled", reason: "Closed" });
        await cashOrder(theirs, 3); // 300 + 20

        const vendorView = await request(app).get("/reports/dashboard").set("Authorization", mine.vendor.auth);
        expect(vendorView.status).toBe(200);
        expect(vendorView.body.summary).toMatchObject({ orders: 2, revenue: 220, cancelled: 1, deliveryFees: 20 });
        expect(vendorView.body.topProducts).toEqual([expect.objectContaining({ name: "Smash Burger", quantity: 2 })]);
        expect(vendorView.body.branches.map((b: { _id: string }) => b._id)).toEqual([String(mine.branch._id)]);
        expect(vendorView.body).not.toHaveProperty("platform");
        expect(vendorView.body.series.length).toBeGreaterThanOrEqual(30);

        const adminView = await request(app).get("/reports/dashboard").set("Authorization", admin.auth);
        expect(adminView.body.summary).toMatchObject({ orders: 3, revenue: 540 });
        expect(adminView.body.platform).toMatchObject({ customers: 2, vendors: 2, restaurants: 2 });

        const sneaky = await request(app).get(`/reports/dashboard?branchId=${theirs.branch._id}`).set("Authorization", mine.vendor.auth);
        expect(sneaky.body.summary.orders).toBe(0);
    });

    it("sales group by week, top products honour the limit, the leaderboard is admin-only", async () => {
        const store = await makeStorefront();
        const admin = await makeAuthedUser({ role: "admin" });
        await cashOrder(store);

        const weekly = await request(app).get("/reports/sales?groupBy=week").set("Authorization", admin.auth);
        expect(weekly.body.groupBy).toBe("week");
        expect(weekly.body.series.reduce((n: number, p: { orders: number }) => n + p.orders, 0)).toBe(1);

        expect((await request(app).get("/reports/top-products?limit=1").set("Authorization", store.vendor.auth)).body.products).toHaveLength(1);
        expect((await request(app).get("/reports/restaurants").set("Authorization", store.vendor.auth)).status).toBe(403);
        const board = await request(app).get("/reports/restaurants").set("Authorization", admin.auth);
        expect(board.body.restaurants).toEqual([expect.objectContaining({ _id: String(store.restaurant._id), orders: 1 })]);
    });

    it("refuses a backwards or oversized range, and customers", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const customer = await makeAuthedUser();
        expect((await request(app).get("/reports/dashboard?from=2026-03-02&to=2026-03-01").set("Authorization", admin.auth)).body.error.code).toBe("INVALID_RANGE");
        expect((await request(app).get("/reports/dashboard?from=2024-01-01&to=2026-03-01").set("Authorization", admin.auth)).body.error.code).toBe("INVALID_RANGE");
        expect((await request(app).get("/reports/dashboard").set("Authorization", customer.auth)).status).toBe(403);
    });

    it("counts orders by when they were created", async () => {
        const store = await makeStorefront();
        const admin = await makeAuthedUser({ role: "admin" });
        const id = await cashOrder(store);
        await Order.collection.updateOne({ _id: new Types.ObjectId(id) }, { $set: { createdAt: new Date("2025-01-01T12:00:00Z") } });
        expect((await request(app).get("/reports/dashboard").set("Authorization", admin.auth)).body.summary.orders).toBe(0);
        const then = await request(app).get("/reports/dashboard?from=2025-01-01T00:00:00Z&to=2025-01-02T00:00:00Z").set("Authorization", admin.auth);
        expect(then.body.summary.orders).toBe(1);
    });
});

describe("notifications", () => {
    it("the feed is the recipient's own, newest first, with an unread badge", async () => {
        const store = await makeStorefront();
        const orderId = await cashOrder(store);
        await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", store.vendor.auth).send({ status: "processing" });

        const feed = await request(app).get("/notifications").set("Authorization", store.customer.auth);
        expect(feed.status).toBe(200);
        expect(feed.body.notifications.map((n: { type: string }) => n.type)).toEqual(["order.processing", "order.placed"]);
        expect(feed.body.notifications[0]).toMatchObject({ isRead: false, data: { orderId, status: "processing" } });
        expect(feed.body.unreadCount).toBe(2);

        const vendorFeed = await request(app).get("/notifications").set("Authorization", store.vendor.auth);
        expect(vendorFeed.body.notifications.map((n: { type: string }) => n.type)).toEqual(["order.new"]);

        // Someone else's notification is not found for me.
        const foreign = vendorFeed.body.notifications[0]._id;
        expect((await request(app).patch(`/notifications/${foreign}/read`).set("Authorization", store.customer.auth)).status).toBe(404);

        await request(app).patch(`/notifications/${feed.body.notifications[0]._id}/read`).set("Authorization", store.customer.auth);
        expect((await request(app).get("/notifications/unread-count").set("Authorization", store.customer.auth)).body.unreadCount).toBe(1);
        expect((await request(app).get("/notifications?unreadOnly=true").set("Authorization", store.customer.auth)).body.notifications).toHaveLength(1);

        const all = await request(app).post("/notifications/read-all").set("Authorization", store.customer.auth);
        expect(all.body.updated).toBe(1);
        expect(await Notification.countDocuments({ userId: store.customer.user._id, readAt: { $exists: false } })).toBe(0);
    });

    it("requires a session", async () => {
        expect((await request(app).get("/notifications")).status).toBe(401);
    });
});

describe("administrator changes to coupons and categories are audited", () => {
    it("records field names, never values", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const created = await request(app)
            .post("/coupon")
            .set("Authorization", admin.auth)
            .send({ code: "AUDITME", discountType: "fixed", discountValue: 15, expiresAt: new Date(Date.now() + 86_400_000).toISOString() });
        await request(app).patch(`/coupon/${created.body.coupon._id}`).set("Authorization", admin.auth).send({ discountValue: 20 });
        await request(app).delete(`/coupon/${created.body.coupon._id}`).set("Authorization", admin.auth);

        const events = await AuditEvent.find({ entity: "coupon" }).sort({ at: 1 }).lean();
        expect(events.map((e) => e.action)).toEqual(["coupon.create", "coupon.update", "coupon.delete"]);
        expect(events[1].fields).toEqual(["discountValue"]);
        expect(JSON.stringify(events)).not.toContain("AUDITME");
    });
});
