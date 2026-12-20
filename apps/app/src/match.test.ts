import { describe, expect, it } from "vitest";

import type { DuelServerMessage, DuelSnapshot } from "@rally/contract/duel";

import {
    boardFromPath,
    clockText,
    emptyMatch,
    matchMoments,
    outcomeOf,
    ratingMaths,
    reduce,
    searchRange,
    slowestTemplate,
    statsOf,
    timingBars,
    type Clock,
    type LocalEvent,
    type MatchView,
    type Row,
} from "./match.ts";

const ID = "01900000-0000-7000-8000-000000000001";
const ME = "01900000-0000-7000-8000-0000000000aa";
const THEM = "01900000-0000-7000-8000-0000000000bb";

function snapshot(patch: Partial<DuelSnapshot> = {}): DuelSnapshot {
    return {
        type: "snapshot",
        matchId: ID,
        mode: "sprint",
        kind: "queue",
        rated: true,
        generator: 1,
        settings: null,
        you: 0,
        seats: [
            {
                seat: 0,
                player: { id: ME, username: "amara_o" },
                ghost: false,
                rating: 1412,
                provisional: false,
            },
            {
                seat: 1,
                player: { id: THEM, username: "maya_k" },
                ghost: false,
                rating: 1418,
                provisional: false,
            },
        ],
        phase: "countdown",
        now: 1_000,
        startAt: 4_000,
        endsAt: 94_000,
        scores: [0, 0],
        connected: [true, true],
        sprint: {
            idx: 0,
            wrong: 0,
            lockedUntil: null,
            questions: [
                { idx: 0, template: 23, a: 47, op: "×", b: 6, answer: 282 },
                { idx: 1, template: 4, a: 63, op: "+", b: 29, answer: 92 },
                { idx: 2, template: 33, a: 144, op: "÷", b: 12, answer: 12 },
            ],
            positions: [0, 0],
        },
        reach: null,
        recall: null,
        ...patch,
    };
}

function run(
    events: (DuelServerMessage | LocalEvent | { at: number })[],
    start: MatchView = emptyMatch(ID),
): MatchView {
    let now = 0;
    let view = start;
    for (const event of events) {
        if ("at" in event && !("type" in event)) {
            now = event.at;
            continue;
        }
        const clock: Clock = { now, toLocal: (t) => t };
        view = reduce(view, event as DuelServerMessage | LocalEvent, clock);
    }
    return view;
}

