// The parts of the cron jobs that need the Worker's bindings, handed to `runJob` as hooks by the
// scheduled handler and by the dev trigger, so both run the same code.
import type { Driver } from "@rally/db/driver";
import { firstDay } from "@rally/db/daily";
import { dailyNumber } from "@rally/rules/daily";

import { finishDeletions } from "./account.ts";
import type { Env } from "./env.ts";
import type { JobHooks } from "./jobs.ts";
import { leagueEndingPushes, settleLeagues } from "./league.ts";
import { scheduledPushes } from "./push.ts";

export function jobHooks(env: Env, db: Driver): JobHooks {
    return {
        deletions: (at) => finishDeletions(env, db, at),
        hourly: async (at) => {
            const settled = await settleLeagues(env, db, at);
            const ending = await leagueEndingPushes(env, db, at);
            const launch = await firstDay(db);
            const reminders = await scheduledPushes(env, db, at, (day) =>
                Math.max(1, dailyNumber(day, launch ?? day)),
            );
            return [settled, ending, reminders];
        },
    };
}
