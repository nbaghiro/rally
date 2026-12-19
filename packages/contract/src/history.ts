import { z } from "zod";

import { IsoTime } from "./protocol.ts";
import {
    Ending,
    MatchId,
    MatchKind,
    Mode,
    PageQuery,
    PlayerCard,
    SeatResult,
    page,
} from "./primitives.ts";
import { RecentDuel } from "./profile.ts";
import { RoomSettings } from "./room.ts";

/** Match history and the result screen for a past match. */

/** `GET /v1/history`. */
export const HistoryQuery = PageQuery.extend({
    mode: Mode.optional(),
    rated: z.enum(["true", "false"]).optional(),
});
export type HistoryQuery = z.infer<typeof HistoryQuery>;

export const HistoryEntry = RecentDuel.extend({
    kind: MatchKind,
    endedAt: IsoTime,
    /** Free players open the full result for their last 20 duels; Pro opens every one. */
    openable: z.boolean(),
});
export type HistoryEntry = z.infer<typeof HistoryEntry>;

export const HistoryPage = page(HistoryEntry);
export type HistoryPage = z.infer<typeof HistoryPage>;

/** The facts for one seat, rebuilt into the result screen with the rules package. */
export const SeatRecord = z.object({
    seat: z.number().int().min(0).max(7),
    player: PlayerCard.nullable(),
    ghost: z.boolean(),
    result: SeatResult,
    rating: z.number().nullable(),
    deviation: z.number().nullable(),
    ratingAfter: z.number().nullable(),
    deviationAfter: z.number().nullable(),
    answers: z.array(
        z.object({
            idx: z.number().int().nonnegative(),
            template: z.number().int().nonnegative(),
            ms: z.number().int().nonnegative().nullable(),
            wrong: z.number().int().nonnegative(),
            value: z.number().int().nullable(),
        }),
    ),
});
export type SeatRecord = z.infer<typeof SeatRecord>;

/** `GET /v1/matches/:id`: the questions come from `seed` and `generator` on the device. */
export const MatchRecord = z.object({
    id: MatchId,
    mode: Mode,
    kind: MatchKind,
    rated: z.boolean(),
    seed: z.number().int().nonnegative(),
    generator: z.number().int().positive(),
    /** Room settings; null for queue, friend and ghost matches. */
    settings: RoomSettings.nullable(),
    startedAt: IsoTime,
    endedAt: IsoTime,
    ending: Ending,
    seats: z.array(SeatRecord).min(1).max(8),
    /** The viewer's seat, or null for a match they weren't in. */
    you: z.number().int().min(0).max(7).nullable(),
});
export type MatchRecord = z.infer<typeof MatchRecord>;