describe("reduce", () => {
    it("draws the whole screen from a snapshot", () => {
        const view = run([snapshot()]);
        expect(view.ready).toBe(true);
        expect(view.seats).toHaveLength(2);
        expect(view.sprint.questions[1]?.answer).toBe(92);
        expect(view.rows).toEqual([[], []]);
    });

    it("records a right answer with its time and moves to the next question", () => {
        const view = run([snapshot(), { type: "local:correct", idx: 0, ms: 1100 }]);
        expect(view.sprint.idx).toBe(1);
        expect(view.sprint.combo).toBe(1);
        expect(view.rows[0]).toEqual([{ idx: 0, template: 23, ms: 1100, wrong: 0 }]);
    });

    it("moves back to the server's question when it refuses an answer", () => {
        const early = run([
            snapshot(),
            { type: "local:correct", idx: 0, ms: 900 },
            { type: "ack", idx: 0, outcome: "stale", lockedUntil: null, score: 0 },
        ]);
        expect(early.sprint.idx).toBe(0);
        expect(early.sprint.combo).toBe(0);
        expect(early.rows[0]).toEqual([]);

        const scored = run([
            snapshot(),
            { type: "local:correct", idx: 0, ms: 900 },
            { type: "ack", idx: 0, outcome: "correct", lockedUntil: null, score: 1 },
            { type: "progress", seat: 0, score: 1, idx: 1 },
            { type: "local:correct", idx: 1, ms: 800 },
            { type: "error", code: "protocol_violation", message: "elapsed" },
        ]);
        expect(scored.sprint.idx).toBe(1);
        expect(scored.scores[0]).toBe(1);
        expect(scored.rows[0]?.map((row) => row.idx)).toEqual([0]);
    });

    it("locks for a second on a wrong answer and shows the answer after the third", () => {
        let view = run([
            snapshot(),
            { at: 5_000 },
            { type: "local:wrong", idx: 0, at: 5_000, lockMs: 1000 },
        ]);
        expect(view.sprint.lockedUntil).toBe(6_000);
        expect(view.sprint.missed).toBeNull();
        view = run(
            [
                { type: "local:wrong", idx: 0, at: 6_100, lockMs: 1000 },
                { type: "local:wrong", idx: 0, at: 7_200, lockMs: 1000 },
            ],
            view,
        );
        expect(view.sprint.missed).toEqual({ idx: 0, answer: 282, until: 8_200 });
        expect(view.rows[0]).toEqual([{ idx: 0, template: 23, ms: null, wrong: 3 }]);
        view = run([{ type: "local:advance", idx: 0 }], view);
        expect(view.sprint.idx).toBe(1);
        expect(view.sprint.wrong).toBe(0);
    });

    it("times the opponent's questions from the progress messages", () => {
        const view = run([
            snapshot(),
            { type: "start", at: 4_000, endsAt: 94_000 },
            { at: 5_400 },
            { type: "progress", seat: 1, score: 1, idx: 1 },
            { at: 8_000 },
            { type: "progress", seat: 1, score: 1, idx: 2 },
        ]);
        expect(view.scores[1]).toBe(1);
        expect(view.rows[1]).toEqual([
            { idx: 0, template: 23, ms: 1400, wrong: 0 },
            { idx: 1, template: 4, ms: null, wrong: 0 },
        ]);
    });

    it("keeps the result and marks it saved when the write lands", () => {
        const result: DuelServerMessage = {
            type: "result",
            ending: "finished",
            seats: [
                {
                    seat: 0,
                    result: 1,
                    place: 1,
                    score: 20,
                    rating: null,
                    ratingAfter: null,
                    deviation: null,
                    deviationAfter: null,
                    expected: null,
                },
                {
                    seat: 1,
                    result: 0,
                    place: 2,
                    score: 16,
                    rating: null,
                    ratingAfter: null,
                    deviation: null,
                    deviationAfter: null,
                    expected: null,
                },
            ],
            saving: true,
            ghost: false,
            rematchRated: true,
            rematchUntil: 20_000,
        };
        let view = run([snapshot(), result]);
        expect(view.phase).toBe("ended");
        expect(view.saved).toBe(false);
        expect(view.scores).toEqual([20, 16]);
        view = run([{ type: "saved" }], view);
        expect(view.saved).toBe(true);
        expect(view.result?.saving).toBe(false);
    });

    it("follows the rematch both ways", () => {
        const view = run([
            snapshot(),
            { type: "local:rematch", want: true },
            { type: "rematch", seat: 1, want: true },
            { type: "rematchStart", matchId: "01900000-0000-7000-8000-000000000002" },
        ]);
        expect(view.rematch.want).toEqual([true, true]);
        expect(view.rematch.next).toBe("01900000-0000-7000-8000-000000000002");
    });

    it("keeps Reach rounds, distances and the pause between them", () => {
        const view = run([
            snapshot({ mode: "reach", sprint: null }),
            {
                type: "round",
                round: 0,
                attempt: 0,
                tiles: [75, 6, 25, 8, 3],
                target: 467,
                startsAt: 4_000,
                endsAt: 44_000,
            },
            { type: "local:step", step: { a: 75, op: "×", b: 6 } },
            { type: "distance", seat: 1, distance: 8 },
            {
                type: "roundEnd",
                round: 0,
                winner: 0,
                replay: false,
                seats: [
                    { seat: 0, path: [{ a: 75, op: "×", b: 6 }], best: 467, solvedMs: 12_400 },
                    { seat: 1, path: [], best: 475, solvedMs: null },
                ],
                scores: [1, 0],
            },
        ]);
        expect(view.reach.distances).toEqual([392, 8]);
        expect(view.reach.path).toHaveLength(1);
        expect(view.reach.ends[0]?.target).toBe(467);
        expect(view.phase).toBe("between");
        expect(view.rows[0]?.[0]?.ms).toBe(12_400);
    });
});

describe("matchMoments", () => {
    it("marks the start once and the end with its outcome and reason", () => {
        const waiting = run([snapshot({ phase: "connecting", startAt: null, endsAt: null })]);
        const started = run([{ type: "start", at: 4_000, endsAt: 94_000 }], waiting);
        expect(matchMoments(waiting, started)).toEqual([
            { type: "started", props: { mode: "sprint", kind: "queue", rated: true } },
        ]);
        expect(matchMoments(started, started)).toEqual([]);

        const ended = run(
            [
                {
                    type: "result",
                    ending: "resign",
                    seats: [
                        { seat: 0, result: 0, place: 2, score: 4 },
                        { seat: 1, result: 1, place: 1, score: 6 },
                    ].map((s) => ({
                        ...s,
                        rating: null,
                        ratingAfter: null,
                        deviation: null,
                        deviationAfter: null,
                        expected: null,
                    })) as never,
                    saving: false,
                    ghost: false,
                    rematchRated: true,
                    rematchUntil: null,
                },
            ],
            started,
        );
        expect(matchMoments(started, ended)).toEqual([
            {
                type: "finished",
                props: {
                    mode: "sprint",
                    kind: "queue",
                    rated: true,
                    result: "lost",
                    reason: "resign",
                },
            },
        ]);
        expect(matchMoments(ended, ended)).toEqual([]);
    });
});

