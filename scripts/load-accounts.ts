// The accounts for a load run against a deployed Worker, which refuses the development route
// `scripts/load.ts` uses locally. Everything goes through the Worker's public sign-in routes:
// the email code, the age gate and username, then a JWT from each saved session.
//
//   node scripts/load-accounts.ts make --url "$STAGING_API_URL" --email load@example.org \
//       --database-url "$STAGING_DIRECT_URL" --count 2000
//       Signs in load+rally-load-<n>@example.org for each n, reading each emailed code from Neon
//       Auth's verification table over the branch's direct connection, and gives new accounts
//       a profile. Saves the sessions (secrets) to .tmp/load/sessions.jsonl, one per line, and
//       skips accounts already saved there, so it can be stopped and run again.
//   node scripts/load-accounts.ts refresh --url "$STAGING_API_URL"
//       Swaps each saved session for a fresh JWT and writes .tmp/load/accounts.jsonl, the file
//       `scripts/load.ts --accounts` reads. Run it just before the load run.
//   node scripts/load-accounts.ts --dry-run [--count 40]
//       Both steps against the local Worker on 9501 with the stand-ins, whose code is 000000,
//       into .tmp/load/dry-run-*.jsonl.
//
// Options: --sessions file, --out file, --concurrency n (8).
import {
    appendFileSync,
    existsSync,
    mkdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import { databaseUrl } from "@rally/db/connection";
import { pgDriver, type Driver } from "@rally/db/driver";

import type { Account } from "./load.ts";
import { flag } from "./spike-bots.ts";

const LOCAL_API = "http://localhost:9501";
const LOAD_DIR = join(import.meta.dirname, "..", ".tmp", "load");
const STAND_IN_CODE = "000000";
/** An adult birth month, so no account gets the teen privacy defaults. */
const BORN = "1990-01";
const CODE_WAIT_MS = 15_000;

export type Saved = { index: number; email: string; playerId: string; username: string };
export type SavedSession = Saved & { session: string };

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Where the code for an address comes from: the stand-ins' fixed code, or Neon's table. */
export type CodeReader = (email: string, sentAt: Date) => Promise<string>;

/** The address for account n: a +tag on the base address, so one inbox covers every account. */
export function loadEmail(base: string, index: number): string {
    const [local, domain] = base.split("@");
    if (!local || !domain) throw new Error("--email must be an email address.");
    return `${local.split("+")[0]}+rally-load-${index}@${domain}`.toLowerCase();
}

/** A username for account n, inside the contract's 3 to 20 characters of a-z, 0-9, . and _. */
export function loadUsername(index: number): string {
    return `load_${index.toString().padStart(4, "0")}`;
}

/** The six-digit code from Better Auth's stored value, `123456` or `123456:0` (with attempts). */
export function codeFrom(value: string): string | null {
    return /^(\d{6})(:\d+)?$/.exec(value.trim())?.[1] ?? null;
}

export function readSessions(text: string): SavedSession[] {
    return text
        .split("\n")
        .filter((line) => line.trim())
        .map((line) => {
            const parsed = JSON.parse(line) as Partial<SavedSession>;
            if (
                typeof parsed.index !== "number" ||
                !parsed.email ||
                !parsed.playerId ||
                !parsed.username ||
                !parsed.session
            ) {
                throw new Error(
                    "Each session line needs index, email, playerId, username, session.",
                );
            }
            return {
                index: parsed.index,
                email: parsed.email,
                playerId: parsed.playerId,
                username: parsed.username,
                session: parsed.session,
            };
        });
}

/** Reads the newest sign-in code for an address from Neon Auth's verification table. */
export function databaseCodes(db: Driver): CodeReader {
    return async (email, sentAt) => {
        const deadline = Date.now() + CODE_WAIT_MS;
        while (Date.now() < deadline) {
            const { rows } = await db.query({
                text: `select value from neon_auth.verification
                    where identifier = $1 and created_at >= $2
                    order by created_at desc limit 1`,
                values: [`sign-in-otp-${email}`, new Date(sentAt.getTime() - 5_000)],
            });
            const value = rows[0]?.value;
            if (typeof value === "string") {
                const code = codeFrom(value);
                if (!code) {
                    throw new Error(
                        "Neon Auth's verification row doesn't hold a plain six-digit code, so " +
                            "codes can't be read from the database on this branch.",
                    );
                }
                return code;
            }
            await new Promise((resolve) => setTimeout(resolve, 500));
        }
        throw new Error(`No sign-in code appeared for ${email} within ${CODE_WAIT_MS / 1000} s.`);
    };
}

async function call(
    fetcher: Fetch,
    api: string,
    path: string,
    body: unknown,
    jwt?: string,
): Promise<Record<string, unknown>> {
    const response = await fetcher(`${api}${path}`, {
        method: "POST",
        headers: {
            "content-type": "application/json",
            ...(jwt ? { authorization: `Bearer ${jwt}` } : {}),
        },
        body: JSON.stringify(body),
    });
    if (response.status === 204) return {};
    const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
        const error = json.error as { code?: string } | undefined;
        throw new Error(`${path} answered ${response.status} ${error?.code ?? ""}`.trim());
    }
    return json;
}

