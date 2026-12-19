import { getCalendars } from "expo-localization";
import { useSyncExternalStore } from "react";

import type { Session as SignedIn } from "@rally/contract/auth";
import type { Me, SignedUp } from "@rally/contract/account";

import {
    adoptAccount,
    ApiError,
    api,
    call,
    currentSessionToken,
    ensureGuest,
    forgetAccount,
    forgetGuest,
    guestJwt,
    loadCredentials,
    whenSignedOut,
} from "./api.ts";
import { KEY, read, write } from "./device.ts";

/**
 * Who is using the app. `out` has no credentials yet; `guest` plays unrated ghost duels and
 * practice with a guest JWT (product.md 1.3); `profile` is a new account before the age gate and
 * the username; `in` is a signed-in account with its `/v1/me`. A guest JWT on the device goes with
 * every sign-in so the guest's rows move across.
 */

export type SessionState =
    | { status: "loading" }
    | { status: "out" }
    | { status: "guest"; playerId: string }
    | { status: "profile"; playerId: string }
    | { status: "in"; me: Me };

/** How long a failed age gate keeps this device from trying again. */
const AGE_BLOCK_MS = 24 * 60 * 60 * 1000;

let state: SessionState = { status: "loading" };
const listeners = new Set<() => void>();
const handoffs = new Map<string, Promise<void>>();

function set(next: SessionState) {
    state = next;
    for (const listener of listeners) listener();
}

export function subscribeSession(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function currentSession(): SessionState {
    return state;
}

export function useSession(): SessionState {
    return useSyncExternalStore(subscribeSession, currentSession, currentSession);
}

/** The player id behind the current state, or null when nobody is in. */
export function playerId(): string | null {
    if (state.status === "in") return state.me.id;
    if (state.status === "guest" || state.status === "profile") return state.playerId;
    return null;
}

/** The device's timezone, as the account stores it. */
export function deviceTimezone(): string {
    return getCalendars()[0]?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}

async function asGuestOrOut(): Promise<void> {
    const guest = guestJwt();
    if (!guest) {
        set({ status: "out" });
        return;
    }
    try {
        set({ status: "guest", playerId: await ensureGuest() });
    } catch {
        set({ status: "out" });
    }
}

whenSignedOut(() => {
    asGuestOrOut().catch(() => set({ status: "out" }));
});

/** Replaces the signed-in player's `/v1/me`, after a change made elsewhere (settings, username). */
export function setMe(me: Me): void {
    if (state.status === "in" || state.status === "profile") set({ status: "in", me });
}

export async function refreshMe(): Promise<void> {
    try {
        const me = await api("GET /v1/me");
        set(me.guest ? { status: "profile", playerId: me.id } : { status: "in", me });
    } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (error.code === "not_found" && state.status !== "in") {
            const id = state.status === "profile" ? state.playerId : "";
            set({ status: "profile", playerId: id });
            return;
        }
        if (error.code === "unauthorized" || error.code === "account_deleted") {
            await forgetAccount();
            await asGuestOrOut();
            return;
        }
        throw error;
    }
}

/** Opens what the device holds at launch. Without a connection a stored account stays out. */
export async function startSession(): Promise<void> {
    const held = await loadCredentials();
    if (held === "account") {
        try {
            await refreshMe();
        } catch {
            if (state.status === "loading") await asGuestOrOut();
        }
        return;
    }
    if (held === "guest") {
        await asGuestOrOut();
        return;
    }
    set({ status: "out" });
}

/** Starts playing without an account: makes a guest the first time, and reuses it after. */
export async function playAsGuest(): Promise<string> {
    const id = await ensureGuest();
    if (state.status === "out" || state.status === "loading")
        set({ status: "guest", playerId: id });
    return id;
}

async function enter(signed: SignedIn): Promise<void> {
    await adoptAccount(signed);
    if (signed.needsProfile) {
        set({ status: "profile", playerId: signed.playerId });
        return;
    }
    await refreshMe();
}

export async function sendCode(email: string): Promise<void> {
    await call("POST /v1/auth/email/start", { body: { email: email.trim() } });
}

export async function verifyCode(email: string, code: string): Promise<void> {
    const signed = await call("POST /v1/auth/email/verify", {
        body: { email: email.trim(), code, guest: guestJwt() },
    });
    await enter(signed);
}

/** Redeems the one-time code from a Google or Apple redirect. Each code is sent once. */
export function redeemHandoff(code: string): Promise<void> {
    const known = handoffs.get(code);
    if (known) return known;
    const running = (async () => {
        const signed = await call("POST /v1/auth/handoff", { body: { code, guest: guestJwt() } });
        await enter(signed);
    })();
    handoffs.set(code, running);
    return running;
}

export async function suggestUsername(): Promise<string> {
    const { username } = await api("GET /v1/usernames/suggest");
    return username;
}

export async function checkUsername(username: string) {
    return api("GET /v1/usernames/:username", { params: { username } });
}

/** The age gate and the username. An under-13 answer removes the new identity on the server. */
export async function signUp(born: string, username: string): Promise<SignedUp> {
    const session = currentSessionToken();
    if (!session) throw new ApiError("unauthorized");
    try {
        const done = await api("POST /v1/auth/sign-up", {
            body: { session, born, username, timezone: deviceTimezone(), guest: guestJwt() },
        });
        if (done.merged) await forgetGuest();
        set({ status: "in", me: done.me });
        return done;
    } catch (error) {
        if (error instanceof ApiError && error.code === "age_blocked") {
            await write(KEY.ageBlocked, String(Date.now()));
            await forgetAccount();
            await asGuestOrOut();
        }
        throw error;
    }
}

/** True while a failed age gate on this device still holds. */
export async function ageBlocked(): Promise<boolean> {
    const at = Number(await read(KEY.ageBlocked));
    return Number.isFinite(at) && at > 0 && Date.now() - at < AGE_BLOCK_MS;
}

/** Signs this device out, or every device. The start screen follows. */
export async function signOut(everywhere = false): Promise<void> {
    const session = currentSessionToken();
    if (session) {
        await call("POST /v1/auth/sign-out", { body: { session, everywhere } }).catch(() => null);
    }
    await forgetAccount();
    set({ status: "out" });
}
