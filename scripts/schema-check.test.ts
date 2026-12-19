import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { derivedColumn, problems, readMigrations, ROOT, TABLES, tablesIn } from "./schema-check.ts";

const schema = readFileSync(join(ROOT, "packages/db/src/schema.ts"), "utf8");
const sql = readMigrations();

describe("schema-check", () => {
    it("passes on the repo's migrations", () => {
        expect(problems({ sql, schema })).toEqual([]);
    });

    it("reads every table and its columns, partitions left out", () => {
        const tables = tablesIn(sql);
        expect(tables.map((t) => t.name).sort()).toEqual([...TABLES].sort());
        expect(tables.find((t) => t.name === "answers")?.columns).toEqual([
            "match_id",
            "seat",
            "idx",
            "template",
            "ms",
            "wrong",
            "value",
        ]);
    });

    it("fails on a table outside plan.md and a name that isn't one lowercase word", () => {
        const extra = `${sql}\nCREATE TABLE "ghosts" (\n\t"id" uuid\n);\nCREATE TABLE "match_logs" (\n\t"id" uuid\n);`;
        const found = problems({ sql: extra, schema });
        expect(found).toContain(`table "ghosts" is not in plan.md's list`);
        expect(found).toContain(`table "match_logs" is not a single lowercase word`);
    });

    it("fails on a stored derived value", () => {
        const added = `${sql}\nALTER TABLE "players" ADD COLUMN "xp" integer;\nALTER TABLE "members" ADD COLUMN "points" integer;`;
        const found = problems({ sql: added, schema });
        expect(found).toContain("players.xp looks like a derived value; compute it instead");
        expect(found).toContain("members.points looks like a derived value; compute it instead");
    });

    it("allows the four kept values and nothing like them elsewhere", () => {
        expect(derivedColumn("seats", "result")).toBe(false);
        expect(derivedColumn("seats", "rating_after")).toBe(false);
        expect(derivedColumn("ratings", "rating")).toBe(false);
        expect(derivedColumn("members", "move")).toBe(false);
        expect(derivedColumn("players", "rating")).toBe(true);
        expect(derivedColumn("plays", "result")).toBe(true);
        expect(derivedColumn("players", "is_pro")).toBe(true);
        expect(derivedColumn("players", "current_streak")).toBe(true);
        expect(derivedColumn("members", "rank")).toBe(true);
        expect(derivedColumn("players", "held_until")).toBe(true);
    });

    it("fails when a plan.md table goes missing or Drizzle and SQL disagree", () => {
        const dropped = `${sql}\nDROP TABLE "outages";`;
        const found = problems({ sql: dropped, schema });
        expect(found).toContain(`table "outages" from plan.md is missing`);
        expect(found.some((p) => p.startsWith("schema.ts declares"))).toBe(true);
    });
});
