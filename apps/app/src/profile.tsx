import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { Mode } from "@rally/contract/primitives";
import type {
    ModeStats,
    Profile as ProfileData,
    RecentDuel,
    StreakView,
} from "@rally/contract/profile";
import { DIVISION_FLOORS } from "@rally/rules/divisions";
import { MODES } from "@rally/rules/modes";
import { OVERALL_WEIGHTS } from "@rally/rules/ratings";
import { earnsFreeze, MAX_FREEZES } from "@rally/rules/streaks";

import { api } from "./api.ts";
import { copy } from "./copy.ts";
import { Motion } from "./motion.tsx";
import { playerId, useSession } from "./session.ts";
import { Text } from "./text.tsx";
import {
    Avatar,
    Banner,
    Button,
    COLOR,
    FONT,
    HATCH,
    Icon,
    Label,
    Notice,
    Num,
    OpponentTag,
    Progress,
    RADIUS,
    Row,
    SPACE,
    Screen,
    Skeleton,
    Stripes,
    TYPE,
    useYou,
} from "./ui.tsx";

/**
 * Your profile, the You tab (product.md 3.4), as the Rally Profile screen: the avatar tile, your
 * username and "Playing since"; the streak card with one bar per day for 30 days (outlined bars
 * are freeze days) and freezes held; the three mode ratings with divisions; the overall weighted
 * rating with how it's made; progress to the next division; level and XP; and recent duels with
 * ghost tags. Settings is at the top.
 */

const memory: { player: string | null; profile: ProfileData | null } = {
    player: null,
    profile: null,
};

/** Your profile from `GET /v1/players/me`, kept for the app's lifetime and refreshed on focus. */
export function useMyProfile(): {
    profile: ProfileData | null;
    failed: boolean;
    reload: () => void;
} {
    const [profile, setProfile] = useState<ProfileData | null>(() =>
        memory.player === playerId() ? memory.profile : null,
    );
    const [failed, setFailed] = useState(false);
    const reload = useCallback(() => {
        const player = playerId();
        api("GET /v1/players/me")
            .then((next) => {
                memory.player = player;
                memory.profile = next;
                setProfile(next);
                setFailed(false);
            })
            .catch(() => setFailed(true));
    }, []);
    useFocusEffect(reload);
    return { profile, failed, reload };
}

export function isFullStreak(streak: ProfileData["streak"]): streak is StreakView {
    return "days" in streak;
}

/** The streak length at which the next freeze comes. */
export function nextFreezeAt(current: number): number {
    let length = current + 1;
    while (!earnsFreeze(length)) length += 1;
    return length;
}

export function ratingText(stats: Pick<ModeStats, "rating" | "provisional">): string {
    return `${Math.round(stats.rating)}${stats.provisional ? "?" : ""}`;
}

export function Profile() {
    const router = useRouter();
    const session = useSession();
    const { profile, failed, reload } = useMyProfile();
    const guest = session.status !== "in";
    return (
        <Screen
            header={
                profile ? (
                    <TopRow profile={profile} />
                ) : (
                    <Text style={TYPE.title} accessibilityRole="header">
                        {copy.you.title}
                    </Text>
                )
            }
            right={
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={copy.you.settings}
                    onPress={() => router.push("/settings")}
                    hitSlop={10}
                    testID="you-settings"
                >
                    <Icon name="settings" size={24} color={COLOR.ink} />
                </Pressable>
            }
            testID="you-screen"
        >
            {profile && failed ? (
                <Banner text={copy.you.stale} tone="wash" testID="you-stale" />
            ) : null}
            {profile ? (
                <ProfileBody profile={profile} guest={guest} />
            ) : failed ? (
                <View style={styles.pad}>
                    <Notice tone="info" text={copy.you.loadFailed} />
                    <Button kind="outline" size="md" label={copy.you.retry} onPress={reload} />
                </View>
            ) : (
                <View style={styles.pad}>
                    <Skeleton height={58} />
                    <Skeleton height={150} radius={RADIUS.panel} />
                    <Skeleton height={84} />
                    <Skeleton height={48} />
                </View>
            )}
        </Screen>
    );
}

