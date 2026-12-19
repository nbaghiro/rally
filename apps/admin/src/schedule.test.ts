import { describe, expect, it } from "vitest";

import { buildDailyPool, isDailyPuzzle } from "@rally/rules/daily";

import { alternatives, dayRows, puzzleFacts } from "./schedule.ts";

describe("schedule", () => {
    const pool = buildDailyPool(1, "2027-01-01", 3);

    it("works out the shortest solution and difficulty of each scheduled day", () => {
        const rows = dayRows(
            pool.map((p) => ({ ...p, scheduled: true, plays: 0 })),
            "2026-12-31",
        );
        expect(rows.map((r) => r.number)).toEqual([2, 3, 4]);
        for (const row of rows) {
            expect(row.facts.valid).toBe(true);
            expect(row.facts.solutions).toBe(1);
            expect(row.facts.steps).toBeGreaterThanOrEqual(3);
            expect(row.facts.solution).toHaveLength(row.facts.steps ?? 0);
            expect(row.facts.solution.at(-1)).toMatch(new RegExp(`= ${row.target}$`));
        }
    });

    it("flags a puzzle that breaks the daily's rules", () => {
        expect(puzzleFacts({ tiles: [1, 2], target: 999, generator: 1 }).valid).toBe(false);
    });

    it("offers the same valid replacements each time, none of them the current puzzle", () => {
        const current = pool[0]!;
        const first = alternatives(current.day, current);
        const again = alternatives(current.day, current);
        expect(first).toHaveLength(4);
        expect(again).toEqual(first);
        for (const choice of first) {
            expect(isDailyPuzzle(choice.tiles, choice.target)).toBe(true);
            expect(
                choice.target === current.target && choice.tiles.join() === current.tiles.join(),
            ).toBe(false);
        }
    });
});
