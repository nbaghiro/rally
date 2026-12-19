// Checks Neon Auth and Neon Postgres the way Rally uses them, against the `dev` branch, for every
// sign-in method: the email code creating a user, get-session returning `set-auth-jwt`, the JWT
// verified with jose against Neon's JWKS (which also holds the webhook signing key), refresh,
// Google and Apple starting their redirects, native Apple with an idToken, sign-out,
// revoke-sessions and delete-user, the columns of `neon_auth.account` the deletion job reads, the
// whole flow through the Rally Worker (the `send.otp` webhook and the email it sends included),
// and the match write from inside a Durable Object over Hyperdrive and over HTTP. It deletes the
// users it made.
//
//   pnpm spike:neon --dry-run     against the stand-ins: the Rally Worker's Neon stand-in on 9501
//                                 and the fakes on 9509 (each started if needed), and the spike
//                                 Worker on 9512 for the database and SDK checks
//   pnpm spike:neon               the real run. Needs NEON_AUTH_BASE_URL (the dev branch's Auth
//                                 URL), NEON_SMOKE_EMAIL (an inbox you can read; a +tag is added)
//                                 and NEON_SMOKE_ORIGIN (an origin Neon Auth trusts). Optional:
//                                 NEON_SMOKE_OTP (else it asks for each code), APPLE_ID_TOKEN and
//                                 APPLE_ID_NONCE from the app on the shared simulator,
//                                 NEON_SMOKE_DATABASE_URL (the branch's direct string, for the
//                                 neon_auth columns), NEON_SMOKE_WORKER_URL (a Rally Worker set up
//                                 against the branch, for the Worker flow) and SPIKE_URL (the
//                                 staging spike Worker) for the database checks.
import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";

import { neonAccountColumns } from "@rally/db/accounts";
import { pgDriver } from "@rally/db/driver";

import { createRemoteJWKSet, decodeJwt, decodeProtectedHeader, jwtVerify } from "jose";

import { LOCAL_SPIKE_URL, localSpike } from "./spike-bots.ts";

export type Status = "pass" | "fail" | "waiting";
export type Check = { name: string; status: Status; detail: string };

type SignedIn = { token: string; cookie: string | null; userId: string; createdAt: string | null };

const STAND_IN_CODE = "000000";

/** A fresh address for each run, so the sign-in shows whether a code creates the user. */
export function freshEmail(email: string, stamp: string): string {
    const [local, domain] = email.split("@");
    if (!local || !domain) throw new Error("NEON_SMOKE_EMAIL must be an email address.");
    return `${local.split("+")[0]}+rally-smoke-${stamp}@${domain}`;
}

/** Days and hours from milliseconds, for the session length. */
export function span(ms: number): string {
    const hours = Math.round(ms / 3_600_000);
    return hours >= 48 ? `${round1(hours / 24)} days` : `${hours} hours`;
}

const round1 = (value: number) => Math.round(value * 10) / 10;

export class Smoke {
    readonly checks: Check[] = [];
    private readonly base: string;
    private readonly origin: string;

    constructor(base: string, origin: string) {
        this.base = base;
        this.origin = origin;
    }

    record(name: string, status: Status, detail: string): void {
        this.checks.push({ name, status, detail });
        process.stdout.write(`${status.padEnd(7)} ${name}: ${detail}\n`);
    }

