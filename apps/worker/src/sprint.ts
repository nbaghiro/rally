// Sprint inside a `Duel`: the seeded stream, three questions ahead, the server's re-check of each
// answer with its own receive time, the wrong-answer lock, ghost playback and the finish with
// the latency rule.
import type { DuelQuestion } from "@rally/contract/duel";
import { WRONG_LOCK_MS } from "@rally/rules/keypad";
import { CLOSE_FINISH_MS, type Finish } from "@rally/rules/latency";
import {
    NEW_SPRINT_SEAT,
    SPRINT_LENGTH,
    SPRINT_RULES,
    sprintAnswer,
    sprintResult,
    sprintStream,
    type Question,
    type SprintBand,
    type SprintSeat,
    type SprintStanding,
} from "@rally/rules/sprint";

import type { Fx, Game, GameSetup, Played, Recorded, SeatView } from "./game.ts";

/** Questions a seat holds ahead of the one it is on. */
export const AHEAD = 3;
/** Slack on the client's elapsed time over the server's view, for clock and scheduling noise. */
export const ELAPSED_SLACK_MS = 300;
/** A ghost's recorded miss took about this long before the answer was shown. */
const GHOST_MISS_MS = 4_000;

type Seat = SprintSeat & {
    /** Server time the current question appeared to this seat. */
    shownAt: number;
    /** The client's own timeline, chained from its elapsed times. */
    clientAt: number;
    /** Questions sent so far: indexes below this are on the device. */
    sent: number;
    finish: Finish | null;
    played: Played[];
    /** A ghost's next recorded answer. */
    cursor: number;
};

export type SprintState = {
    stream: Question[];
    target: number | null;
    durationMs: number;
    startAt: number;
    seats: Seat[];
    /** Set when someone reaches the target; the match ends here, after any close finish. */
    closingAt: number | null;
    ghosts: (Recorded[] | null)[];
};

function rulesFor(setup: GameSetup): { target: number | null; durationMs: number; length: number } {
    const length = setup.settings?.mode === "sprint" ? setup.settings.length : null;
    if (length?.kind === "time") {
        return {
            target: null,
            durationMs: length.seconds * 1000,
            length: Math.max(SPRINT_LENGTH, length.seconds),
        };
    }
    if (length?.kind === "target") {
        return {
            target: length.value,
            durationMs: length.value > 20 ? 120_000 : SPRINT_RULES.durationMs,
            length: Math.max(SPRINT_LENGTH, length.value * 2),
        };
    }
    return {
        target: SPRINT_RULES.target,
        durationMs: SPRINT_RULES.durationMs,
        length: SPRINT_LENGTH,
    };
}

export function toQuestion(q: Question): DuelQuestion {
    return { idx: q.index, template: q.template, a: q.a, op: q.op, b: q.b, answer: q.answer };
}

function topUp(state: SprintState, seat: number, fx: Fx): void {
    const s = state.seats[seat] as Seat;
    const until = Math.min(state.stream.length, s.index + AHEAD);
    if (s.sent >= until) return;
    const items = state.stream.slice(s.sent, until).map(toQuestion);
    s.sent = until;
    if (state.ghosts[seat] === null) fx.send(seat, { type: "questions", items });
}

function scheduleGhost(state: SprintState, seat: number, fx: Fx): void {
    const s = state.seats[seat] as Seat;
    const run = state.ghosts[seat];
    const row = run?.[s.cursor];
    if (!run || !row || (state.target !== null && s.score >= state.target)) {
        fx.timer(`ghost:${seat}`, null);
        return;
    }
    fx.timer(`ghost:${seat}`, s.shownAt + (row.ms ?? GHOST_MISS_MS));
}

function maybeFinish(state: SprintState, seat: number, fx: Fx, seats: SeatView[]): void {
    const s = state.seats[seat] as Seat;
    if (state.target === null || s.score < state.target || s.finish) return;
    s.finish = {
        serverMs: fx.now - state.startAt,
        clientMs: s.clientAt - state.startAt,
        rttMs: seats[seat]?.rtt ?? 0,
    };
    if (state.closingAt !== null) return;
    const close = state.seats.some(
        (other, i) => i !== seat && !seats[i]?.out && other.score === (state.target as number) - 1,
    );
    state.closingAt = close ? fx.now + CLOSE_FINISH_MS : fx.now;
    if (close) fx.timer("close", state.closingAt);
}

/** Moves a seat on after a right answer or a miss, and tells everyone. */
function advanced(state: SprintState, seat: number, fx: Fx, seats: SeatView[]): void {
    const s = state.seats[seat] as Seat;
    topUp(state, seat, fx);
    fx.send(null, { type: "progress", seat, score: s.score, idx: s.index });
    maybeFinish(state, seat, fx, seats);
}

