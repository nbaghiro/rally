import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { COLOR, FONT } from "@rally/brand/tokens";

import { Button } from "./button.tsx";
import { SPACE } from "./ui.ts";

/** A form screen: an optional back button, the Kanit title, a line under it and the content. */
export function Page({
    title,
    line,
    back,
    backLabel,
    testID,
    children,
}: {
    title: string;
    line?: string;
    back?: () => void;
    backLabel?: string;
    testID?: string;
    children: ReactNode;
}) {
    return (
        <SafeAreaView style={styles.page} testID={testID}>
            <KeyboardAvoidingView
                style={styles.page}
                behavior={Platform.OS === "ios" ? "padding" : undefined}
            >
                <ScrollView
                    contentContainerStyle={styles.content}
                    keyboardShouldPersistTaps="handled"
                >
                    {back && backLabel ? (
                        <View style={styles.back}>
                            <Button kind="quiet" label={backLabel} onPress={back} testID="back" />
                        </View>
                    ) : null}
                    <Text style={styles.title} accessibilityRole="header">
                        {title}
                    </Text>
                    {line ? <Text style={styles.line}>{line}</Text> : null}
                    <View style={styles.body}>{children}</View>
                </ScrollView>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    page: { flex: 1, backgroundColor: COLOR.white },
    content: {
        padding: SPACE.xl,
        paddingTop: SPACE.lg,
        gap: SPACE.sm,
        maxWidth: 480,
        width: "100%",
        alignSelf: "center",
    },
    back: { alignSelf: "flex-start", marginLeft: -SPACE.lg, marginBottom: SPACE.sm },
    title: {
        fontFamily: FONT.display900,
        fontSize: 34,
        lineHeight: 40,
        letterSpacing: -0.6,
        color: COLOR.ink,
    },
    line: { fontFamily: FONT.sans500, fontSize: 16, lineHeight: 24, color: COLOR.ink2 },
    body: { marginTop: SPACE.lg, gap: SPACE.lg },
});
