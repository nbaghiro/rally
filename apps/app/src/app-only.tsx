import { useRouter } from "expo-router";
import { Linking, StyleSheet, View } from "react-native";

import { siteUrl } from "@rally/brand/product";

import { copy } from "./copy.ts";
import { Text } from "./text.tsx";
import { Button, COLOR, Mark, SPACE, TYPE } from "./ui.tsx";

const SITE = siteUrl(process.env.EXPO_PUBLIC_SITE_URL);

/**
 * Shown on the web player for anything v1 keeps in the apps (product.md 1.2): what the browser
 * offers, a way into a ghost duel, and the store links.
 */
export function AppOnly() {
    const router = useRouter();
    return (
        <View style={styles.page} testID="app-only-screen">
            <View style={styles.body}>
                <Mark size={48} />
                <Text style={[TYPE.display, styles.title]} accessibilityRole="header">
                    {copy.appOnly.title}
                </Text>
                <Text style={[TYPE.body, styles.line]}>{copy.appOnly.body}</Text>
                <View style={styles.actions}>
                    <Button
                        label={copy.appOnly.play}
                        onPress={() => router.replace("/search")}
                        testID="app-only-play"
                    />
                    <Button
                        kind="outline"
                        label={copy.appOnly.getApp}
                        onPress={() => {
                            Linking.openURL(SITE).catch(() => undefined);
                        }}
                        testID="app-only-get-app"
                    />
                </View>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    page: { flex: 1, backgroundColor: COLOR.white, padding: SPACE.xl, justifyContent: "center" },
    body: { maxWidth: 480, width: "100%", alignSelf: "center", gap: SPACE.md },
    title: { color: COLOR.ink, marginTop: SPACE.sm },
    line: { color: COLOR.ink2 },
    actions: { gap: SPACE.sm, marginTop: SPACE.md },
});
