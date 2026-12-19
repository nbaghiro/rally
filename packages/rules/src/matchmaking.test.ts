import { describe, expect, it } from "vitest";

import {
    canPair,
    ghostEligible,
    type GhostRun,
    type GhostSeeker,
    pairGames,
    pairTickets,
    paceTimes,
    PACE_FLOOR_MS,
    pickGhost,
    pickOpponent,
    searchState,
    searchWindow,
    type Ticket,
} from "./matchmaking.ts";

const NOW = 1_000_000_000;
const DAY = 86_400_000;

function ticket(id: string, rating: number, waitedSeconds: number, extra: Partial<Ticket> = {}) {
    return {
        playerId: id,
        rating,
        provisional: false,
        joinedAt: NOW - waitedSeconds * 1000,
        region: "eu",
        blocked: [],
        held: false,
        pairCounts: {},
        ...extra,
    } satisfies Ticket;
}

describe("search window", () => {
    it("follows the widening table", () => {
        expect(searchWindow(0, false)).toBe(40);
        expect(searchWindow(4, false)).toBe(60);
        expect(searchWindow(8, false)).toBe(80);
        expect(searchWindow(10, false)).toBe(110);
        expect(searchWindow(26, false)).toBe(350);
        expect(searchWindow(60, false)).toBe(350);
    });

    it("starts at ±150 while provisional and keeps the same cap", () => {
        expect(searchWindow(0, true)).toBe(150);
        expect(searchWindow(8, true)).toBe(190);
        expect(searchWindow(30, true)).toBe(350);
    });

    it("offers a ghost at 8 seconds, a pace line at 30 without one, and stops at 90", () => {
        expect(searchState(7.9, false, true).ghost).toBe(false);
        expect(searchState(8, false, true)).toMatchObject({ ghost: true, pace: false });
        expect(searchState(29, false, false).pace).toBe(false);
        expect(searchState(30, false, false)).toMatchObject({ ghost: false, pace: true });
        expect(searchState(30, false, true).pace).toBe(false);
        expect(searchState(89, false, false).stopped).toBe(false);
        expect(searchState(90, false, false).stopped).toBe(true);
    });
});

describe("pairing", () => {
    it("needs each player inside the other's window", () => {
        const veteran = ticket("a", 1500, 26);
        const newcomer = ticket("b", 1300, 0);
        expect(canPair(veteran, newcomer, true, NOW)).toBe(false);
        expect(canPair(veteran, ticket("c", 1460, 0), true, NOW)).toBe(true);
    });

    it("never pairs blocked players, in either direction", () => {
        const a = ticket("a", 1500, 10, { blocked: ["b"] });
        const b = ticket("b", 1500, 10);
        expect(canPair(a, b, false, NOW)).toBe(false);
        expect(canPair(b, a, false, NOW)).toBe(false);
    });

    it("stops a rated pair at three games in 24 hours, but not an unrated one", () => {
        const a = ticket("a", 1500, 10, { pairCounts: { b: 3 } });
        const b = ticket("b", 1500, 10);
        expect(canPair(a, b, true, NOW)).toBe(false);
        expect(canPair(a, b, false, NOW)).toBe(true);
        expect(canPair(ticket("a", 1500, 10, { pairCounts: { b: 2 } }), b, true, NOW)).toBe(true);
    });

    it("counts pair games over a rolling 24 hours", () => {
        expect(pairGames([NOW - 1000, NOW - DAY + 1, NOW - DAY, NOW - 2 * DAY], NOW)).toBe(2);
    });

    it("pairs held players only with each other", () => {
        const held = ticket("a", 1500, 10, { held: true });
        expect(canPair(held, ticket("b", 1500, 10), true, NOW)).toBe(false);
        expect(canPair(held, ticket("c", 1500, 10, { held: true }), true, NOW)).toBe(true);
    });

    it("prefers the closest rating, then the longest wait, then the same region", () => {
        const me = ticket("me", 1500, 5);
        const near = ticket("near", 1510, 1);
        const far = ticket("far", 1530, 9);
        expect(pickOpponent(me, [far, near], true, NOW)?.playerId).toBe("near");
        const older = ticket("older", 1490, 6, { region: "us" });
        const younger = ticket("younger", 1510, 2);
        expect(pickOpponent(me, [younger, older], true, NOW)?.playerId).toBe("older");
        const abroad = ticket("abroad", 1490, 3, { region: "us" });
        const local = ticket("local", 1510, 3);
        expect(pickOpponent(me, [abroad, local], true, NOW)?.playerId).toBe("local");
    });

    it("lets the longest-waiting ticket pick first and pairs each player once", () => {
        const pairs = pairTickets(
            [
                ticket("new", 1500, 0),
                ticket("old", 1520, 20),
                ticket("mid", 1505, 10),
                ticket("gone", 1500, 95),
            ],
            true,
            NOW,
        );
        expect(pairs.map(([a, b]) => [a.playerId, b.playerId])).toEqual([["old", "mid"]]);
    });
});