function TopRow({ profile }: { profile: ProfileData }) {
    const since = new Date(profile.since);
    const name = profile.player.username ?? copy.you.guestName;
    return (
        <View style={styles.top}>
            <Avatar name={name} />
            <View style={styles.flex}>
                <Text style={styles.name} accessibilityRole="header" numberOfLines={1}>
                    {name}
                </Text>
                <Text style={styles.since}>
                    {copy.you.since(
                        copy.you.months[since.getMonth()] ?? "",
                        since.getFullYear(),
                        profile.duels,
                    )}
                </Text>
            </View>
        </View>
    );
}

function ProfileBody({ profile, guest }: { profile: ProfileData; guest: boolean }) {
    const router = useRouter();
    const modes = MODES.map((mode) => profile.modes.find((m) => m.mode === mode));
    const placing = profile.modes.every((m) => m.provisional);
    const progress =
        profile.modes.find((m) => m.mode === "sprint" && m.nextDivision) ??
        profile.modes.find((m) => m.nextDivision);
    return (
        <>
            {guest ? (
                <View style={styles.pad}>
                    <Notice tone="info" text={copy.you.guestLine} />
                    <Button
                        size="md"
                        label={copy.you.save}
                        onPress={() => router.push("/save")}
                        testID="you-save"
                    />
                </View>
            ) : null}
            {isFullStreak(profile.streak) ? <StreakCard streak={profile.streak} /> : null}
            <View style={styles.ratings}>
                {modes.map((stats, i) =>
                    stats ? <RatingTile key={stats.mode} stats={stats} index={i} /> : null,
                )}
            </View>
            {placing ? <Text style={styles.note}>{copy.you.placeAll}</Text> : null}
            <Overall profile={profile} />
            {progress?.nextDivision && progress.division ? (
                <DivisionProgress stats={progress} />
            ) : null}
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={copy.you.levelLabel(
                    profile.level.level,
                    profile.level.into,
                    profile.level.needed,
                )}
                onPress={() => router.push("/level")}
                style={({ pressed }) => [styles.level, pressed && styles.pressed]}
                testID="you-level"
            >
                <View style={styles.levelTop}>
                    <Text style={styles.levelTitle}>{copy.you.level(profile.level.level)}</Text>
                    <Text style={styles.levelXp}>
                        {copy.you.xpLine(profile.level.into, profile.level.needed)}
                    </Text>
                </View>
                <Progress value={profile.level.into / profile.level.needed} height={8} />
            </Pressable>
            <Recent recent={profile.recent} onAll={() => router.push("/history")} />
        </>
    );
}

/** The ink streak card (`.streak`): the length, freezes held and one bar per day for 30 days. */
export function StreakCard({ streak, onPress }: { streak: StreakView; onPress?: () => void }) {
    const router = useRouter();
    const you = useYou();
    const next = nextFreezeAt(streak.current);
    const days = [
        ...Array.from({ length: Math.max(0, 30 - streak.days.length) }, () => "missed" as const),
        ...streak.days,
    ];
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={copy.you.streakLabel(streak.current, streak.freezes)}
            onPress={onPress ?? (() => router.push("/streak"))}
            style={({ pressed }) => [styles.streak, pressed && styles.pressed]}
            testID="you-streak"
        >
            <View style={styles.streakRow}>
                <View style={styles.streakCount}>
                    <Motion name="flip" replay={streak.current}>
                        <Num size={64} color={you.you}>
                            {streak.current}
                        </Num>
                    </Motion>
                    <Text style={styles.streakSmall}>{copy.you.streak}</Text>
                </View>
                <View style={styles.freezes}>
                    <Text style={styles.freezeText}>
                        <Text style={styles.freezeStrong}>{copy.you.freezes(streak.freezes)}</Text>
                        {` ${copy.you.freezesEarned}`}
                    </Text>
                    <Text style={styles.freezeText}>
                        {streak.freezes >= MAX_FREEZES
                            ? copy.you.maxFreezes
                            : copy.you.nextFreeze(next)}
                    </Text>
                </View>
            </View>
            <View
                style={styles.bars}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
            >
                {days.map((state, i) => {
                    const today = i === days.length - 1;
                    return (
                        <View
                            key={i}
                            style={[
                                styles.bar,
                                state === "played" && {
                                    backgroundColor: today ? COLOR.white : you.you,
                                    height: `${55 + ((i * 37) % 45)}%`,
                                },
                                state === "played" && today && styles.barFull,
                                state === "frozen" && styles.barFrozen,
                                state === "missed" && styles.barMissed,
                            ]}
                        />
                    );
                })}
            </View>
            <View style={styles.axis}>
                <Text style={styles.axisText}>{copy.you.axisStart}</Text>
                <Text style={styles.axisText}>{copy.you.axisMiddle}</Text>
                <Text style={styles.axisText}>{copy.you.axisEnd}</Text>
            </View>
        </Pressable>
    );
}