    async post(path: string, body: unknown, auth?: SignedIn): Promise<Response> {
        return fetch(`${this.base}${path}`, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                origin: this.origin,
                ...(auth ? { authorization: `Bearer ${auth.token}` } : {}),
                ...(auth?.cookie ? { cookie: auth.cookie } : {}),
            },
            body: JSON.stringify(body),
        });
    }

    signed(
        response: Response,
        body: { token?: string; user?: { id?: string; createdAt?: string } },
    ) {
        const cookie = response.headers
            .getSetCookie()
            .map((line) => line.split(";")[0] ?? "")
            .filter((pair) => pair.includes("session_token"))
            .join("; ");
        if (!body.token || !body.user?.id) return null;
        return {
            token: body.token,
            cookie: cookie || null,
            userId: body.user.id,
            createdAt: body.user.createdAt ?? null,
        };
    }

    async emailCode(
        email: string,
        code: () => Promise<string>,
        first = true,
    ): Promise<SignedIn | null> {
        const sent = await this.post("/email-otp/send-verification-otp", {
            email,
            type: "sign-in",
        });
        this.record(
            "email code sent",
            sent.ok ? "pass" : "fail",
            `send-verification-otp answered ${sent.status}`,
        );
        if (!sent.ok) return null;
        const started = Date.now();
        const response = await this.post("/sign-in/email-otp", { email, otp: await code() });
        const body = (await response.json().catch(() => ({}))) as Parameters<Smoke["signed"]>[1];
        const signed = response.ok ? this.signed(response, body) : null;
        if (!signed) {
            this.record(
                "email code sign-in",
                "fail",
                `sign-in/email-otp answered ${response.status}`,
            );
            return null;
        }
        if (!first) return signed;
        const created = signed.createdAt
            ? Date.parse(signed.createdAt) >= started - 120_000
            : false;
        this.record(
            "email code creates the user",
            created ? "pass" : "fail",
            created
                ? "a new address signed in with its code alone; the user was made at sign-in"
                : `the user existed already (created ${signed.createdAt ?? "unknown"})`,
        );
        return signed;
    }

    async session(signed: SignedIn): Promise<string | null> {
        const attempts: [string, Record<string, string>][] = [
            ["bearer", { authorization: `Bearer ${signed.token}` }],
            ...(signed.cookie
                ? [["cookie", { cookie: signed.cookie }] as [string, Record<string, string>]]
                : []),
        ];
        for (const [how, headers] of attempts) {
            const response = await fetch(`${this.base}/get-session`, {
                headers: { origin: this.origin, ...headers },
            });
            const body = (await response.json().catch(() => null)) as {
                session?: { createdAt?: string; expiresAt?: string };
            } | null;
            if (!response.ok || !body?.session) continue;
            const jwt = response.headers.get("set-auth-jwt");
            this.record(
                "get-session returns set-auth-jwt",
                jwt ? "pass" : "fail",
                `with the session token as ${how}; header ${jwt ? "present" : "missing"}`,
            );
            const { createdAt, expiresAt } = body.session;
            if (createdAt && expiresAt) {
                this.record(
                    "session length",
                    "pass",
                    span(Date.parse(expiresAt) - Date.parse(createdAt)),
                );
            }
            return jwt;
        }
        this.record("get-session returns set-auth-jwt", "fail", "no session with bearer or cookie");
        return null;
    }

    async verify(jwt: string, userId: string): Promise<void> {
        const origin = new URL(this.base).origin;
        const jwks = createRemoteJWKSet(new URL(`${this.base}/.well-known/jwks.json`));
        try {
            const started = performance.now();
            const { payload } = await jwtVerify(jwt, jwks, {
                algorithms: ["EdDSA"],
                issuer: origin,
                audience: origin,
            });
            const ms = Math.round(performance.now() - started);
            const header = decodeProtectedHeader(jwt);
            const lifetime = (payload.exp ?? 0) - (payload.iat ?? 0);
            this.record(
                "JWT verifies against the JWKS",
                payload.sub === userId ? "pass" : "fail",
                `${header.alg} kid ${header.kid ?? "none"}, iss and aud ${origin}, ` +
                    `sub ${payload.sub === userId ? "is" : "is not"} the user id, ` +
                    `lives ${Math.round(lifetime / 60)} minutes, first verify ${ms} ms with the JWKS fetch`,
            );
        } catch (error) {
            this.record("JWT verifies against the JWKS", "fail", String(error));
        }
    }

    async apple(token: string | undefined, nonce: string | undefined): Promise<SignedIn | null> {
        if (!token) {
            this.record(
                "native Apple sign-in with an idToken",
                "waiting",
                "set APPLE_ID_TOKEN from the app's Sign in with Apple on the shared simulator",
            );
            return null;
        }
        const response = await this.post("/sign-in/social", {
            provider: "apple",
            idToken: { token, ...(nonce ? { nonce } : {}) },
        });
        const body = (await response.json().catch(() => ({}))) as Parameters<Smoke["signed"]>[1] & {
            code?: string;
            message?: string;
        };
        const signed = response.ok ? this.signed(response, body) : null;
        this.record(
            "native Apple sign-in with an idToken",
            signed ? "pass" : "fail",
            signed
                ? "sign-in/social with provider apple and an idToken opened a session"
                : `answered ${response.status} ${body.code ?? ""} ${body.message ?? ""}`.trim(),
        );
        return signed;
    }

    /** The webhook signatures are checked against the same JWKS, so it needs an Ed25519 key. */
    async webhookKey(): Promise<void> {
        const response = await fetch(`${this.base}/.well-known/jwks.json`);
        const body = (await response.json().catch(() => ({}))) as {
            keys?: { kty?: string; crv?: string; kid?: string }[];
        };
        const keys = (body.keys ?? []).filter((k) => k.kty === "OKP" && k.crv === "Ed25519");
        this.record(
            "JWKS holds an Ed25519 key for webhook signatures",
            keys.length > 0 ? "pass" : "fail",
            `${keys.length} Ed25519 key${keys.length === 1 ? "" : "s"} (${keys.map((k) => k.kid).join(", ")})`,
        );
    }

    /** A second get-session gives a fresh JWT for the same user, which is what refresh does. */
    async refresh(signed: SignedIn): Promise<void> {
        const response = await fetch(`${this.base}/get-session?disableCookieCache=true`, {
            headers: { origin: this.origin, authorization: `Bearer ${signed.token}` },
        });
        const jwt = response.headers.get("set-auth-jwt");
        const sub = jwt ? decodeJwt(jwt).sub : null;
        this.record(
            "refresh returns a new JWT",
            sub === signed.userId ? "pass" : "fail",
            jwt
                ? `get-session by bearer again; sub ${sub === signed.userId ? "matches" : "differs"}`
                : `answered ${response.status} with no set-auth-jwt`,
        );
    }

    /** Google and Apple by redirect: Neon answers with the provider's page and a challenge cookie. */
    async socialStart(provider: "google" | "apple", expectedHost: RegExp): Promise<void> {
        const response = await this.post("/sign-in/social", {
            provider,
            callbackURL: `${this.origin}/v1/auth/${provider}/callback`,
            errorCallbackURL: `${this.origin}/v1/auth/${provider}/callback`,
            disableRedirect: true,
        });
        const body = (await response.json().catch(() => ({}))) as { url?: string };
        const challenge = response.headers
            .getSetCookie()
            .some((line) => /session_chall[ae]nge=/.test(line));
        const host = body.url ? new URL(body.url).host : "";
        this.record(
            `${provider === "google" ? "Google" : "Apple"} redirect starts`,
            response.ok && expectedHost.test(host) && challenge ? "pass" : "fail",
            `answered ${response.status}, sends the browser to ${host || "nowhere"}, challenge cookie ${challenge ? "set" : "missing"}; the browser leg is checked by hand in the app`,
        );
    }

    async signOut(signed: SignedIn, path: "/sign-out" | "/revoke-sessions"): Promise<void> {
        const response = await this.post(path, {}, signed);
        const after = await fetch(`${this.base}/get-session?disableCookieCache=true`, {
            headers: { origin: this.origin, authorization: `Bearer ${signed.token}` },
        });
        const ended = (await after.json().catch(() => null)) === null;
        this.record(
            path.slice(1),
            response.ok && ended ? "pass" : "fail",
            `answered ${response.status}; the session ${ended ? "has ended" : "still answers"}`,
        );
    }

    async remove(signed: SignedIn, label: string): Promise<void> {
        const response = await this.post("/delete-user", {}, signed);
        this.record(
            `delete-user (${label})`,
            response.ok ? "pass" : "fail",
            response.ok
                ? "removed the user this run made"
                : `answered ${response.status}; remove it with neonctl or delete from neon_auth."user"`,
        );
    }
}

