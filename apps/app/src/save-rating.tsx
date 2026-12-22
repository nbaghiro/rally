import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect } from "react";
import { Linking, Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { track } from "./analytics.ts";
import { copy } from "./copy.ts";
import { rememberNext, SITE } from "./deep-link.ts";
import { useSession } from "./session.ts";
import { Text } from "./text.tsx";
import { Button, COLOR, FONT, Label, Panel, Screen, SPACE, TYPE, useYou, overhang } from "./ui.tsx";

/**
 * Save your rating (product.md 1.3 and 1.4): what a guest keeps by making an account, and the way
 * in. It follows every guest result and never blocks play; "Not now" goes back. A link that needs
 * an account (`?next=/r/KQ7M2P`) opens here first and is kept through sign-in. The web player also
 * offers the app, with a QR code on wide screens.
 */
export function SaveRating() {
    const router = useRouter();
    const you = useYou();
    const session = useSession();
    const { width } = useWindowDimensions();
    const params = useLocalSearchParams<{ next?: string; room?: string }>();
    const next = params.next?.startsWith("/") ? params.next : null;

    useEffect(() => {
        track("save_prompt_shown", { reason: params.room ? "room" : next ? "link" : "result" });
    }, [params.room, next]);

    useEffect(() => {
        if (session.status === "in" && next) router.replace(next as never);
    }, [session.status, next, router]);

    const title = params.room
        ? copy.saveRating.roomTitle
        : next
          ? copy.saveRating.accountTitle
          : copy.saveRating.title;
    const line = params.room
        ? copy.saveRating.roomLine(params.room)
        : next
          ? copy.saveRating.accountLine
          : copy.saveRating.line;

    function save() {
        rememberNext(next);
        router.push("/sign-in");
    }

    function notNow() {
        if (router.canGoBack()) router.back();
        else router.replace(Platform.OS === "web" ? "/" : "/lobby");
    }

    return (
        <Screen
            back
            padded
            testID="save-rating-screen"
            footer={
                <View style={styles.footer}>
                    <Button
                        label={copy.saveRating.action}
                        onPress={save}
                        testID="save-rating-save"
                    />
                    <Button
                        kind="quiet"
                        label={copy.saveRating.notNow}
                        onPress={notNow}
                        testID="save-rating-not-now"
                    />
                </View>
            }
        >
            <View style={styles.column}>
                <Panel tone="you" drift style={styles.hero}>
                    <Text style={styles.title} accessibilityRole="header">
                        {title}
                    </Text>
                    <Text style={styles.line}>{line}</Text>
                </Panel>
                <View style={styles.keep}>
                    <Label>{copy.saveRating.keepTitle}</Label>
                    {copy.saveRating.keep.map((item) => (
                        <View key={item} style={styles.item}>
                            <View style={[styles.bullet, { backgroundColor: you.you }]} />
                            <Text style={[TYPE.bodyStrong, styles.itemText]}>{item}</Text>
                        </View>
                    ))}
                    <Text style={[TYPE.small, styles.device]}>{copy.saveRating.device}</Text>
                </View>
                {Platform.OS === "web" ? (
                    <View style={styles.app}>
                        <Label>{copy.saveRating.appTitle}</Label>
                        {width >= 720 ? (
                            <View style={styles.qrRow}>
                                <View
                                    accessible
                                    accessibilityRole="image"
                                    accessibilityLabel={copy.saveRating.qrLabel}
                                >
                                    <QRCode value={SITE} size={112} color={COLOR.ink} />
                                </View>
                                <Text style={[TYPE.body, styles.itemText]}>
                                    {copy.saveRating.appScan}
                                </Text>
                            </View>
                        ) : (
                            <Button
                                kind="outline"
                                size="md"
                                label={copy.saveRating.appLink}
                                onPress={() => {
                                    Linking.openURL(SITE).catch(() => undefined);
                                }}
                                testID="save-rating-app"
                            />
                        )}
                        <Text style={[TYPE.small, styles.device]}>{copy.saveRating.orWeb}</Text>
                    </View>
                ) : null}
            </View>
        </Screen>
    );
}

const styles = StyleSheet.create({
    column: { width: "100%", maxWidth: 560, alignSelf: "center" },
    hero: { padding: SPACE.lg, paddingVertical: SPACE.xl, gap: SPACE.sm },
    title: {
        fontFamily: FONT.display900,
        fontSize: 34,
        ...overhang(34),
        lineHeight: 38,
        letterSpacing: -1.2,
        color: COLOR.white,
    },
    line: { fontFamily: FONT.sans600, fontSize: 15, lineHeight: 22, color: COLOR.white },
    keep: { marginTop: SPACE.xl, gap: SPACE.md },
    item: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
    bullet: { width: 9, height: 9, transform: [{ skewX: "-18deg" }] },
    itemText: { color: COLOR.ink, flex: 1 },
    device: { color: COLOR.muted },
    app: { marginTop: SPACE.xl, gap: SPACE.md },
    qrRow: { flexDirection: "row", alignItems: "center", gap: SPACE.lg },
    footer: { padding: SPACE.lg, gap: SPACE.xs, maxWidth: 520, width: "100%", alignSelf: "center" },
});
