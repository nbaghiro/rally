import { describe, expect, it } from "vitest";

import { isProvisional, overallRating } from "./ratings.ts";

describe("provisional", () => {
    it("holds for the first 10 rated games", () => {
        expect(isProvisional(0, 350)).toBe(true);
        expect(isProvisional(9, 60)).toBe(true);
        expect(isProvisional(10, 60)).toBe(false);
    });

    it("returns when the displayed deviation passes 110", () => {
        expect(isProvisional(200, 110)).toBe(false);
        expect(isProvisional(200, 110.5)).toBe(true);
    });
});

describe("overall rating", () => {
    it("weights Sprint, Reach and Recall 50/30/20", () => {
        const overall = overallRating({
            sprint: { rating: 1500, provisional: false },
            reach: { rating: 1300, provisional: false },
            recall: { rating: 1000, provisional: false },
        });
        expect(overall?.rating).toBeCloseTo(0.5 * 1500 + 0.3 * 1300 + 0.2 * 1000, 9);
        expect(overall?.weights).toEqual({ sprint: 0.5, reach: 0.3, recall: 0.2 });
    });

    it("leaves out provisional modes and rescales the rest", () => {
        const overall = overallRating({
            sprint: { rating: 1500, provisional: false },
            reach: { rating: 1300, provisional: false },
            recall: { rating: 9999, provisional: true },
        });
        expect(overall?.weights.sprint).toBeCloseTo(0.625, 9);
        expect(overall?.weights.reach).toBeCloseTo(0.375, 9);
        expect(overall?.weights.recall).toBeUndefined();
        expect(overall?.rating).toBeCloseTo(0.625 * 1500 + 0.375 * 1300, 9);
    });

    it("is empty while every mode is provisional or unplayed", () => {
        expect(overallRating({})).toBeNull();
        expect(overallRating({ sprint: { rating: 1200, provisional: true } })).toBeNull();
    });

    it("equals the one mode that counts", () => {
        expect(overallRating({ reach: { rating: 1333, provisional: false } })?.rating).toBe(1333);
    });
});
