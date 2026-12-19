import { z } from "zod";

/** The shared fields every other schema in this package is built from. */

export const Mode = z.enum(["sprint", "reach", "recall"]);
export type Mode = z.infer<typeof Mode>;

export const PlayerId = z.uuid();
export type PlayerId = z.infer<typeof PlayerId>;

/** Match ids are uuidv7, so they sort by time. */
export const MatchId = z.uuid();
export type MatchId = z.infer<typeof MatchId>;

/** Lower-case letters, digits, dot and underscore, 3 to 20 characters (product.md 1.4). */
export const Username = z
    .string()
    .min(3)
    .max(20)
    .regex(/^[a-z0-9._]+$/);
export type Username = z.infer<typeof Username>;

/** 31 characters without 0, O, 1, I and L, so a code read aloud is never ambiguous. */
export const ROOM_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const RoomCode = z.string().regex(/^[2-9A-HJKMNP-Z]{6}$/);
export type RoomCode = z.infer<typeof RoomCode>;

/** A calendar date, `YYYY-MM-DD`. */
export const Day = z.iso.date();
export type Day = z.infer<typeof Day>;

/** ISO 3166-1 alpha-2. */
export const Country = z.string().regex(/^[A-Z]{2}$/);

/** An IANA timezone name as the device reports it. */
export const TimeZone = z
    .string()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9_+\-/]+$/);

export const MatchKind = z.enum(["queue", "friend", "room", "ghost"]);
export type MatchKind = z.infer<typeof MatchKind>;

export const Ending = z.enum(["finished", "resign", "forfeit", "abort", "void"]);
export type Ending = z.infer<typeof Ending>;

/** 1 for a win, 0.5 for a draw, 0; null for an abort, a void or a room of 3 or more. */
export const SeatResult = z.union([z.literal(1), z.literal(0.5), z.literal(0)]).nullable();
export type SeatResult = z.infer<typeof SeatResult>;

export const Division = z.enum(["copper", "bronze", "silver", "gold", "platinum", "diamond"]);
export type Division = z.infer<typeof Division>;

export const Platform = z.enum(["ios", "android", "web"]);
export type Platform = z.infer<typeof Platform>;

export const Op = z.enum(["+", "-", "×", "÷"]);
export type Op = z.infer<typeof Op>;

/** A rating as players see it: the number, the displayed deviation and the "?" rule. */
export const RatingView = z.object({
    rating: z.number(),
    deviation: z.number().nonnegative(),
    provisional: z.boolean(),
});
export type RatingView = z.infer<typeof RatingView>;

/** Someone shown on a plate, a list row or a challenge: enough to draw the avatar tile. */
export const PlayerCard = z.object({
    id: PlayerId,
    /** Null for a deleted player, shown as "Deleted player". */
    username: Username.nullable(),
});
export type PlayerCard = z.infer<typeof PlayerCard>;

/** A page of a list ordered by a key; pass `next` back as `cursor` for the following page. */
export function page<T extends z.ZodType>(item: T) {
    return z.object({ items: z.array(item), next: z.string().max(200).nullable() });
}

export const PageQuery = z.object({
    cursor: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(30),
});
