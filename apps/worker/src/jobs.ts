/** The cron schedules in wrangler.jsonc, by job. Times are UTC. */
export const CRONS = {
    /** Settle leagues whose week ended this hour, and send scheduled pushes. */
    hourly: "0 * * * *",
    /** Refresh the ghosts materialized view. */
    ghosts: "*/10 * * * *",
    /** Refresh floors, add holds, and purge pushes, deletions and old event partitions. */
    nightly: "30 3 * * *",
    /** Create next month's partitions for answers and events. */
    monthly: "0 4 1 * *",
} as const;

export type Job = keyof typeof CRONS;

export function jobFor(cron: string): Job {
    const job = (Object.keys(CRONS) as Job[]).find((name) => CRONS[name] === cron);
    if (!job) throw new Error(`No job runs on "${cron}".`);
    return job;
}
