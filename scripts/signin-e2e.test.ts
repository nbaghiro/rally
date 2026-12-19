import { describe, expect, it } from "vitest";

import { platformsFrom, SIGNIN_FLOWS } from "./signin-e2e.ts";

describe("signin-e2e", () => {
    it("runs every platform unless told otherwise", () => {
        expect(platformsFrom(undefined)).toEqual(["ios", "android", "web"]);
        expect(platformsFrom("web, ios")).toEqual(["web", "ios"]);
    });

    it("refuses a platform it doesn't know", () => {
        expect(() => platformsFrom("ios,windows")).toThrow("Unknown platform: windows.");
    });

    it("runs one flow per sign-in method", () => {
        expect(SIGNIN_FLOWS).toHaveLength(3);
    });
});
