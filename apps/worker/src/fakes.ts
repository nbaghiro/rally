// The stand-in for Neon Auth, on only with RALLY_STAND_INS=1. It serves the same Better Auth
// endpoints the Worker calls in production, under `/fake/neon`, which is where NEON_AUTH_BASE_URL
// points locally: email codes (any address, the code 000000) with the signed `send.otp` webhook,
// Google and Apple through the stand-in pages on the fakes server, Apple's idToken, get-session
// with a 15-minute EdDSA JWT in `set-auth-jwt`, sign-out, revoke-sessions, delete-user and the
// JWKS. Session tokens are signed rather than stored, so they survive a restart; revocations and
// pending redirects live in the isolate.
import { FlattenedSign, SignJWT, createRemoteJWKSet, jwtVerify } from "jose";

import { appId } from "@rally/brand/product";
import { DEMO_ACCOUNTS } from "@rally/db/demo";

import { now } from "./clock.ts";
import { readConfig } from "./config.ts";
import type { Env } from "./env.ts";
import { devKey } from "./auth.ts";

export const STAND_IN_PATH = "/fake/neon";
export const STAND_IN_KID = "stand-in-1";
export const STAND_IN_CODE = "000000";
/** Neon's JWT plugin issues tokens for 15 minutes. */
export const NEON_JWT_SECONDS = 15 * 60;
const SESSION_SECONDS = 7 * 86_400;
const CODE_SECONDS = 5 * 60;
const MAX_ATTEMPTS = 5;
const REDIRECT_MS = 10 * 60 * 1000;

/** Hands a request to the Worker's own routes, which is how the stand-in delivers webhooks. */
export type Deliver = (request: Request) => Promise<Response>;

type Provider = "google" | "apple";
type Pending = { provider: Provider; callbackURL: string; challenge: string; until: number };
type Verifier = { token: string; challenge: string; until: number };
type Linked = { provider: Provider; subject: string; refreshToken: string | null };
/** Times in milliseconds. */
type Token = { sid: string; uid: string; email: string; iat: number; exp: number };

const pending = new Map<string, Pending>();
const verifiers = new Map<string, Verifier>();
const revoked = new Set<string>();
const revokedBefore = new Map<string, number>();
const gone = new Set<string>();
const emails = new Map<string, string>();
const attempts = new Map<string, number>();
const linked = new Map<string, Linked[]>();
const firstSeen = new Map<string, number>();

let pair: ReturnType<typeof devKey> | null = null;

function standInKey() {
    pair ??= devKey("rally neon auth stand-in, development only", STAND_IN_KID);
    return pair;
}

function standInBase(env: Env): string {
    return (env.NEON_AUTH_BASE_URL?.trim() || `http://localhost:9501${STAND_IN_PATH}`).replace(
        /\/$/,
        "",
    );
}

function fakesUrl(env: Env): string {
    return (env.FAKES_URL?.trim() || "http://localhost:9509").replace(/\/$/, "");
}

const encoder = new TextEncoder();

function b64url(bytes: Uint8Array): string {
    let text = "";
    for (const byte of bytes) text += String.fromCharCode(byte);
    return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64url(text: string): Uint8Array<ArrayBuffer> {
    const plain = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(plain, (c) => c.charCodeAt(0));
}

function random(bytes = 24): string {
    return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/**
 * The same address always signs in as the same user, so local accounts outlive a restart. Demo
 * addresses get their fixed ids; a deleted user's address gets a new id, as Neon would give it.
 */
async function userId(email: string): Promise<string> {
    const address = email.toLowerCase();
    const demo = Object.values(DEMO_ACCOUNTS).find((account) => account.email === address);
    for (let generation = 0; ; generation += 1) {
        const id = demo && generation === 0 ? demo.id : await derivedId(`${address}#${generation}`);
        if (!gone.has(id)) {
            emails.set(id, address);
            return id;
        }
    }
}

async function derivedId(seed: string): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(seed)));
    const bytes = digest.slice(0, 16);
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
    const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function issueToken(email: string): Promise<{ token: string; body: Token }> {
    const issued = now();
    const body: Token = {
        sid: random(9),
        uid: await userId(email),
        email: email.toLowerCase(),
        iat: issued,
        exp: issued + SESSION_SECONDS * 1000,
    };
    const payload = encoder.encode(JSON.stringify(body));
    const { privateKey } = await standInKey();
    const signature = new Uint8Array(await crypto.subtle.sign("Ed25519", privateKey, payload));
    return { token: `rs1.${b64url(payload)}.${b64url(signature)}`, body };
}

