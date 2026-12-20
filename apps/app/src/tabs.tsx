import { BlurView } from "expo-blur";
import { Redirect, Tabs } from "expo-router";
import type { ComponentProps } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { copy } from "./copy.ts";
import { useSession } from "./session.ts";
import { Text } from "./text.tsx";
import { COLOR, FONT, Icon, useYou, type IconName } from "./ui.tsx";

/**
 * The tab bar from the design: Play, Daily, League, Friends and You on translucent white with a
 * hairline above, grey icons and the active one in your colour. Each tab is its own route in
 * `app/(tabs)`; a signed-out player goes back to the start screen.
 */

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>["tabBar"]>>[0];

const TABS: Record<string, { label: string; icon: IconName }> = {
    lobby: { label: copy.tabs.play, icon: "play" },
    daily: { label: copy.tabs.daily, icon: "daily" },
    league: { label: copy.tabs.league, icon: "league" },
    friends: { label: copy.tabs.friends, icon: "friends" },
    you: { label: copy.tabs.you, icon: "you" },
};

const INACTIVE = "#A3A6B4";

function TabBar({ state, emitter, navigateToTab }: TabBarProps) {
    const insets = useSafeAreaInsets();
    const you = useYou();
    return (
        <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
            {Platform.OS === "ios" ? (
                <BlurView intensity={30} tint="light" style={StyleSheet.absoluteFill} />
            ) : null}
            <View style={[StyleSheet.absoluteFill, styles.wash]} />
            <View style={styles.row} accessibilityRole="tablist">
                {state.routes.map((route, index) => {
                    const tab = TABS[route.name];
                    if (!tab) return null;
                    const focused = state.index === index;
                    const color = focused ? you.you : INACTIVE;
                    return (
                        <Pressable
                            key={route.key}
                            accessibilityRole="tab"
                            accessibilityState={{ selected: focused }}
                            accessibilityLabel={tab.label}
                            testID={`tab-${route.name}`}
                            style={styles.tab}
                            onPress={() => {
                                const event = emitter.emit({
                                    type: "tabPress",
                                    target: route.key,
                                    canPreventDefault: true,
                                });
                                if (!focused && !event.defaultPrevented) {
                                    navigateToTab(route.key);
                                }
                            }}
                        >
                            <Icon name={tab.icon} size={24} color={color} />
                            <Text style={[styles.label, { color }]}>{tab.label}</Text>
                        </Pressable>
                    );
                })}
            </View>
        </View>
    );
}

export function TabsLayout() {
    const session = useSession();
    if (session.status === "out") return <Redirect href="/" />;
    if (session.status === "profile") return <Redirect href="/sign-up" />;
    return (
        <Tabs
            tabBar={(props) => <TabBar {...props} />}
            screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: COLOR.white } }}
        >
            <Tabs.Screen name="lobby" />
            <Tabs.Screen name="daily" />
            <Tabs.Screen name="league" />
            <Tabs.Screen name="friends" />
            <Tabs.Screen name="you" />
        </Tabs>
    );
}

const styles = StyleSheet.create({
    bar: {
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        paddingTop: 10,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: COLOR.line,
        overflow: "hidden",
    },
    wash: { backgroundColor: "rgba(255,255,255,0.94)" },
    row: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 22 },
    tab: { width: 64, alignItems: "center", gap: 4, minHeight: 44 },
    label: { fontFamily: FONT.sans600, fontSize: 10.5 },
});
