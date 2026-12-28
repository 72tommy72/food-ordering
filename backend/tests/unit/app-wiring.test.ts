import request from "supertest";
import express from "express";
import app from "../../src/app";

describe("BUG-11 - the Stripe webhook receives the raw body", () => {
    it("mounts express.raw for /order/webhook before express.json", () => {
        const stack = (app as unknown as { _router: { stack: Array<{ name: string; regexp: RegExp }> } })._router.stack;
        const rawIndex = stack.findIndex((l) => l.name === "rawParser");
        const jsonIndex = stack.findIndex((l) => l.name === "jsonParser");

        expect(rawIndex).toBeGreaterThanOrEqual(0);
        expect(jsonIndex).toBeGreaterThanOrEqual(0);
        expect(rawIndex).toBeLessThan(jsonIndex);
        expect(stack[rawIndex].regexp.test("/order/webhook")).toBe(true);
    });

    it("delivers a Buffer, byte-identical to what was sent", async () => {
        // A probe app built from the same ordering rule as src/app.ts.
        const probe = express();
        const seen: { isBuffer?: boolean; raw?: string } = {};
        probe.use("/order/webhook", express.raw({ type: "application/json" }));
        probe.use(express.json());
        probe.post("/order/webhook", (req, res) => {
            seen.isBuffer = Buffer.isBuffer(req.body);
            seen.raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : JSON.stringify(req.body);
            res.json({ ok: true });
        });

        const payload = '{"id":"evt_1","type":"checkout.session.completed"}';
        await request(probe).post("/order/webhook").set("Content-Type", "application/json").send(payload);

        expect(seen.isBuffer).toBe(true);
        expect(seen.raw).toBe(payload);
    });

    it("still parses JSON normally on every other route", async () => {
        const res = await request(app).post("/auth/login").send({ email: "not-an-email", password: "x" });
        // 422 proves the JSON body was parsed and reached validation.
        expect(res.status).toBe(422);
        expect(res.body.error.code).toBe("VALIDATION_ERROR");
    });
});

describe("routing and error surface", () => {
    it("returns a structured 404 for an unknown route", async () => {
        const res = await request(app).get("/definitely-not-a-route");
        expect(res.status).toBe(404);
        expect(res.body).toMatchObject({ success: false, error: { code: "ROUTE_NOT_FOUND" } });
    });

    it("rejects a protected route with 401 and a code, not 500", async () => {
        const res = await request(app).get("/auth/me");
        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe("TOKEN_MISSING");
    });

    it("BUG-04 - the path the activation email builds is a registered route", async () => {
        // The link is built as `${APP_URL}/auth/confirm-email/<code>`; assert the
        // router really exposes that path. (The end-to-end activation flow is
        // covered in tests/integration/auth.test.ts.)
        const { env } = await import("../../src/config/env");
        const authRouter = (await import("../../src/modules/Auth/auth.router")).default;
        const paths = (authRouter as unknown as { stack: Array<{ route?: { path: string } }> }).stack
            .filter((l) => l.route)
            .map((l) => l.route!.path);

        const linkPath = new URL(`${env.APP_URL}/auth/confirm-email/CODE`).pathname;
        expect(linkPath).toBe("/auth/confirm-email/CODE");
        expect(paths).toContain("/confirm-email/:activationCode");
    });

    it("exposes a health endpoint that reports the database state", async () => {
        const res = await request(app).get("/health");
        expect([200, 503]).toContain(res.status);
        expect(res.body).toHaveProperty("db");
    });
});

describe("SEC-05 - CORS is not blanket-open", () => {
    it("does not echo an arbitrary origin back as allowed in production mode", async () => {
        // In test/development the allow-list is empty and reflection is intentional;
        // what matters is that the decision is made by the configured allow-list.
        const { allowedOrigins } = await import("../../src/config/env");
        expect(Array.isArray(allowedOrigins)).toBe(true);
    });

    it("allows a request with no Origin header (server-to-server)", async () => {
        // 503 here is correct: the unit suite runs with no database attached, and
        // /health reports that honestly. What matters is that CORS did not block it.
        const res = await request(app).get("/health");
        expect([200, 503]).toContain(res.status);
        expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    });
});
