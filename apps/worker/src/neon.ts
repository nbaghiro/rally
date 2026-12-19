// Neon Auth, called server to server with fetch. The app only ever talks to the Worker; the Worker
// calls Neon's Better Auth endpoints with the site's origin, which the branch lists as trusted.
// With the stand-ins on, requests to the Worker's own `/fake/neon` base are answered in the
// isolate by the stand-in, so everything here is the production code path.
import { decodeJwt, flattenedVerify } from "jose";

import { ApiError } from "./api.ts";
import { now } from "./clock.ts";
import { readConfig } from "./config.ts";
import type { Env } from "./env.ts";
import { neonKeys } from "./auth.ts";
import { STAND_IN_PATH, standInNeon, type Deliver } from "./fakes.ts";

export const SESSION_COOKIE = "__Secure-neon-auth.session_token";
export const CHALLENGE_COOKIE = "__Secure-neon-auth.session_challenge";
/** An older spelling the SDK still sends, kept so a branch on either version answers. */
export const LEGACY_CHALLENGE_COOKIE = "__Secure-neon-auth.session_challange";
export const VERIFIER_PARAM = "neon_auth_session_verifier";

/** Neon's webhook deliveries older than this are refused, as its guide recommends. */
export const WEBHOOK_TOLERANCE_MS = 5 * 60 * 1000;

export type NeonUser = { id: string; email: string | null; name: string | null };

export type SignedIn = {
    /** Neon's opaque session token, kept by the app in its secure store. */
    token: string;
    user: NeonUser;
    /** The 15-minute EdDSA JWT from `set-auth-jwt`. */
    jwt: string;
    jwtExpiresAt: string;
};

export type SocialProvider = "google" | "apple";

/** A failure on Neon's side or between us and Neon, as opposed to a wrong code or session. */
export class NeonUnavailable extends Error {}

type Reply = { status: number; body: unknown; headers: Headers };

function base(env: Env): string {
    const value = env.NEON_AUTH_BASE_URL?.trim();
    if (!value) throw new NeonUnavailable("NEON_AUTH_BASE_URL isn't set.");
    return value.replace(/\/$/, "");
}

function user(value: unknown): NeonUser | null {
    if (!value || typeof value !== "object") return null;
    const record = value as Record<string, unknown>;
    if (typeof record.id !== "string") return null;
    return {
        id: record.id,
        email: typeof record.email === "string" ? record.email : null,
        name: typeof record.name === "string" ? record.name : null,
    };
}

function cookieValue(headers: Headers, names: readonly string[]): string | null {
    for (const line of headers.getSetCookie()) {
        const pair = line.split(";")[0] ?? "";
        const at = pair.indexOf("=");
        if (at < 0) continue;
        if (names.includes(pair.slice(0, at).trim())) {
            return decodeURIComponent(pair.slice(at + 1).trim());
        }
    }
    return null;
}

function errorCode(body: unknown): string {
    if (body && typeof body === "object" && "code" in body && typeof body.code === "string") {
        return body.code;
    }
    return "";
}

/** Neon's email code errors, as the codes the app chooses its copy from. */
function codeError(reply: Reply): ApiError {
    const code = errorCode(reply.body).toUpperCase();
    if (code.includes("EXPIRED")) return new ApiError("code_expired");
    if (code.includes("TOO_MANY") || reply.status === 429) {
        return new ApiError("too_many_attempts");
    }
    if (reply.status >= 500) throw new NeonUnavailable(`Neon Auth answered ${reply.status}.`);
    return new ApiError("code_invalid");
}

export class NeonAuth {
    private readonly env: Env;
    private readonly deliver: Deliver | undefined;

    constructor(env: Env, deliver?: Deliver) {
        this.env = env;
        this.deliver = deliver;
    }

