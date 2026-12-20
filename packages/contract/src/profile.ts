import { z } from "zod";

import { IsoTime } from "./protocol.ts";
import { Day, Division, Mode, PlayerCard, PlayerId, RatingView } from "./primitives.ts";

/** Profiles and the numbers the lobby shows. Every value here is computed on read. */

export const ModeStats = RatingView.extend({
    mode: Mode,
    games: z.number().int().nonnegative(),
    peak: z.number().nullable(),
    /** Null while provisional. */
    division: Division.nullable(),
    /** Points to the next division, or null at Diamond or while provisional. */
    nextDivision: z
        .object({ division: Division, points: z.number().nonnegative(), progress: z.number() })
        .nullable(),
    /** The change from the last rated game, for the lobby card. */
    lastChange: z.number().nullable(),
});
export type ModeStats = z.infer<typeof ModeStats>;

export const Overall = z.object({
    rating: z.number(),
    weights: z.partialRecord(Mode, z.number()),
});

export const StreakView = z.object({
    current: z.number().int().nonnegative(),
    longest: z.number().int().nonnegative(),
    freezes: z.number().int().min(0).max(3),
    playedToday: z.boolean(),
    /** The last 30 local dates, oldest first: played, frozen or missed. */
    days: z.array(z.enum(["played", "frozen", "missed"])).max(30),
    /** The dates among those 30 that used up a freeze (outages and travel cover the rest). */
    used: z.array(Day).max(30),
});
export type StreakView = z.infer<typeof StreakView>;

export const LevelView = z.object({
    level: z.number().int().positive(),
    xp: z.number().int().nonnegative(),
    into: z.number().int().nonnegative(),
    needed: z.number().int().positive(),
});

export const RecentDuel = z.object({
    matchId: z.uuid(),
    mode: Mode,
    rated: z.boolean(),
    opponent: PlayerCard.nullable(),
    ghost: z.boolean(),
    result: z.enum(["won", "lost", "drew", "void"]),
    score: z.tuple([z.number().int(), z.number().int()]),
    change: z.number().nullable(),
});
export type RecentDuel = z.infer<typeof RecentDuel>;

/** `GET /v1/players/:username` and `GET /v1/players/me`. */
export const Profile = z.object({
    player: PlayerCard,
    since: IsoTime,
    duels: z.number().int().nonnegative(),
    modes: z.array(ModeStats),
    overall: Overall.nullable(),
    /** Another player's calendar is never shown; only the length. */
    streak: StreakView.or(z.object({ current: z.number().int().nonnegative() })),
    level: LevelView,
    recent: z.array(RecentDuel).max(10),
    /** Present on another player's profile. */
    relation: z
        .object({
            friend: z.enum(["none", "asked", "asking", "friends"]),
            headToHead: z.object({
                won: z.number().int().nonnegative(),
                lost: z.number().int().nonnegative(),
                drew: z.number().int().nonnegative(),
            }),
            canChallenge: z.boolean(),
        })
        .nullable(),
});
export type Profile = z.infer<typeof Profile>;

/** `GET /v1/lobby`: everything the lobby draws in one request. */
export const Lobby = z.object({
    playerId: PlayerId,
    modes: z.array(ModeStats),
    league: z
        .object({
            tier: z.number().int().nonnegative(),
            place: z.number().int().positive(),
            size: z.number().int().positive(),
        })
        .nullable(),
    daily: z.object({
        day: z.iso.date(),
        number: z.number().int().positive(),
        state: z.enum(["open", "playing", "done"]),
    }),
    streak: StreakView,
    pendingChallenges: z.number().int().nonnegative(),
});
export type Lobby = z.infer<typeof Lobby>;
