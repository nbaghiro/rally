import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { router, type Href } from "expo-router";
import { useEffect } from "react";
import { Linking, Platform } from "react-native";

import { track } from "./analytics.ts";
import { pushPath, SITE } from "./deep-link.ts";
import { installId, KEY, read, write } from "./device.ts";
import { registerDevice } from "./integrity.ts";

/**
 * Push notifications (product.md 4.2). The Worker sends them through Expo's push service; this
 * file asks for permission, registers this phone's token and opens the screen a tapped push is
 * about. Permission is never asked at launch: only after the player turns on a streak reminder or
 * the first time they send a challenge, the two moments that explain themselves. The web player
 * has no push.
 */

export type PushPermission = "granted" | "denied" | "undetermined";

/** Why permission is being asked; it goes with the analytics event. */
export type PushMoment = "streak_reminder" | "first_challenge" | "daily_reminder";

const native = Platform.OS === "ios" || Platform.OS === "android";

if (native) {
    Notifications.setNotificationHandler({
        handleNotification: async () => ({
            shouldShowBanner: true,
            shouldShowList: true,
            shouldPlaySound: true,
            shouldSetBadge: false,
        }),
    });
}

function statusOf(status: Notifications.PermissionStatus): PushPermission {
    if (status === Notifications.PermissionStatus.GRANTED) return "granted";
    if (status === Notifications.PermissionStatus.DENIED) return "denied";
    return "undetermined";
}

export async function pushPermission(): Promise<PushPermission> {
    if (!native) return "denied";
    return statusOf((await Notifications.getPermissionsAsync()).status);
}

/**
 * Asks for permission at one of the moments product.md 4.2 names, once. A player who already
 * answered isn't asked again; the screen can point them to the system settings instead.
 */
export async function askForPush(moment: PushMoment): Promise<PushPermission> {
    if (!native) return "denied";
    const current = await pushPermission();
    if (current !== "undetermined") return current;
    const result = statusOf((await Notifications.requestPermissionsAsync()).status);
    await write(KEY.pushAsked, moment);
    track("push_permission_result", { moment, result });
    if (result === "granted") await registerPushToken().catch(() => false);
    return result;
}

/** Whether permission has been asked on this device, so a screen knows if it may ask. */
export async function pushAsked(): Promise<boolean> {
    return (await read(KEY.pushAsked)) !== null;
}

async function expoToken(): Promise<string | null> {
    const projectId: unknown =
        Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
    if (typeof projectId === "string") {
        return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    }
    // Development builds have no EAS project; the Worker sends to the fakes' push sink, which
    // accepts any token, so a token named after the install lets pushes be followed locally.
    return __DEV__ ? `ExponentPushToken[dev-${await installId()}]` : null;
}

/** Sends this phone's Expo push token to the Worker. False when there's no token to send. */
export async function registerPushToken(): Promise<boolean> {
    if ((await pushPermission()) !== "granted") return false;
    const token = await expoToken();
    if (!token) return false;
    await write(KEY.pushToken, token);
    await registerDevice(token);
    return true;
}

/** Stops pushes to this phone, on sign-out. */
export async function forgetPushToken(): Promise<void> {
    if (!(await read(KEY.pushToken))) return;
    await write(KEY.pushToken, null);
    await registerDevice(null).catch(() => undefined);
}

/** The system settings for Rally, where notifications are turned back on. */
export function openNotificationSettings(): void {
    Linking.openSettings().catch(() => undefined);
}

function open(response: Notifications.NotificationResponse | null) {
    if (!response) return;
    const data = response.notification.request.content.data as Record<string, unknown> | null;
    track("notification_opened", {
        category: typeof data?.category === "string" ? data.category : null,
    });
    const path = pushPath(data, SITE);
    if (path) router.push(path as Href);
}

/** Mounted once by the root while a player is in: routes taps and keeps the token current. */
export function useNotificationRoutes(enabled: boolean): void {
    useEffect(() => {
        if (!enabled || !native) return;
        open(Notifications.getLastNotificationResponse());
        const sub = Notifications.addNotificationResponseReceivedListener(open);
        registerPushToken().catch(() => false);
        return () => sub.remove();
    }, [enabled]);
}