async function readToken(token: string | null): Promise<Token | null> {
    const [version, payload, signature] = token?.split(".") ?? [];
    if (version !== "rs1" || !payload || !signature) return null;
    const { jwk } = await standInKey();
    const key = await crypto.subtle.importKey(
        "jwk",
        { kty: "OKP", crv: "Ed25519", x: jwk.x ?? "" },
        { name: "Ed25519" },
        false,
        ["verify"],
    );
    let body: Token;
    try {
        const bytes = unb64url(payload);
        if (!(await crypto.subtle.verify("Ed25519", key, unb64url(signature), bytes))) return null;
        body = JSON.parse(new TextDecoder().decode(bytes)) as Token;
    } catch {
        return null;
    }
    if (body.exp <= now() || revoked.has(body.sid)) return null;
    if ((revokedBefore.get(body.uid) ?? 0) >= body.iat) return null;
    if (body.uid !== (await userId(body.email))) return null;
    return body;
}

/** An account JWT the way Neon issues it: EdDSA, `iss` and `aud` the Auth URL's origin. */
export async function signStandIn(
    env: Env,
    playerId: string,
    claims: Record<string, unknown> = {},
    seconds = NEON_JWT_SECONDS,
): Promise<{ jwt: string; exp: number }> {
    if (!readConfig(env).standIns) throw new Error("The Neon Auth stand-in is off.");
    const { privateKey } = await standInKey();
    const origin = new URL(standInBase(env)).origin;
    const issuedAt = Math.floor(now() / 1000);
    const exp = issuedAt + seconds;
    const jwt = await new SignJWT(claims)
        .setProtectedHeader({ alg: "EdDSA", kid: STAND_IN_KID })
        .setIssuer(origin)
        .setAudience(origin)
        .setSubject(playerId)
        .setIssuedAt(issuedAt)
        .setExpirationTime(exp)
        .sign(privateKey);
    return { jwt, exp };
}

/** Signs a webhook body the way Neon does: a detached JWS over `timestamp.base64url(body)`. */
export async function signStandInWebhook(
    raw: string,
    timestamp: number,
): Promise<Record<string, string>> {
    const { privateKey } = await standInKey();
    const input = encoder.encode(`${timestamp}.${b64url(encoder.encode(raw))}`);
    const jws = await new FlattenedSign(input)
        .setProtectedHeader({ alg: "EdDSA", kid: STAND_IN_KID })
        .sign(privateKey);
    return {
        "content-type": "application/json",
        "neon-better-auth-signature": `${jws.protected ?? ""}..${jws.signature}`,
        "neon-better-auth-signature-kid": STAND_IN_KID,
        "neon-better-auth-timestamp": String(timestamp),
        "neon-better-auth-event-type": "send.otp",
        "neon-better-auth-delivery-attempt": "1",
    };
}

/** Apple refresh tokens the stand-in holds for a user, as Neon keeps them in `neon_auth.account`. */
export function standInAppleTokens(playerId: string): string[] {
    return (linked.get(playerId) ?? [])
        .filter((account) => account.provider === "apple" && account.refreshToken)
        .map((account) => account.refreshToken as string);
}

/** The address a stand-in user signed in with since the Worker started, if any. */
export function standInEmail(playerId: string): string | null {
    return gone.has(playerId) ? null : (emails.get(playerId) ?? null);
}

