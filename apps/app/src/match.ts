import type {
    DuelQuestion,
    DuelResult,
    DuelServerMessage,
    SeatPlate,
    SeatResultView,
} from "@rally/contract/duel";
import type { MatchRecord } from "@rally/contract/history";
import type { MatchKind, Mode, Op } from "@rally/contract/primitives";
import type { RoomSettings } from "@rally/contract/room";
import { searchWindow } from "@rally/rules/matchmaking";
import {
    REACH_ROUND_MS,
    applyStep,
    startBoard,
    type Board,
    type ReachOp,
} from "@rally/rules/reach";

/**
 * One live match as the app sees it: the snapshot, every message from the `Duel` object since,
 * and the player's own answers as they happen. `reduce` is pure so the duel, the boards and the
 * result screen all draw from the same state, and so it can be tested without a socket. The
 * figures the result screen shows (timing per question, accuracy, the slowest question type and
 * the rating maths) are computed here from the same rows `answers` stores.
 */

/** One question (Sprint) or round (Reach, Recall) for one seat; `ms` only when it counted. */
export type Row = { idx: number; template: number | null; ms: number | null; wrong: number };

export type ReachRound = Extract<DuelServerMessage, { type: "round" }>;
export type ReachEnd = Extract<DuelServerMessage, { type: "roundEnd" }> & {
    target: number;
    tiles: number[];
};
export type RecallSequence = Extract<DuelServerMessage, { type: "sequence" }>;
export type RecallEnd = Extract<DuelServerMessage, { type: "recallEnd" }> & { numbers: number[] };
export type PathStep = { a: number; op: Op; b: number };
export type RematchClosed = "left" | "expired" | "declined";

export type SprintView = {
    idx: number;
    wrong: number;
    /** Local time until which the keypad ignores digits. */
    lockedUntil: number;
    questions: Record<number, DuelQuestion>;
    positions: number[];
    /** After three wrong answers: the right answer, shown until `until` (local time). */
    missed: { idx: number; answer: number; until: number } | null;
    last: { idx: number; ms: number } | null;
    combo: number;
    best: number;
    attempts: number;
};

export type MatchView = {
    matchId: string;
    ready: boolean;
    mode: Mode;
    kind: MatchKind;
    rated: boolean;
    settings: RoomSettings | null;
    you: number;
    seats: SeatPlate[];
    phase: "connecting" | "countdown" | "playing" | "between" | "ended";
    /** Server times. */
    startAt: number | null;
    endsAt: number | null;
    scores: number[];
    connected: boolean[];
    awayMs: number[];
    sprint: SprintView;
    reach: {
        round: ReachRound | null;
        distances: number[];
        path: PathStep[];
        ends: ReachEnd[];
    };
    recall: {
        sequence: RecallSequence | null;
        answered: boolean;
        alive: number[];
        ends: RecallEnd[];
    };
    rows: Row[][];
    /** Local time of each seat's last move, for the time an opponent spent on a question. */
    moved: number[];
    result: DuelResult | null;
    saved: boolean;
    rematch: { want: boolean[]; closed: RematchClosed | null; next: string | null };
    problem: string | null;
};

/** Things the player did on this device, recorded before the server answers. */
export type LocalEvent =
    | { type: "local:correct"; idx: number; ms: number }
    | { type: "local:wrong"; idx: number; at: number; lockMs: number }
    | { type: "local:advance"; idx: number }
    | { type: "local:step"; step: PathStep }
    | { type: "local:undo" }
    | { type: "local:reset" }
    | { type: "local:sum"; round: number; correct: boolean; ms: number }
    | { type: "local:rematch"; want: boolean };

export type Clock = { now: number; toLocal: (server: number) => number };

const EMPTY_SPRINT: SprintView = {
    idx: 0,
    wrong: 0,
    lockedUntil: 0,
    questions: {},
    positions: [],
    missed: null,
    last: null,
    combo: 0,
    best: 0,
    attempts: 0,
};

