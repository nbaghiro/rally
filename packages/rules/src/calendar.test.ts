import { describe, expect, it } from "vitest";

import {
    addDays,
    daysBetween,
    localDate,
    startOfDate,
    utcDate,
    utcOf,
    weekday,
    zoneOffset,
} from "./calendar.ts";

describe("calendar", () => {
    const at = Date.UTC(2026, 11, 18, 23, 30);

    it("gives the local date in a timezone", () => {
        expect(localDate(at, "UTC")).toBe("2026-12-18");
        expect(localDate(at, "Asia/Kolkata")).toBe("2026-12-19");
        expect(localDate(at, "America/Vancouver")).toBe("2026-12-18");
    });

    it("finds offsets, including half hours", () => {
        expect(zoneOffset(at, "Asia/Kolkata")).toBe(5.5 * 3_600_000);
        expect(zoneOffset(Date.UTC(2025, 11, 18), "America/Vancouver")).toBe(-8 * 3_600_000);
        expect(zoneOffset(Date.UTC(2026, 6, 18), "America/Vancouver")).toBe(-7 * 3_600_000);
    });

    it("finds where a local date starts, across a clock change", () => {
        expect(startOfDate("2026-12-19", "Asia/Kolkata")).toBe(Date.UTC(2026, 11, 18, 18, 30));
        expect(startOfDate("2026-03-08", "America/Vancouver")).toBe(Date.UTC(2026, 2, 8, 8));
        expect(startOfDate("2026-03-09", "America/Vancouver")).toBe(Date.UTC(2026, 2, 9, 7));
    });

    it("does date arithmetic", () => {
        expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
        expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
        expect(daysBetween("2026-12-01", "2026-12-18")).toBe(17);
        expect(weekday("2026-12-14")).toBe(0);
        expect(weekday("2026-12-20")).toBe(6);
    });

    it("refuses anything that isn't a calendar date", () => {
        expect(utcOf("2026-12-18")).toBe(Date.UTC(2026, 11, 18));
        expect(utcDate(Date.UTC(2026, 11, 18, 23, 59))).toBe("2026-12-18");
        for (const bad of ["2026-02-30", "2026-13-01", "2026-1-01", "18/12/2026", ""]) {
            expect(() => utcOf(bad)).toThrow(/Not a calendar date/);
            expect(() => addDays(bad, 1)).toThrow(/Not a calendar date/);
        }
    });
});
