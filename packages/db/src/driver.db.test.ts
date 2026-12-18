import { randomBytes } from "node:crypto";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { httpDriver, pgDriver, type Driver } from "./driver.ts";
import { neonHttpStandIn } from "./neon-http-stand-in.ts";

const server = new URL(process.env.TEST_DATABASE_URL ?? "");
const name = `rally_test_${process.pid}_${randomBytes(3).toString("hex")}`;
const target = new URL(server);
target.pathname = `/${name}`;

async function onServer(sql: string): Promise<void> {
    const client = new pg.Client({ connectionString: server.toString() });
    await client.connect();
    try {
        await client.query(sql);
    } finally {
        await client.end();
    }
}

beforeAll(async () => {
    await onServer(`create database ${name}`);
    await pgDriver(target.toString()).query({
        text: "create table probe (id text primary key, n integer not null)",
    });
});
afterAll(() => onServer(`drop database if exists ${name} with (force)`));

const drivers: [string, () => Driver][] = [
    ["pg", () => pgDriver(target.toString())],
    ["http", () => httpDriver(target.toString(), { fetch: neonHttpStandIn(target.toString()) })],
];

describe.each(drivers)("the %s driver", (label, make) => {
    it("writes once with on conflict do nothing", async () => {
        const db = make();
        const insert = {
            text: "insert into probe (id, n) values ($1, $2) on conflict do nothing",
            values: [`${label}-1`, 7],
        };
        const [first, second] = await db.transaction([insert, insert]);
        expect(first?.rowCount).toBe(1);
        expect(second?.rowCount).toBe(0);
        const { rows } = await db.query({
            text: "select n from probe where id = $1",
            values: [`${label}-1`],
        });
        expect(rows).toEqual([{ n: 7 }]);
    });

    it("rolls the whole batch back when one statement fails", async () => {
        const db = make();
        await expect(
            db.transaction([
                { text: "insert into probe (id, n) values ($1, 1)", values: [`${label}-2`] },
                { text: "insert into probe (id, n) values ($1, null)", values: [`${label}-3`] },
            ]),
        ).rejects.toThrow(/null/);
        const { rowCount } = await db.query({
            text: "select 1 from probe where id = $1",
            values: [`${label}-2`],
        });
        expect(rowCount).toBe(0);
    });
});
