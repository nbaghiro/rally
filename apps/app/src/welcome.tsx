import { StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { COLOR, FONT } from "@rally/brand/tokens";

import { copy } from "./copy.ts";
import { Mark } from "./mark.tsx";
import { SPACE } from "./ui.ts";

export function Welcome() {
    return (
        <SafeAreaView style={styles.page}>
            <View style={styles.brand}>
                <Mark size={64} label={copy.welcome.markLabel} />
                <Text style={styles.title} accessibilityRole="header">
                    {copy.welcome.title.toUpperCase()}
                </Text>
            </View>
            <Text style={styles.line}>{copy.welcome.line}</Text>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    page: {
        flex: 1,
        backgroundColor: COLOR.white,
        alignItems: "center",
        justifyContent: "center",
        padding: SPACE.xl,
    },
    brand: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
    title: { fontFamily: FONT.display900, fontSize: 44, color: COLOR.ink, letterSpacing: 0.4 },
    line: {
        fontFamily: FONT.sans500,
        fontSize: 16,
        lineHeight: 24,
        color: COLOR.ink2,
        marginTop: SPACE.lg,
        textAlign: "center",
    },
});
