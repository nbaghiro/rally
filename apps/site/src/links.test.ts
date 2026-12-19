import { describe, expect, it } from "vitest";

import { mailto, PAGES, setting, stores } from "./links.ts";

describe("links", () => {
    it("treats blank settings as unset", () => {
        expect(setting("  ")).toBeNull();
        expect(setting(undefined)).toBeNull();
        expect(setting(" 123 ")).toBe("123");
    });

    it("links the App Store badge only once the listing's id is set", () => {
        expect(stores(null, "app.rally.duels").appStore).toBeNull();
        expect(stores("not-an-id", "app.rally.duels").appStore).toBeNull();
        expect(stores("6740000000", "app.rally.duels").appStore).toBe(
            "https://apps.apple.com/app/id6740000000",
        );
    });

    it("links Google Play by package name", () => {
        expect(stores(null, "app.rally.duels").play).toBe(
            "https://play.google.com/store/apps/details?id=app.rally.duels",
        );
    });

    it("builds mail links with an encoded subject", () => {
        expect(mailto("a@b.c", "Delete my account")).toBe(
            "mailto:a@b.c?subject=Delete%20my%20account",
        );
    });

    it("lists the policy pages the app links to", () => {
        for (const path of ["/terms/", "/privacy/", "/community/", "/fair-play/"]) {
            expect(PAGES).toContain(path);
        }
    });
});
