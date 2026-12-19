import { describe, expect, it } from "vitest";

import { type Route, ROUTES } from "./routes.ts";

describe("routes", () => {
    const entries = Object.entries(ROUTES) as [string, Route][];

    it("lists each route once, under /v1, with a known method", () => {
        for (const [key] of entries) {
            expect(key, key).toMatch(/^(GET|POST|PUT|PATCH|DELETE) \/v1\/[a-zA-Z/:-]*$/);
        }
    });

    it("gives bodies only to methods that send one", () => {
        for (const [key, route] of entries) {
            if (key.startsWith("GET ")) expect(route.body, key).toBeUndefined();
            if (route.socket) expect(key.startsWith("GET "), key).toBe(true);
        }
    });

    it("keeps webhooks and sign-in open to callers without a player token", () => {
        expect(ROUTES["POST /v1/auth/neon/webhook"].auth).toBe("webhook");
        expect(ROUTES["POST /v1/purchases/webhook"].auth).toBe("webhook");
        expect(ROUTES["POST /v1/auth/guest"].auth).toBe("none");
    });

    it("needs an account for everything a guest can't do", () => {
        for (const key of [
            "GET /v1/friends",
            "GET /v1/league",
            "POST /v1/rooms",
            "GET /v1/rooms/:code",
            "PATCH /v1/me",
        ] as const) {
            expect(ROUTES[key].auth, key).toBe("account");
        }
    });
});
