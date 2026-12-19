import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { WRONG_LOCK_MS } from "./keypad.ts";
import {
    NEW_SPRINT_SEAT,
    type Question,
    SPRINT_LENGTH,
    SPRINT_TEMPLATES,
    type SprintBand,
    type SprintSeat,
    needsMinus,
    questionText,
    sprintAnswer,
    sprintBand,
    sprintBandFor,
    sprintOver,
    sprintResult,
    sprintScore,
    sprintStream,
    sprintVersions,
} from "./sprint.ts";

function hash(value: unknown): string {
    return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);
}

const BANDS: SprintBand[] = [0, 1, 2, 3];
const SEEDS = Array.from({ length: 300 }, (_, i) => i * 7919 + 13);

// Version 1 is frozen. If one of these changes, the change belongs in a new version.
const GOLDEN_V1: Record<string, string> = {
    "0:0": "90be8eb815625b27",
    "0:1": "e247e93b6746b857",
    "0:2": "7280256f9e8196e5",
    "0:3": "f2e2287fc987ae7e",
    "42:0": "3ee1e762d66819e3",
    "42:1": "77a18afa11311e7a",
    "42:2": "1e24521ff7155329",
    "42:3": "f71289cd052cb0af",
    "7:custom": "d9105d5b2d471768",
    "9007199254740991:0": "5d1d83c8f757163f",
    "9007199254740991:1": "627324ce0ba17fc6",
    "9007199254740991:2": "6a2e7218a268b224",
    "9007199254740991:3": "0360f8fef8902ddf",
};

describe("sprint generator, version 1", () => {
    it("matches the committed golden hashes", () => {
        const actual: Record<string, string> = {};
        for (const seed of [0, 42, 9007199254740991]) {
            for (const band of BANDS) actual[`${seed}:${band}`] = hash(sprintStream(1, seed, band));
        }
        actual["7:custom"] = hash(sprintStream(1, 7, 0, { templates: [21, 22] }));
        expect(actual).toEqual(GOLDEN_V1);
    });

    it("is selected by version and refuses unknown ones", () => {
        expect(sprintVersions()).toContain(1);
        expect(() => sprintStream(99, 1, 0)).toThrow(/version 99/);
    });

    it("gives the same stream for the same seed and a different one for another", () => {
        expect(sprintStream(1, 5, 2)).toEqual(sprintStream(1, 5, 2));
        expect(sprintStream(1, 5, 2)).not.toEqual(sprintStream(1, 6, 2));
    });

    it("is 40 questions long with no repeats, commuted pairs included", () => {
        for (const seed of SEEDS) {
            for (const band of BANDS) {
                const stream = sprintStream(1, seed, band);
                expect(stream).toHaveLength(SPRINT_LENGTH);
                const keys = stream.map((q) =>
                    q.op === "+" || q.op === "×"
                        ? `${q.op}${Math.min(q.a, q.b)},${Math.max(q.a, q.b)}`
                        : `${q.op}${q.a},${q.b}`,
                );
                expect(new Set(keys).size).toBe(SPRINT_LENGTH);
            }
        }
    });

    it("keeps the exclusions over many seeds", () => {
        for (const seed of SEEDS) {
            for (const band of BANDS) {
                for (const q of sprintStream(1, seed, band)) {
                    expect(Number.isInteger(q.answer)).toBe(true);
                    if (q.op === "+") expect(Math.min(q.a, q.b)).toBeGreaterThan(0);
                    if (q.op === "×") expect(Math.min(q.a, q.b)).toBeGreaterThan(1);
                    if (q.op === "÷") {
                        expect(q.b).toBeGreaterThanOrEqual(2);
                        expect(q.a % q.b).toBe(0);
                        expect(q.answer).toBeGreaterThanOrEqual(2);
                    }
                    if (q.op === "-" && band < 3) expect(q.answer).toBeGreaterThan(0);
                    if (q.op === "-") expect(q.answer).not.toBe(0);
                }
            }
        }
    });

    it("keeps each question inside its template's shape", () => {
        const digits = (n: number) => String(Math.abs(n)).length;
        for (const seed of SEEDS) {
            for (const band of BANDS) {
                for (const q of sprintStream(1, seed, band)) checkShape(q, digits);
            }
        }
    });

    it("draws the main questions from the band and the first four from one band lower", () => {
        const allowed: Record<SprintBand, number[]> = {
            0: [1, 2, 3, 11, 12, 13, 21, 31],
            1: [4, 5, 14, 15, 22, 23, 32, 33],
            2: [6, 16, 23, 24, 25, 33, 34],
            3: [6, 16, 17, 18, 26, 27, 28, 35],
        };
        for (const seed of SEEDS) {
            for (const band of BANDS) {
                const warm = allowed[Math.max(0, band - 1) as SprintBand];
                sprintStream(1, seed, band).forEach((q) => {
                    expect(q.index < 4 ? warm : allowed[band]).toContain(q.template);
                });
            }
        }
    });

    it("roughly follows the 30, 25, 25, 20 operation mix", () => {
        const counts: Record<string, number> = { "+": 0, "-": 0, "×": 0, "÷": 0 };
        let total = 0;
        for (const seed of SEEDS) {
            for (const q of sprintStream(1, seed, 1)) {
                counts[q.op] = (counts[q.op] ?? 0) + 1;
                total++;
            }
        }
        expect((counts["+"] ?? 0) / total).toBeCloseTo(0.3, 1);
        expect((counts["-"] ?? 0) / total).toBeCloseTo(0.25, 1);
        expect((counts["×"] ?? 0) / total).toBeCloseTo(0.25, 1);
        expect((counts["÷"] ?? 0) / total).toBeCloseTo(0.2, 1);
    });

    it("has negative answers only from 1800 up", () => {
        const negatives = (band: SprintBand) =>
            SEEDS.some((seed) => needsMinus(sprintStream(1, seed, band)));
        expect(negatives(0) || negatives(1) || negatives(2)).toBe(false);
        expect(negatives(3)).toBe(true);
    });

    it("limits custom rooms to the chosen templates, warm-up included", () => {
        for (const seed of SEEDS.slice(0, 50)) {
            const stream = sprintStream(1, seed, 3, { templates: [21] });
            expect(stream.every((q) => q.template === 21)).toBe(true);
            stream.slice(1).forEach((q, i) => {
                const prev = stream[i] as Question;
                expect(`${q.a}×${q.b}`).not.toBe(`${prev.a}×${prev.b}`);
            });
        }
    });

    it("names every template uniquely", () => {
        const ids = SPRINT_TEMPLATES.map((t) => t.id);
        expect(new Set(ids).size).toBe(ids.length);
    });
});

