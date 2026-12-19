import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
    ANSWER_WINDOW_MS,
    BLANK_MS,
    type RecallAnswer,
    type RecallBand,
    flashTime,
    recallBand,
    recallRound,
    recallSchedule,
    recallScore,
    recallStanding,
    recallVersions,
} from "./recall.ts";

function hash(value: unknown): string {
    return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);
}

const BANDS: RecallBand[] = [0, 1, 2, 3];
const right = (ms: number): RecallAnswer => ({ correct: true, ms });
const wrong: RecallAnswer = { correct: false };

describe("recall generator, version 1", () => {
    const GOLDEN_V1: Record<string, string> = {
        "0:0": "9b12069fbdfae7dc",
        "0:1": "a093f749a7533b1a",
        "0:2": "55f6f6833fb8eea5",
        "0:3": "d25fc5694c219092",
        "42:0": "408a56cb39ee9740",
        "42:1": "f5ad88ba6d15b33d",
        "42:2": "438f4280c9e28809",
        "42:3": "36c8c2fc545878a5",
        "9007199254740991:0": "7de80f0298c18adc",
        "9007199254740991:1": "005f352bc9af5890",
        "9007199254740991:2": "d8fc9fbbf3597168",
        "9007199254740991:3": "ed8c6e013a45846a",
    };

    it("matches the committed golden hashes", () => {
        const actual: Record<string, string> = {};
        for (const seed of [0, 42, 9007199254740991]) {
            for (const band of BANDS) {
                const rounds = [0, 1, 2, 5].map((level) => recallRound(1, seed, band, level));
                rounds.push(recallRound(1, seed, band, 1, 1));
                actual[`${seed}:${band}`] = hash(rounds);
            }
        }
        expect(actual).toEqual(GOLDEN_V1);
    });

    it("is selected by version", () => {
        expect(recallVersions()).toContain(1);
        expect(() => recallRound(3, 1, 0, 0)).toThrow(/version 3/);
    });

    it("starts at the band's length and adds one number per level", () => {
        const starts: Record<RecallBand, number> = { 0: 3, 1: 4, 2: 4, 3: 5 };
        for (const band of BANDS) {
            for (const level of [0, 1, 7]) {
                expect(recallRound(1, 5, band, level).numbers).toHaveLength(starts[band] + level);
            }
        }
    });

    it("keeps numbers in the band's ranges over many seeds", () => {
        const ranges: Record<RecallBand, [number, number]> = {
            0: [1, 9],
            1: [1, 30],
            2: [10, 99],
            3: [10, 199],
        };
        let hundreds = 0;
        let total = 0;
        for (let seed = 0; seed < 300; seed++) {
            for (const band of BANDS) {
                const { numbers, sum } = recallRound(1, seed * 31, band, seed % 6);
                expect(sum).toBe(numbers.reduce((a, b) => a + b, 0));
                for (const n of numbers) {
                    expect(n).toBeGreaterThanOrEqual(ranges[band][0]);
                    expect(n).toBeLessThanOrEqual(ranges[band][1]);
                    if (band === 3) {
                        total++;
                        if (n >= 100) hundreds++;
                    }
                }
            }
        }
        expect(hundreds / total).toBeGreaterThan(0.1);
        expect(hundreds / total).toBeLessThan(0.3);
    });

    it("makes two identical numbers in a row rare", () => {
        let repeats = 0;
        let pairs = 0;
        for (let seed = 0; seed < 500; seed++) {
            const { numbers } = recallRound(1, seed, 0, 4);
            numbers.slice(1).forEach((n, i) => {
                pairs++;
                if (n === numbers[i]) repeats++;
            });
        }
        expect(repeats).toBeGreaterThan(0);
        expect(repeats / pairs).toBeLessThan(0.05);
    });

    it("gives a replay a new sequence at the same length", () => {
        const first = recallRound(1, 8, 2, 3, 0);
        const replay = recallRound(1, 8, 2, 3, 1);
        expect(replay.numbers).toHaveLength(first.numbers.length);
        expect(replay.numbers).not.toEqual(first.numbers);
    });
});

