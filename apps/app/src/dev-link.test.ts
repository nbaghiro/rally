import { describe, expect, it } from "vitest";

import { parseClock, parseDevLink } from "./dev-link.ts";

describe("parseDevLink", () => {
    it("reads an account, preferences and a screen", () => {
        const link = parseDevLink({
            as: "amara",
            open: "/daily",
            palette: "blue",
            hand: "left",
            layout: "calculator",
            size: "large",
            motion: "on",
        });
        expect(link.as).toBe("amara");
        expect(link.open).toBe("/daily");
        expect(link.prefs).toEqual({
            reducedMotion: "on",
            palette: "blue",
            hand: "left",
            layout: "calculator",
            size: "large",
        });
        expect(link.unknown).toEqual([]);
    });

    it("reads a bot with its options", () => {
        const link = parseDevLink({ bot: "queue", mode: "reach", rated: "0", rating: "1500" });
        expect(link.bot).toEqual({ action: "queue", mode: "reach", rated: false, rating: 1500 });
    });

    it("reads the clock, a job and a Pro event", () => {
        const link = parseDevLink({ clock: "+1d", job: "nightly", pro: "trial" });
        expect(link.clock).toEqual({ advanceMs: 86_400_000 });
        expect(link.job).toBe("nightly");
        expect(link.pro).toBe("trial");
    });

    it("reports what it doesn't understand", () => {
        const link = parseDevLink({ as: "nobody", job: "weekly", colour: "red", open: "daily" });
        expect(link.as).toBeNull();
        expect(link.job).toBeNull();
        expect(link.open).toBeNull();
        expect(link.unknown.sort()).toEqual(["as=nobody", "colour", "job=weekly", "open=daily"]);
    });
});

describe("parseClock", () => {
    it("reads resets, steps and times", () => {
        expect(parseClock("reset")).toEqual({ offsetMs: 0 });
        expect(parseClock("+2h")).toEqual({ advanceMs: 7_200_000 });
        expect(parseClock("2027-01-04T09:00:00Z")).toEqual({ at: "2027-01-04T09:00:00.000Z" });
        expect(parseClock("soon")).toBeNull();
    });
});
