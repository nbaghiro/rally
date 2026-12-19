import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { Platform } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { COLOR, FONT } from "@rally/brand/tokens";

import { startSession } from "./session.ts";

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
          }
        : {};

export function Root() {
    const [loaded, failed] = useFonts(WEB_FONTS);
    const ready = loaded || failed !== null;

    useEffect(() => {
        startSession().catch(() => undefined);
    }, []);

    useEffect(() => {
        if (ready) SplashScreen.hideAsync().catch(() => undefined);
    }, [ready]);

    if (!ready) return null;
    return (
        <GestureHandlerRootView style={{ flex: 1, backgroundColor: COLOR.white }}>
            <SafeAreaProvider>
                <StatusBar style="dark" />
                <Stack
                    screenOptions={{
                        headerShown: false,
                        contentStyle: { backgroundColor: COLOR.white },
                    }}
                />
            </SafeAreaProvider>
        </GestureHandlerRootView>
    );
}