export function emptyMatch(matchId: string): MatchView {
    return {
        matchId,
        ready: false,
        mode: "sprint",
        kind: "queue",
        rated: false,
        settings: null,
        you: 0,
        seats: [],
        phase: "connecting",
        startAt: null,
        endsAt: null,
        scores: [],
        connected: [],
        awayMs: [],
        sprint: EMPTY_SPRINT,
        reach: { round: null, distances: [], path: [], ends: [] },
        recall: { sequence: null, answered: false, alive: [], ends: [] },
        rows: [],
        moved: [],
        result: null,
        saved: false,
        rematch: { want: [], closed: null, next: null },
        problem: null,
    };
}

function setAt<T>(list: readonly T[], index: number, value: T): T[] {
    const next = [...list];
    next[index] = value;
    return next;
}

function pushRow(rows: readonly Row[][], seat: number, row: Row): Row[][] {
    const mine = (rows[seat] ?? []).filter((r) => r.idx !== row.idx);
    return setAt(
        rows,
        seat,
        [...mine, row].sort((a, b) => a.idx - b.idx),
    );
}

/**
 * Moves your Sprint back to the question the server has you on. The client moves on as soon as an
 * answer is right, so when the server refuses one (too early, during a lock it saw, or a protocol
 * check) the client has run ahead, and without this it would wait for questions that never come.
 */
function rewound(view: MatchView): MatchView {
    const at = view.sprint.positions[view.you] ?? 0;
    if (view.sprint.idx <= at) return view;
    return {
        ...view,
        sprint: {
            ...view.sprint,
            idx: at,
            wrong: 0,
            lockedUntil: 0,
            missed: null,
            last: view.sprint.last && view.sprint.last.idx < at ? view.sprint.last : null,
            combo: 0,
        },
        rows: setAt(
            view.rows,
            view.you,
            (view.rows[view.you] ?? []).filter((row) => row.idx < at),
        ),
    };
}

function closest(tiles: readonly number[], target: number): number {
    return tiles.reduce((best, t) => Math.min(best, Math.abs(t - target)), Number.MAX_SAFE_INTEGER);
}

