import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Order } from "../../src/modules/Order/order.model";
import { Product } from "../../src/modules/Product/product.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { AuditEvent } from "../../src/modules/Audit/audit.model";
import { PlatformSettings } from "../../src/modules/Settings/settings.model";
import { makeAuthedUser, makeBurger, makeStorefront, pick } from "../helpers/factories";
import { deliver, sessionEvent, stripeFake } from "../helpers/stripe-fake";

/**
 * Background jobs, run the way an administrator (or the clock) runs them:
 * orders no restaurant accepted are cancelled, restaurants are reminded about
 * orders placed ahead, and a job never runs twice at once.
 */

beforeAll(() => stripeFake.install());
beforeEach(() => stripeFake.reset());

const MIN = 60_000;
const oid = (v: unknown) => v as Types.ObjectId;
const admin = () => makeAuthedUser({ role: "admin" });
const run = async (name: string) => request(app).post(`/jobs/${name}/run`).set("Authorization", (await admin()).auth);
const age = (id: string, minutes: number) => Order.collection.updateOne({ _id: new Types.ObjectId(id) }, { $set: { placedAt: new Date(Date.now() - minutes * MIN) } });

async function placed(options: { card?: boolean; scheduledFor?: Date } = {}) {
    const store = await makeStorefront();
    const burger = await makeBurger(oid(store.branch._id), { price: 100, quantity: 10 });
    await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), quantity: 2, selections: pick(burger, { Size: ["Single"] }) });
    const body = { addressId: String(store.address._id), paymentMethod: options.card ? "card" : "cash", ...(options.scheduledFor ? { scheduledFor: options.scheduledFor.toISOString() } : {}) };
    const res = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send(body);
    let orderId: string = res.body.order?._id ?? res.body.orderId;
    if (options.card) {
        await deliver(sessionEvent(stripeFake.last()));
        orderId = res.body.orderId;
    }
    return { ...store, burger, orderId };
}

describe("orders a restaurant did not accept", () => {
    it("are cancelled by the platform after the timeout: stock back, customer told why, audited as the system", async () => {
        const { customer, burger, orderId } = await placed();
        const fresh = await placed();
        await age(orderId, 11);
        await request(app).patch("/auth/me").set("Authorization", customer.auth).send({ language: "ar" });

        const res = await run("orders.expire-unaccepted");
        expect(res.status).toBe(200);
        expect(res.body.result).toBe("Cancelled 1 unaccepted order(s)");

        const order = (await Order.findById(orderId).lean())!;
        expect(order).toMatchObject({ orderStatus: "cancelled", cancellation: { byRole: "system", reason: "The restaurant did not accept the order in time" } });
        expect(order.timeline[order.timeline.length - 1]).toMatchObject({ status: "cancelled", byRole: "system" });
        expect((await Product.findById(burger._id))!.quantity).toBe(10);
        const told = await Notification.findOne({ userId: customer.user._id, type: "order.cancelled" }).lean();
        expect(told!.body).toContain("المطعم ماقبلش الطلب في الوقت المحدد");
        expect(await AuditEvent.countDocuments({ action: "order.cancelled", actorRole: "system", entityId: orderId })).toBe(1);

        expect((await Order.findById(fresh.orderId).lean())!.orderStatus).toBe("pending");
    });

    it("a paid card order is refunded; an accepted order and a switched-off timeout are left alone", async () => {
        const card = await placed({ card: true });
        await age(card.orderId, 30);
        const accepted = await placed();
        await request(app).patch(`/order/manage/${accepted.orderId}/status`).set("Authorization", accepted.vendor.auth).send({ status: "processing" });
        await age(accepted.orderId, 30);

        await PlatformSettings.updateOne({ key: "platform" }, { $set: { acceptanceTimeoutMinutes: 0 } }, { upsert: true });
        expect((await run("orders.expire-unaccepted")).body.result).toBe("Off (acceptance timeout is 0)");

        await PlatformSettings.updateOne({ key: "platform" }, { $set: { acceptanceTimeoutMinutes: 10 } });
        await run("orders.expire-unaccepted");
        expect((await Order.findById(card.orderId).lean())).toMatchObject({ orderStatus: "cancelled", refund: { status: "succeeded" } });
        expect(stripeFake.refunds).toHaveLength(1);
        expect((await Order.findById(accepted.orderId).lean())!.orderStatus).toBe("processing");
    });

    it("an order placed ahead is late only once it should already be in preparation", async () => {
        const later = await placed({ scheduledFor: new Date(Date.now() + 3 * 60 * MIN) });
        const soon = await placed({ scheduledFor: new Date(Date.now() + 50 * MIN) });
        expect(soon.orderId).toBeDefined();
        await age(later.orderId, 60);
        await age(soon.orderId, 60);
        // `soon` should have started 10 minutes ago (50 minutes away, 60 minutes to prepare and deliver).
        await Order.updateOne({ _id: soon.orderId }, { $set: { etaMinutes: 60 } });
        await run("orders.expire-unaccepted");
        expect((await Order.findById(later.orderId).lean())!.orderStatus).toBe("pending");
        expect((await Order.findById(soon.orderId).lean())!.orderStatus).toBe("cancelled");
    });
});

