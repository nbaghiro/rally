// `pnpm stack`: the test stack the e2e suites run against, apart from the dev servers and their
// data. A fresh migrated database on the Docker Postgres server (dropped on exit) with one
// beginner-band ghost, the fakes on 19509 and the Worker with its objects on 19501 (inspector
// 19510), stand-ins on, object storage under .tmp/stack. Mailpit is the dev one on 9506; every suite uses its own addresses. The Worker
// serves whatever `pnpm build:assets` put in apps/worker/public, the web player included.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";

import { addPlayer, addRatedGames, testDatabase } from "@rally/db/fixtures";
import { refreshGhosts } from "@rally/db/ghosts";

export const STACK = { worker: 19501, inspector: 19510, fakes: 19509 } as const;

const ROOT = join(import.meta.dirname, "..");
const STATE = join(ROOT, ".tmp/stack");

export const STACK_URL = `http://localhost:${STACK.worker}`;
export const STACK_DATABASE = join(STATE, "database-url");

function free(port: number): Promise<boolean> {
    return new Promise((resolve) => {
        const server = createServer();
        server.once("error", () => resolve(false));
        server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
    });
}

async function waitFor(url: string, child: ChildProcess, ms = 90_000): Promise<void> {
    const until = Date.now() + ms;
    while (Date.now() < until) {
        if (child.exitCode !== null) throw new Error(`${url} stopped before it answered.`);
        const ok = await fetch(url)
            .then((reply) => reply.ok)
            .catch(() => false);
        if (ok) return;
        await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw new Error(`${url} didn't answer within ${ms / 1000} s.`);
}

export type Stack = { url: string; stop(): Promise<void> };

export async function startStack(log: (line: string) => void = () => undefined): Promise<Stack> {
    for (const [name, port] of Object.entries(STACK)) {
        if (!(await free(port))) throw new Error(`Port ${port} (${name}) is in use.`);
    }
    process.env.TEST_DATABASE_URL ??= "postgres://rally:rally@localhost:9502/rally_test";
    const database = await testDatabase(1);
    // A recorded run in the beginner band, so a guest's first duel has a ghost to race.
    const ghost = await addPlayer(database.db, "first_ghost");
    await addRatedGames(database.db, ghost, {
        count: 12,
        rating: 1150,
        times: [1500, 1700, 1600, 1800, 1650, 1550, 1750, 1600, 1700, 1650],
    });
    await database.db.query(refreshGhosts);
    await database.db.close();
    rmSync(STATE, { recursive: true, force: true });
    mkdirSync(STATE, { recursive: true });
    mkdirSync(join(ROOT, "apps/worker/public"), { recursive: true });
    // The admin suite seeds its cases into the stack's database, so it needs to find it.
    writeFileSync(STACK_DATABASE, database.url);
    const children: ChildProcess[] = [];
    const stop = async () => {
        for (const child of children) if (child.exitCode === null) child.kill("SIGTERM");
        await new Promise((resolve) => setTimeout(resolve, 500));
        await database.drop();
    };
    try {
        const fakes = spawn("node", ["apps/fakes/src/server.ts"], {
            cwd: ROOT,
            env: {
                ...process.env,
                FAKES_PORT: String(STACK.fakes),
                WORKER_URL: STACK_URL,
            },
            stdio: "pipe",
        });
        children.push(fakes);
        await waitFor(`http://localhost:${STACK.fakes}/health`, fakes);
        log(`fakes on ${STACK.fakes}`);
        const vars = {
            RALLY_ENV: "development",
            RALLY_STAND_INS: "1",
            NEON_AUTH_BASE_URL: `${STACK_URL}/fake/neon`,
            FAKES_URL: `http://localhost:${STACK.fakes}`,
            APPLE_SIGN_IN: "redirect",
            DATABASE_DRIVER: "pg",
        };
        const worker = spawn(
            "pnpm",
            [
                "exec",
                "wrangler",
                "dev",
                "--port",
                String(STACK.worker),
                "--inspector-port",
                String(STACK.inspector),
                "--persist-to",
                join(STATE, "state"),
                ...Object.entries(vars).flatMap(([name, value]) => ["--var", `${name}:${value}`]),
            ],
            {
                cwd: join(ROOT, "apps/worker"),
                env: {
                    ...process.env,
                    CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: database.url,
                },
                stdio: "pipe",
            },
        );
        children.push(worker);
        await waitFor(`${STACK_URL}/v1/health`, worker);
        log(`Worker on ${STACK.worker}, database ${new URL(database.url).pathname.slice(1)}`);
        return { url: STACK_URL, stop };
    } catch (error) {
        await stop();
        throw error;
    }
}

if (import.meta.main) {
    const stack = await startStack((line) => process.stdout.write(`${line}\n`));
    process.stdout.write(`The test stack is up at ${stack.url}. Ctrl-C stops it.\n`);
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
        process.on(signal, () => {
            stack.stop().then(
                () => process.exit(0),
                () => process.exit(1),
            );
        });
    }
}