/** One mode's tile (`.rt`): Sprint on your colour, Reach on the hatch, Recall outlined. */
export function RatingTile({ stats, index }: { stats: ModeStats; index: number }) {
    const router = useRouter();
    const you = useYou();
    const mode = copy.game.modes[stats.mode];
    const division = stats.division ? copy.game.divisions[stats.division] : null;
    const ink = index === 2 ? COLOR.ink : COLOR.white;
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={copy.you.ratingLabel(mode, ratingText(stats), division)}
            onPress={() => router.push("/ratings")}
            style={({ pressed }) => [
                styles.tile,
                index === 0 && { backgroundColor: you.you },
                index === 1 && { backgroundColor: COLOR.hatchA },
                index === 2 && styles.tileOutline,
                pressed && styles.pressed,
            ]}
            testID={`you-rating-${stats.mode}`}
        >
            {index === 1 ? <Stripes bands={HATCH} /> : null}
            <Text style={[styles.tileMode, { color: ink }]}>{mode}</Text>
            <Num size={30} color={ink} style={styles.tileRating}>
                {ratingText(stats)}
            </Num>
            <Text style={[styles.tileDivision, { color: ink }]} numberOfLines={1}>
                {division ?? copy.you.provisional(stats.games)}
            </Text>
        </Pressable>
    );
}

function Overall({ profile }: { profile: ProfileData }) {
    const weights = profile.overall?.weights ?? OVERALL_WEIGHTS;
    const shown = MODES.filter((m) => (weights[m] ?? 0) > 0);
    const numbers = shown.map((m) => Math.round((weights[m] ?? 0) * 100)).join(" / ");
    const parts = shown
        .map((m) => copy.you.weightPart(copy.game.modes[m], Math.round((weights[m] ?? 0) * 100)))
        .join(", ");
    return (
        <View style={styles.overallWrap}>
            <View style={styles.overall} testID="you-overall">
                <Text style={styles.overallLabel}>{copy.you.overall}</Text>
                <Text style={styles.overallSmall}>
                    {profile.overall ? copy.you.weighted(numbers) : copy.you.overallNone}
                </Text>
                <Num size={22} style={styles.overallNum}>
                    {profile.overall ? Math.round(profile.overall.rating) : "?"}
                </Num>
            </View>
            <Text style={styles.note}>{copy.you.overallHow(parts)}</Text>
        </View>
    );
}

function DivisionProgress({ stats }: { stats: ModeStats }) {
    const next = stats.nextDivision as NonNullable<ModeStats["nextDivision"]>;
    const division = stats.division as NonNullable<ModeStats["division"]>;
    const from = DIVISION_FLOORS[division];
    const to = DIVISION_FLOORS[next.division];
    const name = copy.game.divisions[division];
    const nextName = copy.game.divisions[next.division];
    const mode = copy.game.modes[stats.mode as Mode];
    return (
        <View style={styles.divp} testID="you-division">
            <View style={styles.divTop}>
                <Text style={styles.divText}>
                    <Text style={styles.divStrong}>{name}</Text>
                    {` · ${mode}`}
                </Text>
                <Text style={styles.divText}>
                    {copy.you.divisionTo(Math.ceil(next.points), nextName)}
                </Text>
            </View>
            <Progress
                value={next.progress}
                label={copy.you.divisionLabel(name, mode, Math.ceil(next.points), nextName)}
            />
            <View style={styles.divEnds}>
                <Text style={styles.axisDark}>{Number.isFinite(from) ? from : ""}</Text>
                <Text style={styles.axisDark}>{to}</Text>
            </View>
        </View>
    );
}

