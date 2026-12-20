import { StyleSheet, View } from "react-native";

import { MAX_FREEZES } from "@rally/rules/streaks";

import { copy } from "./copy.ts";
import { Motion } from "./motion.tsx";
import { isFullStreak, nextFreezeAt, useMyProfile } from "./profile.tsx";
import { Text } from "./text.tsx";
import {
    Button,
    COLOR,
    FONT,
    Label,
    Notice,
    Num,
    Panel,
    RADIUS,
    Screen,
    Skeleton,
    SPACE,
    TYPE,
    useYou,
} from "./ui.tsx";

/**
 * Your streak and freezes (product.md 3.5): the length and the longest, freezes held out of 3 and
 * when the next comes, the last 30 days with outlined bars for freeze days, and the rules.
 */
export function Streak() {
    const you = useYou();
    const { profile, failed, reload } = useMyProfile();
    const streak = profile && isFullStreak(profile.streak) ? profile.streak : null;

    if (!streak) {
        return (
            <Screen title={copy.streak.title} back padded testID="streak-screen">
                {failed ? (
                    <>
                        <Notice tone="info" text={copy.streak.loadFailed} />
                        <Button
                            kind="outline"
                            size="md"
                            label={copy.streak.retry}
                            onPress={reload}
                        />
                    </>
                ) : (
                    <>
                        <Skeleton height={150} radius={RADIUS.panel} />
                        <Skeleton height={80} />
                    </>
                )}
            </Screen>
        );
    }

    const days = [
        ...Array.from({ length: Math.max(0, 30 - streak.days.length) }, () => "missed" as const),
        ...streak.days,
    ];
    const status =
        streak.current === 0
            ? copy.streak.start
            : streak.playedToday
              ? copy.streak.today
              : copy.streak.notYet;

    return (
        <Screen title={copy.streak.title} back padded testID="streak-screen">
            <Panel tone="ink" testID="streak-card">
                <Label color="rgba(255,255,255,0.65)">{copy.streak.current}</Label>
                <View style={styles.count}>
                    <Motion name="flip" replay={streak.current}>
                        <Num size={92} color={you.you}>
                            {streak.current}
                        </Num>
                    </Motion>
                    <Text style={styles.unit}>{copy.streak.days(streak.current)}</Text>
                </View>
                <Text style={styles.onInkSoft}>{copy.streak.longest(streak.longest)}</Text>
                <Text style={[styles.onInk, styles.status]} accessibilityLiveRegion="polite">
                    {status}
                </Text>
            </Panel>

            <View style={styles.section}>
                <Label>{copy.streak.freezes}</Label>
                <View style={styles.freezeRow}>
                    {Array.from({ length: MAX_FREEZES }, (_, i) => {
                        const held = i < streak.freezes;
                        return (
                            <View
                                key={i}
                                accessibilityLabel={copy.streak.freezeSlot(i + 1, held)}
                                style={[
                                    styles.freeze,
                                    held ? { backgroundColor: you.you } : styles.freezeEmpty,
                                ]}
                            />
                        );
                    })}
                    <Text style={[TYPE.bodyStrong, styles.freezeText]}>
                        {copy.streak.freezeHeld(streak.freezes)}
                    </Text>
                </View>
                <Text style={[TYPE.small, styles.muted]}>
                    {streak.freezes >= MAX_FREEZES
                        ? copy.streak.fullFreezes
                        : copy.streak.nextFreeze(nextFreezeAt(streak.current))}
                </Text>
            </View>

            <View style={styles.section}>
                <Label>{copy.streak.calendar}</Label>
                <View style={styles.grid}>
                    {days.map((state, i) => {
                        const ago = days.length - 1 - i;
                        const label =
                            state === "played"
                                ? copy.streak.legendPlayed
                                : state === "frozen"
                                  ? copy.streak.legendFrozen
                                  : copy.streak.legendMissed;
                        return (
                            <Motion key={i} name="segin" delay={i * 18} style={styles.cellSlot}>
                                <View
                                    accessibilityLabel={copy.streak.dayLabel(ago, label)}
                                    style={[
                                        styles.cell,
                                        state === "played" && { backgroundColor: you.you },
                                        state === "frozen" && styles.cellFrozen,
                                        state === "missed" && styles.cellMissed,
                                    ]}
                                />
                            </Motion>
                        );
                    })}
                </View>
                <View style={styles.legend}>
                    <Legend style={{ backgroundColor: you.you }} label={copy.streak.legendPlayed} />
                    <Legend style={styles.cellFrozen} label={copy.streak.legendFrozen} />
                    <Legend style={styles.cellMissed} label={copy.streak.legendMissed} />
                </View>
            </View>

            <View style={styles.section}>
                <Text style={TYPE.heading}>{copy.streak.rules}</Text>
                {copy.streak.rulesList.map((rule) => (
                    <Text key={rule} style={[TYPE.body, styles.rule]}>
                        {rule}
                    </Text>
                ))}
            </View>
        </Screen>
    );
}

function Legend({ style, label }: { style: object; label: string }) {
    return (
        <View style={styles.legendItem}>
            <View style={[styles.legendSwatch, style]} />
            <Text style={[TYPE.caption, styles.muted]}>{label}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    muted: { color: COLOR.muted },
    onInk: { color: COLOR.white },
    onInkSoft: { fontFamily: FONT.sans500, fontSize: 13, color: "rgba(255,255,255,0.65)" },
    count: { flexDirection: "row", alignItems: "flex-end", gap: SPACE.sm, marginTop: SPACE.xs },
    unit: { fontFamily: FONT.display900, fontSize: 22, color: COLOR.white, marginBottom: 14 },
    status: { fontFamily: FONT.sans600, fontSize: 14, marginTop: SPACE.sm },
    section: { gap: SPACE.sm, marginTop: SPACE.sm },
    freezeRow: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
    freeze: { width: 34, height: 22, borderRadius: 3, transform: [{ skewX: "-14deg" }] },
    freezeEmpty: { borderWidth: 2, borderColor: COLOR.wash2 },
    freezeText: { marginLeft: SPACE.sm },
    grid: { flexDirection: "row", gap: 3, height: 46 },
    cellSlot: { flex: 1 },
    cell: { flex: 1, borderRadius: 1, transform: [{ skewX: "-14deg" }] },
    cellFrozen: { borderWidth: 1.5, borderColor: COLOR.ink, backgroundColor: COLOR.white },
    cellMissed: { backgroundColor: COLOR.wash2 },
    legend: { flexDirection: "row", gap: SPACE.lg, flexWrap: "wrap" },
    legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
    legendSwatch: { width: 12, height: 10, borderRadius: 1, transform: [{ skewX: "-14deg" }] },
    rule: { color: COLOR.ink2 },
});