describe("recall timing", () => {
    it("starts at the band's flash time, gets 8% faster per level and stops at the floor", () => {
        expect(flashTime(0, 0)).toBe(900);
        expect(flashTime(0, 1)).toBe(828);
        expect(flashTime(1, 0)).toBe(800);
        expect(flashTime(2, 0)).toBe(750);
        expect(flashTime(3, 0)).toBe(700);
        expect(flashTime(0, 40)).toBe(400);
        expect(flashTime(1, 40)).toBe(330);
        expect(flashTime(2, 40)).toBe(280);
        expect(flashTime(3, 40)).toBe(250);
    });

    it("schedules each flash with a blank after it, then the 8-second answer window", () => {
        const schedule = recallSchedule({ numbers: [4, 4, 9], flashMs: 900 });
        expect(schedule.showAt).toEqual([0, 900 + BLANK_MS, 2 * (900 + BLANK_MS)]);
        expect(schedule.answerOpensAt).toBe(3000);
        expect(schedule.answerClosesAt).toBe(3000 + ANSWER_WINDOW_MS);
    });

    it("splits bands at 1100, 1500 and 1800", () => {
        expect([1099, 1100, 1499, 1500, 1799, 1800].map(recallBand)).toEqual([0, 1, 1, 2, 2, 3]);
    });
});

describe("recall scoring", () => {
    it("ends when one is right and the other isn't", () => {
        const s = recallStanding(2, [
            [right(1200), right(1500)],
            [wrong, right(900)],
        ]);
        expect(s).toMatchObject({ over: true, results: [0, 1], alive: [1] });
    });

    it("moves up a level when both are right", () => {
        const s = recallStanding(2, [
            [right(1200), right(1500)],
            [right(1000), right(900)],
        ]);
        expect(s).toMatchObject({ over: false, level: 2, attempt: 0 });
    });

    it("replays a double miss at the same level", () => {
        const s = recallStanding(2, [
            [right(1000), right(900)],
            [wrong, wrong],
        ]);
        expect(s).toMatchObject({ over: false, level: 1, attempt: 1 });
    });

    it("ends on two double misses in a row, by lower total time", () => {
        const s = recallStanding(2, [
            [right(1000), right(900)],
            [wrong, wrong],
            [wrong, wrong],
        ]);
        expect(s).toMatchObject({ over: true, results: [0, 1] });
        const level = recallStanding(2, [
            [right(900), right(900)],
            [wrong, wrong],
            [wrong, wrong],
        ]);
        expect(level.results).toEqual([0.5, 0.5]);
    });

    it("doesn't end on two double misses that aren't in a row", () => {
        const s = recallStanding(2, [
            [wrong, wrong],
            [right(1), right(2)],
            [wrong, wrong],
        ]);
        expect(s.over).toBe(false);
    });

    it("ends after 20 rounds on total time", () => {
        const rounds = Array.from({ length: 20 }, () => [right(1000), right(1001)]);
        expect(recallStanding(2, rounds)).toMatchObject({ over: true, results: [1, 0] });
        expect(recallStanding(2, rounds.slice(0, 19)).over).toBe(false);
    });

    it("eliminates in rooms, last seat standing first", () => {
        const s = recallStanding(4, [
            [right(1), right(1), wrong, right(1)],
            [right(1), wrong, wrong, right(1)],
            [wrong, wrong, wrong, right(1)],
        ]);
        expect(s.over).toBe(true);
        expect(s.places).toEqual([1, 2, 3, 0]);
    });

    it("counts a seat's rounds answered right from its answers", () => {
        expect(recallScore([{ ms: 1200 }, { ms: null }])).toBe(1);
    });
});
