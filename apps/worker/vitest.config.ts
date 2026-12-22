import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { createRequire } from "node:module";

import { defineConfig } from "vitest/config";

function pgSocket(): string {
    const fromDb = createRequire(createRequire(import.meta.url).resolve("@rally/db/driver"));
    const fromPg = createRequire(fromDb.resolve("pg"));
    return fromPg.resolve("pg-cloudflare").replace(/dist\/empty\.js$/, "dist/index.js");
}

// Two projects: plain TypeScript beside the Worker on Node, and `*.workerd.test.ts` inside
// workerd with the Worker's own wrangler.jsonc (its objects, bindings and compatibility date).
// The workerd project gets a throwaway database from vitest.objects.ts through Hyperdrive.
export default defineConfig({
    // pg requires its socket through the `workerd` export condition, which the workerd runner's
    // module fallback (resolving with this root config) skips, so point it at the Workers build.
    resolve: { alias: { "pg-cloudflare": pgSocket() } },
    test: {
        // pg-cloudflare's read loop rejects once the local Hyperdrive proxy closes a finished
        // connection; the query has already returned by then.
        onUnhandledError: (error) => !String(error.message).includes("This socket has been closed"),
        projects: [
            {
                test: {
                    name: "node",
                    include: ["src/**/*.test.ts"],
                    exclude: ["src/**/*.workerd.test.ts"],
                },
            },
            {
                plugins: [
                    cloudflareTest(({ inject }) => ({
                        wrangler: { configPath: "./wrangler.jsonc" },
                        miniflare: {
                            hyperdrives: { HYPERDRIVE: inject<string>("databaseUrl") },
                            bindings: {
                                RALLY_ENV: "test",
                                RALLY_STAND_INS: "1",
                                NEON_AUTH_BASE_URL: "http://localhost:9501/fake/neon",
                                FAKES_URL: "http://localhost:19519",
                                MAILPIT_URL: "http://localhost:9506",
                                SITE_URL: "http://rally.localhost",
                                APPLE_SIGN_IN: "native",
                            },
                        },
                    })),
                ],
                test: {
                    name: "workerd",
                    maxWorkers: 1,
                    include: ["src/**/*.workerd.test.ts"],
                    globalSetup: ["./vitest.objects.ts"],

                    testTimeout: 30_000,
                },
            },
        ],
    },
});
