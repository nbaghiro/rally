import { useState } from "react";
import { StyleSheet, View } from "react-native";

import type { SettingsPatch } from "@rally/contract/account";
import { ageBand, teenPrivacyOpen } from "@rally/rules/age";

import { analyticsTurnedOff } from "./analytics.ts";
import { copy } from "./copy.ts";
import { setPrefs, usePrefs } from "./prefs.ts";
import { useSession } from "./session.ts";
import { Label, Notice, Row, Screen, Segmented, SPACE, Toggle } from "./ui.tsx";

const t = copy.settingsPrivacy;

function today(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
}

/**
 * Privacy (product.md 5.1 and 5.2): who can challenge me, finding me by username, public
 * leaderboards and product analytics. For 13 to 15-year-olds the first two stay with friends
 * until 16, which the Worker also enforces. Guests only have the analytics switch to use.
 */
export function SettingsPrivacy() {
    const session = useSession();
    const prefs = usePrefs();
    const [problem, setProblem] = useState<string | null>(null);
    const me = session.status === "in" ? session.me : null;
    const locked =
        me?.born != null &&
        ageBand(me.born, today()) === "teen" &&
        !teenPrivacyOpen(me.born, today());
    const accountOnly = me === null;

    function change(patch: SettingsPatch) {
        setProblem(null);
        setPrefs(patch).catch(() => setProblem(t.saveFailed));
    }

    return (
        <Screen title={t.title} back padded testID="settings-privacy-screen">
            {problem ? <Notice text={problem} /> : null}
            {accountOnly ? <Notice text={t.guest} tone="info" /> : null}
            {locked ? <Notice text={t.teen} tone="info" /> : null}
            <View
                style={[styles.challenges, (locked || accountOnly) && styles.off]}
                pointerEvents={locked || accountOnly ? "none" : "auto"}
                accessibilityState={{ disabled: locked || accountOnly }}
            >
                <Label>{t.challenges}</Label>
                <Segmented
                    options={[
                        { value: "everyone", label: t.everyone },
                        { value: "friends", label: t.friends },
                        { value: "nobody", label: t.nobody },
                    ]}
                    value={prefs.privacy.challenges}
                    onChange={(challenges) => change({ privacy: { challenges } })}
                    testID="privacy-challenges"
                />
            </View>
            <View style={styles.rows}>
                <Row
                    label={t.findable}
                    detail={t.findableHelp}
                    right={
                        <Toggle
                            label={t.findable}
                            value={prefs.privacy.findable}
                            disabled={locked || accountOnly}
                            onChange={(findable) => change({ privacy: { findable } })}
                            testID="privacy-findable"
                        />
                    }
                />
                <Row
                    label={t.leaderboards}
                    detail={t.leaderboardsHelp}
                    right={
                        <Toggle
                            label={t.leaderboards}
                            value={prefs.privacy.leaderboards}
                            disabled={accountOnly}
                            onChange={(leaderboards) => change({ privacy: { leaderboards } })}
                            testID="privacy-leaderboards"
                        />
                    }
                />
                <Row
                    label={t.analytics}
                    detail={t.analyticsHelp}
                    right={
                        <Toggle
                            label={t.analytics}
                            value={prefs.privacy.analytics}
                            onChange={(analytics) => {
                                change({ privacy: { analytics } });
                                if (!analytics) analyticsTurnedOff().catch(() => undefined);
                            }}
                            testID="privacy-analytics"
                        />
                    }
                    last
                />
            </View>
        </Screen>
    );
}

const styles = StyleSheet.create({
    challenges: { marginTop: SPACE.lg, gap: SPACE.xs },
    off: { opacity: 0.45 },
    rows: { marginTop: SPACE.lg },
});