/** Signs one address in by email code and gives it a profile if it has none. */
export async function makeOne(
    fetcher: Fetch,
    api: string,
    base: string,
    index: number,
    codes: CodeReader,
): Promise<SavedSession> {
    const email = loadEmail(base, index);
    const sentAt = new Date();
    await call(fetcher, api, "/v1/auth/email/start", { email });
    const code = await codes(email, sentAt);
    const session = await call(fetcher, api, "/v1/auth/email/verify", { email, code });
    const playerId = String(session.playerId);
    const token = String(session.session);
    let username = loadUsername(index);
    if (session.needsProfile === true) {
        await call(
            fetcher,
            api,
            "/v1/auth/sign-up",
            { session: token, born: BORN, username, timezone: "UTC", country: null },
            String(session.jwt),
        );
    } else {
        const me = await fetcher(`${api}/v1/me`, {
            headers: { authorization: `Bearer ${String(session.jwt)}` },
        });
        const body = (await me.json().catch(() => ({}))) as { username?: string };
        if (me.ok && body.username) username = body.username;
    }
    return { index, email, playerId, username, session: token };
}

/** A fresh JWT for each saved session, in the shape `scripts/load.ts` reads. */
export async function refreshOne(
    fetcher: Fetch,
    api: string,
    saved: SavedSession,
): Promise<Account & { expiresAt: string }> {
    const token = await call(fetcher, api, "/v1/auth/refresh", { session: saved.session });
    return {
        playerId: saved.playerId,
        username: saved.username,
        jwt: String(token.jwt),
        expiresAt: String(token.expiresAt),
    };
}

async function inPool<T>(items: T[], size: number, work: (item: T) => Promise<void>) {
    let next = 0;
    const runners = Array.from({ length: Math.min(size, items.length) }, async () => {
        while (next < items.length) {
            const item = items[next++];
            if (item !== undefined) await work(item);
        }
    });
    await Promise.all(runners);
}

export async function make(options: {
    fetcher: Fetch;
    api: string;
    email: string;
    count: number;
    sessions: string;
    codes: CodeReader;
    concurrency: number;
}): Promise<number> {
    mkdirSync(dirname(options.sessions), { recursive: true });
    const done = existsSync(options.sessions)
        ? new Set(readSessions(readFileSync(options.sessions, "utf8")).map((s) => s.index))
        : new Set<number>();
    const todo = Array.from({ length: options.count }, (_, i) => i).filter((i) => !done.has(i));
    process.stdout.write(`${done.size} accounts saved already; making ${todo.length}.\n`);
    let made = 0;
    const failures: string[] = [];
    await inPool(todo, options.concurrency, async (index) => {
        try {
            const saved = await makeOne(
                options.fetcher,
                options.api,
                options.email,
                index,
                options.codes,
            );
            appendFileSync(options.sessions, `${JSON.stringify(saved)}\n`, { mode: 0o600 });
            made += 1;
            if (made % 100 === 0) process.stdout.write(`${made} made.\n`);
        } catch (error) {
            failures.push(`${index}: ${error instanceof Error ? error.message : String(error)}`);
        }
    });
    process.stdout.write(`Made ${made}; ${failures.length} failed.\n`);
    for (const failure of failures.slice(0, 10)) process.stderr.write(`${failure}\n`);
    return failures.length === 0 ? 0 : 1;
}

