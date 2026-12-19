// Reach inside a `Duel`: a round's tiles and target from the seed, each player's board checked
// step by step on the server, live distances, the round decided by the first exact answer (with
// the latency rule) or the closest tile, one replay of a full tie, and best of five.
import type { DuelServerMessage } from "@rally/contract/duel";
import { CLOSE_FINISH_MS, type Finish } from "@rally/rules/latency";
import {
    REACH_BEST_OF,
    REACH_PAUSE_MS,
    REACH_ROUND_MS,
    applyStep,
    distance,
    isSolved,
    reachPuzzle,
    reachRound,
    reachStanding,
    resetBoard,
    startBoard,
    undoStep,
    type Board,
    type ReachBand,
    type ReachRound,
    type ReachRoundSeat,
} from "@rally/rules/reach";

import type { Fx, Game, Played, Recorded, SeatView } from "./game.ts";

/** A seat that is out never wins a round on distance. */
const OUT_DISTANCE = 1_000_000_000;

type Seat = {
    board: Board;
    /** Server time from the round start to the seat's closest tile. */
    distanceAtMs: number;
    exact: Finish | null;
    played: Played[];
};

export type ReachState = {
    generator: number;
    seed: number;
    band: ReachBand;
    bestOf: number;
    /** Rounds played so far, replays included: the `round` field and the `answers` index. */
    played: number;
    attempt: number;
    decided: ReachRound[];
    phase: "round" | "pause" | "done";
    tiles: number[];
    target: number;
    roundStart: number;
    roundEnd: number;
    closingAt: number | null;
    seats: Seat[];
    ghosts: (Recorded[] | null)[];
};

type Step = { a: number; op: "+" | "-" | "×" | "÷"; b: number };

function pathOf(board: Board): Step[] {
    return board.steps.map((step) => ({
        a: board.tiles[step.a] as number,
        op: step.op,
        b: board.tiles[step.b] as number,
    }));
}

/** The first unused tile with a value, other than `skip`. Equal tiles are interchangeable. */
function tileIndex(board: Board, value: number, skip = -1): number {
    return board.tiles.findIndex((tile, i) => tile === value && i !== skip && !board.used[i]);
}

function beginRound(state: ReachState, at: number, fx: Fx): void {
    const puzzle = reachPuzzle(
        state.generator,
        state.seed,
        state.band,
        state.decided.length,
        state.attempt,
    );
    state.phase = "round";
    state.tiles = puzzle.tiles;
    state.target = puzzle.target;
    state.roundStart = at;
    state.roundEnd = at + REACH_ROUND_MS;
    state.closingAt = null;
    for (const seat of state.seats) {
        seat.board = startBoard(puzzle.tiles, puzzle.target);
        seat.distanceAtMs = 0;
        seat.exact = null;
    }
    fx.send(null, {
        type: "round",
        round: state.played,
        attempt: state.attempt,
        tiles: puzzle.tiles,
        target: puzzle.target,
        startsAt: at,
        endsAt: state.roundEnd,
    });
    fx.timer("round", state.roundEnd);
    state.ghosts.forEach((run, seat) => {
        const row = run?.find((r) => r.idx === state.played);
        if (!row || row.value === null) return fx.timer(`ghost:${seat}`, null);
        fx.timer(`ghost:${seat}`, at + (row.ms ?? Math.round(REACH_ROUND_MS * 0.6)));
    });
}

function settle(state: ReachState, fx: Fx, seats: SeatView[]): void {
    if (state.phase !== "round") return;
    const roundSeats: ReachRoundSeat[] = state.seats.map((s, i) => {
        if (seats[i]?.out) return { distance: OUT_DISTANCE, distanceAtMs: REACH_ROUND_MS };
        if (s.exact) return { exact: s.exact, distance: 0, distanceAtMs: s.exact.serverMs };
        return { distance: distance(s.board, state.target), distanceAtMs: s.distanceAtMs };
    });
    const outcome = reachRound(roundSeats, state.attempt);
    const winners =
        outcome.kind === "won" ? [outcome.seat] : outcome.kind === "shared" ? outcome.seats : [];
    state.seats.forEach((s, i) => {
        s.played.push({
            idx: state.played,
            template: state.band,
            ms: winners.includes(i) ? (s.exact?.serverMs ?? s.distanceAtMs) : null,
            wrong: 0,
            value: s.board.closest,
            at: fx.now,
            ...(s.exact ? { clientMs: s.exact.clientMs } : {}),
        });
    });
    if (outcome.kind === "replay") {
        state.attempt = 1;
    } else {
        state.decided.push(outcome);
        state.attempt = 0;
    }
    const standing = reachStanding(state.seats.length, state.decided, state.bestOf);
    const message: DuelServerMessage = {
        type: "roundEnd",
        round: state.played,
        winner: outcome.kind === "won" ? outcome.seat : null,
        replay: outcome.kind === "replay",
        seats: state.seats.map((s, seat) => ({
            seat,
            path: pathOf(s.board),
            best: s.board.closest,
            solvedMs: s.exact?.serverMs ?? null,
        })),
        scores: standing.points,
    };
    fx.send(null, message);
    state.played++;
    fx.timer("round", null);
    fx.timer("close", null);
    state.seats.forEach((_, seat) => fx.timer(`ghost:${seat}`, null));
    if (standing.over) {
        state.phase = "done";
        return;
    }
    state.phase = "pause";
    fx.timer("next", fx.now + REACH_PAUSE_MS);
}