function checkShape(q: Question, digits: (n: number) => number) {
    const twoDigit = (n: number) => n >= 10 && n <= 99;
    switch (q.template) {
        case 1:
            expect(twoDigit(q.a) && q.b >= 2 && q.b <= 9 && (q.a % 10) + q.b <= 9).toBe(true);
            break;
        case 2:
            expect(twoDigit(q.a) && twoDigit(q.b) && (q.a % 10) + (q.b % 10) <= 9).toBe(true);
            expect(q.answer).toBeLessThan(100);
            break;
        case 3:
            expect(twoDigit(q.a) && q.b >= 2 && q.b <= 9 && (q.a % 10) + q.b >= 10).toBe(true);
            break;
        case 4:
            expect(twoDigit(q.a) && twoDigit(q.b) && (q.a % 10) + (q.b % 10) >= 10).toBe(true);
            break;
        case 11:
            expect(twoDigit(q.a) && q.b >= 2 && q.b <= q.a % 10).toBe(true);
            break;
        case 12:
            expect(twoDigit(q.a) && twoDigit(q.b) && q.b % 10 <= q.a % 10 && q.a > q.b).toBe(true);
            break;
        case 13:
            expect(twoDigit(q.a) && q.b >= 2 && q.b <= 9 && q.b > q.a % 10).toBe(true);
            break;
        case 14:
            expect(twoDigit(q.a) && twoDigit(q.b) && q.b % 10 > q.a % 10 && q.a > q.b).toBe(true);
            break;
        case 16:
            expect(digits(q.a) === 3 && digits(q.b) === 3 && q.answer > 0).toBe(true);
            break;
        case 17:
            expect(digits(q.a) === 4 && digits(q.b) === 3).toBe(true);
            break;
        case 18:
            expect(digits(q.a) === 3 && digits(q.b) === 3 && q.answer < 0).toBe(true);
            break;
        case 21:
            expect(q.a <= 10 && q.b <= 10).toBe(true);
            break;
        case 22:
            expect(q.a <= 12 && q.b <= 12).toBe(true);
            break;
        case 24:
            expect(q.a >= 11 && q.a <= 25 && q.b >= 11 && q.b <= 25).toBe(true);
            break;
        case 25:
            expect(q.a === q.b && q.a <= 25).toBe(true);
            break;
        case 28:
            expect(q.a === q.b && q.a <= 30).toBe(true);
            break;
        case 31:
            expect(q.b <= 10 && q.answer <= 10).toBe(true);
            break;
        case 32:
            expect(twoDigit(q.a) && q.b <= 9).toBe(true);
            break;
        case 33:
            expect(digits(q.a) === 3 && q.b <= 9).toBe(true);
            break;
        case 34:
            expect(digits(q.a) === 4 && q.b <= 9).toBe(true);
            break;
        case 35:
            expect(digits(q.a) === 4 && twoDigit(q.b)).toBe(true);
            break;
        default:
            break;
    }
}