export async function database(smoke: Smoke, spikeUrl: string | undefined): Promise<void> {
    for (const driver of ["pg", "http"] as const) {
        const name = `${driver === "pg" ? "Hyperdrive with pg" : "HTTP driver"} from an object`;
        if (!spikeUrl) {
            smoke.record(name, "waiting", "set SPIKE_URL to the staging spike Worker");
            continue;
        }
        const response = await fetch(new URL(`/db?driver=${driver}&runs=50`, spikeUrl));
        const result = (await response.json().catch(() => null)) as {
            firstMs?: number;
            p50Ms?: number;
            p95Ms?: number;
            conflictsIgnored?: boolean;
            standIn?: boolean;
            message?: string;
        } | null;
        if (!response.ok || !result) {
            smoke.record(name, "fail", `answered ${response.status}`);
            continue;
        }
        smoke.record(
            name,
            result.conflictsIgnored ? "pass" : "fail",
            `50 transactions with on conflict do nothing: first ${result.firstMs} ms, ` +
                `p50 ${result.p50Ms} ms, p95 ${result.p95Ms} ms` +
                (result.standIn ? " (HTTP stand-in over local Postgres)" : ""),
        );
    }
}

/** The columns of `neon_auth.account` the deletion job reads, from the branch's catalogue. */
export async function accountColumns(smoke: Smoke, url: string | undefined): Promise<void> {
    const name = "neon_auth.account columns for the deletion job";
    if (!url) {
        smoke.record(name, "waiting", "set NEON_SMOKE_DATABASE_URL to the branch's direct string");
        return;
    }
    const db = pgDriver(url);
    try {
        const columns = await neonAccountColumns(db);
        smoke.record(
            name,
            columns ? "pass" : "fail",
            columns
                ? `user ${columns.user}, provider ${columns.provider}, refresh token ${columns.refresh}`
                : "the table or its user, provider and refresh token columns weren't found",
        );
    } catch (error) {
        smoke.record(name, "fail", String(error));
    } finally {
        await db.close();
    }
}

