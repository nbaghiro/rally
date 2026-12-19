import { describe, expect, it } from "vitest";

import { ageBand, ageOn, bornDate, bornValid, teenPrivacyOpen } from "./age.ts";

describe("age gate", () => {
    it("counts age from the end of the birth month", () => {
        expect(ageOn("2013-12", "2026-12-18")).toBe(12);
        expect(ageOn("2013-12", "2026-12-31")).toBe(12);
        expect(ageOn("2013-12", "2027-01-01")).toBe(13);
        expect(ageOn("2013-11-01", "2026-12-01")).toBe(13);
    });

    it("blocks under 13 and marks 13 to 17 as teens", () => {
        expect(ageBand("2014-06", "2026-12-18")).toBe("under13");
        expect(ageBand("2013-06", "2026-12-18")).toBe("teen");
        expect(ageBand("2009-01", "2026-12-18")).toBe("teen");
        expect(ageBand("2008-11", "2026-12-18")).toBe("adult");
    });

    it("opens the teen privacy settings at 16", () => {
        expect(teenPrivacyOpen("2011-01", "2026-12-18")).toBe(false);
        expect(teenPrivacyOpen("2010-11", "2026-12-18")).toBe(true);
    });

    it("refuses future and implausible birth months", () => {
        expect(bornValid("2027-01", "2026-12-18")).toBe(false);
        expect(bornValid("1890-01", "2026-12-18")).toBe(false);
        expect(bornValid("1990-13", "2026-12-18")).toBe(false);
        expect(bornValid("1990-05", "2026-12-18")).toBe(true);
    });

    it("stores the first of the month", () => {
        expect(bornDate("2001-04")).toBe("2001-04-01");
    });
});
