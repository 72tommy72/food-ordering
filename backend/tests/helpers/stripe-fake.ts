import request from "supertest";
import app from "../../src/app";
import { stripe } from "../../src/utils/stripe";
import { env } from "../../src/config/env";

/**
 * Replaces Stripe's OUTBOUND calls only - session, coupon, refund, expire -
 * on the real client object. Webhook signatures are generated and verified by
 * the real library, and everything between the router and the database is the
 * real code. What Stripe would charge is computed from exactly the line items
 * and discounts we send it, which is what makes the charge observable.
 */

interface LineItem {
    price_data: { unit_amount: number; currency: string; product_data: { name: string } };
    quantity: number;
}

export interface FakeSession {
    id: string;
    url: string;
    amountTotal: number;
    currency: string;
    metadata: Record<string, string>;
    params: { line_items: LineItem[]; success_url: string; cancel_url: string; discounts?: unknown[] };
    idempotencyKey?: string;
}

export const stripeFake = {
    sessions: [] as FakeSession[],
    refunds: [] as Array<{ payment_intent: string; amount?: number; metadata?: Record<string, string>; idempotencyKey?: string }>,
    failNextRefund: false,
    /** Refunds as Stripe holds them - what `refunds.list` answers. */
    issued: [] as Array<{ id: string; payment_intent: string; amount: number | null; status: string; metadata: Record<string, string> }>,
    /** Refund, then fail the call anyway: Stripe did it, the caller never heard. */
    loseNextRefundReply: false,
    expired: [] as string[],
    amountOff: new Map<string, number>(),
    failNextSession: false,
    refundStatus: "succeeded" as "succeeded" | "pending" | "failed",
    /** What `refunds.retrieve` reports - Stripe's later view of a refund. */
    retrieveStatus: "succeeded" as "succeeded" | "pending" | "failed",
    seq: 0,

    last(): FakeSession {
        return this.sessions[this.sessions.length - 1];
    },

    reset() {
        this.sessions = [];
        this.refunds = [];
        this.expired = [];
        this.amountOff = new Map();
        this.failNextSession = false;
        this.failNextRefund = false;
        this.issued = [];
        this.loseNextRefundReply = false;
        this.refundStatus = "succeeded";
        this.retrieveStatus = "succeeded";
    },

    install() {
        const client = stripe as unknown as Record<string, Record<string, unknown> & { sessions?: Record<string, unknown> }>;
        client.coupons.create = async (args: { amount_off: number }) => {
            this.seq += 1;
            const id = `co_test_${this.seq}`;
            this.amountOff.set(id, args.amount_off);
            return { id };
        };
        client.checkout.sessions!.create = async (params: FakeSession["params"] & { metadata: Record<string, string> }, options?: { idempotencyKey?: string }) => {
            if (this.failNextSession) {
                this.failNextSession = false;
                throw new Error("Stripe is down");
            }
            this.seq += 1;
            const id = `cs_test_${this.seq}`;
            const subtotal = params.line_items.reduce((sum, li) => sum + li.price_data.unit_amount * li.quantity, 0);
            const off = (params.discounts ?? []).reduce((sum: number, d) => sum + (this.amountOff.get((d as { coupon: string }).coupon) ?? 0), 0);
            const session: FakeSession = {
                id,
                url: `https://checkout.test/${id}`,
                amountTotal: Math.max(0, subtotal - off),
                currency: params.line_items[0]?.price_data.currency ?? "egp",
                metadata: params.metadata,
                params,
                idempotencyKey: options?.idempotencyKey,
            };
            this.sessions.push(session);
            return { id, url: session.url };
        };
        client.checkout.sessions!.expire = async (id: string) => {
            this.expired.push(id);
            return { id, status: "expired" };
        };
        client.refunds.create = async (args: { payment_intent: string; amount?: number; metadata?: Record<string, string> }, options?: { idempotencyKey?: string }) => {
            if (this.failNextRefund) {
                this.failNextRefund = false;
                throw new Error("Stripe is down");
            }
            this.seq += 1;
            this.refunds.push({ payment_intent: args.payment_intent, amount: args.amount, metadata: args.metadata, idempotencyKey: options?.idempotencyKey });
            const id = `re_test_${this.seq}`;
            this.issued.push({ id, payment_intent: args.payment_intent, amount: args.amount ?? null, status: this.refundStatus, metadata: args.metadata ?? {} });
            if (this.loseNextRefundReply) {
                this.loseNextRefundReply = false;
                throw new Error("Request timed out");
            }
            return { id, status: this.refundStatus, ...(args.amount !== undefined ? { amount: args.amount } : {}) };
        };
        client.refunds.list = async (args: { payment_intent: string }) => ({
            data: this.issued.filter((r) => r.payment_intent === args.payment_intent).map((r) => ({ ...r, amount: r.amount ?? 0 })),
        });
        client.refunds.retrieve = async (id: string) => ({ id, status: this.retrieveStatus });
    },
};

const sign = (payload: string) => stripe.webhooks.generateTestHeaderString({ payload, secret: env.STRIPE_WEBHOOK_SECRET });

export function sessionEvent(
    session: FakeSession,
    type = "checkout.session.completed",
    overrides: { amountTotal?: number; currency?: string; paymentStatus?: string; metadata?: Record<string, string>; paymentIntent?: string } = {}
): string {
    return JSON.stringify({
        id: `evt_${session.id}_${type}`,
        object: "event",
        type,
        data: {
            object: {
                id: session.id,
                object: "checkout.session",
                currency: overrides.currency ?? session.currency,
                payment_status: overrides.paymentStatus ?? (type === "checkout.session.expired" ? "unpaid" : "paid"),
                amount_total: overrides.amountTotal ?? session.amountTotal,
                metadata: overrides.metadata ?? session.metadata,
                payment_intent: overrides.paymentIntent ?? `pi_${session.id}`,
            },
        },
    });
}

export const deliver = (payload: string, signature = sign(payload)) =>
    request(app).post("/order/webhook").set("Content-Type", "application/json").set("stripe-signature", signature).send(payload);
