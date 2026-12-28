// Must be the very first import: in the CommonJS output every `require` above a
// statement runs before that statement, so calling dotenv.config() further down
// (as the previous version did) left every module-level process.env read
// undefined - config/env.ts is imported transitively by app.ts. (BUG-14)
import "dotenv/config";

import type { Server } from "http";
import app from "./app";
import { connectDB, disconnectDB } from "./config/db";
import { env } from "./config/env";
import logger from "./utils/logger";
import { attachRealtime, closeRealtime } from "./modules/Realtime/realtime.server";
import { settlePushes } from "./modules/Notification/push.service";
import { startJobs, stopJobs } from "./modules/Jobs/jobs.runner";
import { closeRedis } from "./common/redis";
import { settleOrderTexts } from "./modules/Notification/order-sms";

let server: Server | undefined;

const shutdown = async (signal: string, code = 0) => {
    logger.info(`${signal} received, shutting down`);
    const done = async () => {
        try {
            await stopJobs();
            await settlePushes();
            await settleOrderTexts();
            await disconnectDB();
            await closeRedis();
        } catch {
            /* already closed */
        }
        process.exit(code);
    };
    if (server) {
        // Armed first: nothing below may hang the exit (a stuck request, a keep-alive connection).
        setTimeout(() => process.exit(code), 10_000).unref();
        // Closing the realtime server closes its sockets and then the HTTP
        // server itself (Socket.IO 4), once in-flight requests have finished.
        await closeRealtime().catch(() => undefined);
        const http = server;
        if (http.listening) await new Promise<void>((resolve) => http.close(() => resolve()));
    }
    await done();
};

const startServer = async () => {
    try {
        await connectDB();
    } catch (error) {
        logger.error(`Failed to connect to MongoDB: ${(error as Error).message}`);
        process.exit(1);
    }

    server = app.listen(env.PORT, () => {
        logger.info(`Server running on ${env.APP_URL} (port ${env.PORT}, ${env.NODE_ENV})`);
    });
    attachRealtime(server);
    logger.info("Realtime updates at /realtime (Socket.IO)");
    if (env.JOBS_ENABLED) startJobs();
};

/**
 * Fatal, which is also Node's own default: a rejection nobody handled means a
 * promise failed on a path nothing is watching, so the process state is unknown.
 * The only thing added here is that it is logged and the shutdown is graceful
 * rather than abrupt.
 *
 * This was briefly downgraded to log-and-continue, because one dependency floated
 * a rejection of its own and took the whole API down with it: on the
 * `upload_stream` path the Cloudinary SDK returns the stream and never returns
 * the promise it nonetheless rejects. That belonged at the boundary, not here -
 * weakening a process-wide safety rule to absorb one library's bug would have
 * silently covered for genuine unhandled rejections everywhere else in the app.
 * It is now contained in `utils/cloud.ts`; see the comment there.
 */
process.on("unhandledRejection", (reason) => {
    const detail =
        reason instanceof Error ? reason.stack : (() => {
            try {
                return JSON.stringify(reason);
            } catch {
                return String(reason);
            }
        })();
    logger.error(`Unhandled promise rejection: ${detail}`);
    void shutdown("unhandledRejection", 1);
});

process.on("uncaughtException", (err) => {
    logger.error(`Uncaught exception: ${err.stack}`);
    void shutdown("uncaughtException", 1);
});

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

void startServer();
