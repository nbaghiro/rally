import { describe, expect, it } from "vitest";

import {
    LIST_PRICE_CENTS,
    PLANS,
    TRIAL_DAYS,
    usd,
    yearlyPerMonthCents,
    yearlySavingPercent,
} from "./plans.ts";

describe("Pro plans", () => {
    it("lists the yearly plan first", () => {
        expect(PLANS[0]).toBe("yearly");
    });

    it("formats list prices as dollars", () => {
        expect(usd(LIST_PRICE_CENTS.monthly)).toBe("$5.99");
        expect(usd(LIST_PRICE_CENTS.yearly)).toBe("$39.99");
    });

    it("spreads the yearly price over 12 months", () => {
        expect(usd(yearlyPerMonthCents())).toBe("$3.33");
    });

    it("works out the yearly saving", () => {
        expect(yearlySavingPercent()).toBe(44);
    });

    it("offers a week's trial", () => {
        expect(TRIAL_DAYS).toBe(7);
    });
});
