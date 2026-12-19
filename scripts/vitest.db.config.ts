import { defineConfig } from "vitest/config";

// Runs against Docker Postgres on 9502 (`pnpm services:up`), in throwaway databases.
export default defineConfig({
    test: {
        include: ["*.db.test.ts"],
        env: {
            TEST_DATABASE_URL:
                process.env.TEST_DATABASE_URL ?? "postgres://rally:rally@localhost:9502/rally_test",
        },
        fileParallelism: false,
        testTimeout: 120_000,
        hookTimeout: 300_000,
    },
});