/** The id the stand-in gives an address, as its sign-in would. */
export async function standInUserId(email: string): Promise<string> {
    return userId(email);
}

/** The providers a stand-in user has signed in with. */
export function standInMethods(playerId: string): string[] {
    return [...new Set((linked.get(playerId) ?? []).map((account) => account.provider))];
}

/** Removes a stand-in user, as Neon's delete-user does: its address signs in as a new user. */
function forget(playerId: string): void {
    linked.delete(playerId);
    firstSeen.delete(playerId);
    revokedBefore.delete(playerId);
    gone.add(playerId);
}

/**
 * A fresh session for a stand-in user, which the nightly deletion presents to the stand-in's
 * delete-user. Null when the stand-in has never seen the user since it started.
 */
export async function standInSessionFor(playerId: string): Promise<string | null> {
    const email = emails.get(playerId);
    if (!email || gone.has(playerId)) return null;
    return (await issueToken(email)).token;
}

const fail = (status: number, code: string, message: string) =>
    Response.json({ code, message }, { status });

function cookie(request: Request, name: string): string | null {
    for (const part of (request.headers.get("cookie") ?? "").split(/;\s*/)) {
        const at = part.indexOf("=");
        if (at > 0 && part.slice(0, at) === name) return decodeURIComponent(part.slice(at + 1));
    }
    return null;
}

function bearer(request: Request): string | null {
    return (
        /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ??
        cookie(request, "__Secure-neon-auth.session_token")
    );
}

async function json<T>(request: Request): Promise<Partial<T>> {
    return ((await request.json().catch(() => ({}))) ?? {}) as Partial<T>;
}

function sessionCookie(token: string): string {
    return `__Secure-neon-auth.session_token=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_SECONDS}`;
}

async function opened(email: string): Promise<Response> {
    const { token, body } = await issueToken(email);
    const headers = new Headers({ "content-type": "application/json" });
    headers.append("set-cookie", sessionCookie(token));
    if (!firstSeen.has(body.uid)) firstSeen.set(body.uid, body.iat);
    const user = {
        id: body.uid,
        email: body.email,
        name: body.email.split("@")[0] ?? "",
        createdAt: new Date(firstSeen.get(body.uid) ?? body.iat).toISOString(),
    };
    return new Response(JSON.stringify({ redirect: false, token, user }), { headers });
}

async function sendCode(env: Env, request: Request, deliver: Deliver | undefined) {
    const { email, type } = await json<{ email: string; type: string }>(request);
    if (!email || !email.includes("@")) return fail(400, "INVALID_EMAIL", "Invalid email.");
    const address = email.toLowerCase();
    attempts.delete(address);
    if (!deliver) return Response.json({ success: true });
    const at = now();
    const raw = JSON.stringify({
        event_id: crypto.randomUUID(),
        event_type: "send.otp",
        timestamp: new Date(at).toISOString(),
        context: { endpoint_id: "stand-in", project_name: "Rally (stand-in)" },
        user: { email: address },
        event_data: {
            otp_code: STAND_IN_CODE,
            otp_type: type ?? "sign-in",
            delivery_preference: "email",
            user_exists: false,
            expires_at: new Date(at + CODE_SECONDS * 1000).toISOString(),
            ip_address: "127.0.0.1",
            user_agent: request.headers.get("user-agent") ?? "",
        },
    });
    const origin = readConfig(env).siteUrl;
    await deliver(
        new Request(`${origin}/v1/auth/neon/webhook`, {
            method: "POST",
            headers: await signStandInWebhook(raw, at),
            body: raw,
        }),
    ).catch(() => undefined);
    // Neon answers 200 even when the webhook fails, so the caller can't tell.
    return Response.json({ success: true });
}

