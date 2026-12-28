import type { Server } from "socket.io";
import logger from "../../utils/logger";

/**
 * The one handle on the realtime server, and the only thing the rest of the
 * application imports from this module. It knows nothing about orders or
 * users: services say WHICH ROOMS hear WHAT, and publishing to a server that
 * is not running (a script, a test without sockets) does nothing.
 *
 * Rooms:
 *   user:<userId>   every socket a person has open - their own events
 *   order:<orderId> sockets watching one order (joined on request, access checked)
 *   admins          every administrator
 */

let io: Server | null = null;

export const rooms = {
    user: (id: unknown) => `user:${String(id)}`,
    order: (id: unknown) => `order:${String(id)}`,
    admins: "admins",
} as const;

export function setRealtimeServer(server: Server | null): void {
    io = server;
}

export function realtimeServer(): Server | null {
    return io;
}

/** Sends an event to every socket in any of these rooms (each socket once). Never throws. */
export function publish(targets: Array<string | null | undefined>, event: string, payload: unknown): void {
    const to = [...new Set(targets.filter((t): t is string => Boolean(t)))];
    if (!io || to.length === 0) return;
    try {
        io.to(to).emit(event, payload);
    } catch (error) {
        logger.warn(`Realtime publish of ${event} failed: ${(error as Error).message}`);
    }
}

/** Takes every socket a person has open out of a room (an order they are no longer part of). Never throws. */
export async function leaveRoom(userId: unknown, room: string): Promise<void> {
    if (!io) return;
    try {
        io.in(rooms.user(userId)).socketsLeave(room);
    } catch (error) {
        logger.warn(`Realtime leave for user ${String(userId)} failed: ${(error as Error).message}`);
    }
}

/**
 * Closes a person's live connections - after a sign-out, a password change or
 * a role change, so a socket never outlives the session (or the role) it was
 * opened with. With `tokenDigest`, only the sockets opened with that session;
 * with `keepDigest`, every socket except that session's.
 */
export async function disconnectUser(userId: unknown, only: { tokenDigest?: string; keepDigest?: string } = {}): Promise<void> {
    if (!io) return;
    try {
        const sockets = await io.in(rooms.user(userId)).fetchSockets();
        for (const socket of sockets) {
            const digest = (socket.data as { tokenDigest?: string }).tokenDigest;
            if (only.tokenDigest && digest !== only.tokenDigest) continue;
            if (only.keepDigest && digest === only.keepDigest) continue;
            socket.emit("session.ended", { reason: "Your session ended - sign in again to reconnect" });
            socket.disconnect(true);
        }
    } catch (error) {
        logger.warn(`Realtime disconnect for user ${String(userId)} failed: ${(error as Error).message}`);
    }
}
