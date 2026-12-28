import type { ChildProcess } from "child_process";

export default async function globalTeardown(): Promise<void> {
    const memory = (globalThis as Record<string, unknown>).__MEMORY_SERVER__ as
        | { stop: () => Promise<unknown> }
        | undefined;
    if (memory) await memory.stop();

    const child = (globalThis as Record<string, unknown>).__DB_CHILD__ as ChildProcess | undefined;
    if (child && !child.killed) child.kill("SIGTERM");
}
