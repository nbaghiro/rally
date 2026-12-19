// Every environment variable the code reads must be listed by name in an example file (and, once
// it exists, in .docs/setup.md), and the examples must hold only safe local values. Part of
// `pnpm check`. It reads only the example files, never .env or .dev.vars.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const ROOT = join(import.meta.dirname, "..");

export const EXAMPLES = [
    ".env.example",
    "apps/app/.env.example",
    "apps/admin/.env.example",
    "apps/worker/.dev.vars.example",
    "apps/spike/.dev.vars.example",
];

export const WRANGLERS = ["apps/worker/wrangler.jsonc", "apps/spike/wrangler.jsonc"];

/** Set by the system, a CI runner, EAS or Vite rather than by us. */
export const SYSTEM = new Set([
    "NODE_ENV",
    "CI",
    "HOME",
    "PATH",
    "EAS_BUILD_PROFILE",
    "ANDROID_HOME",
    "DEV",
]);

const SOURCE = /\.(ts|tsx|mts|js|mjs|cjs|astro)$/;
// The checker and its test name example values on purpose.
const SKIP =
    /^scripts\/env-check(\.test)?\.ts$|^(\.docs|\.scratchpad|\.claude|\.tmp)\/|(^|\/)(node_modules|dist|\.expo|\.astro|\.wrangler)\//;

const READS = [
    /process\.env\.([A-Z][A-Z0-9_]*)/g,
    /process\.env\[["']([A-Z][A-Z0-9_]*)["']\]/g,
    /import\.meta\.env\.([A-Z][A-Z0-9_]*)/g,
    // The Worker reads its bindings and vars as env.NAME, c.env.NAME or vars.NAME.
    /\b(?:env|vars)\.([A-Z][A-Z0-9_]*)\b/g,
];

const SECRET = /KEY|SECRET|TOKEN|AUTH(?!_BASE_URL)|DSN|PASSWORD|PRIVATE/;

/** The names a source file reads from the environment. */
export function readsIn(text: string): string[] {
    const names = new Set<string>();
    for (const pattern of READS) {
        for (const match of text.matchAll(pattern)) if (match[1]) names.add(match[1]);
    }
    return [...names];
}

/** NAME=value lines of an example file, comments left out. */
export function listedIn(text: string): Map<string, string> {
    const listed = new Map<string, string>();
    for (const line of text.split("\n")) {
        const match = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line.trim());
        if (match?.[1]) listed.set(match[1], match[2] ?? "");
    }
    return listed;
}

/** A secret's example value is empty or an obviously local value. */
export function unsafeValue(name: string, value: string): boolean {
    if (!SECRET.test(name) || value === "") return false;
    return !/^rally-local|^http:\/\/(localhost|127\.0\.0\.1)/.test(value);
}

/** Binding names from wrangler.jsonc, which the Worker reads as env.NAME but aren't variables. */
export function bindingsIn(wrangler: string): string[] {
    const names = [...wrangler.matchAll(/"(?:binding|name)":\s*"([A-Z][A-Z0-9_]*)"/g)];
    const vars = /"vars":\s*\{([^}]*)\}/.exec(wrangler)?.[1] ?? "";
    const declared = [...vars.matchAll(/"([A-Z][A-Z0-9_]*)":/g)];
    return [...names, ...declared].map((match) => match[1] ?? "");
}

function sources(): string[] {
    const listed = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
        cwd: ROOT,
        encoding: "utf8",
    });
    return listed.split("\n").filter((file) => file && SOURCE.test(file) && !SKIP.test(file));
}

export function problems(): string[] {
    const found: string[] = [];
    const listed = new Map<string, string>();
    for (const file of EXAMPLES) {
        for (const [name, value] of listedIn(readFileSync(join(ROOT, file), "utf8"))) {
            listed.set(name, file);
            if (unsafeValue(name, value)) found.push(`${file}: ${name} must be empty or local`);
        }
    }
    const bindings = new Set(
        WRANGLERS.flatMap((file) => bindingsIn(readFileSync(join(ROOT, file), "utf8"))),
    );
    const setup = join(ROOT, ".docs/setup.md");
    const documented = existsSync(setup) ? readFileSync(setup, "utf8") : null;
    const reads = new Map<string, string>();
    for (const file of sources()) {
        let text: string;
        try {
            text = readFileSync(join(ROOT, file), "utf8");
        } catch {
            continue;
        }
        for (const name of readsIn(text)) if (!reads.has(name)) reads.set(name, file);
    }
    for (const [name, file] of [...reads].sort()) {
        if (SYSTEM.has(name)) continue;
        if (bindings.has(name) && !listed.has(name)) {
            // A binding (or a wrangler var) is configured in wrangler.jsonc, not an example.
            continue;
        }
        if (!listed.has(name)) found.push(`${name} (read in ${file}) isn't in any example file`);
        if (documented !== null && !documented.includes(`\`${name}\``)) {
            found.push(`${name} (read in ${file}) isn't in .docs/setup.md`);
        }
    }
    return found;
}

if (import.meta.main) {
    const found = problems();
    if (found.length > 0) {
        process.stderr.write(`Environment variables out of step:\n${found.join("\n")}\n`);
        process.exit(1);
    }
    process.stdout.write("Env: every variable the code reads is in an example file.\n");
}
