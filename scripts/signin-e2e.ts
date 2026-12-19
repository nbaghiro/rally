// `pnpm e2e:signin`: every sign-in method on iOS, Android and the web player (plan.md M3).
//
//   pnpm e2e:signin --dry-run [--platforms ios,android,web]
//       Against the stand-ins. Starts what isn't running and stops only what it started: the test
//       stack on 19501 with a fresh web player build for the web, and the dev Worker (9501), the
//       fakes (9509) and Metro (9503) for the phones. Codes come from Mailpit.
//   pnpm e2e:signin [--platforms ...]
//       Against Neon's dev branch. The dev Worker on 9501 (the phones) and E2E_WORKER_URL (the web
//       player) must already run with RALLY_STAND_INS=0 and the branch's NEON_AUTH_BASE_URL, and
//       Metro must have been started with EXPO_PUBLIC_API_URL pointing at that Worker. SIGNIN_EMAIL
//       is an inbox you can read; each run adds a +tag. You type each emailed code here, and
//       finish Google's and Apple's own pages in the simulator, the emulator and the browser.
//
// The phones need the development build installed (`pnpm --filter app ios` and `android`) and,
// for Android, the Linework_Pixel emulator running. Results print per platform; the exit code is
// non-zero if any platform failed.
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import { createInterface } from "node:readline/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { startStack, STACK, type Stack } from "./stack.ts";

const ROOT = join(import.meta.dirname, "..");
const PLATFORMS = ["ios", "android", "web"] as const;
type Platform = (typeof PLATFORMS)[number];

export const SIGNIN_FLOWS = [
    "02-sign-in-email.yaml",
    "03-sign-in-google.yaml",
    "04-sign-in-apple.yaml",
];
export const RELAY_PORT = 9514;
const DEV = { worker: 9501, fakes: 9509, metro: 9503 } as const;

export function platformsFrom(value: string | undefined): Platform[] {
    if (!value) return [...PLATFORMS];
    const asked = value.split(",").map((name) => name.trim());
    const unknown = asked.filter((name) => !PLATFORMS.includes(name as Platform));
    if (unknown.length > 0) throw new Error(`Unknown platform: ${unknown.join(", ")}.`);
    return asked as Platform[];
}

async function answers(url: string): Promise<boolean> {
    return fetch(url, { signal: AbortSignal.timeout(3000) })
        .then((reply) => reply.ok)
        .catch(() => false);
}

async function standIns(workerUrl: string): Promise<boolean | null> {
    const reply = await fetch(`${workerUrl}/v1/health`, { signal: AbortSignal.timeout(3000) })
        .then((r) => r.json() as Promise<{ standIns?: boolean }>)
        .catch(() => null);
    return reply ? reply.standIns === true : null;
}

function run(command: string, args: string[], env: Record<string, string>, cwd = ROOT) {
    return new Promise<number>((resolve) => {
        const child = spawn(command, args, {
            cwd,
            env: { ...process.env, ...env },
            stdio: "inherit",
        });
        child.on("exit", (code) => resolve(code ?? 1));
    });
}

