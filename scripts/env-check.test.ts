import { describe, expect, it } from "vitest";

import { bindingsIn, listedIn, problems, readsIn, unsafeValue } from "./env-check.ts";

describe("env-check", () => {
    it("finds Node, Vite and Worker reads", () => {
        const text = [
            "process.env.DATABASE_URL",
            'process.env["SITE_URL"]',
            "import.meta.env.VITE_API_URL",
            "c.env.RALLY_STAND_INS",
            "vars.NEON_AUTH_BASE_URL",
            "process.env.lowercase",
        ].join("\n");
        expect(readsIn(text).sort()).toEqual([
            "DATABASE_URL",
            "NEON_AUTH_BASE_URL",
            "RALLY_STAND_INS",
            "SITE_URL",
            "VITE_API_URL",
        ]);
    });

    it("reads example lines and skips comments", () => {
        const listed = listedIn("# A comment\nSITE_URL=http://rally.localhost\n\nEMPTY=\n");
        expect([...listed.keys()]).toEqual(["SITE_URL", "EMPTY"]);
    });

    it("allows only empty or local values for secrets", () => {
        expect(unsafeValue("RESEND_API_KEY", "")).toBe(false);
        expect(unsafeValue("REVENUECAT_WEBHOOK_AUTH", "rally-local-revenuecat")).toBe(false);
        expect(unsafeValue("RESEND_API_KEY", "re_live_abc")).toBe(true);
        expect(unsafeValue("SITE_URL", "https://rally.app")).toBe(false);
    });

    it("knows wrangler bindings and vars", () => {
        const wrangler = `{ "vars": { "RALLY_ENV": "development" }, "r2_buckets": [{ "binding": "LOGS" }],
            "durable_objects": { "bindings": [{ "name": "PLAYER", "class_name": "Player" }] } }`;
        expect(bindingsIn(wrangler).sort()).toEqual(["LOGS", "PLAYER", "RALLY_ENV"]);
    });

    it("finds nothing out of step in the repo", () => {
        expect(problems()).toEqual([]);
    });
});
