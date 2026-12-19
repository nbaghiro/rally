import { z } from "zod";

import { ErrorMessage } from "./errors.ts";
import { EpochMs, Ping, Pong, PROTOCOL } from "./protocol.ts";
import { MatchId, Mode, PlayerCard, PlayerId } from "./primitives.ts";
import { QueueClientMessage, QueueEvent } from "./queue.ts";

/**
 * The `/v1/live` socket to a player's own `Player` object, open while the app is in the
 * foreground: presence, challenges, matchmaking and the active match.
 */

export const CHALLENGE_TTL_MS = 60_000;

export const ChallengeId = z.string().min(1).max(64);

export const IncomingChallenge = z.object({
    id: ChallengeId,
    from: PlayerCard,
    mode: Mode,
    rated: z.boolean(),
    expiresAt: EpochMs,
});
export type IncomingChallenge = z.infer<typeof IncomingChallenge>;

export const PlayerClientMessage = z.discriminatedUnion("type", [
    Ping,
    ...QueueClientMessage.options,
    z.object({ type: z.literal("challenge"), to: PlayerId, mode: Mode, rated: z.boolean() }),
    z.object({ type: z.literal("cancelChallenge") }),
    z.object({ type: z.literal("answerChallenge"), id: ChallengeId, accept: z.boolean() }),
]);
export type PlayerClientMessage = z.infer<typeof PlayerClientMessage>;

/** The first message on every connect. A non-null `activeMatch` sends the app straight back. */
export const PlayerHello = z.object({
    type: z.literal("hello"),
    protocol: z.literal(PROTOCOL),
    now: EpochMs,
    activeMatch: MatchId.nullable(),
    online: z.array(PlayerId),
    challenges: z.array(IncomingChallenge),
    outgoing: z.object({ id: ChallengeId, to: PlayerCard, expiresAt: EpochMs }).nullable(),
});
export type PlayerHello = z.infer<typeof PlayerHello>;

export const PlayerServerMessage = z.discriminatedUnion("type", [
    Pong,
    PlayerHello,
    ...QueueEvent.options,
    z.object({ type: z.literal("presence"), playerId: PlayerId, online: z.boolean() }),
    z.object({ type: z.literal("challenge"), challenge: IncomingChallenge }),
    z.object({
        type: z.literal("challengeSent"),
        id: ChallengeId,
        to: PlayerCard,
        expiresAt: EpochMs,
    }),
    z.object({
        type: z.literal("challengeClosed"),
        id: ChallengeId,
        reason: z.enum(["accepted", "declined", "expired", "cancelled", "busy"]),
    }),
    ErrorMessage,
]);
export type PlayerServerMessage = z.infer<typeof PlayerServerMessage>;
