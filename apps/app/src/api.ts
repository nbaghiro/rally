import { useEffect, useSyncExternalStore } from "react";
import { Platform } from "react-native";
import type { z } from "zod";

import type { GuestSession, Session } from "@rally/contract/auth";
import type { ServerConfig } from "@rally/contract/config";
import { ErrorBody, type ErrorCode } from "@rally/contract/errors";
import { PROTOCOL_VERSION } from "@rally/contract/protocol";
import { ROUTES, type RouteKey } from "@rally/contract/routes";

import { KEY, read, write } from "./device.ts";

/**
 * Calls to the Worker, typed by the contract's routes table, and the credentials they carry
 * (plan.md "Tokens"). An account keeps Neon's session token in the secure store (localStorage on
 * the web) and a 15-minute JWT in memory, refreshed with the session token shortly before it
 * expires. A guest keeps the Worker's 30-day guest JWT, which is refreshed the same way. The web
 * player is served by the Worker under /play, so on the web it calls its own origin; the phones
 * call `EXPO_PUBLIC_API_URL`, which store builds must set (app.config.ts checks it).
 */

type Routes = typeof ROUTES;
export type BodyOf<K extends RouteKey> = Routes[K] extends { body: z.ZodType }
    ? z.input<Routes[K]["body"]>
    : undefined;
export type ReplyOf<K extends RouteKey> = Routes[K]["reply"] extends z.ZodType
    ? z.output<Routes[K]["reply"]>
    : null;
type Query = Record<string, string | number | boolean | undefined>;

export function apiUrl(): string {
    // The built web player is served by the Worker under /play, so it calls its own origin. The
    // dev server on 9504 is another origin and calls the API's address instead.
    if (Platform.OS === "web" && typeof window !== "undefined" && !__DEV__) {
        return window.location.origin;
    }
    return (process.env.EXPO_PUBLIC_API_URL?.trim() || "http://localhost:9501").replace(/\/$/, "");
}

/** A refusal from the API, with the contract's code, or `offline` when nothing answered. */
export class ApiError extends Error {
    readonly code: ErrorCode | "offline";
    readonly suggestions: string[];
    readonly field: string | null;
    readonly retryAt: string | null;

    constructor(
        code: ErrorCode | "offline",
        extra: { message?: string; suggestions?: string[]; field?: string; retryAt?: string } = {},
    ) {
        super(extra.message ?? code);
        this.name = "ApiError";
        this.code = code;
        this.suggestions = extra.suggestions ?? [];
        this.field = extra.field ?? null;
        this.retryAt = extra.retryAt ?? null;
    }
}

export function errorCode(error: unknown): ErrorCode | "offline" | null {
    return error instanceof ApiError ? error.code : null;
}

function pathFor(pattern: string, params: Record<string, string> = {}, query: Query = {}) {
    const path = pattern.replace(/:(\w+)/g, (_, name: string) =>
        encodeURIComponent(params[name] ?? ""),
    );
    const search = new URLSearchParams();
    for (const [name, value] of Object.entries(query)) {
        if (value !== undefined) search.set(name, String(value));
    }
    const text = search.toString();
    return text ? `${path}?${text}` : path;
}

/** One request, with whatever JWT the caller passes. Most callers want `api` instead. */
export async function call<K extends RouteKey>(
    key: K,
    options: {
        body?: BodyOf<K>;
        jwt?: string;
        params?: Record<string, string>;
        query?: Query;
    } = {},
): Promise<ReplyOf<K>> {
    const [method = "GET", pattern = "/"] = key.split(" ");
    const headers: Record<string, string> = { accept: "application/json" };
    if (options.body !== undefined) headers["content-type"] = "application/json";
    if (options.jwt) headers.authorization = `Bearer ${options.jwt}`;
    let response: Response;
    try {
        response = await fetch(`${apiUrl()}${pathFor(pattern, options.params, options.query)}`, {
            method,
            headers,
            ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
        });
    } catch {
        throw new ApiError("offline");
    }
    if (!response.ok) {
        const parsed = ErrorBody.safeParse(await response.json().catch(() => null));
        if (!parsed.success) throw new ApiError("server_error");
        const { code, message, suggestions, field, retryAt } = parsed.data.error;
        if (code === "update_required") markUpdateRequired();
        throw new ApiError(code, {
            ...(message ? { message } : {}),
            ...(suggestions ? { suggestions } : {}),
            ...(field ? { field } : {}),
            ...(retryAt ? { retryAt } : {}),
        });
    }
    const schema = ROUTES[key].reply;
    if (schema === null || response.status === 204) return null as ReplyOf<K>;
    const parsed = schema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new ApiError("server_error", { message: parsed.error.message });
    return parsed.data as ReplyOf<K>;
}

