import { describe, expect, it } from "vitest";

import { webAllows } from "./web-player.ts";

describe("webAllows", () => {
    it("allows the guest duel path", () => {
        for (const path of ["/", "/search", "/duel/abc", "/results/abc", "/save", "/practice"]) {
            expect(webAllows(path)).toBe(true);
        }
    });

    it("reads paths with the /play base the router reports on the web", () => {
        expect(webAllows("/play")).toBe(true);
        expect(webAllows("/play/search")).toBe(true);
        expect(webAllows("/play/lobby")).toBe(false);
        expect(webAllows("/player")).toBe(false);
    });

    it("allows sign-in and the dev links", () => {
        for (const path of ["/sign-in", "/sign-in-email", "/sign-up", "/auth", "/dev", "/dev/"]) {
            expect(webAllows(path)).toBe(true);
        }
    });

    it("keeps the rest of the app in the apps", () => {
        for (const path of [
            "/lobby",
            "/daily",
            "/league",
            "/friends",
            "/you",
            "/settings",
            "/room/AB12",
            "/u/amara_o",
            "/duel",
        ]) {
            expect(webAllows(path)).toBe(false);
        }
    });
});