function resultOf(duel: RecentDuel): "won" | "lost" | "drew" | "void" {
    return duel.result;
}

/** A W, L or D tile, slanted, in your colour for a win and ink otherwise. */
export function ResultTile({ result }: { result: RecentDuel["result"] }) {
    const you = useYou();
    return (
        <View
            style={[
                styles.wl,
                {
                    backgroundColor:
                        result === "won" ? you.you : result === "void" ? COLOR.wash2 : COLOR.ink,
                },
            ]}
            accessibilityLabel={copy.you.resultWord[result]}
        >
            <Text style={styles.wlText}>{copy.you.resultLetter[result]}</Text>
        </View>
    );
}

function Recent({ recent, onAll }: { recent: readonly RecentDuel[]; onAll: () => void }) {
    return (
        <View style={styles.recent}>
            <View style={styles.recentHead}>
                <Label>{copy.you.recent}</Label>
                <Pressable
                    accessibilityRole="button"
                    onPress={onAll}
                    hitSlop={10}
                    testID="you-history"
                >
                    <Text style={styles.recentAll}>{copy.you.all}</Text>
                </Pressable>
            </View>
            {recent.length === 0 ? (
                <Text style={styles.note}>{copy.you.recentEmpty}</Text>
            ) : (
                recent
                    .slice(0, 5)
                    .map((duel, i) => (
                        <RecentRow
                            key={duel.matchId}
                            duel={duel}
                            last={i === Math.min(4, recent.length - 1)}
                        />
                    ))
            )}
        </View>
    );
}