async function signInWithCode(request: Request) {
    const { email, otp } = await json<{ email: string; otp: string }>(request);
    if (!email) return fail(400, "INVALID_EMAIL", "Email is required.");
    const address = email.toLowerCase();
    const tries = (attempts.get(address) ?? 0) + 1;
    if (tries > MAX_ATTEMPTS) return fail(403, "TOO_MANY_ATTEMPTS", "Too many attempts.");
    if (otp !== STAND_IN_CODE) {
        attempts.set(address, tries);
        return fail(400, "INVALID_OTP", "Invalid OTP.");
    }
    attempts.delete(address);
    return opened(address);
}

async function providerClaims(env: Env, provider: Provider, idToken: string, audience: string) {
    const fakes = fakesUrl(env);
    const keys = createRemoteJWKSet(
        new URL(
            provider === "apple" ? `${fakes}/apple/auth/keys` : `${fakes}/google/oauth2/v3/certs`,
        ),
    );
    const { payload } = await jwtVerify(idToken, keys, {
        issuer: `${fakes}/${provider}`,
        audience,
    });
    if (typeof payload.email !== "string" || typeof payload.sub !== "string") {
        throw new Error("No email in the identity token.");
    }
    return { email: payload.email.toLowerCase(), subject: payload.sub };
}

async function link(email: string, account: Linked): Promise<void> {
    const id = await userId(email);
    const list = (linked.get(id) ?? []).filter(
        (known) => !(known.provider === account.provider && known.subject === account.subject),
    );
    list.push(account);
    linked.set(id, list);
}

function clientId(env: Env, provider: Provider): string {
    return provider === "apple"
        ? env.APPLE_SERVICES_ID?.trim() || `${appId(env.RALLY_APP_ID)}.web`
        : "rally-local.apps.googleusercontent.com";
}

async function social(env: Env, request: Request) {
    const body = await json<{
        provider: string;
        callbackURL: string;
        idToken: { token?: string; nonce?: string };
    }>(request);
    const provider = body.provider;
    if (provider !== "google" && provider !== "apple") {
        return fail(404, "PROVIDER_NOT_FOUND", "Provider not found.");
    }
    if (body.idToken?.token) {
        if (provider !== "apple") return fail(400, "ID_TOKEN_NOT_SUPPORTED", "Not supported.");
        try {
            const claims = await providerClaims(
                env,
                "apple",
                body.idToken.token,
                appId(env.RALLY_APP_ID),
            );
            await link(claims.email, { provider, subject: claims.subject, refreshToken: null });
            return opened(claims.email);
        } catch {
            return fail(401, "INVALID_TOKEN", "Invalid id token.");
        }
    }
    if (!body.callbackURL) return fail(400, "INVALID_CALLBACK", "callbackURL is required.");
    const state = random();
    const challenge = random();
    pending.set(state, {
        provider,
        callbackURL: body.callbackURL,
        challenge,
        until: now() + REDIRECT_MS,
    });
    const url = new URL(`${fakesUrl(env)}/${provider}/authorize`);
    url.searchParams.set("client_id", clientId(env, provider));
    url.searchParams.set("redirect_uri", `${standInBase(env)}/callback/${provider}`);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", provider === "apple" ? "name email" : "openid email profile");
    url.searchParams.set("state", state);
    const headers = new Headers({ "content-type": "application/json" });
    headers.append(
        "set-cookie",
        `__Secure-neon-auth.session_challenge=${challenge}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`,
    );
    return new Response(JSON.stringify({ url: url.toString(), redirect: false }), { headers });
}