export const sprint: Game<SprintState> = {
    create(setup) {
        const rules = rulesFor(setup);
        const templates = setup.settings?.mode === "sprint" ? setup.settings.templates : null;
        const stream = sprintStream(setup.generator, setup.seed, setup.band as SprintBand, {
            length: rules.length,
            ...(templates ? { templates } : {}),
        });
        return {
            stream,
            target: rules.target,
            durationMs: rules.durationMs,
            startAt: setup.startAt,
            closingAt: null,
            ghosts: setup.ghosts,
            seats: Array.from({ length: setup.seats }, () => ({
                ...NEW_SPRINT_SEAT,
                shownAt: setup.startAt,
                clientAt: setup.startAt,
                sent: 0,
                finish: null,
                played: [],
                cursor: 0,
            })),
        };
    },

    start(state, fx) {
        state.seats.forEach((_, seat) => {
            topUp(state, seat, fx);
            scheduleGhost(state, seat, fx);
        });
        fx.timer("end", state.startAt + state.durationMs);
    },

    message(state, seat, message, fx, seats) {
        if (message.type !== "answer") return;
        const s = state.seats[seat];
        if (!s || seats[seat]?.out) return;
        const now = fx.now;
        const ack = (outcome: "stale" | "locked") =>
            fx.send(seat, {
                type: "ack",
                idx: message.idx,
                outcome,
                lockedUntil: null,
                score: s.score,
            });
        // A client whose clock estimate runs a little ahead can answer just before the start; it
        // is told the answer was too early, and moves back to the first question.
        if (now < state.startAt) return ack("stale");
        if (message.idx >= s.sent) return fx.violation(seat, "answer to a question not yet sent");
        if (now >= state.startAt + state.durationMs || state.closingAt !== null)
            return ack("stale");
        if (message.idx !== s.index) return ack("stale");
        const rtt = seats[seat]?.rtt ?? 0;
        if (message.elapsed > now - s.shownAt + rtt + ELAPSED_SLACK_MS) {
            return fx.violation(seat, "elapsed time longer than the server saw");
        }
        const before = s.wrong;
        const { seat: next, outcome } = sprintAnswer(
            s,
            state.stream,
            message.idx,
            message.value,
            now,
        );
        if (outcome === "stale" || outcome === "locked") return ack(outcome);
        const question = state.stream[message.idx] as Question;
        const client = {
            clientMs: message.elapsed,
            firstKey: message.firstKey,
            keys: message.keys,
        };
        if (outcome === "correct") {
            s.played.push({
                idx: message.idx,
                template: question.template,
                ms: now - s.shownAt,
                wrong: before,
                value: null,
                at: now,
                ...client,
            });
            Object.assign(s, next, { shownAt: now, clientAt: s.clientAt + message.elapsed });
        } else if (outcome === "missed") {
            s.played.push({
                idx: message.idx,
                template: question.template,
                ms: null,
                wrong: before + 1,
                value: null,
                at: now,
                ...client,
            });
            Object.assign(s, next, {
                shownAt: next.lockedUntil,
                clientAt: s.clientAt + message.elapsed + WRONG_LOCK_MS,
            });
        } else {
            Object.assign(s, next);
        }
        fx.send(seat, {
            type: "ack",
            idx: message.idx,
            outcome,
            lockedUntil: outcome === "correct" ? null : s.lockedUntil,
            score: s.score,
        });
        if (outcome !== "wrong") advanced(state, seat, fx, seats);
    },

    timer(state, name, fx, seats) {
        if (!name.startsWith("ghost:")) return;
        const seat = Number(name.slice("ghost:".length));
        const s = state.seats[seat];
        const row = state.ghosts[seat]?.[s?.cursor ?? 0];
        if (!s || !row || state.closingAt !== null) return;
        if (fx.now >= state.startAt + state.durationMs) return;
        const question = state.stream[s.index];
        if (!question) return;
        s.cursor++;
        if (row.ms !== null) {
            s.played.push({
                idx: s.index,
                template: question.template,
                ms: fx.now - s.shownAt,
                wrong: row.wrong,
                value: null,
                at: fx.now,
            });
            const combo = s.combo + 1;
            Object.assign(s, {
                index: s.index + 1,
                score: s.score + 1,
                combo,
                bestCombo: Math.max(s.bestCombo, combo),
                scoredAt: fx.now,
                shownAt: fx.now,
                clientAt: s.clientAt + (fx.now - s.shownAt),
            });
        } else {
            s.played.push({
                idx: s.index,
                template: question.template,
                ms: null,
                wrong: row.wrong,
                value: null,
                at: fx.now,
            });
            Object.assign(s, {
                index: s.index + 1,
                combo: 0,
                shownAt: fx.now + WRONG_LOCK_MS,
                clientAt: s.clientAt + (fx.now - s.shownAt) + WRONG_LOCK_MS,
            });
        }
        advanced(state, seat, fx, seats);
        scheduleGhost(state, seat, fx);
    },

    standing(state, now, seats) {
        const over =
            now >= state.startAt + state.durationMs ||
            (state.closingAt !== null && now >= state.closingAt) ||
            seats.every((seat) => seat.out || !seat.live);
        const standings: SprintStanding[] = state.seats.map((s) => ({
            score: s.score,
            scoredAt: s.scoredAt,
            ...(s.finish ? { finish: s.finish } : {}),
        }));
        const { places } = sprintResult(standings, {
            target: state.target,
            durationMs: state.durationMs,
        });
        return { over, places, scores: state.seats.map((s) => s.score) };
    },

    played(state, seat) {
        return state.seats[seat]?.played ?? [];
    },

    snapshot(state, seat, now) {
        const s = state.seats[seat] as Seat;
        return {
            scores: state.seats.map((x) => x.score),
            sprint: {
                idx: s.index,
                wrong: s.wrong,
                lockedUntil: s.lockedUntil > now ? s.lockedUntil : null,
                questions: state.stream.slice(s.index, s.sent).map(toQuestion),
                positions: state.seats.map((x) => x.index),
            },
            reach: null,
            recall: null,
        };
    },

    endsAt(state) {
        return state.startAt + state.durationMs;
    },
};
