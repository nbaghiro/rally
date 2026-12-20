import { Link } from "expo-router";
import { StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { COLOR, FONT } from "@rally/brand/tokens";

import { copy } from "./copy.ts";
import { Text } from "./text.tsx";
import { SPACE } from "./ui.tsx";

export function NotFound() {
    return (
        <SafeAreaView style={styles.page}>
            <Text style={styles.title} accessibilityRole="header">
                {copy.notFound.title}
            </Text>
            <Text style={styles.body}>{copy.notFound.body}</Text>
            <Link href="/" style={styles.action}>
                {copy.notFound.action}
            </Link>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    page: { flex: 1, backgroundColor: COLOR.white, justifyContent: "center", padding: SPACE.xl },
    title: { fontFamily: FONT.display900, fontSize: 36, color: COLOR.ink },
    body: { fontFamily: FONT.sans500, fontSize: 16, color: COLOR.ink2, marginTop: SPACE.md },
    action: {
        fontFamily: FONT.sans700,
        fontSize: 16,
        color: COLOR.signalDeep,
        marginTop: SPACE.lg,
        textDecorationLine: "underline",
    },
});
