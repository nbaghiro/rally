// A local stand-in for Neon's SQL-over-HTTP endpoint. It speaks the request and reply shapes the
// serverless driver uses (one query, or a batch run as one transaction, with raw text values in
// array rows) and runs them on a real Postgres through `pg`, so the HTTP driver's code path is
// tested without calling Neon.
import pg from "pg";

type Query = { query: string; params?: unknown[] };

type Reply = {
    command: string;
    rowCount: number | null;
    fields: { name: string; dataTypeID: number }[];
    rows: unknown[][];
};

const RAW = { getTypeParser: () => (value: string) => value };

function reply(result: pg.QueryArrayResult): Reply {
    return {
        command: result.command,
        rowCount: result.rowCount,
        fields: result.fields.map((field) => ({ name: field.name, dataTypeID: field.dataTypeID })),
        rows: result.rows,
    };
}

/** A fetch function that answers the serverless driver from the given Postgres. */
export function neonHttpStandIn(connectionString: string): typeof fetch {
    return async (_input, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as Query | { queries: Query[] };
        const client = new pg.Client({ connectionString, types: RAW });
        await client.connect();
        const run = async (query: Query) =>
            reply(
                await client.query<unknown[]>({
                    text: query.query,
                    values: query.params ?? [],
                    rowMode: "array",
                }),
            );
        try {
            if ("queries" in body) {
                await client.query("begin");
                const results: Reply[] = [];
                for (const query of body.queries) results.push(await run(query));
                await client.query("commit");
                return Response.json({ results });
            }
            return Response.json(await run(body));
        } catch (error) {
            await client.query("rollback").catch(() => undefined);
            const message = error instanceof Error ? error.message : String(error);
            const code = (error as { code?: string }).code;
            return Response.json({ message, code }, { status: 400 });
        } finally {
            await client.end();
        }
    };
}
