import { describe, expect, it } from "vitest";

import { abortCount, abortIsLoss, queueCooldownEnds } from "./aborts.ts";

const NOW = 10_000_000_000;
const HOUR = 3_600_000;
const MINUTE = 60_000;

describe("aborts", () => {
    it("counts aborts over a rolling 24 hours", () => {
        expect(abortCount([NOW - HOUR, NOW - 23 * HOUR, NOW - 24 * HOUR], NOW)).toBe(2);
    });

    it("lets two aborts go free and counts the third as a loss", () => {
        expect(abortIsLoss([], NOW)).toBe(false);
        expect(abortIsLoss([NOW - HOUR], NOW)).toBe(false);
        expect(abortIsLoss([NOW - 2 * HOUR, NOW - HOUR], NOW)).toBe(true);
        expect(abortIsLoss([NOW - 30 * HOUR, NOW - HOUR], NOW)).toBe(false);
    });

    it("adds a 5-minute cooldown from the third abort on", () => {
        expect(queueCooldownEnds([NOW - 2 * HOUR, NOW - MINUTE], NOW)).toBeNull();
        const three = [NOW - 2 * HOUR, NOW - HOUR, NOW - MINUTE];
        expect(queueCooldownEnds(three, NOW)).toBe(NOW + 4 * MINUTE);
        expect(queueCooldownEnds(three, NOW + 5 * MINUTE)).toBeNull();
    });
});
