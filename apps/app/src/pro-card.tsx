import { useRouter } from "expo-router";
import { useEffect } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";

import { track } from "./analytics.ts";
import { copy } from "./copy.ts";
import { Motion } from "./motion.tsx";
import { usePro } from "./purchase.ts";
import { useSession } from "./session.ts";
import { Text } from "./text.tsx";
import { Banner, Button, COLOR, FONT, Panel, SPACE, TYPE, overhang } from "./ui.tsx";

/** The store the player pays through, as the subscription copy names it. */
export function storeName(): string {
    return Platform.OS === "ios"
        ? copy.subscription.store.ios
        : Platform.OS === "android"
          ? copy.subscription.store.android
          : copy.subscription.store.other;
}

export function longDate(iso: string): string {
    return new Intl.DateTimeFormat(undefined, {
        day: "numeric",
        month: "long",
        year: "numeric",
    }).format(new Date(iso));
}

/**
 * The inline Pro card that stands where a Pro feature would be (product.md 5.5): what the feature
 * does, and the free week when the player hasn't used it. It only appears on a Pro feature the
 * player opened, so it never shows in onboarding, after a duel or unasked in the first 3 days.
 */
export function ProCard({ line, testID = "pro-card" }: { line: string; testID?: string }) {
    const router = useRouter();
    const session = useSession();
    const { pro } = usePro();
    const signedIn = session.status === "in";
    useEffect(() => {
        track("pro_card_shown", { where: testID });
    }, [testID]);
    const trial = pro?.trialAvailable ?? true;
    return (
        <Motion name="segin" distance={10} duration={380}>
            <Panel tone="you" drift style={styles.card} testID={testID}>
                <View style={styles.head}>
                    <Text style={styles.title}>{copy.proCard.title}</Text>
                    <View style={styles.flag} />
                </View>
                <Text style={styles.line}>{line}</Text>
                {signedIn ? null : <Text style={styles.small}>{copy.proCard.guest}</Text>}
                <View style={styles.action}>
                    <Button
                        label={trial ? copy.proCard.action : copy.proCard.actionNoTrial}
                        kind="outline"
                        size="md"
                        onPress={() => router.push(signedIn ? "/settings/subscription" : "/save")}
                        testID={`${testID}-try`}
                    />
                </View>
            </Panel>
        </Motion>
    );
}

/**
 * The billing-problem banner (product.md 5.5): during the store's grace period Pro stays on, and
 * this asks the player to update their payment. Shown on the lobby and the subscription screen.
 */
export function ProBanner() {
    const router = useRouter();
    const session = useSession();
    const { pro } = usePro();
    if (session.status !== "in" || pro?.status !== "grace" || !pro.expiresAt) return null;
    const text = copy.proCard.grace(storeName(), longDate(pro.expiresAt));
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={text}
            accessibilityHint={copy.proCard.graceLabel}
            onPress={() => router.push("/settings/subscription")}
            testID="pro-grace"
        >
            <Banner text={text} tone="you" />
        </Pressable>
    );
}

const styles = StyleSheet.create({
    card: { padding: SPACE.lg },
    head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    title: {
        fontFamily: FONT.display900,
        fontSize: 26,
        ...overhang(26),
        letterSpacing: -1,
        lineHeight: 30,
        color: COLOR.white,
    },
    flag: {
        width: 22,
        height: 10,
        borderRadius: 1,
        backgroundColor: COLOR.white,
        transform: [{ skewX: "-24deg" }],
    },
    line: { ...TYPE.body, color: COLOR.white, marginTop: SPACE.xs },
    small: { ...TYPE.small, color: COLOR.white, opacity: 0.85, marginTop: SPACE.sm },
    action: { marginTop: SPACE.md, alignSelf: "flex-start" },
});
