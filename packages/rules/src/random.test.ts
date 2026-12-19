import { describe, expect, it } from "vitest";

import { MAX_SEED, createRandom, deriveSeed, isSeed, seedFromText } from "./random.ts";

describe("random", () => {
    it("repeats the same stream for the same seed", () => {
        const a = createRandom(42);
        const b = createRandom(42);
        const xs = Array.from({ length: 50 }, () => a.next());
        expect(Array.from({ length: 50 }, () => b.next())).toEqual(xs);
    });

    it("matches the committed first values, so engines can't drift apart", () => {
        const r = createRandom(1);
        expect(Array.from({ length: 4 }, () => r.next())).toEqual(GOLDEN_FIRST);
        const big = createRandom(MAX_SEED);
        expect(big.next()).toBe(GOLDEN_MAX);
    });

    it("tells apart seeds that differ only in the high half", () => {
        expect(createRandom(1).next()).not.toBe(createRandom(1 + 2 ** 32).next());
    });

    it("refuses seeds outside the safe range", () => {
        expect(isSeed(MAX_SEED)).toBe(true);
        expect(isSeed(-1)).toBe(false);
        expect(isSeed(1.5)).toBe(false);
        expect(() => createRandom(2 ** 53)).toThrow();
    });

    it("keeps int inside its bounds and reaches both ends", () => {
        const r = createRandom(7);
        const seen = new Set<number>();
        for (let i = 0; i < 5000; i++) {
            const x = r.int(3, 9);
            expect(x).toBeGreaterThanOrEqual(3);
            expect(x).toBeLessThanOrEqual(9);
            seen.add(x);
        }
        expect([...seen].sort()).toEqual([3, 4, 5, 6, 7, 8, 9]);
    });

    it("is roughly uniform", () => {
        const r = createRandom(99);
        const counts = Array.from({ length: 10 }, () => 0);
        for (let i = 0; i < 100_000; i++) counts[r.int(0, 9)]!++;
        for (const c of counts) expect(Math.abs(c - 10_000)).toBeLessThan(500);
    });

    it("picks by weight", () => {
        const r = createRandom(3);
        const counts = [0, 0, 0];
        for (let i = 0; i < 30_000; i++) counts[r.weighted([1, 0, 2])]!++;
        expect(counts[1]).toBe(0);
        expect((counts[2] ?? 0) / (counts[0] ?? 1)).toBeCloseTo(2, 0);
    });

    it("hashes text and derives child seeds deterministically", () => {
        expect(seedFromText("daily:2026-12-18")).toBe(seedFromText("daily:2026-12-18"));
        expect(isSeed(seedFromText("anything"))).toBe(true);
        expect(deriveSeed(5, "reach", 0)).not.toBe(deriveSeed(5, "reach", 1));
        expect(seedFromText("rally")).toBe(GOLDEN_TEXT);
    });
});

const GOLDEN_FIRST = [1950625580, 354034397, 661219729, 2802375379];
const GOLDEN_MAX = 125566104;
const GOLDEN_TEXT = 3091874671351265;
