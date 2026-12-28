import { createClient } from "redis";
import { env } from "../config/env";
import logger from "../utils/logger";

/**
 * The shared Redis for running several API instances (`REDIS_URL`). Without
 * it every instance keeps realtime rooms, rate-limit counters and throttles in
 * its own memory - correct for one instance only.
 *
 * Two connections: Socket.IO's adapter needs a dedicated subscriber; the
 * command connection serves rate limits and throttles. Commands sent before
 * the connection is up are queued, so modules can use it at import time.
 * Connection URLs carry passwords: they are never logged.
 */

export type RedisClient = ReturnType<typeof createClient>;

let command: RedisClient | null = null;
let subscriber: RedisClient | null = null;

function connect(role: string): RedisClient {
    const client = createClient({ url: env.REDIS_URL });
    client.on("error", (error: Error) => logger.error(`Redis (${role}) error: ${error.message}`));
    client.on("ready", () => logger.info(`Redis (${role}) connected`));
    void client.connect().catch((error: Error) => logger.error(`Redis (${role}) could not connect: ${error.message}`));
    return client;
}

export const redisEnabled = (): boolean => Boolean(env.REDIS_URL);

/** The command connection, or null when Redis is not configured. */
export function redis(): RedisClient | null {
    if (!redisEnabled()) return null;
    command ??= connect("commands");
    return command;
}

/** A publisher/subscriber pair for the Socket.IO adapter. */
export function redisPubSub(): { pub: RedisClient; sub: RedisClient } | null {
    const pub = redis();
    if (!pub) return null;
    subscriber ??= connect("subscriber");
    return { pub, sub: subscriber };
}

/**
 * True when `key` was not taken in the last `ms` - a cluster-wide "at most
 * once per window". Falls back to the caller's in-memory map when Redis is
 * off, and lets the call through if Redis is unreachable (a throttle must not
 * take the feature down).
 */
export async function takeOnce(key: string, ms: number, local: Map<string, number>): Promise<boolean> {
    const client = redis();
    if (!client) {
        const now = Date.now();
        const last = local.get(key);
        if (last !== undefined && now - last < ms) return false;
        local.set(key, now);
        return true;
    }
    try {
        return (await client.set(`throttle:${key}`, "1", { NX: true, PX: ms })) === "OK";
    } catch (error) {
        logger.warn(`Redis throttle unavailable: ${(error as Error).message}`);
        return true;
    }
}

export async function closeRedis(): Promise<void> {
    await Promise.all(
        [subscriber, command].map(async (client) => {
            if (client?.isOpen) await client.quit().catch(() => undefined);
        })
    );
    subscriber = null;
    command = null;
}
