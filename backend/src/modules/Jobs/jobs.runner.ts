import { randomUUID } from "node:crypto";
import { jobRepository } from "./job.repository";
import { JOBS, JobDefinition } from "./jobs";
import { AppError } from "../../common/errors/app-error";
import logger from "../../utils/logger";

/**
 * Runs the background jobs inside the API process. Every instance ticks, and
 * a lease in the database decides which one runs each job - so running two or
 * ten instances never runs a job twice at once, and a crashed instance's lease
 * simply expires.
 */

const TICK_MS = 15_000;
const LEASE_MS = 5 * 60_000;
const INSTANCE = randomUUID();

let timer: NodeJS.Timeout | null = null;
let ticking: Promise<void> | null = null;

const jobNamed = (name: string): JobDefinition => {
    const job = JOBS.find((j) => j.name === name);
    if (!job) throw AppError.notFound("No such job", "JOB_NOT_FOUND");
    return job;
};

/** Runs one job if this instance gets it. Answers its summary, or null when it was not this instance's turn. */
async function runIfClaimed(job: JobDefinition, force: boolean): Promise<string | null> {
    const now = new Date();
    if (!(await jobRepository.claim(job.name, INSTANCE, now, LEASE_MS, job.everyMs, force))) return null;
    try {
        const result = await job.run(now);
        await jobRepository.release(job.name, INSTANCE, { result });
        return result;
    } catch (error) {
        const message = (error as Error).message;
        logger.error(`Job ${job.name} failed: ${message}`);
        await jobRepository.release(job.name, INSTANCE, { error: message }).catch(() => undefined);
        throw error;
    }
}

async function tick(): Promise<void> {
    for (const job of JOBS) {
        try {
            await runIfClaimed(job, false);
        } catch {
            /* logged above; the next tick tries again */
        }
    }
}

export function startJobs(): void {
    if (timer) return;
    timer = setInterval(() => {
        if (ticking) return; // the previous tick is still running
        ticking = tick().finally(() => {
            ticking = null;
        });
    }, TICK_MS);
    timer.unref();
    logger.info(`Background jobs started (${JOBS.length} jobs)`);
}

export async function stopJobs(): Promise<void> {
    if (timer) clearInterval(timer);
    timer = null;
    await ticking;
}

/** An administrator runs a job now. Refused while another instance holds it. */
export async function runJobNow(name: string): Promise<{ name: string; result: string }> {
    const job = jobNamed(name);
    const result = await runIfClaimed(job, true);
    if (result === null) throw AppError.conflict("This job is running right now - try again in a moment", "JOB_RUNNING");
    return { name, result };
}

export async function listJobs(): Promise<{
    jobs: Array<{ name: string; description: string; everyMinutes: number; running: boolean; lastRunAt: string | null; lastFinishedAt: string | null; lastResult: string | null; lastError: string | null; runs: number; failures: number }>;
}> {
    const states = new Map((await jobRepository.all()).map((s) => [s.name, s]));
    const now = Date.now();
    return {
        jobs: JOBS.map((job) => {
            const s = states.get(job.name);
            return {
                name: job.name,
                description: job.description,
                everyMinutes: job.everyMs / 60_000,
                running: Boolean(s?.lockedUntil && s.lockedUntil.getTime() > now),
                lastRunAt: s?.lastRunAt?.toISOString() ?? null,
                lastFinishedAt: s?.lastFinishedAt?.toISOString() ?? null,
                lastResult: s?.lastResult ?? null,
                lastError: s?.lastError ?? null,
                runs: s?.runs ?? 0,
                failures: s?.failures ?? 0,
            };
        }),
    };
}