function RecentRow({ duel, last }: { duel: RecentDuel; last: boolean }) {
    const router = useRouter();
    const kind = duel.opponent === null ? "pace" : duel.ghost ? "ghost" : "live";
    const name =
        duel.opponent === null ? copy.you.paceName : (duel.opponent.username ?? copy.daily.deleted);
    const mode = copy.game.modes[duel.mode];
    const detail =
        kind === "ghost" && duel.rated
            ? copy.you.half
            : copy.you.recentLine(mode, duel.score[0], duel.score[1]);
    return (
        <Row
            label={name}
            detail={duel.rated ? detail : `${detail} · ${copy.you.unrated}`}
            icon={<ResultTile result={resultOf(duel)} />}
            right={
                <View style={styles.recentRight}>
                    {kind !== "live" ? <OpponentTag kind={kind} /> : null}
                    <Text style={styles.change}>
                        {duel.change === null ? "" : copy.you.change(duel.change)}
                    </Text>
                </View>
            }
            onPress={() => router.push(`/results/${duel.matchId}`)}
            last={last}
            testID={`you-recent-${duel.matchId}`}
        />
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    pad: { paddingHorizontal: 16, gap: SPACE.md, marginBottom: SPACE.md },
    pressed: { opacity: 0.85 },
    top: { flex: 1, flexDirection: "row", alignItems: "center", gap: 14 },
    name: { fontFamily: FONT.display800, fontSize: 22, letterSpacing: -0.66, color: COLOR.ink },
    since: { fontFamily: FONT.sans500, fontSize: 12.5, color: COLOR.muted },
    streak: {
        marginHorizontal: 16,
        borderRadius: RADIUS.panel,
        backgroundColor: COLOR.ink,
        paddingVertical: 16,
        paddingHorizontal: 18,
        overflow: "hidden",
    },
    streakRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
    streakCount: { flexDirection: "row", alignItems: "baseline", gap: 6 },
    streakSmall: {
        fontFamily: FONT.display900,
        fontSize: 18,
        letterSpacing: 0,
        color: COLOR.white,
    },
    freezes: { alignItems: "flex-end", paddingTop: 4 },
    freezeText: {
        fontFamily: FONT.sans500,
        fontSize: 12,
        lineHeight: 18,
        color: "rgba(255,255,255,0.65)",
        textAlign: "right",
    },
    freezeStrong: { color: COLOR.white, fontFamily: FONT.sans700 },
    bars: { flexDirection: "row", gap: 3, height: 34, alignItems: "flex-end", marginTop: 12 },
    bar: { flex: 1, height: "100%", borderRadius: 1, transform: [{ skewX: "-14deg" }] },
    barFull: { height: "100%" },
    barFrozen: { borderWidth: 1.5, borderColor: COLOR.white },
    barMissed: { backgroundColor: "rgba(255,255,255,0.12)", height: "40%" },
    axis: { flexDirection: "row", justifyContent: "space-between", marginTop: 6 },
    axisText: { fontFamily: FONT.mono400, fontSize: 10, color: "rgba(255,255,255,0.5)" },
    axisDark: { fontFamily: FONT.mono400, fontSize: 10, color: COLOR.muted },
    ratings: { flexDirection: "row", gap: 8, marginHorizontal: 16, marginTop: 10 },
    tile: {
        flex: 1,
        borderRadius: RADIUS.card,
        padding: 12,
        overflow: "hidden",
    },
    // The border sits inside the tile, so the padding gives back its 2 pt and the three tiles'
    // text lines up.
    tileOutline: {
        backgroundColor: COLOR.white,
        borderWidth: 2,
        borderColor: COLOR.ink,
        padding: 10,
    },
    tileMode: { fontFamily: FONT.sans600, fontSize: 11.5, opacity: 0.9 },
    tileRating: { marginTop: 4 },
    tileDivision: { fontFamily: FONT.sans600, fontSize: 11, marginTop: 2, opacity: 0.85 },
    note: {
        fontFamily: FONT.sans500,
        fontSize: 12.5,
        lineHeight: 18,
        color: COLOR.muted,
        marginHorizontal: 16,
        marginTop: SPACE.sm,
    },
    overallWrap: { marginTop: 8 },
    overall: {
        marginHorizontal: 16,
        minHeight: 48,
        paddingVertical: SPACE.xs,
        borderRadius: RADIUS.card,
        backgroundColor: COLOR.wash,
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 14,
        gap: 10,
    },
    overallLabel: { fontFamily: FONT.sans600, fontSize: 13, color: COLOR.ink },
    overallSmall: { fontFamily: FONT.sans500, fontSize: 11.5, color: COLOR.muted },
    overallNum: { marginLeft: "auto" },
    divp: { marginHorizontal: 16, marginTop: 10, gap: 6 },
    divTop: { flexDirection: "row", justifyContent: "space-between" },
    divText: { fontFamily: FONT.sans500, fontSize: 12.5, color: COLOR.muted },
    divStrong: { fontFamily: FONT.sans700, color: COLOR.ink },
    divEnds: { flexDirection: "row", justifyContent: "space-between" },
    level: { marginHorizontal: 16, marginTop: 14, gap: 8 },
    levelTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
    levelTitle: { fontFamily: FONT.display800, fontSize: 18, color: COLOR.ink },
    levelXp: { fontFamily: FONT.sans500, fontSize: 12.5, color: COLOR.muted },
    recent: { marginHorizontal: 16, marginTop: 12 },
    recentHead: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 4,
    },
    recentAll: { fontFamily: FONT.sans600, fontSize: 13, color: COLOR.ink2 },
    recentRight: { flexDirection: "row", alignItems: "center", gap: 8 },
    wl: {
        width: 24,
        height: 24,
        borderRadius: RADIUS.sharp,
        alignItems: "center",
        justifyContent: "center",
        transform: [{ skewX: "-10deg" }],
    },
    wlText: { fontFamily: FONT.display900, fontSize: 13, color: COLOR.white },
    change: {
        fontFamily: FONT.display800,
        fontSize: 16,
        color: COLOR.ink,
        minWidth: 30,
        textAlign: "right",
    },
});
