import type { Driver } from "@rally/db/driver";
import { dropPartitions, makePartitions } from "@rally/db/events";
import { refreshFloors, refreshGhosts } from "@rally/db/ghosts";
import { purgePushes } from "@rally/db/money";
import { addSanction, recentSuspicion } from "@rally/db/safety";
import { holdDue } from "@rally/rules/suspicion";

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

export const JOBS = Object.keys(CRONS) as Job[];

export function jobFor(cron: string): Job {
    const job = JOBS.find((name) => CRONS[name] === cron);
    if (!job) throw new Error(`No job runs on "${cron}".`);
    return job;
}

/** Suspicion over this many days is summed for the nightly hold check. */
export const HOLD_WINDOW_DAYS = 30;

function month(at: number, add: number): string {
    const date = new Date(at);
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + add, 1))
        .toISOString()
        .slice(0, 10);
}

/** Steps that need the Worker's bindings, passed in so this file stays plain TypeScript. */
export type JobHooks = {
    /** League settlement and the scheduled pushes, each returning the steps it took. */
    hourly?: (at: number) => Promise<string[]>;
    /** Deletes accounts whose 30 days have passed, with their Apple tokens and Neon users. */
    deletions?: (at: string) => Promise<{ deleted: number; failed: number }>;
};

/** Runs one job at `at` and lists the steps it took, for the logs and the dev route. */
export async function runJob(
    job: Job,
    db: Driver,
    at: number,
    hooks: JobHooks = {},
): Promise<string[]> {
    const done: string[] = [];
    const now = new Date(at).toISOString();
    if (job === "hourly" && hooks.hourly) {
        done.push(...(await hooks.hourly(at)));
    }
    if (job === "ghosts") {
        await db.query(refreshGhosts);
        done.push("refreshed ghosts");
    }
    if (job === "nightly") {
        await db.query(refreshFloors);
        done.push("refreshed floors");
        const since = new Date(at - HOLD_WINDOW_DAYS * 86_400_000).toISOString();
        const due = (await recentSuspicion(db, since)).filter((p) => holdDue(p.scores));
        if (due.length > 0) {
            await db.transaction(
                due.map((p) =>
                    addSanction({
                        playerId: p.playerId,
                        type: "hold",
                        startsAt: now,
                        endsAt: null,
                        reason: "Fair-play score over the hold threshold",
                        staff: null,
                    }),
                ),
            );
        }
        done.push(`held ${due.length}`);
        await db.query(purgePushes(now));
        done.push("purged pushes");
        if (hooks.deletions) {
            const { deleted, failed } = await hooks.deletions(now);
            done.push(
                `deleted ${deleted} accounts${failed > 0 ? `, ${failed} vendor calls failed` : ""}`,
            );
        }
        await db.transaction(dropPartitions(month(at, -12), month(at, -13)));
        done.push("dropped old partitions");
    }
    if (job === "monthly") {
        await db.query(makePartitions(month(at, 2)));
        done.push(`made partitions for ${month(at, 2)}`);
    }
    return done;
}