describe("ghosts", () => {
    const seeker: GhostSeeker = { playerId: "me", rating: 1400, friends: ["pal"], met: ["m1:0"] };
    function run(extra: Partial<GhostRun> = {}): GhostRun {
        return {
            matchId: "m9",
            seat: 1,
            playerId: "rec",
            rating: 1409,
            at: NOW - DAY,
            games: 40,
            provisional: false,
            held: false,
            finished: true,
            uses: 3,
            ...extra,
        };
    }

    it("serves only eligible runs", () => {
        expect(ghostEligible(run(), seeker, NOW)).toBe(true);
        expect(ghostEligible(run({ games: 9 }), seeker, NOW)).toBe(false);
        expect(ghostEligible(run({ provisional: true }), seeker, NOW)).toBe(false);
        expect(ghostEligible(run({ held: true }), seeker, NOW)).toBe(false);
        expect(ghostEligible(run({ finished: false }), seeker, NOW)).toBe(false);
        expect(ghostEligible(run({ at: NOW - 91 * DAY }), seeker, NOW)).toBe(false);
        expect(ghostEligible(run({ uses: 50 }), seeker, NOW)).toBe(false);
        expect(ghostEligible(run({ playerId: "me" }), seeker, NOW)).toBe(false);
        expect(ghostEligible(run({ playerId: "pal" }), seeker, NOW)).toBe(false);
        expect(ghostEligible(run({ matchId: "m1", seat: 0 }), seeker, NOW)).toBe(false);
        expect(ghostEligible(run({ rating: 1501 }), seeker, NOW)).toBe(false);
    });

    it("picks the nearest rating, then the more recent run", () => {
        const pick = pickGhost(
            [
                run({ matchId: "a", rating: 1450 }),
                run({ matchId: "b", rating: 1390, at: NOW - 5 * DAY }),
                run({ matchId: "c", rating: 1410, at: NOW - 2 * DAY }),
            ],
            seeker,
            NOW,
        );
        expect(pick?.matchId).toBe("c");
        expect(pickGhost([run({ rating: 1600 })], seeker, NOW)).toBeNull();
    });
});

describe("pace lines", () => {
    function seeded(seed: number): () => number {
        let state = seed;
        return () => {
            state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
            return state / 2_147_483_648;
        };
    }

    it("draws around the median and replays from the same seed", () => {
        const stats = Array.from({ length: 2000 }, () => ({ median: 2000, spread: 0.3 }));
        const times = paceTimes(stats, seeded(7));
        const sorted = [...times].sort((a, b) => a - b);
        const median = sorted[1000] ?? 0;
        expect(median).toBeGreaterThan(1850);
        expect(median).toBeLessThan(2150);
        expect(paceTimes(stats, seeded(7))).toEqual(times);
    });

    it("never answers faster than the floor", () => {
        const times = paceTimes([{ median: 200, spread: 0.1 }], seeded(3));
        expect(times[0]).toBe(PACE_FLOOR_MS);
    });
});
