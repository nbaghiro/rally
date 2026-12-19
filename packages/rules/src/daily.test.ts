import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
    DAILY_SHAPE,
    buildDailyPool,
    compareDaily,
    compareFive,
    dailyNumber,
    dailyOutcome,
    dailyPuzzle,
    fiveADay,
    fiveScore,
    isDailyPuzzle,
    isServableDay,
    pathOps,
    shareText,
    valuesOf,
} from "./daily.ts";
import { addDays } from "./calendar.ts";
import { isSolved, replayPath, treeToPath } from "./reach.ts";

function hash(value: unknown): string {
    return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);
}

const DESIGNED = { tiles: [75, 6, 25, 8, 3], target: 467 };
const DESIGNED_PATH = [
    { a: 75, op: "×" as const, b: 6 },
    { a: 450, op: "+" as const, b: 25 },
    { a: 475, op: "-" as const, b: 8 },
];

describe("daily puzzle, version 1", () => {
    const GOLDEN_V1: Record<string, string> = {
        "2026-12-18": "b2b7df957c68d857",
        "2027-01-01": "341e2a9ea374da4d",
        "2028-02-29": "b50ce93b7fc55147",
    };

    it("matches the committed golden hashes", () => {
        const actual: Record<string, string> = {};
        for (const day of ["2026-12-18", "2027-01-01", "2028-02-29"]) {
            const { tiles, target } = dailyPuzzle(1, day);
            actual[day] = hash([tiles, target, fiveADay(1, day)]);
        }
        expect(actual).toEqual(GOLDEN_V1);
    });

    it("builds a schedule of single-best-solution puzzles", () => {
        const pool = buildDailyPool(1, "2026-12-30", 14);
        expect(pool.map((p) => p.day)).toEqual(
            Array.from({ length: 14 }, (_, i) => addDays("2026-12-30", i)),
        );
        expect(pool.some((p) => p.day === "2027-01-01")).toBe(true);
        for (const p of pool) {
            expect(p.generator).toBe(1);
            expect(isDailyPuzzle(p.tiles, p.target)).toBe(true);
            expect(p.tiles.filter((t) => t > 10)).toHaveLength(DAILY_SHAPE.large);
            const puzzle = dailyPuzzle(1, p.day);
            const board = replayPath(p.tiles, p.target, treeToPath(p.tiles, puzzle.example));
            expect(board && isSolved(board, p.target)).toBe(true);
        }
    }, 60_000);

    it("accepts the designed puzzle and refuses ones with several shortest solutions", () => {
        expect(isDailyPuzzle(DESIGNED.tiles, DESIGNED.target)).toBe(true);
        expect(isDailyPuzzle([2, 3, 4, 50, 100], 150)).toBe(false);
        expect(isDailyPuzzle([2, 3, 4, 50, 100], 100)).toBe(false);
    });

    it("refuses unknown versions and impossible dates", () => {
        expect(() => dailyPuzzle(9, "2026-12-18")).toThrow(/version 9/);
        expect(() => dailyPuzzle(1, "2026-02-30")).toThrow();
    });
});

describe("five a day", () => {
    it("is five questions, the same for everyone on a date", () => {
        const five = fiveADay(1, "2026-12-18");
        expect(five).toHaveLength(5);
        expect(fiveADay(1, "2026-12-18")).toEqual(five);
        expect(fiveADay(1, "2026-12-19")).not.toEqual(five);
    });

    it("scores correct answers, then total time", () => {
        const a = fiveScore([1000, 2000, null, 1500, 900]);
        expect(a).toEqual({ correct: 4, ms: 5400 });
        const b = fiveScore([3000, 3000, 3000, 3000, 3000]);
        expect(compareFive(b, a)).toBeLessThan(0);
        expect(compareFive(a, fiveScore([1000, 2000, 1500, null, 800]))).toBeGreaterThan(0);
    });
});