// Credentials

export type Credentials = "account" | "guest" | null;

const REFRESH_EARLY_MS = 60_000;
/** A guest JWT lasts 30 days; it is swapped for a fresh one once it has less than this left. */
const GUEST_REFRESH_MS = 7 * 24 * 60 * 60 * 1000;

let sessionToken: string | null = null;
let guestToken: { jwt: string; expiresAt: number } | null = null;
let token: { jwt: string; expiresAt: number } | null = null;
let refreshing: Promise<string> | null = null;
let onSignedOut: () => void = () => undefined;

/** Called when the server says the stored session has ended, so the app can show the start. */
export function whenSignedOut(listener: () => void): void {
    onSignedOut = listener;
}

function expiryOf(jwt: string): number {
    try {
        const payload = jwt.split(".")[1] ?? "";
        const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
        const exp = (JSON.parse(json) as { exp?: unknown }).exp;
        return typeof exp === "number" ? exp * 1000 : 0;
    } catch {
        return 0;
    }
}

/** Reads what the device holds at launch. */
export async function loadCredentials(): Promise<Credentials> {
    sessionToken = await read(KEY.session);
    const guest = await read(KEY.guest);
    guestToken = guest ? { jwt: guest, expiresAt: expiryOf(guest) } : null;
    if (sessionToken) return "account";
    return guestToken ? "guest" : null;
}

export function credentials(): Credentials {
    if (sessionToken) return "account";
    return guestToken ? "guest" : null;
}

/** The session token, for the routes that take it in the body (sign-up, sign-out, deletion). */
export function currentSessionToken(): string | null {
    return sessionToken;
}

/** The guest JWT this device holds, sent with a sign-in so the guest's rows move across. */
export function guestJwt(): string | undefined {
    return guestToken?.jwt;
}

export async function adoptAccount(signed: Session): Promise<void> {
    sessionToken = signed.session;
    token = { jwt: signed.jwt, expiresAt: Date.parse(signed.expiresAt) };
    await write(KEY.session, signed.session);
    if (signed.merged) await forgetGuest();
}

async function adoptGuest(guest: GuestSession): Promise<void> {
    guestToken = { jwt: guest.jwt, expiresAt: Date.parse(guest.expiresAt) };
    await write(KEY.guest, guest.jwt);
}

export async function forgetGuest(): Promise<void> {
    guestToken = null;
    await write(KEY.guest, null);
}

/** Drops the account on this device. A guest JWT, if any, stays for unsaved guest results. */
export async function forgetAccount(): Promise<void> {
    sessionToken = null;
    token = null;
    await write(KEY.session, null);
}

/** Makes a guest, or refreshes the one this device holds when it is close to expiry. */
export async function ensureGuest(): Promise<string> {
    if (guestToken && guestToken.expiresAt - GUEST_REFRESH_MS > Date.now()) {
        return guestFromJwt(guestToken.jwt);
    }
    const fresh = await call("POST /v1/auth/guest", {
        body: guestToken ? { jwt: guestToken.jwt } : {},
    });
    await adoptGuest(fresh);
    return fresh.playerId;
}

function guestFromJwt(jwt: string): string {
    try {
        const payload = jwt.split(".")[1] ?? "";
        const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
        const sub = (JSON.parse(json) as { sub?: unknown }).sub;
        return typeof sub === "string" ? sub : "";
    } catch {
        return "";
    }
}

