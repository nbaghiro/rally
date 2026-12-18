import { defineConfig } from "@playwright/test";

// The suites run against the test stack on 19500 to 19519, so they never touch the dev servers
// or their data. Each address can be overridden to point a suite at another running stack.
const TEST = {
    site: process.env.E2E_SITE_URL ?? "http://127.0.0.1:19500",
    worker: process.env.E2E_WORKER_URL ?? "http://127.0.0.1:19501",
    admin: process.env.E2E_ADMIN_URL ?? "http://127.0.0.1:19505",
};

export default defineConfig({
    testDir: ".",
    testMatch: "**/*.e2e.ts",
    outputDir: "../.tmp/playwright/results",
    reporter: [["list"], ["html", { open: "never", outputFolder: "../.tmp/playwright/report" }]],
    fullyParallel: true,
    use: { channel: "chrome", trace: "retain-on-failure" },
    projects: [
        { name: "site", testDir: "site", use: { baseURL: TEST.site } },
        { name: "web", testDir: "web", use: { baseURL: `${TEST.worker}/play/` } },
        { name: "admin", testDir: "admin", use: { baseURL: TEST.admin } },
        { name: "store", testDir: "store", use: { baseURL: TEST.site } },
        { name: "api", testDir: "api", use: { baseURL: TEST.worker } },
    ],
});
