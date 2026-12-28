import type { Server as HttpServer } from "http";
import { Server, Socket } from "socket.io";
import jwt from "jsonwebtoken";
import { Token } from "../../models/token.model";
import { realtimeServer, rooms, setRealtimeServer } from "./realtime.hub";
import { orderSignal, OrderSignal } from "./realtime.events";
import { resolveSession } from "../../middlewares/authentication.middleware";
import { findWatchableOrder } from "../Order/order.service";
import { updateMyLocation } from "../Driver/driver.service";
import { locationSchema } from "../Driver/driver.validation";
import type { LocationInput } from "../Driver/driver.types";
import { AppError } from "../../common/errors/app-error";
import { Actor } from "../../common/types/actor";
import { sha256Hex } from "../../common/security/hash";
import { allowedOrigins, env, isProduction } from "../../config/env";
import logger from "../../utils/logger";
import { createAdapter } from "@socket.io/redis-adapter";
import { redisPubSub, takeOnce } from "../../common/redis";

/**
 * Live updates over Socket.IO, at `/realtime` on the API's own host and port.
 *
 * A client connects with its session token - `io(URL, { path: "/realtime",
 * auth: { token } })` - and is let in on exactly the terms an HTTP request is
 * (a live, unrevoked session of a confirmed account). It then hears, without
 * asking:
 *
 *   notification.created  every notification it gets in the in-app feed
 *   order.updated         any change to an order it is part of (customer,
 *                         the restaurant's owner, the driver, administrators)
 *   session.ended         just before the server closes the socket because the
 *                         session ended (sign-out, password or role change)
 *
 * and can `order:subscribe` to any order it may read (a tracking screen), with
 * an acknowledgement carrying the order's current state. A driver's app may
 * report its position as `driver:location` instead of calling
 * PUT /driver/me/location (at most once a second). A socket is closed when its
 * token expires.
 */

/** A driver's socket may report its position at most this often. */
const LOCATION_MIN_INTERVAL_MS = 1000;

export const REALTIME_PATH = "/realtime";

interface SocketData {
    actor: Actor;
    tokenDigest: string;
}

type Ack<T> = (reply: ({ ok: true } & T) | { ok: false; error: { code: string; message: string } }) => void;

const refuse = (code: string, message: string) => Object.assign(new Error(message), { data: { code } });

function tokenFrom(socket: Socket): string | null {
    const fromAuth = (socket.handshake.auth as { token?: unknown } | undefined)?.token;
    const raw = typeof fromAuth === "string" ? fromAuth : socket.handshake.headers.authorization;
    if (typeof raw !== "string" || !raw.trim()) return null;
    const trimmed = raw.trim();
    return trimmed.startsWith(env.BEARER_TOKEN) ? trimmed.slice(env.BEARER_TOKEN.length).trim() : trimmed;
}

/** Node timers hold at most ~24.8 days; a longer session re-arms until its moment comes. */
const MAX_TIMER_MS = 2 ** 31 - 1;

function closeAt(socket: Socket, at: number): void {
    const wait = at - Date.now();
    const timer = setTimeout(() => {
        if (at - Date.now() > 0) return closeAt(socket, at);
        socket.emit("session.ended", { reason: "Your session expired - sign in again to reconnect" });
        socket.disconnect(true);
    }, Math.min(Math.max(0, wait), MAX_TIMER_MS));
    timer.unref();
    socket.once("disconnect", () => clearTimeout(timer));
}

/**
 * An event's payload and its acknowledgement callback. A client that sends no
 * payload puts the callback first - it must still get its answer.
 */
function payloadAndAck<T>(args: unknown[]): [unknown, Ack<T>] {
    const last = args[args.length - 1];
    const ack = typeof last === "function" ? (last as Ack<T>) : () => undefined;
    const payload = typeof args[0] === "function" ? undefined : args[0];
    return [payload, ack];
}

/** A small allowance per socket for requests that cost database reads. */
function allowance(perWindow: number, windowMs: number): () => boolean {
    let windowStart = 0;
    let used = 0;
    return () => {
        const now = Date.now();
        if (now - windowStart > windowMs) {
            windowStart = now;
            used = 0;
        }
        used += 1;
        return used <= perWindow;
    };
}

/** When each driver last reported a position over any of their sockets. */
const lastFix = new Map<string, number>();

