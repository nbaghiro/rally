import * as Sentry from "@sentry/react-native";
import { useFonts } from "expo-font";
import { Stack, usePathname, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef } from "react";
import { AppState, Platform, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { COLOR, FONT } from "@rally/brand/tokens";

import { startAnalytics, track } from "./analytics.ts";
import { loadConfig, useServerConfig } from "./api.ts";
import { AppOnly } from "./app-only.tsx";
import { startCrashReports } from "./crash.ts";
import { firstOpenedAt } from "./device.ts";
import { registerDevice } from "./integrity.ts";
import { loadPrefs } from "./prefs.ts";
import { useNotificationRoutes } from "./push.ts";
import { startSession, useSession } from "./session.ts";
import { connectLive, disconnectLive } from "./socket.ts";
import { UpdateRequired } from "./update-required.tsx";
import { webAllows } from "./web-player.ts";

const reporting = startCrashReports();
SplashScreen.preventAutoHideAsync().catch(() => undefined);

// iOS and Android embed the fonts at build time (app.config.ts); the web player loads them here.
const WEB_FONTS =
    Platform.OS === "web"
        ? {
              [FONT.display500]: require("../assets/fonts/Kanit-MediumItalic.ttf"),
              [FONT.display600]: require("../assets/fonts/Kanit-SemiBoldItalic.ttf"),
              [FONT.display700]: require("../assets/fonts/Kanit-BoldItalic.ttf"),
              [FONT.display800]: require("../assets/fonts/Kanit-ExtraBoldItalic.ttf"),
              [FONT.display900]: require("../assets/fonts/Kanit-BlackItalic.ttf"),
              [FONT.sans400]: require("../assets/fonts/Manrope-Regular.ttf"),
              [FONT.sans500]: require("../assets/fonts/Manrope-Medium.ttf"),
              [FONT.sans600]: require("../assets/fonts/Manrope-SemiBold.ttf"),
              [FONT.sans700]: require("../assets/fonts/Manrope-Bold.ttf"),
              [FONT.sans800]: require("../assets/fonts/Manrope-ExtraBold.ttf"),
              [FONT.mono400]: require("../assets/fonts/JetBrainsMono-Regular.ttf"),
              [FONT.mono500]: require("../assets/fonts/JetBrainsMono-Medium.ttf"),
          }
        : {};

async function boot(): Promise<void> {
    await loadPrefs();
    await startSession();
    await startAnalytics();
    const first = await firstOpenedAt();
    track("app_open", { platform: Platform.OS, first: Date.now() - first < 5_000 });
}

/**
 * The player's socket while the app is in the foreground and there is a guest or an account.
 * A match still running on connect (`hello.activeMatch`) opens the duel again, so leaving the
 * app mid-duel and coming back returns to it.
 */
function useLiveWhileForeground(active: boolean): void {
    const router = useRouter();
    const pathname = usePathname();
    const path = useRef(pathname);
    useEffect(() => {
        path.current = pathname;
    }, [pathname]);

    useEffect(() => {
        if (!active) {
            disconnectLive();
            return;
        }
        const open = () => {
            const socket = connectLive();
            return socket.on((message) => {
                if (message.type !== "hello" || !message.activeMatch) return;
                const href = `/duel/${message.activeMatch}` as const;
                if (path.current !== href) router.replace(href);
            });
        };
        let stop = AppState.currentState === "background" ? null : open();
        const sub = AppState.addEventListener("change", (next) => {
            if (next === "active" && !stop) stop = open();
            if (next === "background") {
                stop?.();
                stop = null;
                disconnectLive();
            }
        });
        return () => {
            sub.remove();
            stop?.();
            disconnectLive();
        };
    }, [active, router]);
}

function Shell() {
    const session = useSession();
    const pathname = usePathname();
    const { updateRequired } = useServerConfig();
    const playing = session.status === "in" || session.status === "guest";

    useLiveWhileForeground(playing);
    useNotificationRoutes(session.status === "in");

    const registered = useRef<string | null>(null);
    useEffect(() => {
        if (!playing || Platform.OS === "web") return;
        const who = session.status === "in" ? session.me.id : session.playerId;
        if (registered.current === who) return;
        registered.current = who;
        registerDevice().catch(() => undefined);
    }, [playing, session]);

    useEffect(() => {
        const sub = AppState.addEventListener("change", (next) => {
            if (next === "active") loadConfig().catch(() => null);
        });
        return () => sub.remove();
    }, []);

    if (updateRequired) return <UpdateRequired />;
    if (Platform.OS === "web" && !webAllows(pathname)) return <AppOnly />;
    return (
        <Stack
            screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: COLOR.white },
            }}
        >
            <Stack.Screen name="(tabs)" options={{ animation: "none" }} />
            <Stack.Screen name="duel/[id]" options={{ gestureEnabled: false }} />
            <Stack.Screen name="search" options={{ gestureEnabled: false, animation: "fade" }} />
            <Stack.Screen name="report" options={{ presentation: "modal" }} />
        </Stack>
    );
}

function App() {
    const [loaded, failed] = useFonts(WEB_FONTS);
    const ready = loaded || failed !== null;

    useEffect(() => {
        boot().catch(() => undefined);
        loadConfig().catch(() => null);
    }, []);

    useEffect(() => {
        if (ready) SplashScreen.hideAsync().catch(() => undefined);
    }, [ready]);

    if (!ready) return null;
    return (
        <GestureHandlerRootView style={{ flex: 1, backgroundColor: COLOR.white }}>
            <SafeAreaProvider>
                <StatusBar style="dark" />
                <View style={{ flex: 1 }}>
                    <Shell />
                </View>
            </SafeAreaProvider>
        </GestureHandlerRootView>
    );
}

export const Root = reporting ? Sentry.wrap(App) : App;
