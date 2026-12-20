import { join } from "node:path";

import { defineConfig } from "@playwright/test";

// The suites run against the test stack on 19500 to 19519, so they never touch the dev servers
// or their data. Each address can be overridden to point a suite at another running stack.
// The Worker serves the site and the web player, as it does when deployed, so the site suite
// sees the link pages and headers the static build alone doesn't have.
const TEST = {
    site: process.env.E2E_SITE_URL ?? "http://127.0.0.1:19501",
    worker: process.env.E2E_WORKER_URL ?? "http://127.0.0.1:19501",
    admin: process.env.E2E_ADMIN_URL ?? "http://127.0.0.1:19505",
    fakes: "http://127.0.0.1:19509",
};

const ROOT = join(import.meta.dirname, "..");

/** The projects this run asked for; none named means all of them. */
function requested(): string[] {
    const names: string[] = [];
    const args = process.argv;
    for (let i = 0; i < args.length; i++) {
        const arg = args[i] ?? "";
        if (arg === "--project") names.push(args[i + 1] ?? "");
        else if (arg.startsWith("--project=")) names.push(arg.slice("--project=".length));
    }
    return names;
}

const projects = requested();
const wants = (name: string) => projects.length === 0 || projects.includes(name);
const needsStack = ["site", "web", "load", "admin"].some(wants);

export default defineConfig({
    testDir: ".",
    testMatch: "**/*.e2e.ts",
    outputDir: "../.tmp/playwright/results",
    reporter: [["list"], ["html", { open: "never", outputFolder: "../.tmp/playwright/report" }]],
    fullyParallel: true,
    use: { channel: "chrome", trace: "retain-on-failure" },
    // The stack (`pnpm stack`) and the admin console's dev server on 19505 pointed at it. A stack
    // someone already started is reused rather than started twice.
    webServer: [
        ...(needsStack && !process.env.E2E_WORKER_URL
            ? [
                  {
                      command: "node --env-file-if-exists=.env scripts/stack.ts",
                      cwd: ROOT,
                      url: `${TEST.worker}/v1/health`,
                      reuseExistingServer: true,
                      timeout: 240_000,
                      stdout: "pipe" as const,
                      // Ctrl-C lets the stack drop its database on the way out.
                      gracefulShutdown: { signal: "SIGINT" as const, timeout: 15_000 },
                  },
              ]
            : []),
        ...(wants("admin") && !process.env.E2E_ADMIN_URL
            ? [
                  {
                      command: "pnpm --filter admin exec vite --port 19505 --strictPort",
                      cwd: ROOT,
                      url: TEST.admin,
                      reuseExistingServer: true,
                      timeout: 60_000,
                      env: { RALLY_API_URL: TEST.worker, FAKES_URL: TEST.fakes },
                  },
              ]
            : []),
    ],
    projects: [
        { name: "site", testDir: "site", use: { baseURL: TEST.site } },
        {
            name: "web",
            testDir: "web",
            testIgnore: "load.e2e.ts",
            use: { baseURL: `${TEST.worker}/play/` },
        },
        // The load timing runs on its own after the web suite, so the suite's other browsers
        // aren't sharing the CPU it measures.
        {
            name: "load",
            testDir: "web",
            testMatch: "load.e2e.ts",
            use: { baseURL: `${TEST.worker}/play/` },
        },
        { name: "admin", testDir: "admin", use: { baseURL: TEST.admin } },
        { name: "store", testDir: "store", use: { baseURL: TEST.site } },
        { name: "api", testDir: "api", use: { baseURL: TEST.worker } },
    ],
});