describe("sprint bands", () => {
    it("splits at 1000, 1400 and 1800", () => {
        expect([999, 1000, 1399, 1400, 1799, 1800].map(sprintBand)).toEqual([0, 1, 1, 2, 2, 3]);
    });

    it("uses the mean of the two ratings", () => {
        expect(sprintBandFor([1300, 1600])).toBe(2);
        expect(sprintBandFor([900, 1000])).toBe(0);
    });

    it("shows a true minus and times signs", () => {
        expect(questionText({ a: 47, b: 6, op: "×" })).toBe("47 × 6");
        expect(questionText({ a: 50, b: 8, op: "-" })).toBe("50 − 8");
    });
});

describe("a seat's progress", () => {
    const stream = sprintStream(1, 11, 1);
    const first = stream[0] as Question;

    it("moves on and scores when right, building the combo", () => {
        const { seat, outcome } = sprintAnswer(NEW_SPRINT_SEAT, stream, 0, first.answer, 2000);
        expect(outcome).toBe("correct");
        expect(seat).toMatchObject({ index: 1, score: 1, combo: 1, bestCombo: 1, scoredAt: 2000 });
    });

    it("locks for one second on a wrong answer and keeps the question", () => {
        const wrong = sprintAnswer(NEW_SPRINT_SEAT, stream, 0, first.answer + 1, 2000);
        expect(wrong.outcome).toBe("wrong");
        expect(wrong.seat).toMatchObject({ index: 0, wrong: 1, lockedUntil: 2000 + WRONG_LOCK_MS });
        const during = sprintAnswer(wrong.seat, stream, 0, first.answer, 2999);
        expect(during.outcome).toBe("locked");
        expect(sprintAnswer(wrong.seat, stream, 0, first.answer, 3000).outcome).toBe("correct");
    });

    it("misses the question on the third wrong answer and resets the combo", () => {
        let seat: SprintSeat = { ...NEW_SPRINT_SEAT, combo: 4, bestCombo: 4 };
        let outcome = "";
        for (const at of [0, 1000, 2000]) {
            ({ seat, outcome } = sprintAnswer(seat, stream, 0, first.answer + 1, at));
        }
        expect(outcome).toBe("missed");
        expect(seat).toMatchObject({ index: 1, score: 0, wrong: 0, combo: 0, bestCombo: 4 });
        expect(seat.lockedUntil).toBe(3000);
    });

    it("ignores answers to a question the seat isn't on", () => {
        expect(sprintAnswer(NEW_SPRINT_SEAT, stream, 3, 1, 0).outcome).toBe("stale");
    });
});

describe("sprint result", () => {
    it("ends at 20 or at 90 seconds", () => {
        expect(sprintOver([{ score: 19 }, { score: 12 }], 89_999)).toBe(false);
        expect(sprintOver([{ score: 20 }, { score: 12 }], 40_000)).toBe(true);
        expect(sprintOver([{ score: 3 }, { score: 2 }], 90_000)).toBe(true);
        expect(sprintOver([{ score: 40 }], 10_000, { target: null, durationMs: 60_000 })).toBe(
            false,
        );
    });

    it("gives the win to the first to 20", () => {
        const finish = { serverMs: 50_000, clientMs: 50_000, rttMs: 40 };
        const { results } = sprintResult([
            { score: 19, scoredAt: 49_000 },
            { score: 20, scoredAt: 50_000, finish },
        ]);
        expect(results).toEqual([0, 1]);
    });

    it("decides two finishes within 250 ms by trusted client times", () => {
        const { results } = sprintResult([
            {
                score: 20,
                scoredAt: 50_000,
                finish: { serverMs: 50_000, clientMs: 49_960, rttMs: 30 },
            },
            {
                score: 20,
                scoredAt: 50_100,
                finish: { serverMs: 50_100, clientMs: 49_900, rttMs: 300 },
            },
        ]);
        expect(results).toEqual([0, 1]);
    });

    it("on time, ranks by count, then by who reached it first, with zero-zero a draw", () => {
        expect(
            sprintResult([
                { score: 14, scoredAt: 80_000 },
                { score: 15, scoredAt: 89_000 },
            ]).results,
        ).toEqual([0, 1]);
        expect(
            sprintResult([
                { score: 15, scoredAt: 70_000 },
                { score: 15, scoredAt: 89_000 },
            ]).results,
        ).toEqual([1, 0]);
        expect(
            sprintResult([
                { score: 0, scoredAt: null },
                { score: 0, scoredAt: null },
            ]).results,
        ).toEqual([0.5, 0.5]);
    });

    it("ranks rooms of four and stores no result", () => {
        const { places, results } = sprintResult([
            { score: 12, scoredAt: 60_000 },
            {
                score: 20,
                scoredAt: 55_000,
                finish: { serverMs: 55_000, clientMs: 55_000, rttMs: 20 },
            },
            { score: 12, scoredAt: 61_000 },
            { score: 3, scoredAt: 20_000 },
        ]);
        expect(places).toEqual([1, 0, 2, 3]);
        expect(results).toEqual([null, null, null, null]);
    });

    it("counts a seat's score from its answers", () => {
        expect(sprintScore([{ ms: 1200 }, { ms: null }, { ms: 900 }])).toBe(2);
    });
});