    private async call(
        method: "GET" | "POST",
        path: string,
        options: {
            body?: unknown;
            token?: string;
            cookies?: Record<string, string>;
            query?: Record<string, string>;
        } = {},
    ): Promise<Reply> {
        const url = new URL(`${base(this.env)}${path}`);
        for (const [name, value] of Object.entries(options.query ?? {})) {
            url.searchParams.set(name, value);
        }
        const headers = new Headers({ origin: readConfig(this.env).siteUrl });
        if (options.body !== undefined) headers.set("content-type", "application/json");
        if (options.token) headers.set("authorization", `Bearer ${options.token}`);
        const cookies = Object.entries(options.cookies ?? {});
        if (cookies.length > 0) {
            headers.set(
                "cookie",
                cookies.map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("; "),
            );
        }
        const request = new Request(url, {
            method,
            headers,
            body: options.body === undefined ? null : JSON.stringify(options.body),
            redirect: "manual",
        });
        let response: Response;
        try {
            response =
                readConfig(this.env).standIns && url.pathname.startsWith(`${STAND_IN_PATH}/`)
                    ? await standInNeon(this.env, request, this.deliver)
                    : await fetch(request);
        } catch (error) {
            throw new NeonUnavailable(`Neon Auth couldn't be reached: ${String(error)}`);
        }
        const body: unknown = await response.json().catch(() => null);
        return { status: response.status, body, headers: response.headers };
    }

    /** Asks Neon to send a sign-in code; Neon posts `send.otp` to our webhook, which emails it. */
    async sendCode(email: string): Promise<void> {
        const reply = await this.call("POST", "/email-otp/send-verification-otp", {
            body: { email, type: "sign-in" },
        });
        if (reply.status === 429) throw new ApiError("rate_limited");
        if (reply.status >= 400) {
            throw new NeonUnavailable(`send-verification-otp answered ${reply.status}.`);
        }
    }

    /** Signs in with the emailed code. A new address becomes a new Neon user. */
    async signInWithCode(email: string, code: string): Promise<SignedIn> {
        const reply = await this.call("POST", "/sign-in/email-otp", {
            body: { email, otp: code },
        });
        if (reply.status >= 400) throw codeError(reply);
        return this.opened(reply);
    }

    /** Sign in with Apple's identity token from the native button. */
    async signInWithIdToken(idToken: string, nonce: string | undefined): Promise<SignedIn> {
        const reply = await this.call("POST", "/sign-in/social", {
            body: { provider: "apple", idToken: { token: idToken, ...(nonce ? { nonce } : {}) } },
        });
        if (reply.status >= 500) throw new NeonUnavailable(`sign-in/social: ${reply.status}`);
        if (reply.status >= 400) throw new ApiError("unauthorized", "Apple sign-in was refused.");
        return this.opened(reply);
    }

    private async opened(reply: Reply): Promise<SignedIn> {
        const body = reply.body as { token?: unknown } | null;
        const token =
            typeof body?.token === "string"
                ? body.token
                : cookieValue(reply.headers, [SESSION_COOKIE]);
        if (!token) throw new NeonUnavailable("Neon Auth opened no session.");
        const session = await this.session(token);
        if (!session) throw new NeonUnavailable("Neon Auth didn't return the new session.");
        return session;
    }

    /**
     * Starts Google or Apple in the browser. Neon answers with the provider's address and a
     * challenge cookie that must come back with the verifier, which proves the answer belongs to
     * this browser.
     */
    async startSocial(
        provider: SocialProvider,
        callbackURL: string,
    ): Promise<{ url: string; challenge: string }> {
        const reply = await this.call("POST", "/sign-in/social", {
            body: { provider, callbackURL, errorCallbackURL: callbackURL, disableRedirect: true },
        });
        const url = (reply.body as { url?: unknown } | null)?.url;
        const challenge = cookieValue(reply.headers, [CHALLENGE_COOKIE, LEGACY_CHALLENGE_COOKIE]);
        if (reply.status >= 400 || typeof url !== "string" || !challenge) {
            throw new NeonUnavailable(`sign-in/social for ${provider} answered ${reply.status}.`);
        }
        return { url, challenge };
    }

