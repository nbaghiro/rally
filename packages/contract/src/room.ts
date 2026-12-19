import { z } from "zod";

import { ErrorMessage } from "./errors.ts";
import { EpochMs, Ping, Pong } from "./protocol.ts";
import { MatchId, PlayerCard, PlayerId, RoomCode } from "./primitives.ts";

/** Rooms: the host's settings, `POST /v1/rooms`, and the `/v1/rooms/:code` socket. */

export const ROOM_SIZE_FREE = 4;
export const ROOM_SIZE_PRO = 8;

const Rated = z.boolean().default(false);

/** Difficulty: automatic from the players' mean rating, or a fixed band. */
export const RoomSettings = z.discriminatedUnion("mode", [
    z.object({
        mode: z.literal("sprint"),
        length: z
            .discriminatedUnion("kind", [
                z.object({
                    kind: z.literal("target"),
                    value: z.union([z.literal(10), z.literal(20), z.literal(30)]),
                }),
                z.object({
                    kind: z.literal("time"),
                    seconds: z.union([z.literal(60), z.literal(90), z.literal(120)]),
                }),
            ])
            .default({ kind: "target", value: 20 }),
        band: z.union([z.literal("auto"), z.number().int().min(0).max(3)]).default("auto"),
        /** Custom question types, a Pro setting; null for the normal mix. */
        templates: z.array(z.number().int().nonnegative()).min(1).max(40).nullable().default(null),
        rated: Rated,
    }),
    z.object({
        mode: z.literal("reach"),
        bestOf: z.union([z.literal(3), z.literal(5), z.literal(7)]).default(5),
        band: z.union([z.literal("auto"), z.number().int().min(0).max(2)]).default("auto"),
        rated: Rated,
    }),
    z.object({
        mode: z.literal("recall"),
        band: z.union([z.literal("auto"), z.number().int().min(0).max(3)]).default("auto"),
        rated: Rated,
    }),
]);
export type RoomSettings = z.infer<typeof RoomSettings>;

/** `POST /v1/rooms`: the Worker picks a free code and opens the room with the caller as host. */
export const RoomCreate = z.object({ settings: RoomSettings });
export const RoomCreated = z.object({ code: RoomCode });

export const RoomMember = z.object({
    player: PlayerCard,
    ready: z.boolean(),
    connected: z.boolean(),
    joinedAt: EpochMs,
});
export type RoomMember = z.infer<typeof RoomMember>;

export const RoomClientMessage = z.discriminatedUnion("type", [
    Ping,
    z.object({ type: z.literal("ready"), ready: z.boolean() }),
    /** Host only. */
    z.object({ type: z.literal("settings"), settings: RoomSettings }),
    /** Host only; rated needs exactly two members. */
    z.object({ type: z.literal("start") }),
    z.object({ type: z.literal("leave") }),
    /** Host only. */
    z.object({ type: z.literal("close") }),
]);
export type RoomClientMessage = z.infer<typeof RoomClientMessage>;

/** The room's leaderboard since it opened, computed from its matches when each one ends. */
export const RoomStanding = z.object({
    player: PlayerCard,
    played: z.number().int().nonnegative(),
    wins: z.number().int().nonnegative(),
    points: z.number().int().nonnegative(),
});
export type RoomStanding = z.infer<typeof RoomStanding>;

/** The whole room, sent on join and after every change: it is small, and it keeps clients simple. */
export const RoomState = z.object({
    type: z.literal("room"),
    code: RoomCode,
    host: PlayerId,
    members: z.array(RoomMember).max(ROOM_SIZE_PRO),
    capacity: z.union([z.literal(ROOM_SIZE_FREE), z.literal(ROOM_SIZE_PRO)]),
    settings: RoomSettings,
    state: z.enum(["lobby", "playing"]),
    matchId: MatchId.nullable(),
    /** When the room closes if no match starts: 30 minutes after the last one. */
    closesAt: EpochMs,
    board: z.array(RoomStanding).max(64).default([]),
});
export type RoomState = z.infer<typeof RoomState>;

export const RoomRefusal = z.object({
    type: z.literal("refused"),
    reason: z.enum(["not_found", "closed", "full", "playing"]),
    capacity: z.union([z.literal(ROOM_SIZE_FREE), z.literal(ROOM_SIZE_PRO)]),
});
export type RoomRefusal = z.infer<typeof RoomRefusal>;

export const RoomServerMessage = z.discriminatedUnion("type", [
    Pong,
    RoomState,
    /** Every member opens `/v1/duels/:matchId`; the room socket stays open for Play again. */
    z.object({ type: z.literal("started"), matchId: MatchId }),
    z.object({ type: z.literal("closed"), reason: z.enum(["host", "idle", "removed"]) }),
    /** Sent instead of the room to a player who can't join; the socket then closes `refused`. */
    RoomRefusal,
    ErrorMessage,
]);
export type RoomServerMessage = z.infer<typeof RoomServerMessage>;
