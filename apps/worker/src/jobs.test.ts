import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CRONS, jobFor } from "./jobs.ts";

describe("jobs", () => {
    it("matches the crons in wrangler.jsonc", () => {
        const config = readFileSync(join(import.meta.dirname, "..", "wrangler.jsonc"), "utf8");
        const crons = /"crons":\s*\[([^\]]*)\]/.exec(config)?.[1] ?? "";
        const listed = [...crons.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
        expect(listed.sort()).toEqual(Object.values(CRONS).sort());
    });

    it("names the job for each schedule and refuses others", () => {
        expect(jobFor("*/10 * * * *")).toBe("ghosts");
        expect(() => jobFor("* * * * *")).toThrow();
    });
});
