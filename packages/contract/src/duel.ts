import { z } from "zod";

import { ErrorMessage } from "./errors.ts";
import { EpochMs, Ping, Pong } from "./protocol.ts";
import { Ending, MatchId, MatchKind, Mode, PlayerCard, Op, SeatResult } from "./primitives.ts";
import { RoomSettings } from "./room.ts";

/**
 * The `/v1/duels/:id` socket to a `Duel` object. Times are server-clock epoch milliseconds;
 * `elapsed` values are the client's own measurement from the moment a question or round
 * appeared, which the latency rule and the fair-play checks compare with the server's view.
 */

const Seat = z.number().int().min(0).max(7);
const Ms = z.number().int().nonnegative();
/** Inter-key intervals for one answer, the rhythm signal in the fair-play score. */
const Keys = z.array(Ms).max(16);

/** One side of the scoreboard. */
export const SeatPlate = z.object({
    seat: Seat,
    /** Null for a pace line, which has no player. */
    player: PlayerCard.nullable(),
    ghost: z.boolean(),
    rating: z.number().nullable(),
    provisional: z.boolean(),
});
export type SeatPlate = z.infer<typeof SeatPlate>;

/** A Sprint question with its answer: the client checks typed digits locally (product.md 2.3). */
export const DuelQuestion = z.object({
    idx: z.number().int().nonnegative(),
    template: z.number().int().nonnegative(),
    a: z.number().int(),
    op: Op,
    b: z.number().int(),
    answer: z.number().int(),
});
export type DuelQuestion = z.infer<typeof DuelQuestion>;

export const DuelPhase = z.enum(["connecting", "countdown", "playing", "between", "ended"]);

// Client to Duel

export const SprintAnswer = z.object({
    type: z.literal("answer"),
    idx: z.number().int().nonnegative(),
    value: z.number().int(),
    elapsed: Ms,
    /** Time to the first keystroke, which under 150 ms is implausible for a visual task. */
    firstKey: Ms,
    keys: Keys,
});
export type SprintAnswer = z.infer<typeof SprintAnswer>;

export const ReachStep = z.object({
    type: z.literal("step"),
    round: z.number().int().nonnegative(),
    a: z.number().int().positive(),
    op: Op,
    b: z.number().int().positive(),
    elapsed: Ms,
});
export type ReachStep = z.infer<typeof ReachStep>;

export const RecallSum = z.object({
    type: z.literal("sum"),
    round: z.number().int().nonnegative(),
    value: z.number().int(),
    elapsed: Ms,
    firstKey: Ms,
    keys: Keys,
});
export type RecallSum = z.infer<typeof RecallSum>;

export const DuelClientMessage = z.discriminatedUnion("type", [
    Ping,
    SprintAnswer,
    ReachStep,
    z.object({ type: z.literal("undo"), round: z.number().int().nonnegative() }),
    z.object({ type: z.literal("reset"), round: z.number().int().nonnegative() }),
    RecallSum,
    /** Backgrounding and returning, a fair-play signal; backgrounding also counts as away. */
    z.object({ type: z.literal("focus"), state: z.enum(["foreground", "background"]) }),
    /** Sent after the 1-second hold on Resign. */
    z.object({ type: z.literal("resign") }),
    z.object({ type: z.literal("rematch"), want: z.boolean() }),
    /** The player left the result screen, so Rematch turns into New opponent for the other. */
    z.object({ type: z.literal("leave") }),
]);
export type DuelClientMessage = z.infer<typeof DuelClientMessage>;

// Duel to client

export const ReachBoardSeat = z.object({
    seat: Seat,
    path: z.array(z.object({ a: z.number().int(), op: Op, b: z.number().int() })).max(4),
    /** Closest tile to the target at any point in the round. */
    best: z.number().int(),
    /** Server time from round start to the exact answer, or null. */
    solvedMs: Ms.nullable(),
});

export const RecallRoundSeat = z.object({
    seat: Seat,
    correct: z.boolean(),
    ms: Ms.nullable(),
});

/** Sent on connect and after every reconnect, so a client can draw the whole screen from it. */
export const DuelSnapshot = z.object({
    type: z.literal("snapshot"),
    matchId: MatchId,
    mode: Mode,
    kind: MatchKind,
    rated: z.boolean(),
    generator: z.number().int().positive(),
    settings: RoomSettings.nullable(),
    you: Seat,
    seats: z.array(SeatPlate).min(2).max(8),
    phase: DuelPhase,
    now: EpochMs,
    startAt: EpochMs.nullable(),
    endsAt: EpochMs.nullable(),
    /** Correct answers in Sprint, rounds won in Reach, rounds survived in Recall; by seat. */
    scores: z.array(z.number()),
    connected: z.array(z.boolean()),
    sprint: z
        .object({
            idx: z.number().int().nonnegative(),
            wrong: z.number().int().min(0).max(3),
            lockedUntil: EpochMs.nullable(),
            questions: z.array(DuelQuestion).max(3),
            /** Each seat's question index, for the lanes. */
            positions: z.array(z.number().int().nonnegative()),
        })
        .nullable(),
    reach: z
        .object({
            round: z.number().int().nonnegative(),
            attempt: z.number().int().nonnegative(),
            tiles: z.array(z.number().int().positive()),
            target: z.number().int().positive(),
            /** Your own steps so far, so the board can be rebuilt. */
            path: ReachBoardSeat.shape.path,
            distances: z.array(z.number().int().nonnegative()),
        })
        .nullable(),
    recall: z
        .object({
            round: z.number().int().nonnegative(),
            level: z.number().int().nonnegative(),
            answered: z.boolean(),
            alive: z.array(Seat),
        })
        .nullable(),
});
export type DuelSnapshot = z.infer<typeof DuelSnapshot>;

