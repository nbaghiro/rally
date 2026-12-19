import * as Application from "expo-application";
import Constants from "expo-constants";
import { randomUUID } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import type { Platform as PlatformName } from "@rally/contract/primitives";

/**
 * This install: small values kept on the device (the secure store on iPhone and Android,
 * localStorage in the web player), the install id the Worker knows the device by, and the app's
 * version. Nothing here talks to the network.
 */

export const KEY = {
    session: "rally.session",
    guest: "rally.guest",
    ageBlocked: "rally.age-blocked",
    install: "rally.install",
    settings: "rally.settings",
    attestKey: "rally.attest-key",
    attested: "rally.attested",
    pushToken: "rally.push-token",
    pushAsked: "rally.push-asked",
    events: "rally.events",
    firstOpen: "rally.first-open",
    firstDuel: "rally.first-duel",
    streakSeen: "rally.streak-seen",
} as const;

export type StoreKey = (typeof KEY)[keyof typeof KEY];

export async function read(key: StoreKey): Promise<string | null> {
    if (Platform.OS === "web") return globalThis.localStorage?.getItem(key) ?? null;
    return SecureStore.getItemAsync(key);
}

export async function write(key: StoreKey, value: string | null): Promise<void> {
    if (Platform.OS === "web") {
        if (value === null) globalThis.localStorage?.removeItem(key);
        else globalThis.localStorage?.setItem(key, value);
        return;
    }
    if (value === null) await SecureStore.deleteItemAsync(key);
    else await SecureStore.setItemAsync(key, value);
}

let install: Promise<string> | null = null;

/** A random id made on first launch; `devices.id` on the server. */
export function installId(): Promise<string> {
    install ??= (async () => {
        const known = await read(KEY.install);
        if (known) return known;
        const made = randomUUID();
        await write(KEY.install, made);
        return made;
    })();
    return install;
}

export const platform: PlatformName =
    Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web";

export function appVersion(): string {
    return Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? "1.0.0";
}

/** When this install first opened, for "never in the first 3 days" rules and first-run checks. */
export async function firstOpenedAt(): Promise<number> {
    const known = Number(await read(KEY.firstOpen));
    if (Number.isFinite(known) && known > 0) return known;
    const now = Date.now();
    await write(KEY.firstOpen, String(now));
    return now;
}
