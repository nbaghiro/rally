import { describe, expect, it } from "vitest";

import {
    bandFor,
    firstTier,
    inLeagueWeek,
    nextTier,
    pickGroup,
    promotionGap,
    standing,
    table,
    tierName,
    TIERS,
    weekEnds,
    weekOf,
    weekStarts,
} from "./leagues.ts";
import { earned } from "./xp.ts";

const HOUR = 3_600_000;

function group(size: number, from = 0) {
    return Array.from({ length: size }, (_, i) => ({
        playerId: `p${String(i + from).padStart(2, "0")}`,
        points: 1000 - i * 10,
        reachedAt: i,
    }));
}

describe("league tiers", () => {
    it("have their own names, apart from the metal divisions", () => {
        expect(TIERS.map((_, i) => tierName(i))).toEqual([
            "Club",
            "County",
            "Regional",
            "National",
            "Masters",
            "Champions",
        ]);
    });

    it("start from the Sprint division once placed, the bottom tier before", () => {
        expect(firstTier(null)).toBe(0);
        expect(firstTier("copper")).toBe(0);
        expect(firstTier("gold")).toBe(3);
        expect(firstTier("diamond")).toBe(5);
    });

    it("follow the last group's tier and move, within the ladder", () => {
        expect(nextTier(null, "silver")).toBe(2);
        expect(nextTier({ tier: 2, move: 1 }, "diamond")).toBe(3);
        expect(nextTier({ tier: 0, move: -1 }, null)).toBe(0);
        expect(nextTier({ tier: 5, move: 1 }, null)).toBe(5);
        expect(nextTier({ tier: 3, move: null }, null)).toBe(3);
    });
});

describe("league weeks", () => {
    it("puts offsets into 3-hour bands", () => {
        expect(bandFor(-12 * HOUR)).toBe(0);
        expect(bandFor(0)).toBe(4);
        expect(bandFor(5.5 * HOUR)).toBe(5);
        expect(bandFor(14 * HOUR)).toBe(8);
    });

    it("runs from Monday 00:00 to Sunday 21:00 in the band's reference time", () => {
        const band = bandFor(0);
        const week = weekOf(Date.UTC(2026, 11, 17, 12), band);
        expect(week).toBe("2026-12-14");
        expect(weekStarts(week, band)).toBe(Date.UTC(2026, 11, 13, 23));
        expect(weekEnds(week, band)).toBe(Date.UTC(2026, 11, 20, 20));
        expect(inLeagueWeek(Date.UTC(2026, 11, 20, 19, 59), week, band)).toBe(true);
        expect(inLeagueWeek(Date.UTC(2026, 11, 20, 20), week, band)).toBe(false);
    });

    it("joins the oldest open group, or asks for a new one", () => {
        expect(
            pickGroup([
                { id: "a", size: 30 },
                { id: "b", size: 12 },
                { id: "c", size: 3 },
            ])?.id,
        ).toBe("b");
        expect(pickGroup([{ id: "a", size: 30 }])).toBeNull();
    });
});

describe("league table", () => {
    it("counts the week's XP as points and records when they were reached", () => {
        const band = 4;
        const week = "2026-12-14";
        const start = weekStarts(week, band);
        const xp = earned([
            { kind: "rated", at: start - HOUR, day: "2026-12-13", win: true, opponentId: "x" },
            { kind: "rated", at: start + HOUR, day: week, win: true, opponentId: "y" },
            { kind: "daily", at: start + 2 * HOUR, day: week, solved: false },
        ]);
        expect(standing("me", xp, week, band)).toEqual({
            playerId: "me",
            points: 30,
            reachedAt: start + 2 * HOUR,
        });
    });

    it("moves the top 7 up and the bottom 5 down in a full group", () => {
        const rows = table(group(30), 2);
        expect(rows.filter((r) => r.move === 1).map((r) => r.place)).toEqual([1, 2, 3, 4, 5, 6, 7]);
        expect(rows.filter((r) => r.move === -1).map((r) => r.place)).toEqual([26, 27, 28, 29, 30]);
        expect(rows.some((r) => r.badge)).toBe(false);
    });

    it("breaks ties by who reached the score first", () => {
        const rows = table(
            [
                { playerId: "late", points: 50, reachedAt: 20 },
                { playerId: "early", points: 50, reachedAt: 10 },
            ],
            1,
        );
        expect(rows.map((r) => r.playerId)).toEqual(["early", "late"]);
    });

    it("has no promotion from the top tier, whose top 3 get a badge", () => {
        const rows = table(group(30), 5);
        expect(rows.some((r) => r.move === 1)).toBe(false);
        expect(rows.filter((r) => r.badge).map((r) => r.place)).toEqual([1, 2, 3]);
        expect(rows.filter((r) => r.move === -1)).toHaveLength(5);
    });

    it("has no relegation from the bottom tier", () => {
        const rows = table(group(30), 0);
        expect(rows.some((r) => r.move === -1)).toBe(false);
        expect(rows.filter((r) => r.move === 1)).toHaveLength(7);
    });

    it("lets promotion win in a small group", () => {
        const rows = table(group(10), 2);
        expect(rows.map((r) => r.move)).toEqual([1, 1, 1, 1, 1, 1, 1, -1, -1, -1]);
        expect(table(group(4), 2).map((r) => r.move)).toEqual([1, 1, 1, 1]);
    });

    it("shows the gap to the promotion line", () => {
        const rows = table(group(30), 2);
        expect(promotionGap(rows, "p00", 2)).toBe(70);
        expect(promotionGap(rows, "p06", 2)).toBe(10);
        expect(promotionGap(rows, "p09", 2)).toBe(-30);
        expect(promotionGap(rows, "p09", 5)).toBeNull();
        expect(promotionGap(rows, "nobody", 2)).toBeNull();
    });

    it("has no gap while everyone in a small group is in the promotion places", () => {
        const rows = table(
            [
                { playerId: "a", points: 65, reachedAt: 1 },
                { playerId: "b", points: 5, reachedAt: 2 },
            ],
            3,
        );
        expect(rows.map((row) => row.move)).toEqual([1, 1]);
        expect(promotionGap(rows, "a", 3)).toBeNull();
    });
});