export async function refresh(options: {
    fetcher: Fetch;
    api: string;
    sessions: string;
    out: string;
    concurrency: number;
}): Promise<number> {
    if (!existsSync(options.sessions)) {
        process.stderr.write(`No sessions at ${options.sessions}. Run make first.\n`);
        return 2;
    }
    const saved = readSessions(readFileSync(options.sessions, "utf8"));
    const fresh = new Map<number, Account & { expiresAt: string }>();
    const failures: string[] = [];
    await inPool(saved, options.concurrency, async (session) => {
        try {
            fresh.set(session.index, await refreshOne(options.fetcher, options.api, session));
        } catch (error) {
            failures.push(`${session.index}: ${error instanceof Error ? error.message : error}`);
        }
    });
    const accounts = [...fresh.entries()].sort(([a], [b]) => a - b).map(([, account]) => account);
    mkdirSync(dirname(options.out), { recursive: true });
    writeFileSync(
        options.out,
        accounts
            .map(({ playerId, username, jwt }) => JSON.stringify({ playerId, username, jwt }))
            .join("\n") + "\n",
        { mode: 0o600 },
    );
    const first = accounts.map((a) => Date.parse(a.expiresAt)).sort((a, b) => a - b)[0];
    process.stdout.write(
        `Wrote ${accounts.length} accounts to ${options.out}; ${failures.length} failed.` +
            (first ? ` The first JWT expires at ${new Date(first).toISOString()}.` : "") +
            "\n",
    );
    for (const failure of failures.slice(0, 10)) process.stderr.write(`${failure}\n`);
    return failures.length === 0 ? 0 : 1;
}

async function main(args: string[]): Promise<number> {
    const dryRun = args.includes("--dry-run");
    const command = dryRun ? "both" : args[0];
    if (command !== "make" && command !== "refresh" && command !== "both") {
        process.stderr.write("Use make, refresh or --dry-run; see the header of this script.\n");
        return 2;
    }
    const api = (flag(args, "url") ?? LOCAL_API).replace(/\/$/, "");
    const local = /^https?:\/\/(localhost\.?|127\.0\.0\.1)(:|\/|$)/.test(api);
    if (dryRun && !local) {
        process.stderr.write("--dry-run runs against the local Worker only.\n");
        return 2;
    }
    const prefix = dryRun ? "dry-run-" : "";
    const sessions = flag(args, "sessions") ?? join(LOAD_DIR, `${prefix}sessions.jsonl`);
    // The stand-in Neon keeps sessions in memory, so a dry run starts from none.
    if (dryRun) rmSync(sessions, { force: true });
    const out = flag(args, "out") ?? join(LOAD_DIR, `${prefix}accounts.jsonl`);
    const concurrency = Number(flag(args, "concurrency") ?? "8");
    const fetcher: Fetch = (url, init) => fetch(url, init);

    const health = await fetch(`${api}/v1/health`).catch(() => null);
    if (!health?.ok) {
        process.stderr.write(`Nothing healthy answers at ${api}/v1/health.\n`);
        return 2;
    }

    if (command === "make" || command === "both") {
        const count = Number(flag(args, "count") ?? (dryRun ? "40" : "2000"));
        const email = flag(args, "email") ?? (dryRun ? "load@rally.test" : undefined);
        if (!email || !Number.isInteger(count) || count < 1) {
            process.stderr.write("make needs --email and a whole --count above zero.\n");
            return 2;
        }
        const dbFlag = flag(args, "database-url");
        if (!dbFlag && !local) {
            process.stderr.write("make needs --database-url to read codes off the stand-ins.\n");
            return 2;
        }
        const db = dbFlag ? pgDriver(databaseUrl(dbFlag)) : null;
        const codes: CodeReader = db ? databaseCodes(db) : async () => STAND_IN_CODE;
        const status = await make({ fetcher, api, email, count, sessions, codes, concurrency });
        if (status !== 0 || command === "make") return status;
    }
    return refresh({ fetcher, api, sessions, out, concurrency });
}

if (import.meta.main) {
    process.exit(await main(process.argv.slice(2)));
}