async function refresh(): Promise<string> {
    if (sessionToken) {
        try {
            const fresh = await call("POST /v1/auth/refresh", { body: { session: sessionToken } });
            token = { jwt: fresh.jwt, expiresAt: Date.parse(fresh.expiresAt) };
            return fresh.jwt;
        } catch (error) {
            if (error instanceof ApiError && error.code === "session_expired") {
                await forgetAccount();
                onSignedOut();
            }
            throw error;
        }
    }
    if (guestToken) {
        if (guestToken.expiresAt - REFRESH_EARLY_MS < Date.now()) await ensureGuest();
        if (guestToken) return guestToken.jwt;
    }
    throw new ApiError("unauthorized");
}

/** A JWT for the API and the sockets, refreshed when it is about to expire. */
export function jwt(): Promise<string> {
    if (sessionToken && token && token.expiresAt - REFRESH_EARLY_MS > Date.now()) {
        return Promise.resolve(token.jwt);
    }
    if (!sessionToken && guestToken && guestToken.expiresAt - REFRESH_EARLY_MS > Date.now()) {
        return Promise.resolve(guestToken.jwt);
    }
    refreshing ??= refresh().finally(() => {
        refreshing = null;
    });
    return refreshing;
}

/** Forgets the in-memory JWT, so the next call refreshes it (after a socket says it expired). */
export function dropJwt(): void {
    token = null;
}

/** A request as the signed-in player or guest. An expired JWT is refreshed and tried once more. */
export async function api<K extends RouteKey>(
    key: K,
    options: { body?: BodyOf<K>; params?: Record<string, string>; query?: Query } = {},
): Promise<ReplyOf<K>> {
    try {
        return await call(key, { ...options, jwt: await jwt() });
    } catch (error) {
        if (!(error instanceof ApiError) || error.code !== "unauthorized" || !sessionToken) {
            throw error;
        }
        dropJwt();
        return call(key, { ...options, jwt: await jwt() });
    }
}

/** Development routes outside the contract (`/v1/dev/*`), refused unless stand-ins are on. */
export async function devCall(path: string, body?: unknown): Promise<unknown> {
    let auth: string | undefined;
    try {
        auth = await jwt();
    } catch {
        auth = undefined;
    }
    const response = await fetch(`${apiUrl()}/v1/dev${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {
            accept: "application/json",
            ...(body === undefined ? {} : { "content-type": "application/json" }),
            ...(auth ? { authorization: `Bearer ${auth}` } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }).catch(() => null);
    if (!response) throw new ApiError("offline");
    if (!response.ok) throw new ApiError("server_error", { message: await response.text() });
    return response.json().catch(() => null);
}

// Server config and the forced update

let config: ServerConfig | null = null;
let updateRequired = false;
const configListeners = new Set<() => void>();

function emitConfig() {
    for (const listener of configListeners) listener();
}

/** Set when the server's minimum protocol is above ours, from config, a reply or a socket. */
export function markUpdateRequired(): void {
    if (updateRequired) return;
    updateRequired = true;
    emitConfig();
}

export async function loadConfig(): Promise<ServerConfig | null> {
    try {
        config = await call("GET /v1/config");
        if (config.minProtocol > PROTOCOL_VERSION) updateRequired = true;
        emitConfig();
    } catch {
        // Without a connection the cached config stays; the lobby shows its offline state.
    }
    return config;
}

function subscribeConfig(listener: () => void) {
    configListeners.add(listener);
    return () => {
        configListeners.delete(listener);
    };
}

/** The server's config (maintenance, minimum protocol, the first daily's date) and the update flag. */
export function useServerConfig(): { config: ServerConfig | null; updateRequired: boolean } {
    const snapshot = useSyncExternalStore(
        subscribeConfig,
        () => `${updateRequired}:${config?.now ?? ""}`,
        () => `${updateRequired}:${config?.now ?? ""}`,
    );
    useEffect(() => {
        if (!config) loadConfig().catch(() => null);
    }, []);
    return { config, updateRequired: snapshot.startsWith("true") };
}
