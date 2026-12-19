import { describe, expect, it } from "vitest";

import { streakChange } from "./streak-change.ts";

describe("streakChange", () => {
    it("reports each freeze once and only the latest on the first look", () => {
        const first = streakChange(null, { current: 9, used: ["2026-12-10", "2026-12-15"] });
        expect(first.used).toEqual(["2026-12-15"]);
        expect(first.lost).toBeNull();

        const again = streakChange(first.seen, { current: 10, used: ["2026-12-10", "2026-12-15"] });
        expect(again.used).toEqual([]);

        const next = streakChange(again.seen, {
            current: 10,
            used: ["2026-12-10", "2026-12-15", "2026-12-18"],
        });
        expect(next.used).toEqual(["2026-12-18"]);
    });

    it("reports a lost streak with the length it had", () => {
        const before = streakChange(null, { current: 12, used: [] }).seen;
        expect(streakChange(before, { current: 0, used: [] }).lost).toBe(12);
        expect(streakChange(before, { current: 1, used: [] }).lost).toBe(12);
        expect(streakChange(before, { current: 13, used: [] }).lost).toBeNull();
    });
});
