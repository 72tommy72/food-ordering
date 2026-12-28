import { failure, op } from "./builder";

/** Background jobs: what the platform does on its own, on a clock. */

const job = {
    name: "orders.expire-unaccepted",
    description: "Cancel orders a restaurant did not accept in time",
    everyMinutes: 1,
    running: false,
    lastRunAt: "2026-03-01T12:00:00.000Z",
    lastFinishedAt: "2026-03-01T12:00:00.120Z",
    lastResult: "Cancelled 1 unaccepted order(s)",
    lastError: null,
    runs: 1440,
    failures: 0,
};

export const jobsDocs = {
    "/jobs": {
        get: op({
            tag: "Jobs",
            summary: "Background jobs",
            description:
                "Every job, how often it runs and how it last ran. The jobs: `orders.expire-unaccepted` (every minute - cancels " +
                "orders no restaurant accepted within `acceptanceTimeoutMinutes`, refunding paid card orders; an order placed ahead " +
                "is late once it should already be in preparation), `orders.remind-scheduled` (every minute - tells a restaurant 15 " +
                "minutes before it must start on an order placed ahead), `dispatch.retry` (every minute - with `autoDispatch` on, finds " +
                "drivers for accepted deliveries still without one), `finance.reconcile` (hourly) and `devices.forget-stale` " +
                "(daily). Every API instance ticks, and a lease in the database makes sure only one runs each job at a time. " +
                "`JOBS_ENABLED=false` switches the clock off on an instance.",
            roles: ["admin"],
            ok: { description: "The jobs", example: { jobs: [job] } },
        }),
    },

    "/jobs/{name}/run": {
        post: op({
            tag: "Jobs",
            summary: "Run a job now",
            description: "Runs it at once, whether or not it is due. Recorded in the audit log.",
            roles: ["admin"],
            params: [{ name: "name", description: "The job's name", example: "finance.reconcile" }],
            ok: { description: "What it did", example: { message: "Job ran", name: "finance.reconcile", result: "Checked 128 delivered order(s), booked 0 missing entries" } },
            errors: {
                409: failure("JOB_RUNNING - another instance is running it right now", "JOB_RUNNING", "This job is running right now - try again in a moment"),
                422: failure("VALIDATION_ERROR - no job has this name", "VALIDATION_ERROR", "Validation failed"),
            },
        }),
    },
};
