// Recall inside a `Duel`: each round's sequence from the seed with a server start time, one try
// per player within the answer window, sudden death with replays and the 20-round cap.
import {
    BLANK_MS,
    recallRound,
    recallSchedule,
    recallStanding,
    type RecallAnswer,
    type RecallBand,
} from "@rally/rules/recall";

import type { Fx, Game, Played, Recorded, SeatView } from "./game.ts";

/** The pause between rounds, while both answers show. */
export const RECALL_PAUSE_MS = 2_500;
/** Answers in flight when the window closes still count if they left within the round trip. */
const LATE_GRACE_MS = 250;
/** A recorded miss is played back as a wrong answer this long after the field opens. */
const GHOST_MISS_MS = 4_000;

type Answer = { correct: boolean; ms: number; value: number };

type Seat = { played: Played[] };

export type RecallState = {
    generator: number;
    seed: number;
    band: RecallBand;
    /** Rounds played so far: the `round` field and the `answers` index. */
    played: number;
    level: number;
    attempt: number;
    rounds: RecallAnswer[][];
    phase: "round" | "pause" | "done";
    sum: number;
    startsAt: number;
    opensAt: number;
    answerBy: number;
    answers: (Answer | null)[];
    seats: Seat[];
    ghosts: (Recorded[] | null)[];
};

function alive(state: RecallState, seats: SeatView[]): number[] {
    return recallStanding(state.seats.length, state.rounds).alive.filter((s) => !seats[s]?.out);
}

function beginRound(state: RecallState, at: number, fx: Fx, seats: SeatView[]): void {
    const round = recallRound(state.generator, state.seed, state.band, state.level, state.attempt);
    const schedule = recallSchedule(round);
    state.phase = "round";
    state.sum = round.sum;
    state.startsAt = at;
    state.opensAt = at + schedule.answerOpensAt;
    state.answerBy = at + schedule.answerClosesAt;
    state.answers = state.seats.map(() => null);
    fx.send(null, {
        type: "sequence",
        round: state.played,
        level: state.level,
        numbers: round.numbers,
        flashMs: round.flashMs,
        blankMs: BLANK_MS,
        startsAt: at,
        answerBy: state.answerBy,
    });
    fx.timer("answer", state.answerBy + LATE_GRACE_MS);
    const inPlay = alive(state, seats);
    state.ghosts.forEach((run, seat) => {
        const row = run?.find((r) => r.idx === state.played);
        if (!row || !inPlay.includes(seat)) return fx.timer(`ghost:${seat}`, null);
        fx.timer(`ghost:${seat}`, state.opensAt + (row.ms ?? GHOST_MISS_MS));
    });
}

function settle(state: RecallState, fx: Fx, seats: SeatView[]): void {
    if (state.phase !== "round") return;
    const inPlay = alive(state, seats);
    const round: RecallAnswer[] = state.seats.map((_, i) => {
        const answer = state.answers[i];
        return inPlay.includes(i) && answer?.correct
            ? { correct: true, ms: answer.ms }
            : { correct: false };
    });
    for (const seat of inPlay) {
        const answer = state.answers[seat];
        const s = state.seats[seat] as Seat;
        const last = s.played.at(-1);
        if (last && last.idx === state.played) {
            last.ms = answer?.correct ? answer.ms : null;
        } else {
            s.played.push({
                idx: state.played,
                template: state.level,
                ms: answer?.correct ? answer.ms : null,
                wrong: answer?.correct ? 0 : 1,
                value: answer?.value ?? null,
                at: fx.now,
            });
        }
    }
    state.rounds.push(round);
    const standing = recallStanding(state.seats.length, state.rounds);
    fx.send(null, {
        type: "recallEnd",
        round: state.played,
        sum: state.sum,
        seats: inPlay.map((seat) => ({
            seat,
            correct: round[seat]?.correct === true,
            ms: state.answers[seat]?.correct ? (state.answers[seat]?.ms ?? null) : null,
        })),
        replay: inPlay.every((seat) => round[seat]?.correct !== true),
        alive: standing.alive,
    });
    state.played++;
    state.level = standing.level;
    state.attempt = standing.attempt;
    fx.timer("answer", null);
    state.seats.forEach((_, seat) => fx.timer(`ghost:${seat}`, null));
    if (standing.over || standing.alive.every((seat) => seats[seat]?.out)) {
        state.phase = "done";
        return;
    }
    state.phase = "pause";
    fx.timer("next", fx.now + RECALL_PAUSE_MS);
}

