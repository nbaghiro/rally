// Rally's ports, and the check that keeps every config inside them. `pnpm check:ports` fails if a
// service's port moved, if a dev server can fall back to another port, or if any address or port
// setting in the repo points outside 9500 to 9519 (dev) and 19500 to 19519 (tests).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const PORTS = {
    site: 9500,
    worker: 9501,
    postgres: 9502,
    metro: 9503,
    web: 9504,
    admin: 9505,
    mailWeb: 9506,
    mailSmtp: 9507,
    studio: 9508,
    fakes: 9509,
    inspector: 9510,
    bots: 9511,
    spike: 9512,
    spikeInspector: 9513,
    design: 9516,
    deviceRelay: 9515,
} as const;

export const RANGES = [
    [9500, 9519],
    [19500, 19519],
] as const;

export const ROOT = join(import.meta.dirname, "..");

/** Each service's port as its own config states it, and the settings that make it strict. */
export const EXPECTED: [file: string, needle: string][] = [
    ["apps/site/astro.config.ts", `port: ${PORTS.site}`],
    ["apps/site/astro.config.ts", "strictPort: true"],
    ["apps/worker/wrangler.jsonc", `"port": ${PORTS.worker}`],
    ["apps/worker/wrangler.jsonc", `"inspector_port": ${PORTS.inspector}`],
    ["apps/worker/scripts/dev.ts", `worker: ${PORTS.worker}, inspector: ${PORTS.inspector}`],
    ["apps/worker/wrangler.jsonc", `localhost:${PORTS.postgres}/rally`],
    ["docker-compose.yml", `127.0.0.1:${PORTS.postgres}:5432`],
    ["docker-compose.yml", `127.0.0.1:${PORTS.mailWeb}:8025`],
    ["docker-compose.yml", `127.0.0.1:${PORTS.mailSmtp}:1025`],
    ["apps/app/package.json", `expo start --port ${PORTS.metro}`],
    ["apps/app/package.json", `expo start --web --port ${PORTS.web}`],
    ["apps/admin/vite.config.ts", `port: ${PORTS.admin}`],
    ["apps/admin/vite.config.ts", "strictPort: true"],
    ["packages/db/package.json", `--port ${PORTS.studio}`],
    ["apps/fakes/src/server.ts", `FAKES_PORT = ${PORTS.fakes}`],
    ["scripts/bots.ts", `BOTS_PORT = ${PORTS.bots}`],
    ["package.json", `http.server ${PORTS.design} --bind 127.0.0.1`],
    ["scripts/device-relay.ts", `RELAY_PORT = ${PORTS.deviceRelay}`],
    ["apps/spike/wrangler.jsonc", `"port": ${PORTS.spike}`],
    ["apps/spike/wrangler.jsonc", `"inspector_port": ${PORTS.spikeInspector}`],
    ["apps/spike/scripts/dev.ts", `spike: ${PORTS.spike}, inspector: ${PORTS.spikeInspector}`],
    ["scripts/spike-bots.ts", `127.0.0.1:${PORTS.spike}`],
    ["local.yaml", `rally: ${PORTS.site}`],
    ["local.yaml", `api.rally: ${PORTS.worker}`],
    ["local.yaml", `admin.rally: ${PORTS.admin}`],
    ["local.yaml", `mail.rally: ${PORTS.mailWeb}`],
];

// The checker and its test name example values on purpose.
const SKIP =
    /^scripts\/ports(\.test)?\.ts$|^(\.docs|\.scratchpad|\.claude|\.tmp)\/|(^|\/)(node_modules|dist|\.expo|\.astro)\/|pnpm-lock\.yaml$/;
const TEXT = /\.(ts|tsx|mts|js|mjs|cjs|json|jsonc|ya?ml|sh|astro|html|example)$/;

// Host:port addresses, --port flags, port settings and docker host-port mappings.
const PATTERNS = [
    /(?:localhost|127\.0\.0\.1|0\.0\.0\.0|10\.0\.2\.2):(\d{2,5})\b/g,
    /--(?:inspector-)?port[ =](\d{2,5})\b/g,
    /\b(?:port|inspector_port|FAKES_PORT|BOTS_PORT)["']?\s*[:=]\s*(\d{2,5})\b/gi,
    /tcp:(\d{2,5})\b/g,
];

export function outOfRange(port: number): boolean {
    return !RANGES.some(([low, high]) => port >= low && port <= high);
}

/** Every port a file's text names, with its line number. */
export function portsIn(text: string): { port: number; line: number }[] {
    const found: { port: number; line: number }[] = [];
    text.split("\n").forEach((content, index) => {
        for (const pattern of PATTERNS) {
            for (const match of content.matchAll(pattern)) {
                found.push({ port: Number(match[1]), line: index + 1 });
            }
        }
    });
    return found;
}

function repoFiles(): string[] {
    const listed = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
        cwd: ROOT,
        encoding: "utf8",
    });
    return listed.split("\n").filter((file) => file && TEXT.test(file) && !SKIP.test(file));
}

export function problems(): string[] {
    const found: string[] = [];
    for (const [file, needle] of EXPECTED) {
        if (!readFileSync(join(ROOT, file), "utf8").includes(needle)) {
            found.push(`${file} should contain "${needle}"`);
        }
    }
    for (const file of repoFiles()) {
        let text: string;
        try {
            text = readFileSync(join(ROOT, file), "utf8");
        } catch {
            continue;
        }
        for (const { port, line } of portsIn(text)) {
            if (outOfRange(port)) found.push(`${file}:${line} uses port ${port}`);
        }
    }
    return found;
}

if (import.meta.main) {
    const found = problems();
    if (found.length > 0) {
        process.stderr.write(
            `Ports outside Rally's blocks or out of place:\n${found.join("\n")}\n`,
        );
        process.exit(1);
    }
    process.stdout.write("Ports: every service is on its port in 9500 to 9519.\n");
}