function solved(state: ReachState, seat: number, fx: Fx, seats: SeatView[]): void {
    const open = state.seats.some((s, i) => i !== seat && !seats[i]?.out && s.exact === null);
    if (state.closingAt !== null) return;
    if (!open) return settle(state, fx, seats);
    state.closingAt = fx.now + CLOSE_FINISH_MS;
    fx.timer("close", state.closingAt);
}

export const reach: Game<ReachState> = {
    create(setup) {
        const bestOf = setup.settings?.mode === "reach" ? setup.settings.bestOf : REACH_BEST_OF;
        return {
            generator: setup.generator,
            seed: setup.seed,
            band: setup.band as ReachBand,
            bestOf,
            played: 0,
            attempt: 0,
            decided: [],
            phase: "pause",
            tiles: [],
            target: 0,
            roundStart: setup.startAt,
            roundEnd: setup.startAt,
            closingAt: null,
            ghosts: setup.ghosts,
            seats: Array.from({ length: setup.seats }, () => ({
                board: startBoard([], 0),
                distanceAtMs: 0,
                exact: null,
                played: [],
            })),
        };
    },

    start(state, fx) {
        beginRound(state, state.roundStart, fx);
    },

    message(state, seat, message, fx, seats) {
        const s = state.seats[seat];
        if (!s || seats[seat]?.out) return;
        if (message.type !== "step" && message.type !== "undo" && message.type !== "reset") return;
        if (message.round !== state.played || state.phase !== "round" || s.exact) return;
        if (fx.now < state.roundStart) return fx.violation(seat, "step before the round started");
        if (fx.now > state.roundEnd) return;
        if (message.type === "undo") {
            s.board = undoStep(s.board);
            return;
        }
        if (message.type === "reset") {
            s.board = resetBoard(s.board);
            return;
        }
        const a = tileIndex(s.board, message.a);
        const b = a < 0 ? -1 : tileIndex(s.board, message.b, a);
        const next = a < 0 || b < 0 ? null : applyStep(s.board, a, message.op, b, state.target);
        if (!next) {
            fx.send(seat, {
                type: "error",
                code: "bad_request",
                message: "That step isn't allowed.",
            });
            return;
        }
        const before = distance(s.board, state.target);
        s.board = next;
        const after = distance(next, state.target);
        if (after < before) {
            s.distanceAtMs = fx.now - state.roundStart;
            fx.send(null, { type: "distance", seat, distance: after });
        }
        if (isSolved(next, state.target)) {
            s.exact = {
                serverMs: fx.now - state.roundStart,
                clientMs: message.elapsed,
                rttMs: seats[seat]?.rtt ?? 0,
            };
            solved(state, seat, fx, seats);
        }
    },

    timer(state, name, fx, seats) {
        if (name === "round" || name === "close") return settle(state, fx, seats);
        if (name === "next" && state.phase === "pause") return beginRound(state, fx.now, fx);
        if (!name.startsWith("ghost:") || state.phase !== "round") return;
        const seat = Number(name.slice("ghost:".length));
        const s = state.seats[seat];
        const row = state.ghosts[seat]?.find((r) => r.idx === state.played);
        if (!s || !row || row.value === null) return;
        const reached = Math.abs(row.value - state.target);
        if (reached < distance(s.board, state.target)) {
            s.board = { ...s.board, closest: row.value };
            s.distanceAtMs = fx.now - state.roundStart;
            fx.send(null, { type: "distance", seat, distance: reached });
        }
        if (reached === 0) {
            const at = fx.now - state.roundStart;
            s.exact = { serverMs: at, clientMs: at, rttMs: 0 };
            solved(state, seat, fx, seats);
        }
    },

    standing(state) {
        const standing = reachStanding(state.seats.length, state.decided, state.bestOf);
        return {
            over: standing.over || state.phase === "done",
            places: standing.places,
            scores: standing.points,
        };
    },

    played(state, seat) {
        return state.seats[seat]?.played ?? [];
    },

    snapshot(state, seat) {
        const s = state.seats[seat] as Seat;
        return {
            scores: reachStanding(state.seats.length, state.decided, state.bestOf).points,
            sprint: null,
            reach: {
                round: state.played,
                attempt: state.attempt,
                tiles: state.tiles,
                target: Math.max(1, state.target),
                path: pathOf(s.board),
                distances: state.seats.map((x) => distance(x.board, state.target)),
            },
            recall: null,
        };
    },

    endsAt() {
        return null;
    },
};
