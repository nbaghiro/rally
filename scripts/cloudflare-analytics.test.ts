import { describe, expect, it } from "vitest";

import { analyticsStandIn, namespaces, usage } from "./cloudflare-analytics.ts";

describe("Cloudflare analytics", () => {
    it("finds the namespaces and turns active time into GB-seconds", async () => {
        const fetch = analyticsStandIn(
            "rally-spike",
            new Map([["AlarmDuel", { activeMicros: 8_000_000, cpuMicros: 40_000, messages: 12 }]]),
        );
        const analytics = { account: "a", token: "t", fetch };
        const ids = await namespaces(analytics, "rally-spike");
        const id = ids.get("AlarmDuel") ?? "";
        const used = await usage(analytics, id, "AlarmDuel", {
            start: new Date(),
            end: new Date(),
        });
        expect(used.activeSeconds).toBe(8);
        expect(used.gbSeconds).toBe(1);
        expect(used.cpuSeconds).toBeCloseTo(0.04);
        expect(used.requests).toBe(12);
    });
});