export function reduce(
    view: MatchView,
    message: DuelServerMessage | LocalEvent,
    clock: Clock,
): MatchView {
    switch (message.type) {
        case "snapshot": {
            const seats = message.seats;
            const startLocal =
                message.startAt === null ? clock.now : clock.toLocal(message.startAt);
            const questions = { ...view.sprint.questions };
            for (const q of message.sprint?.questions ?? []) questions[q.idx] = q;
            const sprint: SprintView = message.sprint
                ? {
                      ...view.sprint,
                      idx: message.sprint.idx,
                      wrong: message.sprint.wrong,
                      lockedUntil:
                          message.sprint.lockedUntil === null
                              ? 0
                              : clock.toLocal(message.sprint.lockedUntil),
                      questions,
                      positions: message.sprint.positions,
                  }
                : view.sprint;
            return {
                ...view,
                ready: true,
                mode: message.mode,
                kind: message.kind,
                rated: message.rated,
                settings: message.settings,
                you: message.you,
                seats,
                phase: message.phase,
                startAt: message.startAt,
                endsAt: message.endsAt,
                scores: message.scores,
                connected: message.connected,
                awayMs: view.awayMs.length === seats.length ? view.awayMs : seats.map(() => 0),
                sprint,
                reach: message.reach
                    ? {
                          ...view.reach,
                          distances: message.reach.distances,
                          path: message.reach.path,
                          round:
                              view.reach.round?.round === message.reach.round &&
                              view.reach.round.attempt === message.reach.attempt
                                  ? view.reach.round
                                  : {
                                        type: "round",
                                        round: message.reach.round,
                                        attempt: message.reach.attempt,
                                        tiles: message.reach.tiles,
                                        target: message.reach.target,
                                        // The snapshot doesn't carry the round's times, so the
                                        // clock shows a full round until the next one starts.
                                        startsAt: message.now,
                                        endsAt: message.now + REACH_ROUND_MS,
                                    },
                      }
                    : view.reach,
                recall: message.recall
                    ? {
                          ...view.recall,
                          answered: message.recall.answered,
                          alive: message.recall.alive,
                      }
                    : view.recall,
                rows: view.rows.length === seats.length ? view.rows : seats.map(() => []),
                moved:
                    view.moved.length === seats.length ? view.moved : seats.map(() => startLocal),
            };
        }
        case "start":
            return {
                ...view,
                phase: "countdown",
                startAt: message.at,
                endsAt: message.endsAt,
                moved: view.seats.map(() => clock.toLocal(message.at)),
            };
        case "questions": {
            const questions = { ...view.sprint.questions };
            for (const q of message.items) questions[q.idx] = q;
            return { ...view, sprint: { ...view.sprint, questions } };
        }
        case "ack": {
            const scores = setAt(view.scores, view.you, message.score);
            if (message.outcome === "stale" || message.outcome === "locked") {
                return view.mode === "sprint" ? rewound({ ...view, scores }) : { ...view, scores };
            }
            if (message.outcome !== "missed" || view.sprint.missed?.idx === message.idx) {
                return { ...view, scores };
            }
            const q = view.sprint.questions[message.idx];
            const until =
                message.lockedUntil === null
                    ? clock.now + 1000
                    : clock.toLocal(message.lockedUntil);
            return {
                ...view,
                scores,
                sprint: {
                    ...view.sprint,
                    missed: { idx: message.idx, answer: q?.answer ?? 0, until },
                    lockedUntil: until,
                },
                rows: pushRow(view.rows, view.you, {
                    idx: message.idx,
                    template: q?.template ?? null,
                    ms: null,
                    wrong: 3,
                }),
            };
        }
        case "progress": {
            const scores = setAt(view.scores, message.seat, message.score);
            const positions = setAt(view.sprint.positions, message.seat, message.idx);
            if (message.seat === view.you) {
                return { ...view, scores, sprint: { ...view.sprint, positions } };
            }
            const before = view.sprint.positions[message.seat] ?? 0;
            const scored = message.score > (view.scores[message.seat] ?? 0);
            let rows = view.rows;
            if (message.idx > before) {
                const since = view.moved[message.seat] ?? clock.now;
                rows = pushRow(rows, message.seat, {
                    idx: before,
                    template: view.sprint.questions[before]?.template ?? null,
                    ms: scored ? Math.max(0, clock.now - since) : null,
                    wrong: 0,
                });
            }
            return {
                ...view,
                scores,
                rows,
                moved: setAt(view.moved, message.seat, clock.now),
                sprint: { ...view.sprint, positions },
            };
        }
        case "presence":
            return {
                ...view,
                connected: setAt(view.connected, message.seat, message.connected),
                awayMs: setAt(view.awayMs, message.seat, message.awayMs),
            };
        case "round":
            return {
                ...view,
                phase: "playing",
                reach: {
                    ...view.reach,
                    round: message,
                    path: [],
                    distances: view.seats.map(() => closest(message.tiles, message.target)),
                },
            };
        case "distance":
            return {
                ...view,
                reach: {
                    ...view.reach,
                    distances: setAt(view.reach.distances, message.seat, message.distance),
                },
            };
        case "roundEnd": {
            const round = view.reach.round;
            const end: ReachEnd = {
                ...message,
                target: round?.target ?? 0,
                tiles: round?.tiles ?? [],
            };
            let rows = view.rows;
            for (const seat of message.seats) {
                rows = pushRow(rows, seat.seat, {
                    idx: message.round,
                    template: null,
                    ms:
                        message.winner === seat.seat || message.winner === null
                            ? seat.solvedMs
                            : null,
                    wrong: 0,
                });
            }
            return {
                ...view,
                phase: "between",
                scores: message.scores,
                rows,
                reach: {
                    ...view.reach,
                    ends: [...view.reach.ends.filter((e) => e.round !== message.round), end],
                },
            };
        }
        case "sequence":
            return {
                ...view,
                phase: "playing",
                recall: { ...view.recall, sequence: message, answered: false },
            };
        case "recallEnd": {
            const end: RecallEnd = { ...message, numbers: view.recall.sequence?.numbers ?? [] };
            let rows = view.rows;
            let scores = view.scores;
            for (const seat of message.seats) {
                rows = pushRow(rows, seat.seat, {
                    idx: message.round,
                    template: null,
                    ms: seat.correct ? seat.ms : null,
                    wrong: seat.correct ? 0 : 1,
                });
                if (seat.correct && !message.replay) {
                    scores = setAt(scores, seat.seat, (scores[seat.seat] ?? 0) + 1);
                }
            }
            return {
                ...view,
                phase: "between",
                scores,
                rows,
                recall: {
                    ...view.recall,
                    alive: message.alive,
                    ends: [...view.recall.ends.filter((e) => e.round !== message.round), end],
                },
            };
        }
        case "result":
            return {
                ...view,
                phase: "ended",
                result: message,
                saved: view.saved || !message.saving,
                scores: view.seats.map(
                    (_, seat) =>
                        message.seats.find((s) => s.seat === seat)?.score ?? view.scores[seat] ?? 0,
                ),
            };
        case "saved":
            return {
                ...view,
                saved: true,
                result: view.result ? { ...view.result, saving: false } : view.result,
            };
        case "rematch":
            return {
                ...view,
                rematch: {
                    ...view.rematch,
                    want: setAt(view.rematch.want, message.seat, message.want),
                },
            };
        case "rematchStart":
            return { ...view, rematch: { ...view.rematch, next: message.matchId } };
        case "rematchClosed":
            return { ...view, rematch: { ...view.rematch, closed: message.reason } };
        case "error":
            return message.code === "protocol_violation" && view.mode === "sprint"
                ? rewound({ ...view, problem: message.code })
                : { ...view, problem: message.code };
        case "pong":
            return view;
        case "local:correct": {
            const q = view.sprint.questions[message.idx];
            const combo = view.sprint.combo + 1;
            return {
                ...view,
                sprint: {
                    ...view.sprint,
                    idx: message.idx + 1,
                    wrong: 0,
                    lockedUntil: 0,
                    missed: null,
                    last: { idx: message.idx, ms: message.ms },
                    combo,
                    best: Math.max(view.sprint.best, combo),
                    attempts: view.sprint.attempts + 1,
                },
                rows: pushRow(view.rows, view.you, {
                    idx: message.idx,
                    template: q?.template ?? null,
                    ms: message.ms,
                    wrong: view.sprint.wrong,
                }),
            };
        }
        case "local:wrong": {
            const wrong = view.sprint.wrong + 1;
            const q = view.sprint.questions[message.idx];
            const missed =
                wrong >= 3
                    ? {
                          idx: message.idx,
                          answer: q?.answer ?? 0,
                          until: message.at + message.lockMs,
                      }
                    : null;
            return {
                ...view,
                sprint: {
                    ...view.sprint,
                    wrong,
                    combo: 0,
                    attempts: view.sprint.attempts + 1,
                    lockedUntil: message.at + message.lockMs,
                    missed: missed ?? view.sprint.missed,
                },
                rows: missed
                    ? pushRow(view.rows, view.you, {
                          idx: message.idx,
                          template: q?.template ?? null,
                          ms: null,
                          wrong,
                      })
                    : view.rows,
            };
        }
        case "local:advance":
            if (view.sprint.idx > message.idx) return view;
            return {
                ...view,
                sprint: { ...view.sprint, idx: message.idx + 1, wrong: 0, missed: null },
            };
        case "local:step":
            return { ...view, reach: { ...view.reach, path: [...view.reach.path, message.step] } };
        case "local:undo":
            return { ...view, reach: { ...view.reach, path: view.reach.path.slice(0, -1) } };
        case "local:reset":
            return { ...view, reach: { ...view.reach, path: [] } };
        case "local:sum":
            return { ...view, recall: { ...view.recall, answered: true } };
        case "local:rematch":
            return {
                ...view,
                rematch: {
                    ...view.rematch,
                    want: setAt(view.rematch.want, view.you, message.want),
                },
            };
    }
}

