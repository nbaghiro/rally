import * as SecureStore from "expo-secure-store";
import { getCalendars } from "expo-localization";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";

import type { Session as SignedIn } from "@rally/contract/auth";
import type { Me, SignedUp } from "@rally/contract/account";

import { ApiError, call } from "./api.ts";

/**
 * Who is signed in. Neon's session token is kept in the secure store (localStorage on the web) and
 * the 15-minute JWT in memory, refreshed with the session token shortly before it expires
 * (plan.md "Tokens"). A new account sits in `profile` until the age gate and the username are
 * done. A guest JWT on the device goes with every sign-in so the guest's rows move across.
 */

export type SessionState =
    | { status: "loading" }
    | { status: "out" }
    | { status: "profile"; playerId: string }
    | { status: "in"; me: Me };

const KEY = {
    session: "rally.session",
    guest: "rally.guest",
    ageBlocked: "rally.age-blocked",
} as const;

/** How long a failed age gate keeps this device from trying again. */
const AGE_BLOCK_MS = 24 * 60 * 60 * 1000;
const REFRESH_EARLY_MS = 60_000;

async function read(key: string): Promise<string | null> {
    if (Platform.OS === "web") return globalThis.localStorage?.getItem(key) ?? null;
    return SecureStore.getItemAsync(key);
}

async function write(key: string, value: string | null): Promise<void> {
    if (Platform.OS === "web") {
        if (value === null) globalThis.localStorage?.removeItem(key);
        else globalThis.localStorage?.setItem(key, value);
        return;
    }
    if (value === null) await SecureStore.deleteItemAsync(key);
    else await SecureStore.setItemAsync(key, value);
}

let state: SessionState = { status: "loading" };
let token: { jwt: string; expiresAt: number } | null = null;
let sessionToken: string | null = null;
const listeners = new Set<() => void>();
const handoffs = new Map<string, Promise<void>>();

function set(next: SessionState) {
    state = next;
    for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function currentSession(): SessionState {
    return state;
}

export function useSession(): SessionState {
    return useSyncExternalStore(subscribe, currentSession, currentSession);
}

/** The device's timezone, as the account stores it. */
export function deviceTimezone(): string {
    return getCalendars()[0]?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}

async function leaveLocally() {
    token = null;
    sessionToken = null;
    await write(KEY.session, null);
    set({ status: "out" });
}

/** A JWT for the API, refreshed with the session token when it is about to expire. */
export async function jwt(): Promise<string> {
    if (token && token.expiresAt - REFRESH_EARLY_MS > Date.now()) return token.jwt;
    if (!sessionToken) throw new ApiError("unauthorized");
    try {
        const fresh = await call("POST /v1/auth/refresh", { body: { session: sessionToken } });
        token = { jwt: fresh.jwt, expiresAt: Date.parse(fresh.expiresAt) };
        return fresh.jwt;
    } catch (error) {
        if (error instanceof ApiError && error.code === "session_expired") await leaveLocally();
        throw error;
    }
}

async function loadMe(): Promise<void> {
    try {
        const me = await call("GET /v1/me", { jwt: await jwt() });
        set(me.guest ? { status: "profile", playerId: me.id } : { status: "in", me });
    } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (error.code === "not_found" && state.status !== "in") {
            const id = state.status === "profile" ? state.playerId : "";
            set({ status: "profile", playerId: id });
            return;
        }
        if (error.code === "unauthorized" || error.code === "account_deleted") {
            await leaveLocally();
            return;
        }
        throw error;
    }
}

/** Opens the stored session at launch. Without a connection the player starts signed out. */
export async function startSession(): Promise<void> {
    sessionToken = await read(KEY.session);
    if (!sessionToken) {
        set({ status: "out" });
        return;
    }
    try {
        await loadMe();
    } catch {
        if (state.status === "loading") set({ status: "out" });
    }
}

async function enter(signed: SignedIn): Promise<void> {
    sessionToken = signed.session;
    token = { jwt: signed.jwt, expiresAt: Date.parse(signed.expiresAt) };
    await write(KEY.session, signed.session);
    if (signed.merged) await write(KEY.guest, null);
    if (signed.needsProfile) {
        set({ status: "profile", playerId: signed.playerId });
        return;
    }
    await loadMe();
}

async function guest(): Promise<string | undefined> {
    return (await read(KEY.guest)) ?? undefined;
}

export async function sendCode(email: string): Promise<void> {
    await call("POST /v1/auth/email/start", { body: { email: email.trim() } });
}

export async function verifyCode(email: string, code: string): Promise<void> {
    const signed = await call("POST /v1/auth/email/verify", {
        body: { email: email.trim(), code, guest: await guest() },
    });
    await enter(signed);
}

/** Redeems the one-time code from a Google or Apple redirect. Each code is sent once. */
export function redeemHandoff(code: string): Promise<void> {
    const known = handoffs.get(code);
    if (known) return known;
    const running = (async () => {
        const signed = await call("POST /v1/auth/handoff", {
            body: { code, guest: await guest() },
        });
        await enter(signed);
    })();
    handoffs.set(code, running);
    return running;
}

export async function suggestUsername(): Promise<string> {
    const { username } = await call("GET /v1/usernames/suggest", { jwt: await jwt() });
    return username;
}

export async function checkUsername(username: string) {
    return call("GET /v1/usernames/:username", { jwt: await jwt(), params: { username } });
}

/** The age gate and the username. An under-13 answer removes the new identity on the server. */
export async function signUp(born: string, username: string): Promise<SignedUp> {
    if (!sessionToken) throw new ApiError("unauthorized");
    try {
        const done = await call("POST /v1/auth/sign-up", {
            jwt: await jwt(),
            body: {
                session: sessionToken,
                born,
                username,
                timezone: deviceTimezone(),
                guest: await guest(),
            },
        });
        if (done.merged) await write(KEY.guest, null);
        set({ status: "in", me: done.me });
        return done;
    } catch (error) {
        if (error instanceof ApiError && error.code === "age_blocked") {
            await write(KEY.ageBlocked, String(Date.now()));
            await leaveLocally();
        }
        throw error;
    }
}

/** True while a failed age gate on this device still holds. */
export async function ageBlocked(): Promise<boolean> {
    const at = Number(await read(KEY.ageBlocked));
    return Number.isFinite(at) && at > 0 && Date.now() - at < AGE_BLOCK_MS;
}

export async function signOut(): Promise<void> {
    const session = sessionToken;
    if (session) {
        await call("POST /v1/auth/sign-out", { body: { session, everywhere: false } }).catch(
            () => null,
        );
    }
    await leaveLocally();
}
