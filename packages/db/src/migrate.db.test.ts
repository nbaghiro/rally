import { randomBytes } from "node:crypto";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { migrateDatabase } from "./migrate.ts";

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

beforeAll(() => onServer(`create database ${name}`));
afterAll(() => onServer(`drop database if exists ${name} with (force)`));

describe("migrations", () => {
    it("run from empty and again without changes", async () => {
        await migrateDatabase(target.toString());
        await migrateDatabase(target.toString());
        const client = new pg.Client({ connectionString: target.toString() });
        await client.connect();
        try {
            const { rows } = await client.query<{ equal: boolean }>(
                "select 'Rally'::citext = 'rally'::citext as equal",
            );
            expect(rows[0]?.equal).toBe(true);
        } finally {
            await client.end();
        }
    });
});
