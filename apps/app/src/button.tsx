import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { COLOR, FONT } from "@rally/brand/tokens";

import { RADIUS, SPACE } from "./ui.ts";

/**
 * The Rally kit's buttons: `primary` is the orange 60-point bar from app.html, `ink` the dark one
 * (Sign in with Apple), `outline` the white one ringed in ink, and `quiet` a text button.
 */
export type ButtonKind = "primary" | "ink" | "outline" | "quiet";

export function Button({
    label,
    onPress,
    kind = "primary",
    busy = false,
    disabled = false,
    icon,
    testID,
}: {
    label: string;
    onPress: () => void;
    kind?: ButtonKind;
    busy?: boolean;
    disabled?: boolean;
    icon?: ReactNode;
    testID?: string;
}) {
    const off = disabled || busy;
    const ink = kind === "primary" || kind === "ink" ? COLOR.white : COLOR.ink;
    return (
        <Pressable
            testID={testID}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled: off, busy }}
            disabled={off}
            onPress={onPress}
            style={({ pressed }) => [
                styles.base,
                styles[kind],
                pressed && kind !== "quiet" ? styles.pressed : null,
                off && !busy ? styles.off : null,
            ]}
        >
            {busy ? (
                <ActivityIndicator color={ink} />
            ) : (
                <View style={styles.row}>
                    {icon}
                    <Text
                        style={[
                            styles.label,
                            kind === "quiet" && styles.quietLabel,
                            { color: ink },
                        ]}
                    >
                        {label}
                    </Text>
                </View>
            )}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    base: {
        minHeight: 56,
        borderRadius: RADIUS.card,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: SPACE.lg,
    },
    primary: {
        backgroundColor: COLOR.signal,
        shadowColor: COLOR.signal,
        shadowOpacity: 0.5,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 10 },
        elevation: 3,
    },
    ink: { backgroundColor: COLOR.ink },
    outline: { backgroundColor: COLOR.white, borderWidth: 2, borderColor: COLOR.ink },
    quiet: { minHeight: 44 },
    pressed: { transform: [{ translateY: 2 }] },
    off: { opacity: 0.4 },
    row: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
    label: { fontFamily: FONT.sans700, fontSize: 17 },
    quietLabel: { fontFamily: FONT.sans600, fontSize: 15, color: COLOR.ink2 },
});
