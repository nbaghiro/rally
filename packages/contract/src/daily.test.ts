import { describe, expect, it } from "vitest";

import { DailyClose } from "./daily.ts";

describe("daily close", () => {
    const close = {
        day: "2026-12-18",
        path: [
            { a: 75, op: "×", b: 6 },
            { a: 450, op: "+", b: 25 },
            { a: 475, op: "-", b: 8 },
        ],
        gaveUp: false,
        five: [1200, null, 900, 1500, 800],
    };

    it("takes the path and five times, with misses as null", () => {
        expect(DailyClose.parse(close)).toEqual(close);
    });

    it("refuses an impossible date, a long path or the wrong number of times", () => {
        expect(DailyClose.safeParse({ ...close, day: "2026-02-30" }).success).toBe(false);
        const long = [...close.path, ...close.path];
        expect(DailyClose.safeParse({ ...close, path: long }).success).toBe(false);
        expect(DailyClose.safeParse({ ...close, five: [1, 2, 3] }).success).toBe(false);
    });
});