describe("boardFromPath", () => {
    it("rebuilds a board from step values and skips a step it can't make", () => {
        const board = boardFromPath([75, 6, 25, 8, 3], 467, [
            { a: 75, op: "×", b: 6 },
            { a: 450, op: "+", b: 25 },
            { a: 1, op: "+", b: 2 },
        ]);
        expect(board.tiles.at(-1)).toBe(475);
        expect(board.steps).toHaveLength(2);
        expect(board.closest).toBe(475);
    });
});

describe("result figures", () => {
    it("rounds the rating so before plus change is after", () => {
        const maths = ratingMaths(
            [
                {
                    seat: 0,
                    result: 1,
                    rating: 1411.6,
                    ratingAfter: 1426.7,
                    deviation: 58.2,
                    deviationAfter: 55.4,
                    expected: 0.4612,
                },
                {
                    seat: 1,
                    result: 0,
                    rating: 1418.2,
                    ratingAfter: 1403,
                    deviation: 61,
                    deviationAfter: 58,
                    expected: 0.5388,
                },
            ],
            0,
        );
        expect(maths).toEqual({
            before: 1412,
            after: 1427,
            change: 15,
            opponent: 1418,
            expected: 0.4612,
            score: 1,
            deviation: 58,
            deviationAfter: 55,
        });
    });

    it("has no maths while the rating is still being worked out", () => {
        expect(
            ratingMaths(
                [
                    {
                        seat: 0,
                        result: 1,
                        rating: null,
                        ratingAfter: null,
                        deviation: null,
                        deviationAfter: null,
                        expected: null,
                    },
                ],
                0,
            ),
        ).toBeNull();
    });

    it("names the outcome", () => {
        const seats = [
            { seat: 0, result: 0.5 as const, place: 1 },
            { seat: 1, result: 0.5 as const, place: 1 },
        ];
        expect(outcomeOf({ ending: "finished", seats: seats as never }, 0)).toBe("drew");
        expect(outcomeOf({ ending: "void", seats: seats as never }, 0)).toBe("void");
        expect(outcomeOf({ ending: "abort", seats: seats as never }, 0)).toBe("aborted");
    });

    it("counts accuracy, average and the best run as answers stores them", () => {
        const rows: Row[] = [
            { idx: 0, template: 1, ms: 1000, wrong: 0 },
            { idx: 1, template: 1, ms: 1200, wrong: 0 },
            { idx: 2, template: 2, ms: 2000, wrong: 1 },
            { idx: 3, template: 2, ms: null, wrong: 3 },
            { idx: 4, template: 1, ms: 800, wrong: 0 },
        ];
        expect(statsOf(rows)).toEqual({ correct: 4, attempts: 8, averageMs: 1250, bestCombo: 2 });
    });

    it("finds the slowest question type against the rest of the duel", () => {
        const rows: Row[] = [
            { idx: 0, template: 1, ms: 1000, wrong: 0 },
            { idx: 1, template: 23, ms: 2600, wrong: 0 },
            { idx: 2, template: 1, ms: 1200, wrong: 0 },
            { idx: 3, template: 23, ms: 2400, wrong: 0 },
            { idx: 4, template: 4, ms: 1400, wrong: 0 },
        ];
        expect(slowestTemplate(rows)).toEqual({ template: 23, ms: 2500, others: 1200 });
        expect(slowestTemplate(rows.slice(0, 4))).toBeNull();
    });

    it("marks your slow questions in the timing chart", () => {
        const mine: Row[] = [
            { idx: 0, template: 1, ms: 1000, wrong: 0 },
            { idx: 1, template: 1, ms: 1000, wrong: 0 },
            { idx: 2, template: 1, ms: 3000, wrong: 0 },
        ];
        const bars = timingBars(mine, [{ idx: 0, template: null, ms: 1500, wrong: 0 }]);
        expect(bars).toHaveLength(20);
        expect(bars[0]).toEqual({ idx: 0, you: 1000, them: 1500, slow: false });
        expect(bars[2]?.slow).toBe(true);
        expect(bars[5]).toEqual({ idx: 5, you: null, them: null, slow: false });
    });
});

describe("matchmaking and clocks", () => {
    it("widens the range by the queue's rule", () => {
        expect(searchRange(1412, 0, false)).toEqual({ window: 40, low: 1372, high: 1452 });
        expect(searchRange(1412, 8, false).window).toBe(80);
        expect(searchRange(1412, 60, false).window).toBe(350);
        expect(searchRange(1200, 0, true).window).toBe(150);
    });

    it("writes minutes and seconds", () => {
        expect(clockText(41_000)).toBe("0:41");
        expect(clockText(40_100)).toBe("0:41");
        expect(clockText(8_900, true)).toBe("0:08");
        expect(clockText(-5)).toBe("0:00");
    });
});
