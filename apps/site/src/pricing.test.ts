import { describe, expect, it } from "vitest";

import { FREE, planViews, PRO, TRIAL } from "./pricing.ts";

describe("pricing", () => {
    it("shows the yearly plan first, then monthly, at the list prices", () => {
        expect(planViews()).toEqual([
            {
                plan: "yearly",
                label: "Yearly",
                price: "$39.99",
                per: "per year, about $3.33 a month",
            },
            { plan: "monthly", label: "Monthly", price: "$5.99", per: "per month" },
        ]);
    });

    it("takes the room sizes from the contract", () => {
        expect(FREE).toContain("Friends, and rooms for up to 4 players");
        expect(PRO).toContain("Rooms for up to 8 players with custom settings");
    });

    it("states the trial length and where to cancel", () => {
        expect(TRIAL).toMatch(/^7-day free trial/);
        expect(TRIAL).toContain("Cancel in your store settings");
    });
});
