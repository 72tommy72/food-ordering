import { Document, Model, Schema, model } from "mongoose";

/**
 * The state of one background job, shared by every running instance of the
 * API: who holds it right now (a lease that expires on its own, so a crashed
 * instance cannot block it), when it last ran, and what it did.
 */
export interface IJobState extends Document {
    name: string;
    lockedUntil?: Date;
    lockedBy?: string;
    lastRunAt?: Date;
    lastFinishedAt?: Date;
    lastResult?: string;
    lastError?: string;
    runs: number;
    failures: number;
}

const jobStateSchema = new Schema<IJobState>(
    {
        name: { type: String, required: true, unique: true },
        lockedUntil: { type: Date },
        lockedBy: { type: String },
        lastRunAt: { type: Date },
        lastFinishedAt: { type: Date },
        lastResult: { type: String, maxlength: 500 },
        lastError: { type: String, maxlength: 500 },
        runs: { type: Number, default: 0 },
        failures: { type: Number, default: 0 },
    },
    { versionKey: false }
);

export const JobState: Model<IJobState> = model<IJobState>("JobState", jobStateSchema);
