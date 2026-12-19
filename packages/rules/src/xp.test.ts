import { describe, expect, it } from "vitest";

import { type Activity, earned, level, totalXp, xpForLevel } from "./xp.ts";

const HOUR = 3_600_000;
const T = Date.UTC(2026, 11, 14, 9);
const DAY = "2026-12-14";

describe("XP per activity", () => {
    it("gives 10 for a rated duel and 10 more for a win, half against a ghost", () => {
        const xp = earned([
            { kind: "rated", at: T, day: DAY, win: false, opponentId: "a" },
            { kind: "rated", at: T + 1, day: DAY, win: true, opponentId: "b" },
            { kind: "rated", at: T + 2, day: DAY, win: true, opponentId: null },
            { kind: "rated", at: T + 3, day: DAY, win: false, opponentId: null },
        ]).map((e) => e.xp);
        expect(xp).toEqual([10, 20, 10, 5]);
    });

    it("gives nothing for rated games past the pair limit in 24 hours", () => {
        const games: Activity[] = Array.from({ length: 5 }, (_, i) => ({
            kind: "rated",
            at: T + i * HOUR,
            day: DAY,
            win: true,
            opponentId: "maya",
        }));
        games.push({
            kind: "rated",
            at: T + 28 * HOUR,
            day: "2026-12-15",
            win: true,
            opponentId: "maya",
        });
        expect(earned(games).map((e) => e.xp)).toEqual([20, 20, 20, 0, 0, 20]);
    });

    it("caps unrated duels at 50 and drills at 30 a local day", () => {
        const unrated: Activity[] = Array.from({ length: 12 }, (_, i) => ({
            kind: "unrated",
            at: T + i,
            day: DAY,
        }));
        const drills: Activity[] = Array.from({ length: 8 }, (_, i) => ({
            kind: "drill",
            at: T + i,
            day: DAY,
        }));
        const tomorrow: Activity = { kind: "drill", at: T + 24 * HOUR, day: "2026-12-15" };
        expect(totalXp(unrated)).toBe(50);
        expect(totalXp(drills)).toBe(30);
        expect(totalXp([...drills, tomorrow])).toBe(35);
    });

    it("scores the daily and five a day", () => {
        expect(
            totalXp([
                { kind: "daily", at: T, day: DAY, solved: true },
                { kind: "five", at: T, day: DAY, correct: 4 },
            ]),
        ).toBe(24);
        expect(totalXp([{ kind: "daily", at: T, day: DAY, solved: false }])).toBe(10);
    });

    it("sums a window while applying caps over the whole history", () => {
        const drills: Activity[] = Array.from({ length: 8 }, (_, i) => ({
            kind: "drill",
            at: T + i * HOUR,
            day: DAY,
        }));
        expect(totalXp(drills, T + 5 * HOUR, T + 10 * HOUR)).toBe(5);
    });
});

describe("levels", () => {
    it("needs 100 for level 2 and 50 more for each level after", () => {
        expect(level(0)).toEqual({ level: 1, into: 0, span: 100 });
        expect(level(99).level).toBe(1);
        expect(level(100)).toEqual({ level: 2, into: 0, span: 150 });
        expect(level(249).level).toBe(2);
        expect(level(250)).toEqual({ level: 3, into: 0, span: 200 });
        expect(level(460)).toEqual({ level: 4, into: 10, span: 250 });
        expect(xpForLevel(1)).toBe(0);
        expect(xpForLevel(4)).toBe(450);
        expect(level(xpForLevel(30)).level).toBe(30);
    });
});
