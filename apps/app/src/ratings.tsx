import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";

import type { ModeStats } from "@rally/contract/profile";
import { DEMOTION_MARGIN, DIVISION_FLOORS, DIVISIONS } from "@rally/rules/divisions";
import { MODES } from "@rally/rules/modes";
import { OVERALL_WEIGHTS, PLACEMENT_GAMES } from "@rally/rules/ratings";

import { copy } from "./copy.ts";
import { Motion } from "./motion.tsx";
import { ratingText, useMyProfile } from "./profile.tsx";
import { useSession } from "./session.ts";
import { Text } from "./text.tsx";
import {
    Button,
    COLOR,
    FONT,
    HATCH,
    Label,
    Notice,
    Num,
    Progress,
    RADIUS,
    Screen,
    Skeleton,
    SPACE,
    Stripes,
    TYPE,
    useYou,
} from "./ui.tsx";

const t = copy.ratings;

/**
 * Ratings and divisions (product.md 3.1): each mode's rating with its deviation, games and peak,
 * the division and the points to the next, the division table with where you sit, and how the
 * ratings, placement, the demotion margin and the overall average work.
 */
export function Ratings() {
    const router = useRouter();
    const session = useSession();
    const { profile, failed, reload } = useMyProfile();
    const guest = session.status !== "in";

    return (
        <Screen title={t.title} back padded testID="ratings-screen">
            {guest ? (
                <>
                    <Notice tone="info" text={t.guest} />
                    <Button
                        kind="primary"
                        size="md"
                        label={t.save}
                        onPress={() => router.push("/save")}
                    />
                </>
            ) : !profile ? (
                failed ? (
                    <>
                        <Notice tone="info" text={t.loadFailed} />
                        <Button kind="outline" size="md" label={t.retry} onPress={reload} />
                    </>
                ) : (
                    <>
                        <Skeleton height={132} radius={RADIUS.panel} />
                        <Skeleton height={132} radius={RADIUS.panel} />
                    </>
                )
            ) : (
                <View style={styles.modes}>
                    {MODES.map((mode, index) => {
                        const stats = profile.modes.find((m) => m.mode === mode);
                        return stats ? (
                            <ModeCard key={mode} stats={stats} index={index} />
                        ) : (
                            <Notice
                                key={mode}
                                tone="info"
                                text={t.unplayed(copy.game.modes[mode])}
                            />
                        );
                    })}
                </View>
            )}

            <View style={styles.section}>
                <Text style={TYPE.heading}>{t.divisions}</Text>
                <View>
                    {[...DIVISIONS].reverse().map((division, i) => {
                        const mine = (profile?.modes ?? [])
                            .filter((m) => m.division === division)
                            .map((m) => copy.game.modes[m.mode]);
                        return (
                            <View
                                key={division}
                                style={[styles.row, i === DIVISIONS.length - 1 && styles.last]}
                                testID={`ratings-division-${division}`}
                            >
                                <Text style={[TYPE.bodyStrong, styles.flex]}>
                                    {copy.game.divisions[division]}
                                </Text>
                                {mine.length > 0 ? (
                                    <Text style={styles.mine}>{t.yours(mine.join(", "))}</Text>
                                ) : null}
                                <Text style={[TYPE.small, styles.value]}>
                                    {floorText(division)}
                                </Text>
                            </View>
                        );
                    })}
                </View>
                <Text style={[TYPE.small, styles.muted]}>{t.margin(DEMOTION_MARGIN)}</Text>
            </View>

            <View style={styles.section}>
                <Text style={TYPE.heading}>{t.how}</Text>
                {t.howLines(PLACEMENT_GAMES).map((line) => (
                    <Text key={line} style={[TYPE.body, styles.ink2]}>
                        {line}
                    </Text>
                ))}
            </View>

            <View style={styles.section}>
                <Text style={TYPE.heading}>{t.overall}</Text>
                <Text style={[TYPE.body, styles.ink2]}>
                    {t.overallLine(
                        MODES.map((m) =>
                            copy.you.weightPart(
                                copy.game.modes[m],
                                Math.round(OVERALL_WEIGHTS[m] * 100),
                            ),
                        ).join(", "),
                    )}
                </Text>
            </View>
        </Screen>
    );
}

