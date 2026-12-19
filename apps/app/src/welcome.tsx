import { useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { COLOR, FONT } from "@rally/brand/tokens";

import { Button } from "./button.tsx";
import { copy } from "./copy.ts";
import { Mark } from "./mark.tsx";
import { SPACE } from "./ui.ts";

export function Welcome() {
    const router = useRouter();
    return (
        <SafeAreaView style={styles.page} testID="welcome-screen">
            <View style={styles.middle}>
                <View style={styles.brand}>
                    <Mark size={64} label={copy.welcome.markLabel} />
                    <Text style={styles.title} accessibilityRole="header">
                        {copy.welcome.title.toUpperCase()}
                    </Text>
                </View>
                <Text style={styles.line}>{copy.welcome.line}</Text>
                <Text style={styles.detail}>{copy.welcome.detail}</Text>
            </View>
            <View style={styles.actions}>
                <Button
                    label={copy.welcome.create}
                    onPress={() => router.push("/sign-in")}
                    testID="welcome-create"
                />
                <Button
                    kind="quiet"
                    label={copy.welcome.signIn}
                    onPress={() => router.push("/sign-in")}
                    testID="welcome-sign-in"
                />
            </View>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    page: { flex: 1, backgroundColor: COLOR.white, padding: SPACE.xl },
    middle: { flex: 1, alignItems: "center", justifyContent: "center" },
    brand: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
    title: { fontFamily: FONT.display900, fontSize: 44, color: COLOR.ink, letterSpacing: 0.4 },
    line: {
        fontFamily: FONT.display800,
        fontSize: 22,
        lineHeight: 28,
        color: COLOR.ink,
        marginTop: SPACE.xl,
        textAlign: "center",
    },
    detail: {
        fontFamily: FONT.sans500,
        fontSize: 16,
        lineHeight: 24,
        color: COLOR.ink2,
        marginTop: SPACE.sm,
        textAlign: "center",
    },
    actions: { gap: SPACE.sm, width: "100%", maxWidth: 480, alignSelf: "center" },
});
