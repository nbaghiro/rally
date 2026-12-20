import * as Application from "expo-application";
import { Linking, Platform, StyleSheet, View } from "react-native";

import { copy } from "./copy.ts";
import { Text } from "./text.tsx";
import { Button, COLOR, Mark, SPACE, TYPE } from "./ui.tsx";

/**
 * The forced update (product.md 2.1): shown over everything when the server's minimum protocol is
 * above this build's. The button opens this app's store page; the App Store needs the app's
 * numeric id in `EXPO_PUBLIC_APP_STORE_ID`, which exists once the listing does.
 */
function storeUrl(): string | null {
    const id = Application.applicationId;
    if (Platform.OS === "android" && id) return `market://details?id=${id}`;
    const appleId = process.env.EXPO_PUBLIC_APP_STORE_ID?.trim();
    if (Platform.OS === "ios" && appleId) return `itms-apps://apps.apple.com/app/id${appleId}`;
    return null;
}

export function UpdateRequired() {
    const url = storeUrl();
    return (
        <View style={styles.page} testID="update-required-screen">
            <View style={styles.body}>
                <Mark size={48} />
                <Text style={[TYPE.display, styles.title]} accessibilityRole="header">
                    {copy.update.title}
                </Text>
                <Text style={[TYPE.body, styles.line]}>{copy.update.body}</Text>
            </View>
            {url ? (
                <Button
                    label={copy.update.action}
                    onPress={() => {
                        Linking.openURL(url).catch(() => undefined);
                    }}
                    testID="update-required-action"
                />
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    page: {
        ...StyleSheet.absoluteFill,
        backgroundColor: COLOR.white,
        padding: SPACE.xl,
        paddingTop: 120,
        justifyContent: "space-between",
        paddingBottom: 60,
    },
    body: { gap: SPACE.md },
    title: { color: COLOR.ink, marginTop: SPACE.sm },
    line: { color: COLOR.ink2 },
});
