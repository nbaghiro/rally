import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";

import type { Settings } from "@rally/contract/account";

import { copy } from "./copy.ts";
import { usePrefs, setPrefs } from "./prefs.ts";
import { usePro } from "./purchase.ts";
import {
    askForPush,
    openNotificationSettings,
    pushPermission,
    type PushPermission,
} from "./push.ts";
import { useSession } from "./session.ts";
import { Text } from "./text.tsx";
import {
    Button,
    Label,
    Notice,
    Row,
    Screen,
    Segmented,
    SPACE,
    Toggle,
    COLOR,
    FONT,
} from "./ui.tsx";

const t = copy.settingsNotifications;

type Choices = Settings["notifications"];
type Switch = Exclude<keyof Choices, "streakAt" | "dailyAt">;

const STREAK_TIMES = ["18:00", "19:00", "20:00", "21:00", "22:00"];
const DAILY_TIMES = ["07:00", "08:00", "09:00", "12:00", "18:00"];

/** The preset times, plus the saved one if it was set elsewhere. */
function times(presets: readonly string[], value: string): { value: string; label: string }[] {
    const all = presets.includes(value) ? [...presets] : [...presets, value].sort();
    return all.map((time) => ({ value: time, label: time }));
}

/**
 * Notifications (product.md 4.2): each push category on or off, with the times for the streak and
 * daily reminders. Turning on a reminder is one of the two moments Rally asks for permission;
 * when the phone has notifications off, the screen says so and links to the system settings.
 */
export function SettingsNotifications() {
    const router = useRouter();
    const session = useSession();
    const prefs = usePrefs();
    const { pro } = usePro();
    const [problem, setProblem] = useState<string | null>(null);
    const [permission, setPermission] = useState<PushPermission | null>(null);
    const n = prefs.notifications;
    const native = Platform.OS === "ios" || Platform.OS === "android";
    const account = session.status === "in";

    useFocusEffect(
        useCallback(() => {
            pushPermission()
                .then(setPermission)
                .catch(() => setPermission(null));
        }, []),
    );

    const change = (patch: Partial<Choices>) => {
        setProblem(null);
        setPrefs({ notifications: patch }).catch(() => setProblem(t.saveFailed));
    };

    const flip = (key: Switch, value: boolean) => {
        change({ [key]: value });
        if (!value || !native) return;
        if (key === "streak" || key === "daily") {
            askForPush(key === "streak" ? "streak_reminder" : "daily_reminder")
                .then(setPermission)
                .catch(() => undefined);
        }
    };

    const toggle = (key: Switch, label: string, detail: string, last = false) => (
        <Row
            label={label}
            detail={detail}
            last={last}
            right={
                <Toggle
                    label={label}
                    value={n[key]}
                    disabled={!account}
                    onChange={(value) => flip(key, value)}
                    testID={`notify-${key}`}
                />
            }
        />
    );

    const anyOn =
        n.challenge ||
        n.friend ||
        n.streak ||
        n.daily ||
        n.leagueEnding ||
        n.leagueResult ||
        n.report;

    return (
        <Screen title={t.title} back padded testID="settings-notifications-screen">
            <View style={styles.top}>
                <Text style={styles.line}>{t.line}</Text>
                {problem ? <Notice text={problem} /> : null}
                {!native ? <Notice text={t.web} tone="info" /> : null}
                {!account ? (
                    <View style={styles.gap}>
                        <Notice text={t.guest} tone="info" />
                        <Button label={t.save} size="md" onPress={() => router.push("/save")} />
                    </View>
                ) : null}
                {native && account && permission === "denied" && anyOn ? (
                    <View style={styles.gap} testID="notify-denied">
                        <Notice text={t.denied} />
                        <Button
                            label={t.openSettings}
                            kind="ink"
                            size="md"
                            onPress={openNotificationSettings}
                        />
                    </View>
                ) : null}
            </View>

            <View style={styles.group}>
                <Label>{t.friends}</Label>
                {toggle("challenge", t.challenge, t.challengeHelp)}
                {toggle("friend", t.friend, t.friendHelp, true)}
            </View>

            <View style={styles.group}>
                <Label>{t.reminders}</Label>
                {toggle("streak", t.streak, t.streakHelp, !n.streak)}
                {n.streak ? (
                    <View style={styles.time}>
                        <Text style={styles.timeLabel}>{t.streakAt}</Text>
                        <Segmented
                            options={times(STREAK_TIMES, n.streakAt)}
                            value={n.streakAt}
                            onChange={(streakAt) => change({ streakAt })}
                            testID="notify-streak-at"
                        />
                    </View>
                ) : null}
                {toggle("daily", t.daily, t.dailyHelp, !n.daily)}
                {n.daily ? (
                    <View style={styles.time}>
                        <Text style={styles.timeLabel}>{t.dailyAt}</Text>
                        <Segmented
                            options={times(DAILY_TIMES, n.dailyAt)}
                            value={n.dailyAt}
                            onChange={(dailyAt) => change({ dailyAt })}
                            testID="notify-daily-at"
                        />
                    </View>
                ) : null}
            </View>

            <View style={styles.group}>
                <Label>{t.league}</Label>
                {toggle("leagueEnding", t.leagueEnding, t.leagueEndingHelp)}
                {toggle("leagueResult", t.leagueResult, t.leagueResultHelp, true)}
            </View>

            <View style={[styles.group, styles.last]}>
                <Label>{t.other}</Label>
                {toggle("report", t.report, t.reportHelp, pro?.status !== "trial")}
                {pro?.status === "trial" ? (
                    <Row
                        label={t.trial}
                        detail={t.trialHelp}
                        last
                        right={<Toggle label={t.trial} value disabled onChange={() => undefined} />}
                    />
                ) : null}
            </View>
        </Screen>
    );
}

const styles = StyleSheet.create({
    top: { gap: SPACE.sm, marginTop: SPACE.xs },
    gap: { gap: SPACE.sm },
    line: { fontFamily: FONT.sans500, fontSize: 14, lineHeight: 21, color: COLOR.ink2 },
    group: { marginTop: SPACE.xl, gap: SPACE.xs },
    last: { marginBottom: SPACE.xl },
    time: { gap: SPACE.xs, paddingVertical: SPACE.sm },
    timeLabel: { fontFamily: FONT.sans600, fontSize: 13, color: COLOR.ink2 },
});