/**
 * The whole email flow through a Rally Worker set up against the branch: Neon posts `send.otp` to
 * the Worker, which checks the signature and emails the code, so a code arriving proves the
 * webhook. Then refresh and both redirects through the Worker's own routes, and the user is
 * deleted.
 */
export async function throughWorker(
    smoke: Smoke,
    api: string | undefined,
    email: string,
    code: () => Promise<string>,
): Promise<void> {
    if (!api) {
        smoke.record("sign-in through the Worker", "waiting", "set NEON_SMOKE_WORKER_URL");
        return;
    }
    const post = (path: string, body: unknown) =>
        fetch(`${api}${path}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
        });
    const started = await post("/v1/auth/email/start", { email });
    smoke.record(
        "Worker: email start",
        started.status === 204 ? "pass" : "fail",
        `answered ${started.status}`,
    );
    if (started.status !== 204) return;
    const verified = await post("/v1/auth/email/verify", { email, code: await code() });
    const session = (await verified.json().catch(() => ({}))) as {
        session?: string;
        playerId?: string;
        jwt?: string;
    };
    smoke.record(
        "Worker: the webhook emailed the code and it signed in",
        verified.ok && session.session ? "pass" : "fail",
        `verify answered ${verified.status}`,
    );
    if (!session.session) return;
    const refreshed = await post("/v1/auth/refresh", { session: session.session });
    smoke.record("Worker: refresh", refreshed.ok ? "pass" : "fail", `answered ${refreshed.status}`);
    for (const [provider, host] of [
        ["google", /accounts\.google\.com|localhost:9509/],
        ["apple", /appleid\.apple\.com|localhost:9509/],
    ] as const) {
        const start = await fetch(`${api}/v1/auth/${provider}/start?to=app`, {
            redirect: "manual",
        });
        const location = start.headers.get("location") ?? "";
        smoke.record(
            `Worker: ${provider} start`,
            start.status === 302 && host.test(location) ? "pass" : "fail",
            `answered ${start.status} to ${location ? new URL(location).host : "nowhere"}`,
        );
    }
    await smoke.remove(
        { token: session.session, cookie: null, userId: session.playerId ?? "", createdAt: null },
        "Worker user",
    );
}

async function healthy(url: string): Promise<boolean> {
    return fetch(url)
        .then((response) => response.ok)
        .catch(() => false);
}

/** Starts a local server with `pnpm <script>` unless something already answers, and its stop. */
async function local(script: string, health: string): Promise<() => void> {
    if (await healthy(health)) return () => undefined;
    const child: ChildProcess = spawn("pnpm", [script], {
        cwd: join(import.meta.dirname, ".."),
        stdio: "ignore",
        detached: true,
    });
    const stop = () => {
        if (child.pid) process.kill(-child.pid, "SIGTERM");
    };
    for (let attempt = 0; attempt < 90; attempt += 1) {
        if (await healthy(health)) return stop;
        await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    stop();
    throw new Error(`\`pnpm ${script}\` didn't answer at ${health}.`);
}

const LOCAL_WORKER = "http://localhost:9501";
const LOCAL_FAKES = "http://localhost:9509";

async function fakeAppleToken(email: string): Promise<string> {
    const response = await fetch(`${LOCAL_FAKES}/apple/test/token`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
    });
    return ((await response.json()) as { id_token: string }).id_token;
}

