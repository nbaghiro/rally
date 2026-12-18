import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

import { databaseUrl } from "./connection.ts";

export const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");

/** Applies every migration in packages/db/migrations that hasn't run yet. */
export async function migrateDatabase(url: string): Promise<void> {
    const pool = new pg.Pool({ connectionString: url, max: 1 });
    try {
        await migrate(drizzle(pool), { migrationsFolder: MIGRATIONS });
    } finally {
        await pool.end();
    }
}

if (import.meta.main) {
    const url = databaseUrl(process.env.DATABASE_URL);
    await migrateDatabase(url);
    const { host, pathname } = new URL(url);
    process.stdout.write(`Migrated ${host}${pathname}\n`);
}
