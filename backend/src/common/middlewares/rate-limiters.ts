import { Request } from "express";
import rateLimit, { Options, Store } from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { isTest } from "../../config/env";
import { redis } from "../redis";

/**
 * Rate limits.
 *
 * Keyed by client IP through express-rate-limit v8, which groups IPv6
 * addresses by /56 - in v7 every IPv6 address was its own bucket, so one /64
 * was an unlimited supply of fresh budgets.
 *
 * The account-recovery routes are ALSO limited per target email, because the
 * thing being protected there is one account, and an attacker with many
 * addresses is still aiming at the same inbox.
 *
 * State lives in process memory for a single instance. With `REDIS_URL` set
 * (several instances behind a load balancer) every limiter counts in Redis, so
 * a client cannot multiply its budget by landing on different instances.
 */

/** A Redis-backed counter store for one limiter, or undefined (memory) when Redis is off. */
const storeFor = (name: string): Store | undefined => {
    const client = redis();
    if (!client) return undefined;
    return new RedisStore({ prefix: `rl:${name}:`, sendCommand: (...args: string[]) => client.sendCommand(args) });
};
const base: Partial<Options> = {
    standardHeaders: true,
    legacyHeaders: false,
    // Rate limiting would make the test suite order-dependent; it is exercised by
    // its own dedicated test instead.
    skip: () => isTest,
    handler: (_req, res, _next, options) => {
        res.status(options.statusCode).json({
            success: false,
            error: { message: "Too many requests, please try again later", code: "RATE_LIMITED" },
        });
    },
};

/**
 * Broad protection for the whole API: 1000 requests / 15 min per client.
 *
 * It was 100, which a customer browsing thirty dishes and their reviews spent
 * in one sitting - and every user behind a shared NAT shared that one budget.
 * The Stripe webhook is mounted before this limiter (see app.ts): it is
 * authenticated by signature and arrives from a small set of Stripe addresses.
 */
export const globalLimiter = rateLimit({ ...base, store: storeFor("global"), windowMs: 15 * 60 * 1000, limit: 1000 });

/**
 * Credential-guessing protection (SEC-04). Only failed attempts count, so a user
 * logging in normally is never throttled.
 */
export const authLimiter = rateLimit({
    ...base,
    store: storeFor("auth"),
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
});

/** Sending mail is expensive and abusable; keep it tighter and count every hit. */
export const accountRecoveryLimiter = rateLimit({
    ...base,
    store: storeFor("recovery"),
    windowMs: 60 * 60 * 1000,
    limit: 5,
});

/** The normalised email a recovery request is about - the key for per-account limits. */
const targetEmail = (req: Request): string =>
    `email:${String((req.body as { email?: unknown } | undefined)?.email ?? "")
        .trim()
        .toLowerCase()}`;

/** At most 5 reset codes per account per hour, however many IPs ask. */
export const recoveryEmailLimiter = rateLimit({
    ...base,
    store: storeFor("recovery-email"),
    windowMs: 60 * 60 * 1000,
    limit: 5,
    keyGenerator: targetEmail,
});

/**
 * At most 10 failed reset attempts per account per 15 minutes, however many
 * IPs they come from. (Each code also dies after 5 wrong guesses on its own -
 * see `MAX_RESET_ATTEMPTS`; this bounds how fast new codes can be burned.)
 */
export const resetEmailLimiter = rateLimit({
    ...base,
    store: storeFor("reset-email"),
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    keyGenerator: targetEmail,
});

/**
 * Invitation and join-request emails: 30 an hour per client - enough for an
 * owner bringing in a whole team, too few to use the platform as a mailer.
 */
export const invitationLimiter = rateLimit({
    ...base,
    store: storeFor("invitations"),
    windowMs: 60 * 60 * 1000,
    limit: 30,
});