export const SprintAck = z.object({
    type: z.literal("ack"),
    idx: z.number().int().nonnegative(),
    outcome: z.enum(["correct", "wrong", "missed", "locked", "stale"]),
    /** On a miss, the correct answer is shown for this long before the next question. */
    lockedUntil: EpochMs.nullable(),
    score: z.number().int().nonnegative(),
});
export type SprintAck = z.infer<typeof SprintAck>;

export const SeatResultView = z.object({
    seat: Seat,
    result: SeatResult,
    /** Rooms of 3 or more are ranked; 1 is first. */
    place: z.number().int().positive(),
    score: z.number(),
    rating: z.number().nullable(),
    ratingAfter: z.number().nullable(),
    deviation: z.number().nullable(),
    deviationAfter: z.number().nullable(),
    expected: z.number().min(0).max(1).nullable(),
});
export type SeatResultView = z.infer<typeof SeatResultView>;

export const DuelResult = z.object({
    type: z.literal("result"),
    ending: Ending,
    seats: z.array(SeatResultView).min(1).max(8),
    /** True until the write to Postgres lands; the screen says "Saving your rating" meanwhile. */
    saving: z.boolean(),
    /** Half the change: a ghost duel. */
    ghost: z.boolean(),
    /** False when the pair limit means a rematch would be unrated. */
    rematchRated: z.boolean(),
    rematchUntil: EpochMs.nullable(),
});
export type DuelResult = z.infer<typeof DuelResult>;

export const DuelServerMessage = z.discriminatedUnion("type", [
    Pong,
    DuelSnapshot,
    /** Three seconds ahead of `now` when sent; both clients count down to it. */
    z.object({ type: z.literal("start"), at: EpochMs, endsAt: EpochMs.nullable() }),
    /** Sprint: the next questions ahead, sent as the player advances. */
    z.object({ type: z.literal("questions"), items: z.array(DuelQuestion).min(1).max(3) }),
    SprintAck,
    /** Another seat's score and position, relayed as it changes. */
    z.object({
        type: z.literal("progress"),
        seat: Seat,
        score: z.number(),
        idx: z.number().int().nonnegative(),
    }),
    z.object({
        type: z.literal("presence"),
        seat: Seat,
        connected: z.boolean(),
        /** Total disconnected time so far; 20 seconds forfeits. */
        awayMs: Ms,
    }),
    z.object({
        type: z.literal("round"),
        round: z.number().int().nonnegative(),
        attempt: z.number().int().nonnegative(),
        tiles: z.array(z.number().int().positive()).min(4).max(5),
        target: z.number().int().positive(),
        startsAt: EpochMs,
        endsAt: EpochMs,
    }),
    z.object({
        type: z.literal("distance"),
        seat: Seat,
        distance: z.number().int().nonnegative(),
    }),
    z.object({
        type: z.literal("roundEnd"),
        round: z.number().int().nonnegative(),
        /** Null for a shared point or a replay. */
        winner: Seat.nullable(),
        replay: z.boolean(),
        seats: z.array(ReachBoardSeat),
        scores: z.array(z.number()),
    }),
    z.object({
        type: z.literal("sequence"),
        round: z.number().int().nonnegative(),
        level: z.number().int().nonnegative(),
        numbers: z.array(z.number().int().positive()).min(2).max(40),
        flashMs: z.number().int().positive(),
        blankMs: z.number().int().nonnegative(),
        startsAt: EpochMs,
        answerBy: EpochMs,
    }),
    z.object({
        type: z.literal("recallEnd"),
        round: z.number().int().nonnegative(),
        sum: z.number().int(),
        seats: z.array(RecallRoundSeat),
        replay: z.boolean(),
        alive: z.array(Seat),
    }),
    DuelResult,
    /** The rating write landed; the values match those in `result`. */
    z.object({ type: z.literal("saved") }),
    z.object({ type: z.literal("rematch"), seat: Seat, want: z.boolean() }),
    z.object({ type: z.literal("rematchStart"), matchId: MatchId }),
    z.object({
        type: z.literal("rematchClosed"),
        reason: z.enum(["left", "expired", "declined"]),
    }),
    ErrorMessage,
]);
export type DuelServerMessage = z.infer<typeof DuelServerMessage>;
