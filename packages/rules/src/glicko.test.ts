import { describe, expect, it } from "vitest";

import {
    DEVIATION_CEILING,
    DEVIATION_FLOOR,
    displayedDeviation,
    expectedScore,
    glicko2,
    idleDays,
    rateDuel,
    START,
} from "./glicko.ts";

const DAY = 86_400_000;

describe("glicko2", () => {
    // The paper rounds its intermediate steps and prints 1464.06; unrounded it is 1464.05.
    it("matches Glickman's worked example", () => {
        const after = glicko2({ rating: 1500, deviation: 200, volatility: 0.06 }, [
            { rating: 1400, deviation: 30, score: 1 },
            { rating: 1550, deviation: 100, score: 0 },
            { rating: 1700, deviation: 300, score: 0 },
        ]);
        expect(after.rating).toBeCloseTo(1464.06, 1);
        expect(after.deviation).toBeCloseTo(151.52, 2);
        expect(after.volatility).toBeCloseTo(0.05999, 4);
    });

    it("only grows the deviation in an empty period", () => {
        const after = glicko2({ rating: 1500, deviation: 50, volatility: 0.06 }, []);
        expect(after.rating).toBe(1500);
        expect(after.deviation).toBeCloseTo(Math.sqrt(50 ** 2 + (0.06 * 173.7178) ** 2), 6);
    });

    it("gives an even expected score between equal ratings", () => {
        expect(expectedScore(START, START)).toBeCloseTo(0.5, 10);
        expect(expectedScore({ rating: 1600 }, { ...START, deviation: 60 })).toBeGreaterThan(0.5);
    });
});

describe("displayed deviation", () => {
    const settled = { rating: 1500, deviation: 60, volatility: 0.06 };

    it("counts whole idle days only", () => {
        expect(idleDays(0, DAY - 1)).toBe(0);
        expect(idleDays(0, 3 * DAY + 5)).toBe(3);
        expect(idleDays(10 * DAY, 0)).toBe(0);
    });

    it("grows with each idle day and stops at the ceiling", () => {
        const today = displayedDeviation(settled, 0, 0);
        const month = displayedDeviation(settled, 0, 30 * DAY);
        const years = displayedDeviation(settled, 0, 5000 * DAY);
        expect(today).toBe(60);
        expect(month).toBeGreaterThan(today);
        expect(month).toBeCloseTo(Math.sqrt(60 ** 2 + 30 * (0.06 * 173.7178) ** 2), 6);
        expect(years).toBe(DEVIATION_CEILING);
    });
});

describe("rateDuel", () => {
    const now = 100 * DAY;
    const player = { rating: { rating: 1400, deviation: 80, volatility: 0.06 }, playedAt: now };
    const opponent = { rating: { rating: 1450, deviation: 70, volatility: 0.06 }, playedAt: now };

    it("raises the winner and lowers the loser", () => {
        const win = rateDuel({ player, opponent, score: 1, ghost: false, now });
        const loss = rateDuel({ player: opponent, opponent: player, score: 0, ghost: false, now });
        expect(win.change).toBeGreaterThan(0);
        expect(loss.change).toBeLessThan(0);
        expect(win.expected).toBeLessThan(0.5);
        expect(win.half).toBe(false);
    });

    it("scores a draw as a half", () => {
        const draw = rateDuel({ player, opponent, score: 0.5, ghost: false, now });
        expect(draw.change).toBeGreaterThan(0);
        expect(draw.opponent.score).toBe(0.5);
    });

    it("halves the rating and deviation change against a ghost", () => {
        const full = rateDuel({ player, opponent, score: 1, ghost: false, now });
        const half = rateDuel({ player, opponent, score: 1, ghost: true, now });
        expect(half.change).toBeCloseTo(full.change / 2, 9);
        expect(half.after.deviation - half.before.deviation).toBeCloseTo(
            (full.after.deviation - full.before.deviation) / 2,
            9,
        );
        expect(half.half).toBe(true);
    });

    it("rates against a ghost at its recorded deviation, however old the run", () => {
        const old = { ...opponent, playedAt: now - 60 * DAY };
        const ghost = rateDuel({ player, opponent: old, score: 0, ghost: true, now });
        expect(ghost.opponent.deviation).toBe(70);
        const live = rateDuel({ player, opponent: old, score: 0, ghost: false, now });
        expect(live.opponent.deviation).toBeGreaterThan(70);
    });

    it("grows the player's deviation over idle days before the game", () => {
        const idle = { ...player, playedAt: now - 40 * DAY };
        const result = rateDuel({ player: idle, opponent, score: 1, ghost: false, now });
        expect(result.before.deviation).toBeGreaterThan(80);
    });

    it("keeps the deviation inside the floor and ceiling", () => {
        const sure = { rating: { rating: 1400, deviation: 45, volatility: 0.01 }, playedAt: now };
        const steady = rateDuel({ player: sure, opponent, score: 0.5, ghost: false, now });
        expect(steady.after.deviation).toBe(DEVIATION_FLOOR);
        const fresh = rateDuel({
            player: { rating: START, playedAt: now },
            opponent,
            score: 1,
            ghost: false,
            now,
        });
        expect(fresh.after.deviation).toBeLessThanOrEqual(DEVIATION_CEILING);
    });
});
