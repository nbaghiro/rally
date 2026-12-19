import { describe, expect, it } from "vitest";

import { endingResults, placesFromOrder, resultsFromPlaces } from "./outcome.ts";

describe("outcome", () => {
    it("turns two places into win, loss or draw", () => {
        expect(resultsFromPlaces([0, 1])).toEqual([1, 0]);
        expect(resultsFromPlaces([1, 0])).toEqual([0, 1]);
        expect(resultsFromPlaces([0, 0])).toEqual([0.5, 0.5]);
        expect(resultsFromPlaces([0, 1, 2])).toEqual([null, null, null]);
    });

    it("makes resign and forfeit a loss and abort or void count for nobody", () => {
        expect(endingResults("resign", 2, 0)).toEqual([0, 1]);
        expect(endingResults("forfeit", 2, 1)).toEqual([1, 0]);
        expect(endingResults("abort", 2)).toEqual([null, null]);
        expect(endingResults("void", 2)).toEqual([null, null]);
        expect(() => endingResults("resign", 2)).toThrow();
        expect(() => endingResults("finished", 2)).toThrow();
    });

    it("shares places between ties", () => {
        expect(placesFromOrder([2, 0, 1], (a, b) => a + b === 1)).toEqual([1, 1, 0]);
    });
});