// Reach boards from the values the server keeps

/** Rebuilds a board from steps given as tile values, as the server's snapshot sends them. */
export function boardFromPath(
    tiles: readonly number[],
    target: number,
    path: readonly PathStep[],
): Board {
    let board = startBoard(tiles, target);
    for (const step of path) {
        const a = tileIndex(board, step.a);
        const b = a < 0 ? -1 : tileIndex(board, step.b, a);
        const next = a < 0 || b < 0 ? null : applyStep(board, a, step.op as ReachOp, b, target);
        if (!next) break;
        board = next;
    }
    return board;
}

/** The first unused tile with this value, skipping `not`. */
export function tileIndex(board: Board, value: number, not = -1): number {
    return board.tiles.findIndex((t, i) => i !== not && !board.used[i] && t === value);
}

// The result screen's figures

export type Outcome = "won" | "lost" | "drew" | "void" | "aborted";

export function outcomeOf(result: Pick<DuelResult, "ending" | "seats">, you: number): Outcome {
    if (result.ending === "void") return "void";
    if (result.ending === "abort") return "aborted";
    const mine = result.seats.find((s) => s.seat === you);
    if (!mine) return "void";
    if (mine.result === 1) return "won";
    if (mine.result === 0.5) return "drew";
    if (mine.result === 0) return "lost";
    return mine.place === 1 ? "won" : "lost";
}