describe("daily paths by value", () => {
    it("writes index steps as values and replays them", () => {
        const indexed = [
            { a: 0, op: "×" as const, b: 1 },
            { a: 5, op: "+" as const, b: 2 },
            { a: 6, op: "-" as const, b: 3 },
        ];
        expect(valuesOf(DESIGNED.tiles, indexed)).toEqual(DESIGNED_PATH);
        expect(dailyOutcome(DESIGNED, valuesOf(DESIGNED.tiles, indexed), 0, 1).solved).toBe(true);
    });

    it("refuses a value that isn't on the board or is used twice", () => {
        expect(dailyOutcome(DESIGNED, [{ a: 7, op: "+", b: 6 }], 0, 1).steps).toBe(0);
        const twice = [DESIGNED_PATH[0], { a: 75, op: "+" as const, b: 25 }];
        expect(dailyOutcome(DESIGNED, twice as typeof DESIGNED_PATH, 0, 1).steps).toBe(0);
    });
});

describe("share text", () => {
    it("matches the product's example, with a square per step and a row for five a day", () => {
        const outcome = dailyOutcome(DESIGNED, DESIGNED_PATH, 0, 31_400);
        const text = shareText({
            name: "Rally",
            number: 214,
            target: 467,
            outcome,
            path: DESIGNED_PATH,
            five: [900, 1200, null, 800, 1000],
        });
        expect(text).toBe("Rally Daily 214 · 467 in 3 steps · 0:31\n🟥🟧🟦\n🟩🟩⬜🟩🟩");
    });

    it("says how close an unsolved attempt came", () => {
        const outcome = dailyOutcome(DESIGNED, DESIGNED_PATH.slice(0, 2), 0, 75_000);
        const text = shareText({
            name: "Rally",
            number: 3,
            target: 467,
            outcome,
            path: DESIGNED_PATH.slice(0, 2),
            five: [],
        });
        expect(text).toBe("Rally Daily 3 · 475 of 467 · 1:15\n🟥🟧");
        expect(text).not.toContain("—");
    });
});

describe("daily scoring", () => {
    it("reads a solved attempt", () => {
        const out = dailyOutcome(DESIGNED, DESIGNED_PATH, 1000, 32_000);
        expect(out).toEqual({ solved: true, steps: 3, ms: 31_000, closest: 467 });
        expect(pathOps(DESIGNED_PATH)).toEqual(["×", "+", "-"]);
    });

    it("reads a give-up as the closest value made", () => {
        const out = dailyOutcome(DESIGNED, DESIGNED_PATH.slice(0, 2), 0, 40_000);
        expect(out).toEqual({ solved: false, steps: 2, ms: 40_000, closest: 475 });
    });

    it("treats an invalid path as unsolved", () => {
        const out = dailyOutcome(DESIGNED, [{ a: 75, op: "-", b: 75 }], 0, 10);
        expect(out.solved).toBe(false);
        expect(out.closest).toBe(75);
    });

    it("ranks solved first, then fewer steps, then time", () => {
        const t = DESIGNED.target;
        const solved3 = { solved: true, steps: 3, ms: 50_000, closest: t };
        const solved4 = { solved: true, steps: 4, ms: 10_000, closest: t };
        const faster3 = { ...solved3, ms: 20_000 };
        const near = { solved: false, steps: 2, ms: 5_000, closest: 470 };
        const far = { solved: false, steps: 2, ms: 5_000, closest: 400 };
        expect(compareDaily(solved3, solved4, t)).toBeLessThan(0);
        expect(compareDaily(faster3, solved3, t)).toBeLessThan(0);
        expect(compareDaily(near, solved4, t)).toBeGreaterThan(0);
        expect(compareDaily(near, far, t)).toBeLessThan(0);
    });
});

describe("daily days", () => {
    it("numbers dailies from the launch day", () => {
        expect(dailyNumber("2026-12-18", "2026-12-18")).toBe(1);
        expect(dailyNumber("2027-07-20", "2026-12-18")).toBe(215);
    });

    it("serves only dates somewhere on Earth right now", () => {
        const now = Date.UTC(2026, 11, 18, 12, 0);
        expect(isServableDay("2026-12-18", now)).toBe(true);
        expect(isServableDay("2026-12-19", now)).toBe(true);
        expect(isServableDay("2026-12-17", now)).toBe(false);
        const early = Date.UTC(2026, 11, 18, 9, 0);
        expect(isServableDay("2026-12-19", early)).toBe(false);
        expect(isServableDay("2026-12-17", early)).toBe(true);
        expect(isServableDay("2026-12-16", now)).toBe(false);
        expect(isServableDay("2026-12-20", now)).toBe(false);
    });
});
