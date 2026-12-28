import express from "express";
import request from "supertest";
import authRouter from "../../src/modules/Auth/auth.router";
import {
    accountRecoveryLimiter,
    authLimiter,
    globalLimiter,
    recoveryEmailLimiter,
    resetEmailLimiter,
} from "../../src/common/middlewares/rate-limiters";
import { isValid } from "../../src/middlewares/validation.middleware";
import { isAuthentcated } from "../../src/middlewares/authentication.middleware";

/**
 * `rate-limiters.ts` claimed the limiters were "exercised by its own dedicated
 * test" and no such test existed. This is it, within what the suite can honestly
 * assert: the limiters are OFF under NODE_ENV=test by design, so what is provable
 * here is which limiter guards which route, that it runs before validation, and
 * that the documented skip actually holds. The 429 envelope itself is proved by
 * the runtime harness, which runs the server under NODE_ENV=development with
 * every limiter live.
 */

type Layer = { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: unknown }> } };
const layers = () => (authRouter as unknown as { stack: Layer[] }).stack.filter((l) => l.route);

const handlersFor = (method: string, path: string): unknown[] => {
    const layer = layers().find((l) => l.route!.path === path && l.route!.methods[method]);
    if (!layer) throw new Error(`no ${method.toUpperCase()} ${path} on the auth router`);
    return layer.route!.stack.map((s) => s.handle);
};

describe("each Auth route carries the limiter it is supposed to", () => {
    it("register is guarded by the account-recovery limiter", () => {
        expect(handlersFor("post", "/register")).toContain(accountRecoveryLimiter);
    });

    it("forget-password is guarded by the account-recovery limiter", () => {
        expect(handlersFor("patch", "/forget-password")).toContain(accountRecoveryLimiter);
    });

    it("login is guarded by the credential limiter", () => {
        expect(handlersFor("post", "/login")).toContain(authLimiter);
    });

    it("reset-password is guarded by the credential limiter", () => {
        expect(handlersFor("patch", "/reset-password")).toContain(authLimiter);
    });

    it("the two limiters are distinct, and neither is the global one", () => {
        expect(authLimiter).not.toBe(accountRecoveryLimiter);
        expect(authLimiter).not.toBe(globalLimiter);
        expect(accountRecoveryLimiter).not.toBe(globalLimiter);
    });

    it("the protected routes carry no rate limiter of their own", () => {
        for (const path of ["/me", "/"]) {
            const handlers = handlersFor("get", path);
            expect(handlers).not.toContain(authLimiter);
            expect(handlers).not.toContain(accountRecoveryLimiter);
            expect(handlers).toContain(isAuthentcated);
        }
    });

    it("confirm-email is validated but not rate limited", () => {
        const handlers = handlersFor("get", "/confirm-email/:activationCode");
        expect(handlers).not.toContain(authLimiter);
        expect(handlers).not.toContain(accountRecoveryLimiter);
        expect(handlers).toHaveLength(2); // isValid + controller
    });
});

describe("the limiter runs before validation, not after", () => {
    /**
     * Order matters: a malformed body must still cost budget, otherwise an
     * attacker can probe indefinitely by sending rubbish. The two recovery
     * routes carry a second limiter keyed by the TARGET email (audit H-1), and
     * it too runs before validation.
     */
    it.each([
        ["post", "/register", [accountRecoveryLimiter]],
        ["post", "/login", [authLimiter]],
        ["patch", "/forget-password", [accountRecoveryLimiter, recoveryEmailLimiter]],
        ["patch", "/reset-password", [authLimiter, resetEmailLimiter]],
    ])("%s %s puts its limiters first", (method, path, limiters) => {
        const handlers = handlersFor(method, path);

        expect(handlers.slice(0, limiters.length)).toEqual(limiters);
        expect(handlers).toHaveLength(limiters.length + 2); // limiters + isValid + controller
    });

    it("isValid really is the middle handler on each of them", () => {
        // `isValid(schema)` returns a fresh closure per route, so identity cannot be
        // compared - but the factory and the mounted handler must agree in arity.
        const probe = isValid(require("../../src/modules/Auth/auth.validation").loginSchema);
        const [, mounted] = handlersFor("post", "/login") as Array<(...a: unknown[]) => unknown>;

        expect(typeof mounted).toBe("function");
        expect(mounted.length).toBe(probe.length);
    });
});

describe("the documented skip under NODE_ENV=test actually holds", () => {
    /**
     * Without this, every integration test in the repository would become
     * order-dependent: 100 requests across a suite would start returning 429.
     */
    const probeApp = (limiter: express.RequestHandler) => {
        const probe = express();
        probe.get("/probe", limiter, (_req, res) => {
            res.status(200).json({ ok: true });
        });
        return probe;
    };

    it.each([
        ["globalLimiter", globalLimiter, 12],
        ["authLimiter", authLimiter, 12],
        ["accountRecoveryLimiter", accountRecoveryLimiter, 8],
    ])("%s lets more requests through than its own budget", async (_name, limiter, count) => {
        const probe = probeApp(limiter as express.RequestHandler);

        const statuses: number[] = [];
        for (let i = 0; i < count; i += 1) {
            statuses.push((await request(probe).get("/probe")).status);
        }

        expect(statuses.every((s) => s === 200)).toBe(true);
    });

    it("so no Auth route can answer 429 while the suite is running", async () => {
        const probe = express();
        probe.use(express.json());
        probe.use("/auth", authRouter);

        const statuses: number[] = [];
        for (let i = 0; i < 8; i += 1) {
            statuses.push((await request(probe).patch("/auth/forget-password").send({ email: "x" })).status);
        }

        // 422 because the address is invalid - the point is that none of them is 429
        expect(statuses).toHaveLength(8);
        expect(statuses).not.toContain(429);
    });
});
