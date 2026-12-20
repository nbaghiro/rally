// Global setup for the workerd tests: a throwaway, migrated database on the TEST_DATABASE_URL
// server (Docker Postgres on 9502), with a ghost pool, handed to the Worker's Hyperdrive binding,
// and the fakes server (the Apple and Google stand-in pages) on the test port 19519. Sign-in
// emails go to Mailpit on 9506, from `pnpm services:up`.
import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";

import type { TestProject } from "vitest/node";

import { addPlayer, addRatedGames, testDatabase } from "@rally/db/fixtures";
import { refreshGhosts } from "@rally/db/ghosts";

declare module "vitest" {
    export interface ProvidedContext {
        databaseUrl: string;
        ghostPlayer: string;
    }
}

export const TEST_FAKES_PORT = 19519;

async function startFakes(): Promise<ChildProcess> {
    const url = `http://127.0.0.1:${TEST_FAKES_PORT}/health`;
    if (
        await fetch(url)
            .then((r) => r.ok)
            .catch(() => false)
    ) {
        throw new Error(`Port ${TEST_FAKES_PORT} is taken; stop whatever holds it first.`);
    }
    const child = spawn(process.execPath, [join(import.meta.dirname, "../fakes/src/server.ts")], {
        env: { ...process.env, FAKES_PORT: String(TEST_FAKES_PORT), NODE_ENV: "test" },
        stdio: "ignore",
    });
    for (let tries = 0; tries < 100; tries++) {
        if (
            await fetch(url)
                .then((r) => r.ok)
                .catch(() => false)
        )
            return child;
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    child.kill();
    throw new Error("The fakes server didn't start for the object tests.");
}

export default async function setup(project: TestProject) {
    process.env.TEST_DATABASE_URL ??= "postgres://rally:rally@localhost:9502/rally_test";
    let database;
    try {
        database = await testDatabase(1);
    } catch (error) {
        throw new Error(
            `The object tests need Postgres on ${process.env.TEST_DATABASE_URL} (pnpm services:up).`,
            { cause: error },
        );
    }
    const ghost = await addPlayer(database.db, "ghost_runner");
    await addRatedGames(database.db, ghost, {
        count: 12,
        rating: 1400,
        times: [900, 1100, 1000, 1200, 950, 1050, 1000, 980, 1010, 990],
    });
    // A beginner-band run, for a guest's first ghost duel at the starting rating.
    const beginner = await addPlayer(database.db, "first_ghost");
    await addRatedGames(database.db, beginner, {
        count: 12,
        rating: 1150,
        times: [1500, 1700, 1600, 1800, 1650, 1550, 1750, 1600, 1700, 1650],
    });
    await database.db.query(refreshGhosts);
    project.provide("databaseUrl", database.url);
    project.provide("ghostPlayer", ghost);
    const fakes = await startFakes();
    return async () => {
        fakes.kill();
        await database.db.close();
        await database.drop();
    };
}