/** What a match is worth recording for analytics as it moves on: when it starts and how it ends. */
export type MatchMoment =
    | { type: "started"; props: { mode: Mode; kind: MatchKind; rated: boolean } }
    | {
          type: "finished";
          props: { mode: Mode; kind: MatchKind; rated: boolean; result: Outcome; reason: string };
      };

/** The moments between two views of the same match: the clock being set and the result arriving. */
export function matchMoments(before: MatchView, after: MatchView): MatchMoment[] {
    const base = { mode: after.mode, kind: after.kind, rated: after.rated };
    const moments: MatchMoment[] = [];
    if (before.startAt === null && after.startAt !== null && after.result === null) {
        moments.push({ type: "started", props: base });
    }
    if (before.result === null && after.result !== null) {
        moments.push({
            type: "finished",
            props: {
                ...base,
                result: outcomeOf(after.result, after.you),
                reason: after.result.ending,
            },
        });
    }
    return moments;
}

export type RatingMaths = {
    before: number;
    after: number;
    change: number;
    opponent: number | null;
    expected: number;
    score: number;
    deviation: number;
    deviationAfter: number;
};

/**
 * The rating figures for one seat, rounded as the screen shows them, so before plus change is
 * always after. Null while the rating is still being worked out or for an unrated match.
 */
export function ratingMaths(
    seats: readonly Pick<
        SeatResultView,
        "seat" | "result" | "rating" | "ratingAfter" | "deviation" | "deviationAfter" | "expected"
    >[],
    you: number,
): RatingMaths | null {
    const mine = seats.find((s) => s.seat === you);
    const them = seats.find((s) => s.seat !== you);
    if (
        !mine ||
        mine.rating === null ||
        mine.ratingAfter === null ||
        mine.deviation === null ||
        mine.deviationAfter === null ||
        mine.result === null
    ) {
        return null;
    }
    const before = Math.round(mine.rating);
    const after = Math.round(mine.ratingAfter);
    return {
        before,
        after,
        change: after - before,
        opponent: them?.rating === null || them === undefined ? null : Math.round(them.rating),
        expected: mine.expected ?? 0,
        score: mine.result,
        deviation: Math.round(mine.deviation),
        deviationAfter: Math.round(mine.deviationAfter),
    };
}

export type Stats = {
    correct: number;
    attempts: number;
    averageMs: number | null;
    bestCombo: number;
};

/** Accuracy, average time and best run from a seat's rows, as `answers` stores them. */
export function statsOf(rows: readonly Row[]): Stats {
    let combo = 0;
    let bestCombo = 0;
    let correct = 0;
    let attempts = 0;
    let total = 0;
    for (const row of [...rows].sort((a, b) => a.idx - b.idx)) {
        attempts += row.wrong + (row.ms === null ? 0 : 1);
        if (row.wrong > 0) combo = 0;
        if (row.ms !== null) {
            correct++;
            total += row.ms;
            combo++;
            bestCombo = Math.max(bestCombo, combo);
        }
    }
    return {
        correct,
        attempts,
        averageMs: correct > 0 ? total / correct : null,
        bestCombo,
    };
}

