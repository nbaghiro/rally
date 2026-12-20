import { z } from "zod";

import { IsoTime } from "./protocol.ts";
import { PlayerCard } from "./primitives.ts";

/** `GET /v1/league`: this week's group, computed from XP and cached 30 seconds. */
export const LeagueRow = z.object({
    player: PlayerCard,
    /** Their Sprint rating as shown, from the ratings cache. */
    rating: z.number().int(),
    place: z.number().int().positive(),
    points: z.number().int().nonnegative(),
    move: z.union([z.literal(1), z.literal(0), z.literal(-1)]),
    badge: z.boolean(),
});
export type LeagueRow = z.infer<typeof LeagueRow>;

export const League = z.object({
    week: z.iso.date(),
    tier: z.number().int().nonnegative(),
    band: z.number().int().nonnegative(),
    startsAt: IsoTime,
    endsAt: IsoTime,
    state: z.enum(["none", "open", "settling"]),
    rows: z.array(LeagueRow).max(30),
    /** Points above (positive) or below the promotion line; null in the top tier. */
    promotionGap: z.number().int().nullable(),
    /** Last week's outcome, shown once on the next open. */
    lastMove: z
        .object({ week: z.iso.date(), tier: z.number().int().nonnegative(), move: z.number() })
        .nullable(),
});
export type League = z.infer<typeof League>;