async function authenticate(socket: Socket, next: (err?: Error) => void): Promise<void> {
    const token = tokenFrom(socket);
    if (!token) return next(refuse("TOKEN_MISSING", "Connect with your session token: auth: { token }"));
    try {
        const user = await resolveSession(token);
        const data = socket.data as SocketData;
        data.actor = { id: String(user._id), role: user.role };
        data.tokenDigest = sha256Hex(token);

        // Close the socket when the token expires - it must not outlive its session.
        const exp = (jwt.decode(token) as { exp?: number } | null)?.exp;
        if (exp) closeAt(socket, exp * 1000);
        return next();
    } catch (error) {
        if (error instanceof AppError) return next(refuse(error.code, error.message));
        if (error instanceof jwt.TokenExpiredError) return next(refuse("TOKEN_EXPIRED", "Your session expired, please log in again"));
        if (error instanceof jwt.JsonWebTokenError) return next(refuse("TOKEN_INVALID", "Invalid session token"));
        logger.error(`Realtime handshake failed: ${(error as Error).message}`);
        return next(refuse("INTERNAL_ERROR", "Could not connect right now"));
    }
}

function onConnection(socket: Socket): void {
    const { actor, tokenDigest } = socket.data as SocketData;
    void socket.join(rooms.user(actor.id));
    if (actor.role === "admin") void socket.join(rooms.admins);

    // A sign-out between the handshake and joining the rooms above would have
    // found no socket to close: check the session once more now that it is in.
    void Token.exists({ token: tokenDigest, isValid: true })
        .then((live) => {
            if (!live) {
                socket.emit("session.ended", { reason: "Your session ended - sign in again to reconnect" });
                socket.disconnect(true);
            }
        })
        .catch(() => undefined);

    const mayRead = allowance(20, 10_000);
    socket.on("order:subscribe", async (...args: unknown[]) => {
        const [orderId, reply] = payloadAndAck<{ order: OrderSignal }>(args);
        if (!mayRead()) return reply({ ok: false, error: { code: "TOO_FREQUENT", message: "Too many requests - slow down" } });
        try {
            const order = typeof orderId === "string" ? await findWatchableOrder(actor, orderId) : null;
            if (!order) return reply({ ok: false, error: { code: "ORDER_NOT_FOUND", message: "Order not found" } });
            await socket.join(rooms.order(order._id));
            return reply({ ok: true, order: orderSignal(order, "snapshot") });
        } catch (error) {
            logger.warn(`Realtime subscribe failed for ${actor.role} ${actor.id}: ${(error as Error).message}`);
            return reply({ ok: false, error: { code: "INTERNAL_ERROR", message: "Could not subscribe right now" } });
        }
    });

    if (actor.role === "driver") {
        socket.on("driver:location", async (...args: unknown[]) => {
            const [input, reply] = payloadAndAck<{ sharedWithOrders: number }>(args);
            // Per driver, not per socket (and, with Redis, not per instance): a second open app does not double the allowance.
            if (!(await takeOnce(`location:${actor.id}`, LOCATION_MIN_INTERVAL_MS, lastFix))) {
                return reply({ ok: false, error: { code: "TOO_FREQUENT", message: "At most one position a second" } });
            }
            const { value, error } = locationSchema.required().validate(input, { stripUnknown: true });
            if (error) return reply({ ok: false, error: { code: "VALIDATION_ERROR", message: error.message } });
            try {
                const result = await updateMyLocation(actor.id, value as LocationInput);
                return reply({ ok: true, sharedWithOrders: result.sharedWithOrders });
            } catch (err) {
                if (err instanceof AppError) return reply({ ok: false, error: { code: err.code, message: err.message } });
                logger.warn(`Realtime location from driver ${actor.id} failed: ${(err as Error).message}`);
                return reply({ ok: false, error: { code: "INTERNAL_ERROR", message: "Could not record the position right now" } });
            }
        });
    }

    socket.on("order:unsubscribe", async (...args: unknown[]) => {
        const [orderId, reply] = payloadAndAck<object>(args);
        if (typeof orderId === "string") await socket.leave(rooms.order(orderId));
        reply({ ok: true });
    });
}

/** Starts the realtime server on the API's HTTP server. */
export function attachRealtime(http: HttpServer): Server {
    const io = new Server(http, {
        path: REALTIME_PATH,
        serveClient: false,
        cors: {
            // The same rule as the HTTP API: an allow-list in production, any origin in development.
            origin(origin, callback) {
                if (!origin) return callback(null, true);
                if (allowedOrigins.length === 0) return callback(null, !isProduction);
                return callback(null, allowedOrigins.includes(origin));
            },
            credentials: true,
        },
    });
    // Several instances: events, rooms and remote disconnects travel through Redis.
    const redisPair = redisPubSub();
    if (redisPair) io.adapter(createAdapter(redisPair.pub, redisPair.sub, { key: "realtime" }));
    io.use((socket, next) => void authenticate(socket, next));
    io.on("connection", onConnection);
    setRealtimeServer(io);
    return io;
}

export async function closeRealtime(): Promise<void> {
    const io = realtimeServer();
    if (!io) return;
    setRealtimeServer(null);
    await new Promise<void>((resolve) => void io.close(() => resolve()));
}
