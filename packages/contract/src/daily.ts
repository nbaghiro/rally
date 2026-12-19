import { z } from "zod";

import { IsoTime } from "./protocol.ts";
import { PlayerCard, Op } from "./primitives.ts";

/** The daily puzzle and five a day: `/v1/daily`. */

export const DailyStep = z.object({
    a: z.number().int().positive(),
    op: Op,
    b: z.number().int().positive(),
});
export type DailyStep = z.infer<typeof DailyStep>;

/** A finished attempt as the result screen shows it, computed from `plays` with the rules. */
export const DailyResult = z.object({
    solved: z.boolean(),
    steps: z.number().int().nonnegative(),
    closest: z.number().int(),
    ms: z.number().int().nonnegative(),
    five: z.object({ correct: z.number().int().min(0).max(5), ms: z.number().int() }),
    /** Share of today's players this result beat, 0 to 100; null until enough have played. */
    percentile: z.number().min(0).max(100).nullable(),
    path: z.array(DailyStep).max(4),
});
export type DailyResult = z.infer<typeof DailyResult>;

/**
 * `GET /v1/daily?day=YYYY-MM-DD`. The tiles and target only appear once the attempt is open, so
 * looking at the screen doesn't start or spoil anything.
 */
export const DailyQuery = z.object({ day: z.iso.date() });

export const Daily = z.object({
    day: z.iso.date(),
    number: z.number().int().positive(),
    state: z.enum(["open", "playing", "done"]),
    puzzle: z
        .object({
            tiles: z.array(z.number().int().positive()).length(5),
            target: z.number().int().positive(),
        })
        .nullable(),
    openedAt: IsoTime.nullable(),
    result: DailyResult.nullable(),
    friends: z.array(z.object({ player: PlayerCard, result: DailyResult.omit({ path: true }) })),
    /** When the next local day starts for this player. */
    nextAt: IsoTime,
    /** The share text with its grid, once the attempt is done. */
    share: z.string().nullable(),
    /** A past day opened from the Pro archive: played for fun, never scored or counted. */
    archive: z.boolean(),
});
export type Daily = z.infer<typeof Daily>;

/** `POST /v1/daily/open`: stamps `plays.opened_at` on the server and returns the puzzle. */
export const DailyOpen = z.object({ day: z.iso.date() });

/**
 * `POST /v1/daily/close`. Five-a-day times are milliseconds, null for a miss. A close sent more
 * than 10 minutes after the connection dropped is recorded as unsolved.
 */
export const DailyClose = z.object({
    day: z.iso.date(),
    path: z.array(DailyStep).max(4),
    gaveUp: z.boolean(),
    five: z.array(z.number().int().nonnegative().nullable()).length(5),
});
export type DailyClose = z.infer<typeof DailyClose>;
