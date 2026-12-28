import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Order } from "../../src/modules/Order/order.model";
import { OrderIssue } from "../../src/modules/Issue/issue.model";
import { LedgerEntry } from "../../src/modules/Finance/finance.model";
import { WalletEntry } from "../../src/modules/Wallet/wallet.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { AuditEvent } from "../../src/modules/Audit/audit.model";
import { makeAuthedUser, makeBurger, makeStorefront, pick } from "../helpers/factories";
import { deliver as deliverHook, sessionEvent, stripeFake } from "../helpers/stripe-fake";

/**
 * A customer reports a problem with an order; the restaurant and support
 * answer in a thread; an administrator settles it with a wallet credit or a
 * card refund, charged to the restaurant or absorbed by the platform.
 */

beforeAll(() => stripeFake.install());
beforeEach(() => stripeFake.reset());

const oid = (v: unknown) => v as Types.ObjectId;

async function deliveredOrder(options: { card?: boolean } = {}) {
    const store = await makeStorefront({ fee: 25 });
    const burger = await makeBurger(oid(store.branch._id), { price: 100 });
    await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), quantity: 2, selections: pick(burger, { Size: ["Single"] }) });
    let orderId: string;
    if (options.card) {
        const started = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "card" });
        await deliverHook(sessionEvent(stripeFake.last()));
        orderId = started.body.orderId;
    } else {
        const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
        orderId = placed.body.order._id;
    }
    await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", store.vendor.auth).send({ status: "processing" });
    await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", store.vendor.auth).send({ status: "delivered" });
    const admin = await makeAuthedUser({ role: "admin" });
    return { ...store, burger, orderId, admin };
}

const report = (auth: string, body: Record<string, unknown>) => request(app).post("/issues").set("Authorization", auth).send(body);

