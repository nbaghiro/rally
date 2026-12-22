import { useNetworkState } from "expo-network";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Polygon } from "react-native-svg";

import { copy } from "./copy.ts";
import { rememberNext } from "./deep-link.ts";
import { Motion } from "./motion.tsx";
import { playAsGuest } from "./session.ts";
import { Text } from "./text.tsx";
import {
    Button,
    COLOR,
    FONT,
    Icon,
    LIGHT,
    Logo,
    Notice,
    SPACE,
    Stripes,
    TYPE,
    useYou,
    overhang,
} from "./ui.tsx";

/** A Sprint ghost duel, unrated, marked as the player's first for the keypad hint. */
const FIRST_DUEL = "/search?mode=sprint&rated=0&ghost=1&first=1";

/** The text column's width, and the window width from which the slab moves beside it. */
const COLUMN = 480;
const WIDE = 900;

/**
 * The one welcome screen (product.md 1.3): the logo, the line, Play a duel and a quieter "I have
 * an account". Play a duel makes a guest and goes straight to a Sprint ghost duel, with no
 * questions, test or paywall first. "Have a room code?" is the way in from an invite link, since
 * nothing is carried through the install.
 */
export function Welcome() {
    const router = useRouter();
    const you = useYou();
    const network = useNetworkState();
    const offline = network.isConnected === false || network.isInternetReachable === false;
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const size = useWindowDimensions();
    // On a wide window the centred text would run across the slab, so the slab keeps to the
    // margin beside the column.
    const field = size.width >= WIDE ? { width: (size.width - COLUMN) / 2 - SPACE.xl } : null;

    function play() {
        setBusy(true);
        setProblem(null);
        // The start screen opens the duel once the guest exists, so it never lands on the lobby.
        if (Platform.OS !== "web") rememberNext(FIRST_DUEL);
        playAsGuest()
            .then(() => {
                setBusy(false);
                if (Platform.OS === "web") router.push(FIRST_DUEL as Href);
            })
            .catch(() => {
                rememberNext(null);
                setBusy(false);
                setProblem(copy.welcome.failed);
            });
    }

    return (
        <View style={styles.page} testID="welcome-screen">
            <View style={[styles.field, field]} pointerEvents="none">
                <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
                    <Polygon points="34,0 100,0 100,100 0,100" fill={you.you} />
                </Svg>
                <Stripes bands={LIGHT} drift="sw" />
            </View>
            <SafeAreaView style={styles.safe}>
                <View style={styles.top}>
                    <Logo size={24} />
                </View>
                <View style={styles.middle}>
                    <View
                        style={styles.versus}
                        accessible
                        accessibilityLabel={copy.welcome.demoLabel}
                    >
                        <Motion name="inl" style={[styles.chip, { backgroundColor: you.you }]}>
                            <Text style={styles.chipText}>{copy.welcome.you}</Text>
                        </Motion>
                        <Motion name="vsin" style={styles.vsWrap}>
                            <Text style={styles.vs}>{copy.welcome.vs}</Text>
                        </Motion>
                        <Motion name="inr" style={[styles.chip, styles.ghost]}>
                            <Text style={[styles.chipText, { color: COLOR.ink }]}>
                                {copy.welcome.ghost}
                            </Text>
                        </Motion>
                    </View>
                    <Text style={styles.title} accessibilityRole="header">
                        {copy.welcome.line}
                    </Text>
                    <Text style={[TYPE.body, styles.detail]}>{copy.welcome.detail}</Text>
                </View>
                <View style={styles.actions}>
                    {offline ? <Notice text={copy.welcome.offline} tone="info" /> : null}
                    {problem && !offline ? <Notice text={problem} /> : null}
                    {offline ? (
                        <Button
                            label={copy.welcome.practice}
                            onPress={() => router.push("/practice")}
                            testID="welcome-practice"
                        />
                    ) : (
                        <Button
                            label={busy ? copy.welcome.starting : copy.welcome.play}
                            busy={busy}
                            onPress={play}
                            trailing={<Icon name="arrow" size={16} color={COLOR.white} />}
                            testID="welcome-play"
                        />
                    )}
                    <Button
                        kind="outline"
                        label={copy.welcome.signIn}
                        onPress={() => router.push("/sign-in")}
                        testID="welcome-sign-in"
                    />
                    {Platform.OS === "web" ? null : (
                        <Button
                            kind="quiet"
                            size="sm"
                            label={copy.welcome.room}
                            onPress={() => router.push("/join")}
                            testID="welcome-room"
                        />
                    )}
                    <Text style={styles.fine}>{copy.welcome.fine}</Text>
                </View>
            </SafeAreaView>
        </View>
    );
}

const styles = StyleSheet.create({
    page: { flex: 1, backgroundColor: COLOR.white, overflow: "hidden" },
    field: {
        position: "absolute",
        top: 0,
        right: 0,
        width: "58%",
        height: 300,
        overflow: "hidden",
    },
    safe: { flex: 1, paddingHorizontal: SPACE.xl, paddingBottom: SPACE.lg },
    top: { paddingTop: SPACE.md },
    middle: {
        flex: 1,
        justifyContent: "center",
        maxWidth: COLUMN,
        width: "100%",
        alignSelf: "center",
    },
    versus: { flexDirection: "row", alignItems: "center", marginBottom: SPACE.xl },
    chip: {
        height: 40,
        paddingHorizontal: 16,
        borderRadius: 4,
        justifyContent: "center",
        overflow: "hidden",
        transform: [{ skewX: "-12deg" }],
    },
    chipText: {
        fontFamily: FONT.sans700,
        fontSize: 13.5,
        color: COLOR.white,
        transform: [{ skewX: "12deg" }],
    },
    ghost: {
        backgroundColor: COLOR.white,
        borderWidth: 2,
        borderStyle: "dashed",
        borderColor: COLOR.ink,
    },
    vsWrap: { marginHorizontal: 10 },
    vs: { fontFamily: FONT.display900, fontSize: 18, color: COLOR.ink },
    title: {
        fontFamily: FONT.display900,
        fontSize: 44,
        ...overhang(44),
        lineHeight: 46,
        letterSpacing: -1.9,
        color: COLOR.ink,
    },
    detail: { color: COLOR.ink2, marginTop: SPACE.md },
    actions: { gap: SPACE.sm, width: "100%", maxWidth: COLUMN, alignSelf: "center" },
    fine: {
        fontFamily: FONT.sans500,
        fontSize: 13,
        color: COLOR.muted,
        textAlign: "center",
    },
});