describe("reminders for orders placed ahead", () => {
    it("tell the restaurant once, a quarter of an hour before it must start", async () => {
        const due = await placed({ scheduledFor: new Date(Date.now() + 55 * MIN) });
        const notYet = await placed({ scheduledFor: new Date(Date.now() + 5 * 60 * MIN) });
        await request(app).patch(`/order/manage/${due.orderId}/status`).set("Authorization", due.vendor.auth).send({ status: "processing" });
        await Order.updateOne({ _id: due.orderId }, { $set: { etaMinutes: 45 } });

        expect((await run("orders.remind-scheduled")).body.result).toBe("Reminded 1 restaurant(s)");
        const note = await Notification.findOne({ userId: due.vendor.user._id, type: "order.scheduled_reminder" }).lean();
        expect(note!.title).toMatch(/^Start on scheduled order #/);
        expect(await Notification.countDocuments({ userId: notYet.vendor.user._id, type: "order.scheduled_reminder" })).toBe(0);

        expect((await run("orders.remind-scheduled")).body.result).toBe("Reminded 0 restaurant(s)");
    });
});

describe("running jobs", () => {
    it("lists every job with how it last ran, for administrators only", async () => {
        await run("finance.reconcile");
        const boss = await admin();
        const res = await request(app).get("/jobs").set("Authorization", boss.auth);
        expect(res.body.jobs.map((j: { name: string }) => j.name)).toEqual(["orders.expire-unaccepted", "orders.remind-scheduled", "dispatch.retry", "finance.reconcile", "devices.forget-stale"]);
        expect(res.body.jobs.find((j: { name: string }) => j.name === "finance.reconcile")).toMatchObject({ runs: 1, running: false, lastResult: expect.stringContaining("Checked"), lastError: null });
        expect((await request(app).get("/jobs").set("Authorization", (await makeAuthedUser({ role: "vendor" })).auth)).status).toBe(403);
        expect((await request(app).post("/jobs/nope/run").set("Authorization", boss.auth)).status).toBe(422);
    });

    it("never runs the same job twice at once", async () => {
        const boss = await admin();
        const results = await Promise.all([1, 2, 3].map(() => request(app).post("/jobs/finance.reconcile/run").set("Authorization", boss.auth)));
        const statuses = results.map((r) => r.status).sort();
        expect(statuses.filter((s) => s === 200).length).toBeGreaterThanOrEqual(1);
        for (const r of results.filter((x) => x.status !== 200)) expect(r.body.error.code).toBe("JOB_RUNNING");
    });
});
