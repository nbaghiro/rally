// Holds the database to plan.md's minimal schema. Part of `pnpm check`. It reads the SQL
// migrations (what Postgres actually gets) and the Drizzle schema, and fails if:
// - a table isn't one of plan.md's 23 v1 tables, or one of them is missing;
// - a table, view or materialized view name isn't a single lowercase word;
// - a column's name says it stores a derived value (a score, count, total, streak, rank,
//   division, XP, level, points, place, Pro or hold state and the like), apart from the four
//   things plan.md keeps on purpose: the `ratings` cache, `seats.result` with the rating facts
//   at match time, `answers.template` and `members.move`.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const ROOT = join(import.meta.dirname, "..");
const MIGRATIONS = join(ROOT, "packages/db/migrations");
const SCHEMA = join(ROOT, "packages/db/src/schema.ts");

export const TABLES = [
    "players",
    "names",
    "devices",
    "matches",
    "seats",
    "answers",
    "ratings",
    "puzzles",
    "plays",
    "drills",
    "days",
    "outages",
    "leagues",
    "members",
    "friends",
    "blocks",
    "purchases",
    "pushes",
    "reports",
    "sanctions",
    "staff",
    "audits",
    "events",
] as const;

/** Words that, as part of a column name, mean the column holds something computed. */
export const DERIVED = new Set([
    "score",
    "scores",
    "total",
    "totals",
    "sum",
    "count",
    "counts",
    "number",
    "streak",
    "streaks",
    "longest",
    "freeze",
    "freezes",
    "frozen",
    "rank",
    "ranks",
    "ranking",
    "division",
    "divisions",
    "xp",
    "level",
    "levels",
    "points",
    "point",
    "place",
    "places",
    "placing",
    "standing",
    "standings",
    "pro",
    "premium",
    "subscribed",
    "trialling",
    "status",
    "state",
    "active",
    "held",
    "banned",
    "restricted",
    "games",
    "wins",
    "won",
    "losses",
    "lost",
    "draws",
    "peak",
    "uses",
    "solved",
    "steps",
    "percentile",
    "median",
    "average",
    "avg",
    "accuracy",
    "elo",
    "mmr",
    "result",
    "rating",
    "move",
    "provisional",
    "weakness",
]);

/** plan.md's four justified exceptions. */
export const KEPT: Record<string, "all" | readonly string[]> = {
    ratings: "all",
    seats: ["result", "rating", "deviation", "rating_after", "deviation_after", "volatility_after"],
    answers: ["template"],
    members: ["move"],
};

export type Table = { name: string; columns: string[] };

const WORD = /^[a-z]+$/;

/** Tables and their columns from migration SQL, ignoring the monthly partitions. */
export function tablesIn(sql: string): Table[] {
    const tables = new Map<string, string[]>();
    for (const match of sql.matchAll(
        /CREATE TABLE (?:IF NOT EXISTS )?"?(\w+)"? \(([\s\S]*?)\n\)/gi,
    )) {
        const name = match[1] ?? "";
        const columns = [...(match[2] ?? "").matchAll(/^\s*"(\w+)"\s/gm)].map((m) => m[1] ?? "");
        tables.set(name, columns);
    }
    for (const match of sql.matchAll(
        /ALTER TABLE "?(\w+)"? ADD COLUMN (?:IF NOT EXISTS )?"?(\w+)"?/gi,
    )) {
        tables.get(match[1] ?? "")?.push(match[2] ?? "");
    }
    for (const match of sql.matchAll(
        /ALTER TABLE "?(\w+)"? DROP COLUMN (?:IF EXISTS )?"?(\w+)"?/gi,
    )) {
        const columns = tables.get(match[1] ?? "");
        if (columns)
            tables.set(
                match[1] ?? "",
                columns.filter((c) => c !== match[2]),
            );
    }
    for (const match of sql.matchAll(/DROP TABLE (?:IF EXISTS )?"?(\w+)"?/gi)) {
        if (!/%/.test(match[0])) tables.delete(match[1] ?? "");
    }
    return [...tables].map(([name, columns]) => ({ name, columns }));
}

/** Views and materialized views created by the migrations. */
export function viewsIn(sql: string): string[] {
    return [...sql.matchAll(/CREATE (?:OR REPLACE )?(?:MATERIALIZED )?VIEW "?(\w+)"?/gi)].map(
        (m) => m[1] ?? "",
    );
}

/** Table names declared with pgTable() in the Drizzle schema. */
export function drizzleTables(source: string): string[] {
    return [...source.matchAll(/pgTable\(\s*"(\w+)"/g)].map((m) => m[1] ?? "");
}

export function derivedColumn(table: string, column: string): boolean {
    const kept = KEPT[table];
    if (kept === "all" || kept?.includes(column)) return false;
    return column.split("_").some((word) => DERIVED.has(word));
}

export function problems(input: { sql: string; schema: string }): string[] {
    const found: string[] = [];
    const tables = tablesIn(input.sql);
    const allowed = new Set<string>(TABLES);
    const names = new Set(tables.map((t) => t.name));
    for (const table of tables) {
        if (!WORD.test(table.name)) {
            found.push(`table "${table.name}" is not a single lowercase word`);
        }
        if (!allowed.has(table.name)) found.push(`table "${table.name}" is not in plan.md's list`);
        for (const column of table.columns) {
            if (derivedColumn(table.name, column)) {
                found.push(
                    `${table.name}.${column} looks like a derived value; compute it instead`,
                );
            }
        }
    }
    for (const name of TABLES) {
        if (!names.has(name)) found.push(`table "${name}" from plan.md is missing`);
    }
    for (const view of viewsIn(input.sql)) {
        if (!WORD.test(view)) found.push(`view "${view}" is not a single lowercase word`);
        if (allowed.has(view)) found.push(`view "${view}" has a table's name`);
    }
    const declared = drizzleTables(input.schema).sort();
    const created = [...names].sort();
    if (declared.join() !== created.join()) {
        found.push(
            `schema.ts declares ${declared.join(", ")} but the migrations create ${created.join(", ")}`,
        );
    }
    return found;
}

export function readMigrations(): string {
    return readdirSync(MIGRATIONS)
        .filter((file) => file.endsWith(".sql"))
        .sort()
        .map((file) => readFileSync(join(MIGRATIONS, file), "utf8"))
        .join("\n");
}

if (import.meta.main) {
    const found = problems({ sql: readMigrations(), schema: readFileSync(SCHEMA, "utf8") });
    if (found.length > 0) {
        process.stderr.write(`The schema has drifted from plan.md:\n${found.join("\n")}\n`);
        process.exit(1);
    }
    process.stdout.write(`Schema: the ${TABLES.length} tables in plan.md, facts only.\n`);
}