async function main(args: string[]): Promise<number> {
    const dryRun = args.includes("--dry-run");
    const stamp = Date.now().toString(36);
    const stops: (() => void)[] = [];
    let workerUrl: string | undefined;
    let databaseUrl: string | undefined;
    let base: string;
    let origin: string;
    let email: string;
    let spikeUrl: string | undefined;
    let code: () => Promise<string>;
    let appleToken: string | undefined;
    let appleNonce: string | undefined;
    if (dryRun) {
        stops.push(await localSpike());
        stops.push(await local("fakes", `${LOCAL_FAKES}/health`));
        stops.push(await local("worker", `${LOCAL_WORKER}/v1/health`));
        base = `${LOCAL_WORKER}/fake/neon`;
        origin = LOCAL_WORKER;
        email = freshEmail("smoke@rally.localhost", stamp);
        spikeUrl = LOCAL_SPIKE_URL;
        workerUrl = LOCAL_WORKER;
        code = async () => STAND_IN_CODE;
        appleToken = await fakeAppleToken(freshEmail("apple@rally.localhost", stamp));
    } else {
        const missing = ["NEON_AUTH_BASE_URL", "NEON_SMOKE_EMAIL", "NEON_SMOKE_ORIGIN"].filter(
            (name) => !process.env[name],
        );
        if (missing.length > 0) {
            process.stderr.write(`Missing ${missing.join(", ")}. Or pass --dry-run.\n`);
            return 2;
        }
        base = (process.env.NEON_AUTH_BASE_URL ?? "").replace(/\/$/, "");
        origin = process.env.NEON_SMOKE_ORIGIN ?? "";
        email = freshEmail(process.env.NEON_SMOKE_EMAIL ?? "", stamp);
        spikeUrl = process.env.SPIKE_URL;
        appleToken = process.env.APPLE_ID_TOKEN;
        appleNonce = process.env.APPLE_ID_NONCE;
        workerUrl = process.env.NEON_SMOKE_WORKER_URL?.replace(/\/$/, "");
        databaseUrl = process.env.NEON_SMOKE_DATABASE_URL;
        code = async () => {
            if (process.env.NEON_SMOKE_OTP) return process.env.NEON_SMOKE_OTP;
            const prompt = createInterface({ input: process.stdin, output: process.stdout });
            const answer = await prompt.question(`Code sent to ${email}: `);
            prompt.close();
            return answer.trim();
        };
    }
    const smoke = new Smoke(base, origin);
    try {
        process.stdout.write(`Neon Auth at ${base}${dryRun ? " (stand-in)" : ""}\n`);
        await smoke.webhookKey();
        const signed = await smoke.emailCode(email, code);
        if (signed) {
            const jwt = await smoke.session(signed);
            if (jwt) await smoke.verify(jwt, signed.userId);
            await smoke.refresh(signed);
            await smoke.signOut(signed, "/sign-out");
        }
        const again = await smoke.emailCode(email, code, false);
        if (again) await smoke.signOut(again, "/revoke-sessions");
        const last = await smoke.emailCode(email, code, false);
        if (last) await smoke.remove(last, "email user");
        const local = /localhost|127\.0\.0\.1/;
        await smoke.socialStart("google", dryRun ? local : /accounts\.google\.com$/);
        await smoke.socialStart("apple", dryRun ? local : /appleid\.apple\.com$/);
        const apple = await smoke.apple(appleToken, appleNonce);
        if (apple) await smoke.remove(apple, "Apple user");
        await accountColumns(smoke, databaseUrl);
        await throughWorker(smoke, workerUrl, freshEmail(email, `${stamp}w`), code);
        await database(smoke, spikeUrl);
        if (dryRun) {
            const sdk = (await (await fetch(`${LOCAL_SPIKE_URL}/auth/sdk`)).json()) as {
                imported: boolean;
                signedIn: boolean;
                sessionRead: boolean;
                jwtExposed: boolean;
                importError: string | null;
            };
            smoke.record(
                "@neon/auth/server in workerd",
                sdk.imported && sdk.signedIn && sdk.sessionRead ? "pass" : "fail",
                sdk.imported
                    ? `imports and signs in under nodejs_compat; set-auth-jwt ${sdk.jwtExposed ? "reaches" : "doesn't reach"} the caller`
                    : `import failed: ${sdk.importError ?? "unknown"}`,
            );
        }
    } finally {
        for (const stop of stops) stop();
    }
    const failed = smoke.checks.filter((check) => check.status === "fail").length;
    const waiting = smoke.checks.filter((check) => check.status === "waiting").length;
    process.stdout.write(
        `\n${smoke.checks.length - failed - waiting} passed, ${failed} failed, ${waiting} waiting.\n`,
    );
    return failed > 0 ? 1 : 0;
}

if (import.meta.main) {
    process.exit(await main(process.argv.slice(2)));
}
