// Global setup for the workerd tests: a throwaway, migrated database on the TEST_DATABASE_URL
// server (Docker Postgres on 9502), with a ghost pool, handed to the Worker's Hyperdrive binding.
import type { TestProject } from "vitest/node";

import { addPlayer, addRatedGames, testDatabase } from "@rally/db/fixtures";
import { refreshGhosts } from "@rally/db/ghosts";

declare module "vitest" {
    export interface ProvidedContext {
        databaseUrl: string;
        ghostPlayer: string;
    }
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
    await database.db.query(refreshGhosts);
    project.provide("databaseUrl", database.url);
    project.provide("ghostPlayer", ghost);
    return async () => {
        await database.db.close();
        await database.drop();
    };
}