function record(state: RecallState, seat: number, answer: Answer, fx: Fx, seats: SeatView[]): void {
    state.answers[seat] = answer;
    if (alive(state, seats).every((s) => state.answers[s] !== null)) settle(state, fx, seats);
}

export const recall: Game<RecallState> = {
    create(setup) {
        return {
            generator: setup.generator,
            seed: setup.seed,
            band: setup.band as RecallBand,
            played: 0,
            level: 0,
            attempt: 0,
            rounds: [],
            phase: "pause",
            sum: 0,
            startsAt: setup.startAt,
            opensAt: setup.startAt,
            answerBy: setup.startAt,
            answers: Array.from({ length: setup.seats }, () => null),
            seats: Array.from({ length: setup.seats }, () => ({ played: [] })),
            ghosts: setup.ghosts,
        };
    },

    start(state, fx, seats) {
        beginRound(state, state.startsAt, fx, seats);
    },

    message(state, seat, message, fx, seats) {
        if (message.type !== "sum") return;
        const s = state.seats[seat];
        if (!s || message.round !== state.played || state.phase !== "round") return;
        if (!alive(state, seats).includes(seat) || state.answers[seat] !== null) return;
        const rtt = seats[seat]?.rtt ?? 0;
        if (fx.now < state.opensAt - rtt - LATE_GRACE_MS) {
            return fx.violation(seat, "sum before the sequence ended");
        }
        const inTime = fx.now <= state.answerBy + rtt + LATE_GRACE_MS;
        const answer = {
            correct: inTime && message.value === state.sum,
            ms: Math.max(0, fx.now - state.opensAt),
            value: message.value,
        };
        s.played.push({
            idx: state.played,
            template: state.level,
            ms: answer.correct ? answer.ms : null,
            wrong: answer.correct ? 0 : 1,
            value: message.value,
            at: fx.now,
            clientMs: message.elapsed,
            firstKey: message.firstKey,
            keys: message.keys,
        });
        record(state, seat, answer, fx, seats);
    },

    timer(state, name, fx, seats) {
        if (name === "answer") return settle(state, fx, seats);
        if (name === "next" && state.phase === "pause") return beginRound(state, fx.now, fx, seats);
        if (!name.startsWith("ghost:") || state.phase !== "round") return;
        const seat = Number(name.slice("ghost:".length));
        const row = state.ghosts[seat]?.find((r) => r.idx === state.played);
        if (!row || state.answers[seat] !== null) return;
        const correct = row.ms !== null;
        record(
            state,
            seat,
            {
                correct,
                ms: Math.max(0, fx.now - state.opensAt),
                value: correct ? state.sum : (row.value ?? 0),
            },
            fx,
            seats,
        );
    },

    standing(state) {
        const standing = recallStanding(state.seats.length, state.rounds);
        return {
            over: standing.over || state.phase === "done",
            places: standing.places,
            scores: state.seats.map((s) => s.played.filter((p) => p.ms !== null).length),
        };
    },

    played(state, seat) {
        return state.seats[seat]?.played ?? [];
    },

    snapshot(state, seat, _now, seats) {
        return {
            scores: state.seats.map((s) => s.played.filter((p) => p.ms !== null).length),
            sprint: null,
            reach: null,
            recall: {
                round: state.played,
                level: state.level,
                answered: state.answers[seat] !== null,
                alive: alive(state, seats),
            },
        };
    },

    endsAt() {
        return null;
    },
};