    /** Swaps the verifier Neon put on the callback, with its challenge, for the session. */
    async finishSocial(verifier: string, challenge: string): Promise<SignedIn | null> {
        const reply = await this.call("GET", "/get-session", {
            query: { [VERIFIER_PARAM]: verifier, disableCookieCache: "true" },
            cookies: { [CHALLENGE_COOKIE]: challenge, [LEGACY_CHALLENGE_COOKIE]: challenge },
        });
        if (reply.status >= 500) throw new NeonUnavailable(`get-session: ${reply.status}`);
        const body = reply.body as { session?: { token?: unknown } } | null;
        const token =
            typeof body?.session?.token === "string"
                ? body.session.token
                : cookieValue(reply.headers, [SESSION_COOKIE]);
        return token ? this.read(reply, token) : null;
    }

    /** The session behind a token with a fresh JWT, or null when it has ended. */
    async session(token: string): Promise<SignedIn | null> {
        const reply = await this.call("GET", "/get-session", {
            token,
            query: { disableCookieCache: "true" },
        });
        if (reply.status >= 500) throw new NeonUnavailable(`get-session: ${reply.status}`);
        return this.read(reply, token);
    }

    private read(reply: Reply, token: string): SignedIn | null {
        if (reply.status >= 400 || !reply.body) return null;
        const found = user((reply.body as { user?: unknown }).user);
        const jwt = reply.headers.get("set-auth-jwt");
        if (!found || !jwt) return null;
        const exp = decodeJwt(jwt).exp ?? Math.floor(now() / 1000);
        return { token, user: found, jwt, jwtExpiresAt: new Date(exp * 1000).toISOString() };
    }

    async signOut(token: string): Promise<void> {
        const reply = await this.call("POST", "/sign-out", { token, body: {} });
        if (reply.status >= 500) throw new NeonUnavailable(`sign-out: ${reply.status}`);
    }

    /** Ends every session of the token's user, this one included. */
    async signOutEverywhere(token: string): Promise<void> {
        const reply = await this.call("POST", "/revoke-sessions", { token, body: {} });
        if (reply.status >= 500) throw new NeonUnavailable(`revoke-sessions: ${reply.status}`);
        await this.signOut(token);
    }

    /** Deletes the token's user. Neon wants a recent session for this; false when it refuses. */
    async deleteUser(token: string): Promise<boolean> {
        const reply = await this.call("POST", "/delete-user", { token, body: {} });
        if (reply.status >= 500) throw new NeonUnavailable(`delete-user: ${reply.status}`);
        return reply.status < 300;
    }
}

function base64url(bytes: Uint8Array): string {
    let text = "";
    for (const byte of bytes) text += String.fromCharCode(byte);
    return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Checks a Neon webhook's Ed25519 signature over the raw body and returns the parsed body. The
 * signature is a detached JWS (`header..signature`) over `timestamp.base64url(body)`, made with
 * the key in Neon Auth's JWKS whose `kid` the delivery names. Null when the delivery is unsigned,
 * forged, stale or not JSON.
 */
export async function verifyNeonWebhook(env: Env, request: Request): Promise<unknown> {
    const header = (name: string) =>
        request.headers.get(`neon-better-auth-${name}`) ?? request.headers.get(`x-neon-${name}`);
    const signature = header("signature");
    const kid = header("signature-kid");
    const timestamp = header("timestamp");
    if (!signature || !kid || !timestamp || !/^\d+$/.test(timestamp)) return null;
    if (Math.abs(now() - Number(timestamp)) > WEBHOOK_TOLERANCE_MS) return null;
    const [protectedHeader, empty, sig] = signature.split(".");
    if (!protectedHeader || empty !== "" || !sig) return null;
    const raw = new Uint8Array(await request.arrayBuffer());
    const payload = base64url(new TextEncoder().encode(`${timestamp}.${base64url(raw)}`));
    let keys: ReturnType<typeof neonKeys>;
    try {
        keys = neonKeys(env, base(env));
    } catch {
        return null;
    }
    try {
        await flattenedVerify(
            { protected: protectedHeader, payload, signature: sig },
            (jwsHeader, token) => keys({ ...jwsHeader, kid, alg: "EdDSA" }, token),
            { algorithms: ["EdDSA"] },
        );
        return JSON.parse(new TextDecoder().decode(raw)) as unknown;
    } catch {
        return null;
    }
}
