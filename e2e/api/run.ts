// `pnpm e2e:api`: the API journeys against the test stack. Uses a stack already answering on
// 19501 (from `pnpm stack`), or starts one for the run and stops it after. The journeys move the
// stack's dev clock and run its jobs, so they run one at a time. Extra arguments go to Playwright.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { STACK_DATABASE, STACK_URL, startStack, type Stack } from "../../scripts/stack.ts";

const E2E = join(import.meta.dirname, "..");

async function answers(url: string): Promise<boolean> {
    return fetch(`${url}/v1/health`)
        .then((reply) => reply.ok)
        .catch(() => false);
}

let stack: Stack | null = null;
if (!(await answers(STACK_URL))) {
    process.stdout.write("Starting the test stack.\n");
    stack = await startStack((line) => process.stdout.write(`${line}\n`));
}

let code: number;
try {
    const database = readFileSync(STACK_DATABASE, "utf8").trim();
    code = await new Promise<number>((resolve) => {
        const child = spawn(
            "pnpm",
            [
                "exec",
                "playwright",
                "test",
                "--project",
                "api",
                "--workers",
                "1",
                "--trace",
                "off",
                "--output",
                "../.tmp/playwright/api-results",
            ].concat(process.argv.slice(2)),
            {
                cwd: E2E,
                stdio: "inherit",
                env: { ...process.env, E2E_DATABASE_URL: database, E2E_WORKER_URL: STACK_URL },
            },
        );
        child.on("exit", (exit) => resolve(exit ?? 1));
    });
} finally {
    await stack?.stop();
}
process.exit(code);
