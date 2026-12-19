import { describe, expect, it } from "vitest";

import { compareFinishes, orderFinishes, trustedMs } from "./latency.ts";

describe("latency rule", () => {
    it("uses server times when finishes are more than 250 ms apart", () => {
        const a = { serverMs: 1000, clientMs: 1000, rttMs: 20 };
        const b = { serverMs: 1300, clientMs: 500, rttMs: 900 };
        expect(compareFinishes(a, b)).toBeLessThan(0);
    });

    it("uses client times for close finishes when they fit the server's view", () => {
        const fastLine = { serverMs: 1000, clientMs: 980, rttMs: 30 };
        const slowLine = { serverMs: 1200, clientMs: 900, rttMs: 300 };
        expect(compareFinishes(fastLine, slowLine)).toBeGreaterThan(0);
    });

    it("falls back to the server time for a client time that is too early", () => {
        const liar = { serverMs: 1100, clientMs: 500, rttMs: 40 };
        expect(trustedMs(liar)).toBe(1100);
        const honest = { serverMs: 1000, clientMs: 1000, rttMs: 40 };
        expect(compareFinishes(honest, liar)).toBeLessThan(0);
    });

    it("accepts a client time exactly at the edge of rtt plus 50 ms", () => {
        expect(trustedMs({ serverMs: 1000, clientMs: 910, rttMs: 40 })).toBe(910);
        expect(trustedMs({ serverMs: 1000, clientMs: 909, rttMs: 40 })).toBe(1000);
    });

    it("orders several finishes", () => {
        expect(
            orderFinishes([
                { serverMs: 3000, clientMs: 3000, rttMs: 10 },
                { serverMs: 1000, clientMs: 1000, rttMs: 10 },
                { serverMs: 2000, clientMs: 2000, rttMs: 10 },
            ]),
        ).toEqual([1, 2, 0]);
    });
});
