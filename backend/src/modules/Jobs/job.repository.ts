import { JobState } from "./job.model";

export interface JobStateRecord {
    name: string;
    lockedUntil?: Date;
    lastRunAt?: Date;
    lastFinishedAt?: Date;
    lastResult?: string;
    lastError?: string;
    runs: number;
    failures: number;
}

const isDuplicate = (error: unknown) => (error as { code?: number }).code === 11000;

export const jobRepository = {
    /**
     * Takes the job for `leaseMs` if nobody holds it and - unless `force` - it
     * is due. One atomic upsert: when another instance holds it (or it is not
     * due), the filter matches nothing, the insert collides with the unique
     * name, and the answer is "not yours".
     */
    async claim(name: string, owner: string, now: Date, leaseMs: number, everyMs: number, force = false): Promise<boolean> {
        const free = { $or: [{ lockedUntil: { $exists: false } }, { lockedUntil: { $lt: now } }] };
        const due = { $or: [{ lastRunAt: { $exists: false } }, { lastRunAt: { $lte: new Date(now.getTime() - everyMs) } }] };
        try {
            await JobState.findOneAndUpdate(
                { name, $and: force ? [free] : [free, due] },
                { $set: { lockedUntil: new Date(now.getTime() + leaseMs), lockedBy: owner, lastRunAt: now }, $inc: { runs: 1 } },
                { upsert: true, new: true }
            );
            return true;
        } catch (error) {
            if (isDuplicate(error)) return false;
            throw error;
        }
    },

    async release(name: string, owner: string, outcome: { result?: string; error?: string }): Promise<void> {
        await JobState.updateOne(
            { name, lockedBy: owner },
            {
                $set: { lastFinishedAt: new Date(), ...(outcome.result !== undefined ? { lastResult: outcome.result.slice(0, 500) } : {}), ...(outcome.error ? { lastError: outcome.error.slice(0, 500) } : {}) },
                $unset: { lockedUntil: 1, lockedBy: 1, ...(outcome.error ? {} : { lastError: 1 }) },
                ...(outcome.error ? { $inc: { failures: 1 } } : {}),
            }
        );
    },

    async all(): Promise<JobStateRecord[]> {
        return (await JobState.find({}).lean()) as unknown as JobStateRecord[];
    },
};
