import { defineConfig } from "vitest/config";

// Runs against Docker Postgres on 9502 (`pnpm services:up`). Each test file makes and drops its
// own database on the server in TEST_DATABASE_URL, so runs at the same time never share rows.
export default defineConfig({
    test: {
        include: ["src/**/*.db.test.ts"],
        env: {
            TEST_DATABASE_URL:
                process.env.TEST_DATABASE_URL ?? "postgres://rally:rally@localhost:9502/rally_test",
        },
        fileParallelism: false,
        testTimeout: 30_000,
    },
});
