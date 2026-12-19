import { z } from "zod";

import { EpochMs } from "./protocol.ts";
import { MatchId, Mode, PlayerId } from "./primitives.ts";
import { SeatPlate } from "./duel.ts";

/**
 * Matchmaking. Clients never open a socket to a `Queue` object: they search over their Player
 * socket, the `Player` object holds the ticket in the queue, and the queue's answers come back
 * the same way. This file holds both the client-facing messages and the calls between the
 * objects.
 */

/** The queue object's name: one per mode and rated or unrated, for example `sprint:rated`. */
export function queueKey(mode: Mode, rated: boolean): string {
    return `${mode}:${rated ? "rated" : "unrated"}`;
}

// Client to Player

export const QueueClientMessage = z.discriminatedUnion("type", [
    z.object({ type: z.literal("search"), mode: Mode, rated: z.boolean() }),
    z.object({ type: z.literal("cancel") }),
    z.object({ type: z.literal("acceptGhost"), offer: z.string().min(1).max(64) }),
]);
export type QueueClientMessage = z.infer<typeof QueueClientMessage>;

// Player to client, and Queue to Player

export const Searching = z.object({
    type: z.literal("searching"),
    mode: Mode,
    rated: z.boolean(),
    /** When the search started; the client draws the timer and the range from it. */
    since: EpochMs,
    provisional: z.boolean(),
});

export const GhostOffer = z.object({
    type: z.literal("ghostOffer"),
    offer: z.string().min(1).max(64),
    mode: Mode,
    ghost: SeatPlate,
});
export type GhostOffer = z.infer<typeof GhostOffer>;

/** No ghost in range at 30 seconds: the app can start a local pace drill at this rating. */
export const PaceOffer = z.object({
    type: z.literal("paceOffer"),
    mode: Mode,
    rating: z.number(),
});

export const SearchStopped = z.object({
    type: z.literal("searchStopped"),
    reason: z.enum(["cancelled", "limit", "background", "disconnected", "cooldown", "held"]),
    /** With `cooldown`, when searching is allowed again. */
    retryAt: EpochMs.nullable(),
});

/** Sent to both players at once; both plates show for 3 seconds, then the duel socket opens. */
export const Matched = z.object({
    type: z.literal("matched"),
    matchId: MatchId,
    mode: Mode,
    rated: z.boolean(),
    kind: z.enum(["queue", "friend", "ghost"]),
    opponent: SeatPlate,
    revealUntil: EpochMs,
});
export type Matched = z.infer<typeof Matched>;

export const QueueEvent = z.discriminatedUnion("type", [
    Searching,
    GhostOffer,
    PaceOffer,
    SearchStopped,
    Matched,
]);
export type QueueEvent = z.infer<typeof QueueEvent>;

// Player to Queue

/** What a `Player` object puts in a queue, read from Postgres at search start. */
export const QueueTicket = z.object({
    playerId: PlayerId,
    mode: Mode,
    rated: z.boolean(),
    rating: z.number(),
    deviation: z.number().nonnegative(),
    provisional: z.boolean(),
    /** A rough region code from the request's Cloudflare colo, for the tie-break on distance. */
    region: z.string().min(1).max(8),
    joinedAt: EpochMs,
    /** Players blocked in either direction. */
    blocked: z.array(PlayerId).max(10_000),
    /** On a fair-play hold: paired only with other held players and ghosts. */
    held: z.boolean(),
    /** A guest plays ghosts only (product.md 1.3), so the ghost is offered at once. */
    guest: z.boolean(),
    /** Start times of rated games in the last 24 hours, by opponent, for the pair limit. */
    pairs: z.record(PlayerId, z.array(EpochMs)),
});
export type QueueTicket = z.infer<typeof QueueTicket>;

export const QueueCall = z.discriminatedUnion("type", [
    z.object({ type: z.literal("join"), ticket: QueueTicket }),
    z.object({ type: z.literal("leave"), playerId: PlayerId }),
    z.object({
        type: z.literal("acceptGhost"),
        playerId: PlayerId,
        offer: z.string().min(1).max(64),
    }),
]);
export type QueueCall = z.infer<typeof QueueCall>;