async function waitFor(url: string, ms: number): Promise<void> {
    const until = Date.now() + ms;
    while (Date.now() < until) {
        if (await answers(url)) return;
        await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new Error(`${url} didn't answer within ${ms / 1000} s.`);
}

/** Starts the dev Worker, the fakes and Metro if they aren't running, and returns a stopper. */
async function devServices(): Promise<() => void> {
    const started: ChildProcess[] = [];
    const wanted: [string, string, string[]][] = [
        [`http://localhost:${DEV.worker}/v1/health`, "pnpm", ["worker"]],
        [`http://localhost:${DEV.fakes}/health`, "pnpm", ["fakes"]],
        [`http://localhost:${DEV.metro}/status`, "pnpm", ["app"]],
    ];
    const stop = () => {
        for (const child of started) if (child.exitCode === null) child.kill("SIGTERM");
    };
    try {
        for (const [health, command, args] of wanted) {
            if (await answers(health)) continue;
            process.stdout.write(`Starting ${args.join(" ")}\n`);
            started.push(spawn(command, args, { cwd: ROOT, stdio: "ignore", detached: false }));
            await waitFor(health, 120_000);
        }
    } catch (error) {
        stop();
        throw error;
    }
    return stop;
}

/** Serves codes typed at the terminal to the flows and the browser suite, for Neon runs. */
function codeRelay(): Promise<Server> {
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    const known = new Map<string, string>();
    const asking = new Set<string>();
    const server = createServer((request, response) => {
        const url = new URL(request.url ?? "/", "http://localhost");
        const email = url.searchParams.get("email")?.toLowerCase() ?? "";
        if (url.pathname !== "/code" || !email) {
            response.writeHead(404).end();
            return;
        }
        const code = known.get(email);
        if (code) {
            known.delete(email);
            response.writeHead(200, { "content-type": "application/json" });
            response.end(JSON.stringify({ code }));
            return;
        }
        if (!asking.has(email)) {
            asking.add(email);
            prompt
                .question(`Type the six-digit code Neon emailed to ${email}: `)
                .then((typed) => {
                    asking.delete(email);
                    if (/^\d{6}$/.test(typed.trim())) known.set(email, typed.trim());
                })
                .catch(() => asking.delete(email));
        }
        response.writeHead(204).end();
    });
    server.on("close", () => prompt.close());
    return new Promise((resolve) => server.listen(RELAY_PORT, "127.0.0.1", () => resolve(server)));
}

async function main(): Promise<number> {
    const { values } = parseArgs({
        options: { "dry-run": { type: "boolean" }, platforms: { type: "string" } },
    });
    const dry = values["dry-run"] === true;
    const platforms = platformsFrom(values.platforms);
    const results: [Platform, string][] = [];
    const stops: (() => Promise<void> | void)[] = [];
    const env: Record<string, string> = { STAND_INS: dry ? "1" : "0" };
    try {
        if (!dry) {
            const email = process.env.SIGNIN_EMAIL?.trim();
            if (!email?.includes("@"))
                throw new Error("Set SIGNIN_EMAIL to an inbox you can read.");
            env.EMAIL_BASE = email;
            env.CODE_URL = `http://localhost:${RELAY_PORT}`;
            const relay = await codeRelay();
            stops.push(() => new Promise<void>((resolve) => relay.close(() => resolve())));
        }
        const phones = platforms.filter((name) => name !== "web");
        if (phones.length > 0) {
            if (dry) stops.push(await devServices());
            const workerUrl = `http://localhost:${DEV.worker}`;
            const mode = await standIns(workerUrl);
            if (mode === null) throw new Error(`The Worker on ${DEV.worker} isn't answering.`);
            if (mode !== dry) {
                throw new Error(
                    dry
                        ? `The Worker on ${DEV.worker} has stand-ins off; a dry run needs them on.`
                        : `The Worker on ${DEV.worker} has stand-ins on; set RALLY_STAND_INS=0 and the dev branch's NEON_AUTH_BASE_URL.`,
                );
            }
            for (const phone of phones) {
                const code = await run(
                    "sh",
                    ["maestro/run.sh", phone, ...SIGNIN_FLOWS],
                    env,
                    join(ROOT, "apps/app"),
                );
                results.push([phone, code === 0 ? "passed" : "failed"]);
            }
        }
        if (platforms.includes("web")) {
            let workerUrl = process.env.E2E_WORKER_URL ?? `http://localhost:${STACK.worker}`;
            if (dry) {
                const built = await run("node", ["scripts/assemble.ts", "play"], {});
                if (built !== 0) throw new Error("The web player didn't build.");
                if (!(await answers(`${workerUrl}/v1/health`))) {
                    const stack: Stack = await startStack((line) =>
                        process.stdout.write(`${line}\n`),
                    );
                    workerUrl = stack.url;
                    stops.push(() => stack.stop());
                }
                env.CODE_URL = `http://localhost:${STACK.fakes}/mail`;
            }
            const mode = await standIns(workerUrl);
            if (mode !== dry) {
                throw new Error(`${workerUrl} doesn't have stand-ins ${dry ? "on" : "off"}.`);
            }
            const args = ["--filter", "e2e", "exec", "playwright", "test", "--project", "web"];
            args.push("--grep", "@s1.4", ...(dry ? [] : ["--headed", "--workers", "1"]));
            const code = await run("pnpm", args, { ...env, E2E_WORKER_URL: workerUrl });
            results.push(["web", code === 0 ? "passed" : "failed"]);
        }
    } finally {
        for (const stop of stops.reverse()) await stop();
    }
    process.stdout.write(`\nSign-in ${dry ? "against the stand-ins" : "against Neon"}:\n`);
    for (const [platform, result] of results) process.stdout.write(`  ${platform}: ${result}\n`);
    return results.every(([, result]) => result === "passed") ? 0 : 1;
}

if (import.meta.main) {
    main().then(
        (code) => process.exit(code),
        (error: unknown) => {
            process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
            process.exit(1);
        },
    );
}