describe("reporting a problem", () => {
    it("the customer reports once per delivered order; the restaurant is told and sees it", async () => {
        const s = await deliveredOrder();
        expect((await request(app).get(`/order/${s.orderId}`).set("Authorization", s.customer.auth)).body.order.canReport).toBe(true);

        const res = await report(s.customer.auth, { orderId: s.orderId, category: "missing_item", description: "Only one burger came", items: [{ productId: String(s.burger._id), quantity: 1 }] });
        expect(res.status).toBe(201);
        expect(res.body.issue).toMatchObject({ status: "open", category: "missing_item", items: [{ name: "Smash Burger", quantity: 1 }], resolution: null });
        expect(await Notification.countDocuments({ userId: s.vendor.user._id, type: "issue.reported" })).toBe(1);

        const again = await report(s.customer.auth, { orderId: s.orderId, category: "quality", description: "And it was cold" });
        expect(again.body.error.code).toBe("ISSUE_EXISTS");

        const vendorList = await request(app).get("/issues").set("Authorization", s.vendor.auth);
        expect(vendorList.body.issues.map((i: { _id: string }) => i._id)).toEqual([res.body.issue._id]);
        const otherVendor = await makeAuthedUser({ role: "vendor" });
        expect((await request(app).get("/issues").set("Authorization", otherVendor.auth)).body.issues).toEqual([]);
        expect((await request(app).get(`/issues/${res.body.issue._id}`).set("Authorization", otherVendor.auth)).status).toBe(404);
        expect((await request(app).get(`/issues?orderId=${s.orderId}`).set("Authorization", s.customer.auth)).body.issues).toHaveLength(1);
    });

    it("refuses an order still in progress, too old, someone else's, or items not on it", async () => {
        const s = await deliveredOrder();
        expect((await report(s.customer.auth, { orderId: s.orderId, category: "wrong_item", description: "Not what I ordered", items: [{ productId: String(new Types.ObjectId()), quantity: 1 }] })).status).toBe(422);
        expect((await report(s.customer.auth, { orderId: s.orderId, category: "wrong_item", description: "Too many", items: [{ productId: String(s.burger._id), quantity: 3 }] })).status).toBe(422);
        expect((await report((await makeAuthedUser()).auth, { orderId: s.orderId, category: "late", description: "So late" })).status).toBe(404);

        const o = (await Order.findById(s.orderId).lean())!;
        const timeline = o.timeline.map((t) => (t.status === "delivered" ? { ...t, at: new Date(Date.now() - 8 * 86_400_000) } : t));
        await Order.collection.updateOne({ _id: new Types.ObjectId(s.orderId) }, { $set: { timeline } });
        const old = await report(s.customer.auth, { orderId: s.orderId, category: "late", description: "So late" });
        expect(old.body.error.code).toBe("ORDER_NOT_REPORTABLE");

        const fresh = await makeStorefront();
        const burger = await makeBurger(oid(fresh.branch._id));
        await request(app).post("/cart/items").set("Authorization", fresh.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
        const pending = await request(app).post("/order/checkout").set("Authorization", fresh.customer.auth).send({ addressId: String(fresh.address._id), paymentMethod: "cash" });
        expect((await report(fresh.customer.auth, { orderId: pending.body.order._id, category: "late", description: "Where is it" })).body.error.code).toBe("ORDER_NOT_REPORTABLE");
    });
});

describe("the conversation", () => {
    it("the restaurant's first reply puts it in review; each side is told; a closed issue takes no more", async () => {
        const s = await deliveredOrder();
        const { body } = await report(s.customer.auth, { orderId: s.orderId, category: "quality", description: "Cold fries" });
        const id: string = body.issue._id;

        const reply = await request(app).post(`/issues/${id}/messages`).set("Authorization", s.vendor.auth).send({ body: "Sorry! Sending new ones." });
        expect(reply.status).toBe(201);
        expect(reply.body.issue.status).toBe("in_review");
        expect(await Notification.countDocuments({ userId: s.customer.user._id, type: "issue.reply" })).toBe(1);
        await request(app).post(`/issues/${id}/messages`).set("Authorization", s.customer.auth).send({ body: "Thanks" });
        expect(await Notification.countDocuments({ userId: s.vendor.user._id, type: "issue.reply" })).toBe(1);

        const thread = await request(app).get(`/issues/${id}`).set("Authorization", s.customer.auth);
        expect(thread.body.messages.map((m: { authorRole: string; mine: boolean }) => [m.authorRole, m.mine])).toEqual([
            ["vendor", false],
            ["customer", true],
        ]);

        const rejected = await request(app).post(`/issues/${id}/reject`).set("Authorization", s.admin.auth).send({ note: "Photos show hot food" });
        expect(rejected.body.issue).toMatchObject({ status: "rejected", rejection: { note: "Photos show hot food" } });
        expect(await Notification.countDocuments({ userId: s.customer.user._id, type: "issue.rejected" })).toBe(1);
        expect((await request(app).post(`/issues/${id}/messages`).set("Authorization", s.customer.auth).send({ body: "But..." })).body.error.code).toBe("ISSUE_CLOSED");
        expect((await request(app).post(`/issues/${id}/resolve`).set("Authorization", s.vendor.auth).send({ type: "none" })).status).toBe(403);
    });
});

describe("settling", () => {
    it("a wallet credit charged to the restaurant: the customer is credited once, the restaurant's balance carries it", async () => {
        const s = await deliveredOrder();
        const { body } = await report(s.customer.auth, { orderId: s.orderId, category: "missing_item", description: "One burger missing" });
        const id: string = body.issue._id;

        const tooMuch = await request(app).post(`/issues/${id}/resolve`).set("Authorization", s.admin.auth).send({ type: "wallet_credit", amount: 500, chargeTo: "restaurant" });
        expect(tooMuch.body.error.code).toBe("AMOUNT_TOO_HIGH");

        const res = await request(app).post(`/issues/${id}/resolve`).set("Authorization", s.admin.auth).send({ type: "wallet_credit", amount: 100, chargeTo: "restaurant", note: "One burger" });
        expect(res.status).toBe(200);
        expect(res.body.issue).toMatchObject({ status: "resolved", resolution: { type: "wallet_credit", amount: 100, chargedTo: "restaurant" } });
        expect((await request(app).get("/wallet").set("Authorization", s.customer.auth)).body.wallet.balance).toBe(100);
        const charge = (await LedgerEntry.findOne({ key: `issue:${id}:1:charge` }).lean())!;
        expect(charge).toMatchObject({ party: "restaurant", type: "adjustment", amount: -100 });
        expect(await Notification.countDocuments({ userId: s.vendor.user._id, type: "issue.charged" })).toBe(1);
        expect(await Notification.countDocuments({ userId: s.customer.user._id, type: "issue.resolved" })).toBe(1);

        const statement = await request(app).get(`/finance/restaurants/${s.restaurant._id}`).set("Authorization", s.vendor.auth);
        expect(statement.body.totals.adjustments).toBe(-100);
        // The customer never sees who bore it.
        expect((await request(app).get(`/issues/${id}`).set("Authorization", s.customer.auth)).body.issue.resolution.chargedTo).toBe("platform");

        const twice = await request(app).post(`/issues/${id}/resolve`).set("Authorization", s.admin.auth).send({ type: "wallet_credit", amount: 100 });
        expect(twice.body.error.code).toBe("ISSUE_CLOSED");
        expect(await WalletEntry.countDocuments({ key: `issue:${id}:1:credit` })).toBe(1);
        const audit = (await AuditEvent.findOne({ action: "issue.resolve.wallet_credit", entityId: id }).lean())!;
        expect(JSON.stringify(audit)).not.toContain("One burger");
    });

    it("two administrators resolving at once: exactly one wins", async () => {
        const s = await deliveredOrder();
        const { body } = await report(s.customer.auth, { orderId: s.orderId, category: "late", description: "An hour late" });
        const other = await makeAuthedUser({ role: "admin" });
        const [a, b] = await Promise.all([
            request(app).post(`/issues/${body.issue._id}/resolve`).set("Authorization", s.admin.auth).send({ type: "wallet_credit", amount: 20 }),
            request(app).post(`/issues/${body.issue._id}/resolve`).set("Authorization", other.auth).send({ type: "wallet_credit", amount: 30 }),
        ]);
        expect([a.status, b.status].sort()).toEqual([200, 409]);
        expect(await WalletEntry.countDocuments({ userId: s.customer.user._id })).toBe(1);
    });

    it("a card refund goes back through Stripe for part of the payment, and its later state arrives by webhook", async () => {
        const s = await deliveredOrder({ card: true });
        const { body } = await report(s.customer.auth, { orderId: s.orderId, category: "damaged", description: "Crushed box" });
        const id: string = body.issue._id;

        expect((await request(app).post(`/issues/${id}/resolve`).set("Authorization", s.admin.auth).send({ type: "card_refund", amount: 300 })).body.error.code).toBe("AMOUNT_TOO_HIGH");

        stripeFake.failNextRefund = true;
        const down = await request(app).post(`/issues/${id}/resolve`).set("Authorization", s.admin.auth).send({ type: "card_refund", amount: 50 });
        expect(down.status).toBe(502);
        expect((await OrderIssue.findById(id).lean())!.status).toBe("open");

        stripeFake.refundStatus = "pending";
        const ok = await request(app).post(`/issues/${id}/resolve`).set("Authorization", s.admin.auth).send({ type: "card_refund", amount: 50 });
        expect(ok.body.issue.resolution).toMatchObject({ type: "card_refund", amount: 50, refundStatus: "pending" });
        const sent = stripeFake.refunds[stripeFake.refunds.length - 1];
        expect(sent).toMatchObject({ payment_intent: expect.stringMatching(/^pi_/), amount: 5000, metadata: { orderId: s.orderId, issueId: id } });
        // The order's own payment state is untouched by a partial refund.
        expect((await Order.findById(s.orderId).lean())!.paymentStatus).toBe("paid");

        const refundId = (await OrderIssue.findById(id).lean())!.resolution!.refundId!;
        const event = JSON.stringify({ id: "evt_ir", object: "event", type: "refund.updated", data: { object: { id: refundId, object: "refund", status: "succeeded", metadata: { orderId: s.orderId, issueId: id } } } });
        const hook = await deliverHook(event);
        expect(hook.body).toMatchObject({ handled: true, orderId: s.orderId });
        expect((await OrderIssue.findById(id).lean())!.resolution!.refundStatus).toBe("succeeded");
    });

    it("a cash order cannot be refunded to a card", async () => {
        const s = await deliveredOrder();
        const { body } = await report(s.customer.auth, { orderId: s.orderId, category: "payment", description: "Charged twice" });
        const res = await request(app).post(`/issues/${body.issue._id}/resolve`).set("Authorization", s.admin.auth).send({ type: "card_refund", amount: 10 });
        expect(res.body.error.code).toBe("REFUND_NOT_POSSIBLE");
        const none = await request(app).post(`/issues/${body.issue._id}/resolve`).set("Authorization", s.admin.auth).send({ type: "none", note: "Checked - one charge only" });
        expect(none.body.issue).toMatchObject({ status: "resolved", resolution: { type: "none", amount: 0 } });
        expect(await LedgerEntry.countDocuments({ key: `issue:${body.issue._id}:1:charge` })).toBe(0);
    });
});