export function median(values: readonly number[]): number | null {
    if (values.length === 0) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1
        ? (sorted[mid] as number)
        : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

export type Slowest = { template: number; ms: number; others: number };

/**
 * The question type that took longest in this duel, against the median of every other right
 * answer. Needs at least five right answers and a second type to compare with.
 */
export function slowestTemplate(rows: readonly Row[]): Slowest | null {
    const timed = rows.filter(
        (r): r is Row & { ms: number; template: number } => r.ms !== null && r.template !== null,
    );
    if (timed.length < 5) return null;
    const byTemplate = new Map<number, number[]>();
    for (const row of timed) {
        byTemplate.set(row.template, [...(byTemplate.get(row.template) ?? []), row.ms]);
    }
    if (byTemplate.size < 2) return null;
    let worst: { template: number; ms: number } | null = null;
    for (const [template, times] of byTemplate) {
        const ms = median(times) as number;
        if (!worst || ms > worst.ms) worst = { template, ms };
    }
    if (!worst) return null;
    const others = median(timed.filter((r) => r.template !== worst.template).map((r) => r.ms));
    if (others === null || worst.ms <= others) return null;
    return { template: worst.template, ms: worst.ms, others };
}

export type Bar = { idx: number; you: number | null; them: number | null; slow: boolean };

/**
 * Seconds per question for both players, one column per question either reached, with your slow
 * questions marked: those that took at least 1.75 times your median.
 */
export function timingBars(mine: readonly Row[], theirs: readonly Row[], columns = 20): Bar[] {
    const count = Math.max(columns, ...mine.map((r) => r.idx + 1), ...theirs.map((r) => r.idx + 1));
    const typical = median(mine.flatMap((r) => (r.ms === null ? [] : [r.ms])));
    return Array.from({ length: Math.min(count, 40) }, (_, idx) => {
        const you = mine.find((r) => r.idx === idx)?.ms ?? null;
        const them = theirs.find((r) => r.idx === idx)?.ms ?? null;
        return {
            idx,
            you,
            them,
            slow: you !== null && typical !== null && you >= typical * 1.75,
        };
    }).slice(0, Math.max(columns, count));
}

/** Rows by seat from a stored match, the same shape the live duel builds. */
export function rowsFromRecord(record: MatchRecord): Row[][] {
    const rows: Row[][] = [];
    for (const seat of record.seats) {
        rows[seat.seat] = seat.answers.map((a) => ({
            idx: a.idx,
            template: record.mode === "sprint" ? a.template : null,
            ms: a.ms,
            wrong: a.wrong,
        }));
    }
    return Array.from(rows, (r) => r ?? []);
}

// Matchmaking

export type SearchRange = { window: number; low: number; high: number };

/** The range shown while searching, from the same rule the queue uses. */
export function searchRange(rating: number, seconds: number, provisional: boolean): SearchRange {
    const window = searchWindow(seconds, provisional);
    return {
        window,
        low: Math.round(rating - window),
        high: Math.round(rating + window),
    };
}

/** `m:ss` for a number of milliseconds, rounded up so a countdown shows 0:01 until it ends. */
export function clockText(ms: number, up = false): string {
    const seconds = Math.max(0, up ? Math.floor(ms / 1000) : Math.ceil(ms / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Seconds with one decimal, as the design writes times: `1.4s`. */
export function secondsText(ms: number): string {
    return `${(ms / 1000).toFixed(1)}s`;
}

/** Correct answers to win a Sprint: 20, or a room's own target; null for a timed room. */
export function sprintTarget(settings: RoomSettings | null): number | null {
    if (settings?.mode !== "sprint") return 20;
    return settings.length.kind === "target" ? settings.length.value : null;
}

/** Rounds in a Reach match: best of five, or a room's own choice. */
export function reachBestOf(settings: RoomSettings | null): number {
    return settings?.mode === "reach" ? settings.bestOf : 5;
}
