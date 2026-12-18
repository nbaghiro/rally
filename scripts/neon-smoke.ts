// Checks Neon Auth and Neon Postgres the way Rally will use them, against the `dev` branch:
// email-code sign-in creating a user, get-session returning `set-auth-jwt`, the JWT verified with
// jose against Neon's JWKS, the session length, native Apple sign-in with an idToken, and the
// match write from inside a Durable Object over Hyperdrive and over HTTP. It cleans up the user it
// made.
//
//   pnpm spike:neon --dry-run     against the local spike Worker's Neon stand-in (starts it if
//                                 needed) and its local Hyperdrive binding
//   pnpm spike:neon               the real run. Needs NEON_AUTH_BASE_URL (the dev branch's Auth
//                                 URL), NEON_SMOKE_EMAIL (an inbox you can read; a +tag is added)
//                                 and NEON_SMOKE_ORIGIN (an origin Neon Auth trusts). Optional:
//                                 NEON_SMOKE_OTP (else it asks), APPLE_ID_TOKEN and
//                                 APPLE_ID_NONCE from the app on the shared simulator, and
//                                 SPIKE_URL (the staging spike Worker) for the database checks.
import { createInterface } from "node:readline/promises";

import {
    createRemoteJWKSet,
    decodeProtectedHeader,
    generateKeyPair,
    jwtVerify,
    SignJWT,
} from "jose";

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

    async emailCode(email: string, code: () => Promise<string>): Promise<SignedIn | null> {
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

async function standInAppleToken(email: string): Promise<string> {
    const { privateKey } = await generateKeyPair("ES256");
    return new SignJWT({ email, email_verified: true })
        .setProtectedHeader({ alg: "ES256", kid: "stand-in" })
        .setIssuer("https://appleid.apple.com")
        .setAudience("app.rally.duels")
        .setSubject(`apple-${Date.now()}`)
        .setIssuedAt()
        .setExpirationTime("10m")
        .sign(privateKey);
}

async function main(args: string[]): Promise<number> {
    const dryRun = args.includes("--dry-run");
    const stamp = Date.now().toString(36);
    let stop = () => undefined as void;
    let base: string;
    let origin: string;
    let email: string;
    let spikeUrl: string | undefined;
    let code: () => Promise<string>;
    let appleToken: string | undefined;
    let appleNonce: string | undefined;
    if (dryRun) {
        stop = await localSpike();
        base = `${LOCAL_SPIKE_URL}/neon`;
        origin = LOCAL_SPIKE_URL;
        email = freshEmail("smoke@rally.localhost", stamp);
        spikeUrl = LOCAL_SPIKE_URL;
        code = async () => STAND_IN_CODE;
        appleToken = await standInAppleToken(freshEmail("apple@rally.localhost", stamp));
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
        const signed = await smoke.emailCode(email, code);
        if (signed) {
            const jwt = await smoke.session(signed);
            if (jwt) await smoke.verify(jwt, signed.userId);
            await smoke.remove(signed, "email user");
        }
        const apple = await smoke.apple(appleToken, appleNonce);
        if (apple) await smoke.remove(apple, "Apple user");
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
        stop();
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
