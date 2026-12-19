import { useRouter } from "expo-router";
import { Pressable } from "react-native";

import { copy } from "./copy.ts";
import { COLOR, Icon, Screen } from "./ui.tsx";

/**
 * Your profile, the You tab (product.md 3.4): ratings per mode, division progress, streak, level
 * and recent duels, with Settings at the top.
 */
export function Profile() {
    const router = useRouter();
    return (
        <Screen
            title={copy.you.title}
            right={
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={copy.you.settings}
                    onPress={() => router.push("/settings")}
                    hitSlop={10}
                    testID="you-settings"
                >
                    <Icon name="settings" size={24} color={COLOR.ink} />
                </Pressable>
            }
            padded
            testID="you-screen"
        />
    );
}
