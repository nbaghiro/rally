import { StyleSheet, Text } from "react-native";

import { COLOR, FONT } from "@rally/brand/tokens";

import { RADIUS, SPACE } from "./ui.ts";

/** A message above a form: what happened and what to do next. */
export function Notice({ text, tone = "problem" }: { text: string; tone?: "problem" | "info" }) {
    return (
        <Text
            accessibilityLiveRegion="polite"
            accessibilityRole="alert"
            testID="notice"
            style={[styles.box, tone === "info" ? styles.info : styles.problem]}
        >
            {text}
        </Text>
    );
}

const styles = StyleSheet.create({
    box: {
        borderRadius: RADIUS.card,
        padding: SPACE.md,
        fontFamily: FONT.sans600,
        fontSize: 14,
        lineHeight: 20,
        overflow: "hidden",
    },
    problem: { backgroundColor: COLOR.signalTint, color: COLOR.ink },
    info: { backgroundColor: COLOR.wash, color: COLOR.ink },
});
