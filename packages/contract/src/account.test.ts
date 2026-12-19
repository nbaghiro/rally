import { describe, expect, it } from "vitest";

import { MePatch, Settings, SignUp } from "./account.ts";

describe("settings", () => {
    it("fills every default from an empty object, as a new guest's row has", () => {
        const settings = Settings.parse({});
        expect(settings.keypad).toEqual({ hand: "right", layout: "phone", size: "standard" });
        expect(settings.palette).toBe("orange");
        expect(settings.privacy.challenges).toBe("everyone");
        expect(settings.notifications.streakAt).toBe("20:00");
        expect(settings.notifications.daily).toBe(false);
    });

    it("keeps stored choices and fills the rest", () => {
        const settings = Settings.parse({ keypad: { hand: "left" }, palette: "blue" });
        expect(settings.keypad).toEqual({ hand: "left", layout: "phone", size: "standard" });
        expect(settings.palette).toBe("blue");
    });

    it("refuses invalid reminder times", () => {
        expect(Settings.safeParse({ notifications: { streakAt: "24:00" } }).success).toBe(false);
    });
});

describe("profile changes", () => {
    it("accepts a partial change without filling defaults into it", () => {
        const patch = MePatch.parse({ settings: { privacy: { findable: false } } });
        expect(patch).toEqual({ settings: { privacy: { findable: false } } });
    });

    it("takes the birth month at sign-up as year and month only", () => {
        const base = {
            session: "opaque-session-token",
            username: "amara_o",
            timezone: "Europe/London",
        };
        expect(SignUp.safeParse({ ...base, born: "2008-04" }).success).toBe(true);
        expect(SignUp.parse({ ...base, born: "2008-04" }).country).toBeNull();
        expect(SignUp.safeParse({ ...base, born: "2008-04-12" }).success).toBe(false);
        expect(SignUp.safeParse({ ...base, born: "2008-13" }).success).toBe(false);
        expect(MePatch.safeParse({ born: "2008-04" }).success).toBe(false);
    });

    it("refuses an empty change", () => {
        expect(MePatch.safeParse({}).success).toBe(false);
    });
});
