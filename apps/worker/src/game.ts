// What a `Duel` asks of each mode. A game holds only plain data, because the whole duel is
// checkpointed to storage as JSON after every accepted answer and rebuilt from it on a restart.
import type {
    DuelServerMessage,
    DuelSnapshot,
    ReachStep,
    RecallSum,
    SprintAnswer,
} from "@rally/contract/duel";
import type { Mode } from "@rally/contract/primitives";
import type { RoomSettings } from "@rally/contract/room";
import type { AnswerFact } from "@rally/db/matches";
import type { SuspicionAnswer } from "@rally/rules/suspicion";

/** Side effects a game asks for; the `Duel` carries them out. */
export type Fx = {
    now: number;
    /** To one seat, or to every seat when `seat` is null. */
    send(seat: number | null, message: DuelServerMessage): void;
    /** Sets or clears a named timer, on the server clock. */
    timer(name: string, at: number | null): void;
    /** A protocol violation: logged, answered with an error, and counted towards a void. */
    violation(seat: number, reason: string): void;
};

/** What a game needs to know about each seat from the duel. */
export type SeatView = {
    /** A live player, not a ghost. */
    live: boolean;
    /** Resigned or forfeited in a room of three or more; plays no further part. */
    out: boolean;
    /** The player's latest round trip, for the latency rule. */
    rtt: number;
};

/** A recorded answer a ghost plays back. */
export type Recorded = Pick<AnswerFact, "idx" | "template" | "ms" | "wrong" | "value">;

export type GameSetup = {
    mode: Mode;
    seed: number;
    generator: number;
    band: number;
    settings: RoomSettings | null;
    seats: number;
    startAt: number;
    /** By seat: the recorded run a ghost seat plays back, or null for a live seat. */
    ghosts: (Recorded[] | null)[];
};

/** A seat's answer as the server saw it, with the client's own figures for the log. */
export type Played = AnswerFact & {
    clientMs?: number;
    firstKey?: number;
    keys?: number[];
    at: number;
};

export type Standing = { over: boolean; places: number[]; scores: number[] };

export type GameMessage =
    | SprintAnswer
    | ReachStep
    | { type: "undo"; round: number }
    | { type: "reset"; round: number }
    | RecallSum;

export type ModeSnapshot = Pick<DuelSnapshot, "sprint" | "reach" | "recall" | "scores">;

export interface Game<S> {
    create(setup: GameSetup): S;
    /** Called when the countdown starts: the first questions, round or sequence go out. */
    start(state: S, fx: Fx, seats: SeatView[]): void;
    message(state: S, seat: number, message: GameMessage, fx: Fx, seats: SeatView[]): void;
    timer(state: S, name: string, fx: Fx, seats: SeatView[]): void;
    standing(state: S, now: number, seats: SeatView[]): Standing;
    played(state: S, seat: number): Played[];
    snapshot(state: S, seat: number, now: number, seats: SeatView[]): ModeSnapshot;
    /** When the match ends on the clock, if it has a fixed length. */
    endsAt(state: S): number | null;
}

/** Answers for the fair-play score: right answers with a server time. */
export function suspicionAnswers(played: readonly Played[]): SuspicionAnswer[] {
    return played
        .filter((p) => p.ms !== null)
        .map((p) => ({
            template: p.template,
            ms: p.ms as number,
            ...(p.clientMs !== undefined ? { clientMs: p.clientMs } : {}),
            ...(p.firstKey !== undefined ? { firstKeyMs: p.firstKey } : {}),
            ...(p.keys !== undefined ? { keyIntervals: p.keys } : {}),
        }));
}

/** The facts for `answers`, without the client's figures. */
export function answerFacts(played: readonly Played[]): AnswerFact[] {
    return played.map(({ idx, template, ms, wrong, value }) => ({
        idx,
        template,
        ms,
        wrong,
        value,
    }));
}

/**
 * Places with the seats that are out moved behind everyone still in. The order they went out in
 * isn't kept, so they share the last place.
 */
export function placesWithOut(places: readonly number[], out: readonly boolean[]): number[] {
    const inSeats = places.map((p, i) => ({ p, i })).filter(({ i }) => !out[i]);
    const ranked = inSeats.map(({ p, i }) => ({
        i,
        p: inSeats.filter((other) => other.p < p).length,
    }));
    const last = ranked.length;
    return places.map((_, i) => (out[i] ? last : (ranked.find((r) => r.i === i)?.p ?? last)));
}