async function callback(env: Env, request: Request, provider: Provider) {
    const url = new URL(request.url);
    const form =
        request.method === "POST"
            ? new URLSearchParams(await request.text())
            : new URLSearchParams();
    const field = (name: string) => url.searchParams.get(name) ?? form.get(name) ?? "";
    const started = pending.get(field("state"));
    pending.delete(field("state"));
    if (!started || started.provider !== provider || started.until < now()) {
        return fail(400, "STATE_MISMATCH", "Unknown or expired state.");
    }
    const back = new URL(started.callbackURL);
    if (field("error") || !field("code")) {
        back.searchParams.set("error", field("error") || "access_denied");
        return Response.redirect(back.toString(), 302);
    }
    const exchange = await fetch(`${fakesUrl(env)}/${provider}/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            grant_type: "authorization_code",
            code: field("code"),
            client_id: clientId(env, provider),
            redirect_uri: `${standInBase(env)}/callback/${provider}`,
        }),
    });
    const tokens = (await exchange.json().catch(() => ({}))) as {
        id_token?: string;
        refresh_token?: string;
    };
    if (!exchange.ok || !tokens.id_token) {
        back.searchParams.set("error", "token_exchange_failed");
        return Response.redirect(back.toString(), 302);
    }
    const claims = await providerClaims(env, provider, tokens.id_token, clientId(env, provider));
    await link(claims.email, {
        provider,
        subject: claims.subject,
        refreshToken: tokens.refresh_token ?? null,
    });
    const { token } = await issueToken(claims.email);
    const verifier = random();
    verifiers.set(verifier, { token, challenge: started.challenge, until: now() + REDIRECT_MS });
    back.searchParams.set("neon_auth_session_verifier", verifier);
    return Response.redirect(back.toString(), 302);
}

async function getSession(env: Env, request: Request) {
    const url = new URL(request.url);
    let token: string | null;
    const verifier = url.searchParams.get("neon_auth_session_verifier");
    if (verifier) {
        const found = verifiers.get(verifier);
        verifiers.delete(verifier);
        const challenge =
            cookie(request, "__Secure-neon-auth.session_challenge") ??
            cookie(request, "__Secure-neon-auth.session_challange");
        token = found && found.until >= now() && found.challenge === challenge ? found.token : null;
    } else {
        token = bearer(request);
    }
    const session = await readToken(token);
    if (!session || !token) return Response.json(null);
    const { jwt } = await signStandIn(env, session.uid, { email: session.email });
    const headers = new Headers({ "content-type": "application/json", "set-auth-jwt": jwt });
    if (verifier) headers.append("set-cookie", sessionCookie(token));
    return new Response(
        JSON.stringify({
            session: {
                id: session.sid,
                token,
                userId: session.uid,
                createdAt: new Date(session.iat).toISOString(),
                expiresAt: new Date(session.exp).toISOString(),
            },
            user: {
                id: session.uid,
                email: session.email,
                name: session.email.split("@")[0] ?? "",
                emailVerified: true,
            },
        }),
        { headers },
    );
}

/** Answers a request under `/fake/neon`. */
export async function standInNeon(
    env: Env,
    request: Request,
    deliver?: Deliver,
): Promise<Response> {
    if (!readConfig(env).standIns) {
        return Response.json({ code: "not_found", message: "No such route." }, { status: 404 });
    }
    const path = new URL(request.url).pathname.slice(STAND_IN_PATH.length);
    const post = request.method === "POST";
    if (request.method === "GET" && path === "/.well-known/jwks.json") {
        return Response.json({ keys: [(await standInKey()).jwk] });
    }
    if (post && path === "/email-otp/send-verification-otp") {
        return sendCode(env, request, deliver);
    }
    if (post && path === "/sign-in/email-otp") return signInWithCode(request);
    if (post && path === "/sign-in/social") return social(env, request);
    const back = /^\/callback\/(google|apple)$/.exec(path)?.[1];
    if (back) return callback(env, request, back as Provider);
    if (request.method === "GET" && path === "/get-session") return getSession(env, request);
    if (post && ["/sign-out", "/revoke-sessions", "/delete-user"].includes(path)) {
        const session = await readToken(bearer(request));
        if (!session) return fail(401, "UNAUTHORIZED", "No session.");
        if (path === "/sign-out") revoked.add(session.sid);
        if (path === "/revoke-sessions") {
            revokedBefore.set(session.uid, now());
        }
        if (path === "/delete-user") forget(session.uid);
        return Response.json({ success: true });
    }
    return fail(404, "NOT_FOUND", "No such stand-in route.");
}
