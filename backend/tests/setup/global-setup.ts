import { ChildProcess, spawn } from "child_process";
import path from "path";

/**
 * Provides a MongoDB for the integration suite, trying three sources in order:
 *
 *  1. MONGO_TEST_URI - a real server you point at (docker, local, Atlas branch).
 *     Preferred, because it is the engine production runs on.
 *  2. mongodb-memory-server - downloads and runs a real `mongod`. What CI should
 *     use; needs outbound access to the MongoDB binary mirror.
 *  3. An in-process MongoDB-wire-protocol server, spawned as a child process.
 *     Fallback for sandboxes with no access to those mirrors. The real driver and
 *     the real mongoose models are still exercised, but it is not the production
 *     engine - test output reports which backend was used.
 */
let child: ChildProcess | undefined;
let memoryServer: { stop: () => Promise<unknown> } | undefined;

const waitForReady = (proc: ChildProcess): Promise<string> =>
    new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("test database did not start within 60s")), 60_000);
        let buffer = "";

        proc.stdout?.on("data", (chunk: Buffer) => {
            buffer += chunk.toString();
            const match = buffer.match(/READY (\S+)/);
            if (match) {
                clearTimeout(timer);
                resolve(match[1]);
            }
        });
        proc.stderr?.on("data", (chunk: Buffer) => {
            const text = chunk.toString();
            if (text.startsWith("FAILED")) {
                clearTimeout(timer);
                reject(new Error(text));
            }
        });
        proc.on("exit", (code) => {
            clearTimeout(timer);
            reject(new Error(`test database process exited with code ${code}`));
        });
    });

export default async function globalSetup(): Promise<void> {
    if (process.env.MONGO_TEST_URI) {
        process.env.TEST_DB_URI = process.env.MONGO_TEST_URI;
        process.env.TEST_DB_BACKEND = "external";
        return;
    }

    try {
        const { MongoMemoryServer } = await import("mongodb-memory-server");
        const server = await MongoMemoryServer.create();
        memoryServer = server;
        (globalThis as Record<string, unknown>).__MEMORY_SERVER__ = server;
        process.env.TEST_DB_URI = server.getUri();
        process.env.TEST_DB_BACKEND = "mongodb-memory-server";
        return;
    } catch (error) {
        process.stdout.write(
            `\n[tests] mongodb-memory-server unavailable (${(error as Error).message.split("\n")[0]}).\n` +
                `[tests] falling back to the in-process wire-protocol server.\n`
        );
    }

    child = spawn(process.execPath, [path.join(__dirname, "mongo-server.js"), "27117"], {
        stdio: ["ignore", "pipe", "pipe"],
    });
    (globalThis as Record<string, unknown>).__DB_CHILD__ = child;

    process.env.TEST_DB_URI = await waitForReady(child);
    process.env.TEST_DB_BACKEND = "in-process-wire-server";
}

export async function stopTestDatabase(): Promise<void> {
    if (memoryServer) await memoryServer.stop();
    if (child && !child.killed) child.kill("SIGTERM");
}
