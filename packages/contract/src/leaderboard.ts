import { z } from "zod";

import { Country, Mode, PlayerCard } from "./primitives.ts";

/** `GET /v1/leaderboards/:mode?scope=…`: global and country boards are cached 60 seconds. */
export const LeaderboardQuery = z.object({
    scope: z.enum(["global", "country", "friends"]).default("global"),
    country: Country.optional(),
});
export type LeaderboardQuery = z.infer<typeof LeaderboardQuery>;

export const LeaderboardRow = z.object({
    rank: z.number().int().positive(),
    player: PlayerCard,
    country: Country.nullable(),
    rating: z.number(),
});

export const Leaderboard = z.object({
    mode: Mode,
    scope: z.enum(["global", "country", "friends"]),
    country: Country.nullable(),
    rows: z.array(LeaderboardRow).max(500),
    /** The viewer's own place, null when they aren't eligible. */
    you: z
        .object({
            rank: z.number().int().positive(),
            of: z.number().int().positive(),
            rating: z.number(),
        })
        .nullable(),
    /** Why the viewer is missing, so the screen can say what to do. */
    ineligible: z.enum(["provisional", "inactive", "hidden", "held"]).nullable(),
});
export type Leaderboard = z.infer<typeof Leaderboard>;
