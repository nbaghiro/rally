import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { testDatabase, type TestDatabase } from "./fixtures.ts";
import { matchId } from "./matches.ts";
import { migrateDatabase } from "./migrate.ts";

const TABLES = [
    "answers",
    "audits",
    "blocks",
    "days",
    "devices",
    "drills",
    "events",
    "friends",
    "leagues",
    "matches",
    "members",
    "names",
    "outages",
    "players",
    "plays",
    "purchases",
    "pushes",
    "puzzles",
    "ratings",
    "reports",
    "sanctions",
    "seats",
    "staff",
];

let t: TestDatabase;

beforeAll(async () => {
    t = await testDatabase(0);
});
afterAll(() => t.drop());

describe("migrations", () => {
    it("run from empty and again without changes", async () => {
        await migrateDatabase(t.url);
        const { rows } = await t.db.query({
            text: "select 'Rally'::citext = 'rally'::citext as equal",
        });
        expect(rows[0]?.equal).toBe(true);
    });

    it("create exactly the 23 v1 tables, with answers and events partitioned", async () => {
        const { rows } = await t.db.query({
            text: `select c.relname, c.relkind from pg_class c
                join pg_namespace n on n.oid = c.relnamespace
                where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relispartition
                order by c.relname`,
        });
        expect(rows.map((r) => r.relname)).toEqual(TABLES);
        const partitioned = rows.filter((r) => r.relkind === "p").map((r) => r.relname);
        expect(partitioned).toEqual(["answers", "events"]);
    });

    it("create the views and materialized views", async () => {
        const { rows } = await t.db.query({
            text: `select relname, relkind from pg_class c join pg_namespace n on n.oid = c.relnamespace
                where n.nspname = 'public' and relkind in ('v', 'm') order by relname`,
        });
        expect(rows.map((r) => `${r.relname}:${r.relkind}`)).toEqual([
            "aborts:v",
            "boards:v",
            "floors:m",
            "games:v",
            "ghosts:m",
            "holds:v",
            "pro:v",
            "rivals:v",
            "scores:v",
            "usuals:v",
        ]);
    });

    it("make partitions for months around now, and more on request", async () => {
        const { rows } = await t.db.query({
            text: `select count(*)::integer as n from pg_inherits where inhparent = 'answers'::regclass`,
        });
        expect(rows[0]?.n).toBe(7);
        await t.db.query({ text: "select make_partitions('2025-01-15')" });
        await t.db.query({ text: "select make_partitions('2025-01-01')" });
        const { rows: names } = await t.db.query({
            text: `select relname from pg_class where relname in ('answers_2025_01', 'events_2025_01')`,
        });
        expect(names).toHaveLength(2);
    });

    it("route a match's answers to the partition for its month by the uuidv7 time", async () => {
        const at = Date.UTC(2025, 0, 31, 23, 59, 59);
        const id = matchId(at);
        const { rows } = await t.db.query({
            text: `select $1::uuid >= uuidv7_floor('2025-01-01T00:00:00Z')
                    and $1::uuid < uuidv7_floor('2025-02-01T00:00:00Z') as inside`,
            values: [id],
        });
        expect(rows[0]?.inside).toBe(true);
    });

    it("drop only whole months before the cut-off", async () => {
        const { rows } = await t.db.query({
            text: "select drop_partitions('answers', '2025-02-01') as dropped",
        });
        expect(rows[0]?.dropped).toBe(1);
        await expect(
            t.db.query({ text: "select drop_partitions('players', '2025-02-01')" }),
        ).rejects.toThrow(/only handles/);
    });

    it("mint uuidv7 match ids that sort by time", () => {
        const early = matchId(Date.UTC(2026, 0, 1));
        const late = matchId(Date.UTC(2026, 0, 1, 0, 0, 0, 1));
        expect(early < late).toBe(true);
        expect(early[14]).toBe("7");
    });
});
