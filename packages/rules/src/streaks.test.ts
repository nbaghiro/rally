import { describe, expect, it } from "vitest";

import { addDays } from "./calendar.ts";
import { earnsFreeze, streak, type StreakDay } from "./streaks.ts";

const ZONE = "Europe/London";

function run(from: string, count: number, zone?: string): StreakDay[] {
    return Array.from({ length: count }, (_, i) => ({
        day: addDays(from, i),
        ...(zone === undefined ? {} : { zone }),
    }));
}

describe("streaks", () => {
    it("counts consecutive days and keeps today open", () => {
        const days = run("2026-12-10", 5);
        expect(streak({ days, outages: [], today: "2026-12-14", zone: ZONE })).toMatchObject({
            current: 5,
            longest: 5,
            playedToday: true,
        });
        const notYet = streak({ days, outages: [], today: "2026-12-15", zone: ZONE });
        expect(notYet).toMatchObject({ current: 5, playedToday: false });
    });

    it("ends on a missed day with no freeze and keeps the longest", () => {
        const days = [...run("2026-11-01", 5), ...run("2026-11-07", 2)];
        const result = streak({ days, outages: [], today: "2026-11-08", zone: ZONE });
        expect(result).toMatchObject({ current: 2, longest: 5, frozen: [] });
        expect(streak({ days, outages: [], today: "2026-11-10", zone: ZONE }).current).toBe(0);
    });

    it("earns freezes at 7, 14 and 30, then every 30 days", () => {
        expect([7, 14, 30, 60, 90].every(earnsFreeze)).toBe(true);
        expect([1, 6, 21, 28, 45].some(earnsFreeze)).toBe(false);
        const result = streak({
            days: run("2026-01-01", 30),
            outages: [],
            today: "2026-01-30",
            zone: ZONE,
        });
        expect(result).toMatchObject({ earned: 3, held: 3 });
    });

    it("holds at most three freezes", () => {
        const result = streak({
            days: run("2026-01-01", 60),
            outages: [],
            today: "2026-03-01",
            zone: ZONE,
        });
        expect(result).toMatchObject({ earned: 4, held: 3 });
    });

    it("uses a freeze on a missed day and shows it as frozen", () => {
        const days = [...run("2026-06-01", 7), ...run("2026-06-09", 3)];
        const result = streak({ days, outages: [], today: "2026-06-11", zone: ZONE });
        expect(result).toMatchObject({ current: 10, held: 0, frozen: ["2026-06-08"] });
    });

    it("protects a day with an outage of over an hour", () => {
        const days = [...run("2026-06-01", 3), ...run("2026-06-05", 1)];
        const outage = { startsAt: Date.UTC(2026, 5, 4, 10), endsAt: Date.UTC(2026, 5, 4, 11, 30) };
        const result = streak({ days, outages: [outage], today: "2026-06-05", zone: ZONE });
        expect(result).toMatchObject({ current: 4, protected: ["2026-06-04"], frozen: [] });
        const short = { startsAt: Date.UTC(2026, 5, 4, 10), endsAt: Date.UTC(2026, 5, 4, 10, 59) };
        expect(streak({ days, outages: [short], today: "2026-06-05", zone: ZONE }).current).toBe(1);
    });

    it("doesn't count a date skipped by flying east as missed", () => {
        const days: StreakDay[] = [
            { day: "2026-12-14", zone: "America/Los_Angeles" },
            { day: "2026-12-16", zone: "Asia/Tokyo" },
        ];
        const result = streak({ days, outages: [], today: "2026-12-16", zone: "Asia/Tokyo" });
        expect(result).toMatchObject({ current: 2, travel: ["2026-12-15"], frozen: [] });
    });

    it("still counts a real miss after a small timezone move", () => {
        const days: StreakDay[] = [
            { day: "2026-12-14", zone: "Europe/London" },
            { day: "2026-12-16", zone: "Europe/Paris" },
        ];
        expect(
            streak({ days, outages: [], today: "2026-12-16", zone: "Europe/Paris" }).current,
        ).toBe(1);
    });

    it("never counts a day twice", () => {
        const days = [
            { day: "2026-12-14", zone: "Asia/Tokyo" },
            { day: "2026-12-14", zone: "America/Los_Angeles" },
            { day: "2026-12-15" },
        ];
        expect(streak({ days, outages: [], today: "2026-12-15", zone: ZONE }).current).toBe(2);
    });

    it("is empty with no days", () => {
        expect(streak({ days: [], outages: [], today: "2026-12-15", zone: ZONE })).toMatchObject({
            current: 0,
            longest: 0,
            held: 0,
        });
    });
});
