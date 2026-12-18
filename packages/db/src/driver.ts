// The database seam. The Worker and its objects reach Postgres either through Hyperdrive with `pg`
// (the default) or through Neon's serverless driver over HTTP (the fallback, which needs only
// fetch). Both run a list of statements as one transaction, so writes are shaped as a batch and
// never as an interactive transaction: the HTTP driver can't hold one open across round trips.
import { neon, neonConfig } from "@neondatabase/serverless";
import pg from "pg";

export type Statement = { text: string; values?: unknown[] };

export type Result = { rows: Record<string, unknown>[]; rowCount: number };

export type DriverName = "pg" | "http";

export type Driver = {
    name: DriverName;
    query(statement: Statement): Promise<Result>;
    /** Runs every statement in one transaction and returns each one's result, in order. */
    transaction(statements: Statement[]): Promise<Result[]>;
    close(): Promise<void>;
};

export const DRIVERS: readonly DriverName[] = ["pg", "http"];

export function driverName(value: string | undefined): DriverName {
    const name = value?.trim() || "pg";
    const found = DRIVERS.find((driver) => driver === name);
    if (!found) throw new Error(`DATABASE_DRIVER must be one of ${DRIVERS.join(", ")}.`);
    return found;
}

/**
 * Hyperdrive with `pg`: one client per call, as Cloudflare advises, because Hyperdrive keeps the
 * pool. On Node the same code talks to Postgres directly.
 */
export function pgDriver(connectionString: string): Driver {
    const open = async () => {
        const client = new pg.Client({ connectionString });
        await client.connect();
        return client;
    };
    const shape = (result: pg.QueryResult): Result => ({
        rows: result.rows as Record<string, unknown>[],
        rowCount: result.rowCount ?? 0,
    });
    return {
        name: "pg",
        async query(statement) {
            const client = await open();
            try {
                return shape(await client.query(statement.text, statement.values ?? []));
            } finally {
                await client.end();
            }
        },
        async transaction(statements) {
            const client = await open();
            try {
                await client.query("begin");
                const results: Result[] = [];
                for (const statement of statements) {
                    results.push(shape(await client.query(statement.text, statement.values ?? [])));
                }
                await client.query("commit");
                return results;
            } catch (error) {
                await client.query("rollback").catch(() => undefined);
                throw error;
            } finally {
                await client.end();
            }
        },
        async close() {},
    };
}

export type HttpOptions = {
    /** Replaces the network call, for the local stand-in. Global to the serverless driver. */
    fetch?: typeof fetch;
};

/** Neon's serverless driver over HTTP, with the pooled connection string. */
export function httpDriver(connectionString: string, options: HttpOptions = {}): Driver {
    if (options.fetch) neonConfig.fetchFunction = options.fetch;
    const sql = neon(connectionString, { fullResults: true });
    const shape = (result: { rows: unknown[]; rowCount: number | null }): Result => ({
        rows: result.rows as Record<string, unknown>[],
        rowCount: result.rowCount ?? 0,
    });
    return {
        name: "http",
        async query(statement) {
            return shape(await sql.query(statement.text, statement.values ?? []));
        },
        async transaction(statements) {
            const results = await sql.transaction(
                statements.map((statement) => sql.query(statement.text, statement.values ?? [])),
            );
            return results.map(shape);
        },
        async close() {},
    };
}
