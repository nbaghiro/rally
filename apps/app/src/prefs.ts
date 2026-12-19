import { useSyncExternalStore } from "react";

import { Settings, type SettingsPatch } from "@rally/contract/account";

import { api } from "./api.ts";
import { KEY, read, write } from "./device.ts";
import { currentSession, setMe, subscribeSession } from "./session.ts";

/**
 * The player's settings (`players.settings`): keypad, colours, reduced motion, haptics, sounds,
 * privacy and notifications. A signed-in account's come from `/v1/me` and change through
 * `PATCH /v1/me`; a guest's stay on the device. Both are cached on the device so the keypad and
 * colours are right before the first request answers.
 */

const DEFAULTS: Settings = Settings.parse({});

let prefs: Settings = DEFAULTS;
const listeners = new Set<() => void>();

function set(next: Settings) {
    prefs = next;
    for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function currentPrefs(): Settings {
    return prefs;
}

export function usePrefs(): Settings {
    return useSyncExternalStore(subscribe, currentPrefs, currentPrefs);
}

/** Applies a partial change the way the Worker does: nested groups merge field by field. */
export function mergePrefs(base: Settings, patch: SettingsPatch): Settings {
    return Settings.parse({
        ...base,
        ...patch,
        keypad: { ...base.keypad, ...patch.keypad },
        privacy: { ...base.privacy, ...patch.privacy },
        notifications: { ...base.notifications, ...patch.notifications },
    });
}

async function cache(next: Settings): Promise<void> {
    await write(KEY.settings, JSON.stringify(next));
}

/** Reads the cached settings at launch, then follows the account's as they load. */
export async function loadPrefs(): Promise<void> {
    const cached = await read(KEY.settings);
    if (cached) {
        const parsed = Settings.safeParse(JSON.parse(cached));
        if (parsed.success) set(parsed.data);
    }
    subscribeSession(() => {
        const session = currentSession();
        if (session.status !== "in") return;
        const server = session.me.settings;
        if (JSON.stringify(server) === JSON.stringify(prefs)) return;
        set(server);
        cache(server).catch(() => undefined);
    });
}

/**
 * Changes settings at once on this device and, for an account, on the server. If the server
 * refuses (for example a teen's privacy setting), the account's own settings come back.
 */
export async function setPrefs(patch: SettingsPatch): Promise<void> {
    const before = prefs;
    const next = mergePrefs(prefs, patch);
    set(next);
    await cache(next);
    if (currentSession().status !== "in") return;
    try {
        setMe(await api("PATCH /v1/me", { body: { settings: patch } }));
    } catch (error) {
        set(before);
        await cache(before);
        throw error;
    }
}
