import { describe, expect, it } from "vitest";

import type { InspectedSeat, MatchFile } from "@rally/contract/admin";
import { reachPuzzle } from "@rally/rules/reach";
import { recallRound } from "@rally/rules/recall";
import { questionText, sprintStream } from "@rally/rules/sprint";

import { replay, solutionSteps, timeline } from "./replay.ts";

type Answer = InspectedSeat["answers"][number];

function seat(index: number, answers: Answer[]): InspectedSeat {
    return {
        seat: index,
        player: { id: `0193f9a2-7c1e-7000-8000-00000000000${index}`, username: `p${index}xx` },
        ghostOf: null,
        ghost: false,
        result: null,
        rating: 1500,
        deviation: 80,
        ratingAfter: 1510,
        deviationAfter: 78,
        suspicion: 0.1,
        signals: null,
        attested: true,
        held: false,
        answers,
    };
}

function match(
    mode: MatchFile["mode"],
    seats: InspectedSeat[],
    extra: Partial<MatchFile> = {},
): MatchFile {
    return {
        id: "0193f9a2-7c1e-7000-8000-0000000000aa",
        mode,
        kind: "queue",
        rated: true,
        seed: 424242,
        generator: 1,
        band: 1,
        settings: {},
        room: null,
        colo: "LHR",
        startedAt: "2026-12-19T10:00:00.000Z",
        endedAt: "2026-12-19T10:01:30.000Z",
        ending: "finished",
        seats,
        floors: {},
        log: null,
        audits: [],
        ...extra,
    };
}

describe("replay", () => {
    it("rebuilds Sprint questions from the seed and marks answers below the floor", () => {
        const stream = sprintStream(1, 424242, 1, { length: 40 });
        const first = stream[0]!;
        const m = match(
            "sprint",
            [
                seat(0, [
                    { idx: 0, template: first.template, ms: 300, wrong: 0, value: null },
                    { idx: 1, template: stream[1]!.template, ms: 1800, wrong: 1, value: null },
                ]),
                seat(1, [{ idx: 0, template: first.template, ms: 1200, wrong: 0, value: null }]),
            ],
            { floors: { [String(first.template)]: 600 } },
        );
        const { items, error } = replay(m);
        expect(error).toBeNull();
        expect(items.map((i) => i.idx)).toEqual([0, 1]);
        expect(items[0]!.prompt).toBe(questionText(first));
        expect(items[0]!.answer).toBe(String(first.answer));
        expect(items[0]!.cells[0]!.belowFloor).toBe(true);
        expect(items[0]!.cells[1]!.belowFloor).toBe(false);
        expect(items[1]!.cells[1]!.reached).toBe(false);
    });

    it("follows Reach's replayed round after a tie", () => {
        const m = match("reach", [
            seat(0, [
                { idx: 0, template: 1, ms: null, wrong: 0, value: 400 },
                { idx: 1, template: 1, ms: 9000, wrong: 0, value: 500 },
                { idx: 2, template: 1, ms: 12000, wrong: 0, value: 300 },
            ]),
            seat(1, [
                { idx: 0, template: 1, ms: null, wrong: 0, value: 400 },
                { idx: 1, template: 1, ms: null, wrong: 0, value: 480 },
                { idx: 2, template: 1, ms: null, wrong: 0, value: 290 },
            ]),
        ]);
        const { items } = replay(m);
        const p0 = reachPuzzle(1, 424242, 1, 0, 0);
        const p0b = reachPuzzle(1, 424242, 1, 0, 1);
        const p1 = reachPuzzle(1, 424242, 1, 1, 0);
        expect(items[0]!.answer).toBe(String(p0.target));
        expect(items[1]!.answer).toBe(String(p0b.target));
        expect(items[1]!.label).toContain("replayed");
        expect(items[2]!.answer).toBe(String(p1.target));
    });

    it("rebuilds Recall levels from who stayed in", () => {
        const m = match("recall", [
            seat(0, [
                { idx: 0, template: 0, ms: 900, wrong: 0, value: 1 },
                { idx: 1, template: 1, ms: null, wrong: 0, value: 2 },
            ]),
            seat(1, [
                { idx: 0, template: 0, ms: 1100, wrong: 0, value: 1 },
                { idx: 1, template: 1, ms: null, wrong: 0, value: 3 },
            ]),
        ]);
        const { items } = replay(m);
        expect(items[0]!.answer).toBe(String(recallRound(1, 424242, 1, 0, 0).sum));
        expect(items[1]!.answer).toBe(String(recallRound(1, 424242, 1, 1, 0).sum));
    });

    it("reports a generator it doesn't know instead of throwing", () => {
        const m = match(
            "sprint",
            [seat(0, [{ idx: 0, template: 1, ms: 1, wrong: 0, value: null }])],
            {
                generator: 99,
            },
        );
        expect(replay(m).error).toMatch(/99/);
    });
});

describe("solutionSteps", () => {
    it("writes a tree as the steps a player types", () => {
        expect(
            solutionSteps({ left: { left: 75, op: "×", right: 6 }, op: "+", right: 17 }),
        ).toEqual(["75 × 6 = 450", "450 + 17 = 467"]);
    });
});

describe("timeline", () => {
    it("puts answers, keystrokes and events on the match clock", () => {
        const m = match("sprint", [seat(0, [])], {
            log: {
                version: 1,
                startAt: 1_000,
                seats: [
                    {
                        seat: 0,
                        rtts: [40],
                        awayMs: 0,
                        violations: 0,
                        played: [
                            {
                                idx: 0,
                                template: 1,
                                ms: 900,
                                wrong: 0,
                                value: null,
                                keys: [120, 80],
                                at: 2_000,
                            },
                        ],
                    },
                ],
                events: [{ at: 1_500, seat: 0, kind: "focus", detail: "background" }],
            },
        });
        const marks = timeline(m);
        expect(marks.map((x) => [x.kind, x.at])).toEqual([
            ["event", 500],
            ["answer", 1000],
        ]);
        expect(marks[1]!.keys).toEqual([80, 200]);
        expect(marks[0]!.label).toBe("focus: background");
    });

    it("is empty without a log", () => {
        expect(timeline(match("sprint", [seat(0, [])]))).toEqual([]);
    });
});