function floorText(division: (typeof DIVISIONS)[number]): string {
    const index = DIVISIONS.indexOf(division);
    const next = DIVISIONS[index + 1];
    const floor = DIVISION_FLOORS[division];
    if (!Number.isFinite(floor)) return t.below(DIVISION_FLOORS.bronze);
    return next ? t.range(floor, DIVISION_FLOORS[next] - 1) : t.andUp(floor);
}

/** One mode: Sprint on your colour, Reach on the hatch, Recall outlined, as on the profile. */
function ModeCard({ stats, index }: { stats: ModeStats; index: number }) {
    const you = useYou();
    const mode = copy.game.modes[stats.mode];
    const ink = index === 2 ? COLOR.ink : COLOR.white;
    const division = stats.division ? copy.game.divisions[stats.division] : null;
    const next = stats.nextDivision;
    return (
        <View
            style={[
                styles.card,
                index === 0 && { backgroundColor: you.you },
                index === 1 && { backgroundColor: COLOR.hatchA },
                index === 2 && styles.cardOutline,
            ]}
            accessible
            accessibilityLabel={t.cardLabel(
                mode,
                ratingText(stats),
                division,
                Math.round(stats.deviation),
                stats.games,
            )}
            testID={`ratings-${stats.mode}`}
        >
            {index === 1 ? <Stripes bands={HATCH} /> : null}
            <View style={styles.cardTop}>
                <Label color={ink}>{mode}</Label>
                <Text style={[styles.cardDivision, { color: ink }]}>
                    {division ?? copy.you.provisional(stats.games)}
                </Text>
            </View>
            <Motion name="flip" replay={Math.round(stats.rating)}>
                <Num size={48} color={ink}>
                    {ratingText(stats)}
                </Num>
            </Motion>
            <Text style={[styles.cardLine, { color: ink }]}>
                {t.facts(Math.round(stats.deviation), stats.games, stats.peak)}
            </Text>
            {next && division ? (
                <View style={styles.next}>
                    <Progress
                        value={next.progress}
                        side={index === 0 ? "them" : "you"}
                        label={copy.you.divisionLabel(
                            division,
                            mode,
                            Math.ceil(next.points),
                            copy.game.divisions[next.division],
                        )}
                    />
                    <Text style={[styles.cardLine, { color: ink }]}>
                        {copy.you.divisionTo(
                            Math.ceil(next.points),
                            copy.game.divisions[next.division],
                        )}
                    </Text>
                </View>
            ) : stats.division === "diamond" ? (
                <Text style={[styles.cardLine, { color: ink }]}>{copy.you.divisionTop}</Text>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    muted: { color: COLOR.muted },
    ink2: { color: COLOR.ink2 },
    modes: { gap: SPACE.md },
    card: {
        borderRadius: RADIUS.panel,
        padding: SPACE.lg,
        gap: SPACE.xs,
        overflow: "hidden",
    },
    cardOutline: { borderWidth: 2, borderColor: COLOR.ink, backgroundColor: COLOR.white },
    cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    cardDivision: { fontFamily: FONT.sans700, fontSize: 14 },
    cardLine: { fontFamily: FONT.sans600, fontSize: 13, opacity: 0.85 },
    next: { gap: SPACE.xs, marginTop: SPACE.xs },
    section: { gap: SPACE.sm, marginTop: SPACE.xl },
    row: {
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.md,
        minHeight: 48,
        borderBottomWidth: 1,
        borderBottomColor: COLOR.line,
    },
    last: { borderBottomWidth: 0 },
    mine: { fontFamily: FONT.sans700, fontSize: 12, color: COLOR.ink },
    value: { color: COLOR.ink2, textAlign: "right", minWidth: 96 },
});
