import { describe, expect, it } from "vitest";

import { type Route, hrefFor, parseRoute } from "./route.ts";

describe("routes", () => {
    it("round-trips every page through the hash", () => {
        const routes: Route[] = [
            { page: "players", q: "" },
            { page: "players", q: "ada lovelace" },
            { page: "player", id: "0193f9a2-7c1e-7000-8000-000000000001" },
            { page: "match", id: "0193f9a2-7c1e-7000-8000-0000000000aa" },
            { page: "holds" },
            { page: "reports", status: "open" },
            { page: "reports", status: "closed" },
            { page: "schedule" },
            { page: "health" },
            { page: "config" },
        ];
        for (const route of routes) expect(parseRoute(hrefFor(route))).toEqual(route);
    });

    it("falls back to the player search", () => {
        expect(parseRoute("#/nowhere")).toEqual({ page: "players", q: "" });
        expect(parseRoute("")).toEqual({ page: "players", q: "" });
    });
});
