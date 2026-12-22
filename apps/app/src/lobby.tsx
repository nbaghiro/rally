import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useNetworkState } from "expo-network";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import type { Mode } from "@rally/contract/primitives";
import type { Lobby as LobbyData, ModeStats } from "@rally/contract/profile";
import { TIERS } from "@rally/rules/leagues";
import { MODES } from "@rally/rules/modes";

import { trackStreak } from "./analytics.ts";
import { api, useServerConfig } from "./api.ts";
import { copy } from "./copy.ts";
import { ProBanner } from "./pro-card.tsx";
import { playerId, useSession } from "./session.ts";
import { Text } from "./text.tsx";
import {
    Banner,
    Button,
    COLOR,
    FONT,
    Icon,
    Logo,
    Num,
    Panel,
    RADIUS,
    Row,
    Screen,
    Segmented,
    Skeleton,
    SPACE,
    useYou,
} from "./ui.tsx";

/**
 * The lobby, the Play tab (product.md 2.1): the selected mode's rating on your colour with the
 * week, league, division, last change and league place; the three modes with their ratings and
 * divisions; Rated, Unrated or Friend; Play; then the daily, the league and practice. Banners
 * above the card for a challenge, maintenance or a search that stopped.
 */

type Queue = "rated" | "unrated" | "friend";

/** Kept for the app's lifetime, so returning to the lobby draws at once and offline shows the last values. */
const memory: {
    cached: { lobby: LobbyData; at: number; player: string | null } | null;
    selected: Mode | null;
    queue: Queue;
} = { cached: null, selected: null, queue: "rated" };

function remember(patch: Partial<typeof memory>): void {
    Object.assign(memory, patch);
}

/** ISO week number, as the card's "Week 51". */
function isoWeek(at: number): number {
    const date = new Date(at);
    const day = (date.getUTCDay() + 6) % 7;
    const thursday = Date.UTC(
        date.getUTCFullYear(),
        date.getUTCMonth(),
        date.getUTCDate() - day + 3,
    );
    const year = new Date(thursday).getUTCFullYear();
    return Math.floor((thursday - Date.UTC(year, 0, 4)) / (7 * 86_400_000) + 0.5) + 1;
}

function ratingText(stats: ModeStats | undefined): string {
    if (!stats) return "";
    return `${Math.round(stats.rating)}${stats.provisional ? "?" : ""}`;
}

export function Lobby() {
    const router = useRouter();
    const params = useLocalSearchParams<{ stopped?: string }>();
    const session = useSession();
    const { config } = useServerConfig();
    const network = useNetworkState();
    const you = useYou();
    const [cached] = useState(() => (memory.cached?.player === playerId() ? memory.cached : null));
    const [lobby, setLobby] = useState<LobbyData | null>(cached?.lobby ?? null);
    const [loadedAt, setLoadedAt] = useState<number | null>(cached?.at ?? null);
    const [failed, setFailed] = useState(false);
    const [mode, setMode] = useState<Mode>(memory.selected ?? "sprint");
    const [queue, setQueue] = useState<Queue>(memory.queue);
    const [spark, setSpark] = useState<number[]>([]);
    const [today] = useState(() => Date.now());
    const guest = session.status !== "in";
    const offline = network.isConnected === false || network.isInternetReachable === false;

    const load = useCallback(() => {
        api("GET /v1/lobby")
            .then((next) => {
                const at = Date.now();
                remember({ cached: { lobby: next, at, player: playerId() } });
                setLobby(next);
                setLoadedAt(at);
                setFailed(false);
                trackStreak(next.streak).catch(() => undefined);
            })
            .catch(() => setFailed(true));
    }, []);

    useFocusEffect(load);

    // The last mode played is selected on launch.
    useEffect(() => {
        if (memory.selected !== null) return;
        api("GET /v1/players/me")
            .then((profile) => {
                const last = profile.recent[0]?.mode;
                if (last && memory.selected === null) {
                    remember({ selected: last });
                    setMode(last);
                }
            })
            .catch(() => undefined);
    }, []);

    useEffect(() => {
        if (guest) return;
        let live = true;
        api("GET /v1/history", { query: { mode, rated: "true", limit: 12 } })
            .then((page) => {
                if (!live) return;
                const current = lobby?.modes.find((m) => m.mode === mode)?.rating ?? null;
                if (current === null) return;
                const points = [current];
                for (const entry of page.items) {
                    if (entry.change === null) continue;
                    points.unshift((points[0] as number) - entry.change);
                }
                setSpark(points);
            })
            .catch(() => setSpark([]));
        return () => {
            live = false;
        };
    }, [mode, guest, lobby]);

    const pick = (next: Mode) => {
        remember({ selected: next });
        setMode(next);
    };
    const pickQueue = (next: Queue) => {
        remember({ queue: next });
        setQueue(next);
    };

    const stats = lobby?.modes.find((m) => m.mode === mode);
    const maintenance = config?.maintenance ?? null;
    const loading = lobby === null && !failed;
    const play = () => {
        remember({ selected: mode });
        if (queue === "friend" && !guest) {
            router.push(`/challenge?mode=${mode}`);
            return;
        }
        const rated = queue === "rated" && !guest;
        router.push(`/search?mode=${mode}&rated=${rated ? 1 : 0}${guest ? "&ghost=1" : ""}`);
    };

    const tier = lobby?.league ? TIERS[lobby.league.tier] : undefined;
    const stopped =
        params.stopped === "disconnected" || params.stopped === "background"
            ? copy.lobby.stopped[params.stopped]
            : null;

    return (
        <Screen
            header={<Logo />}
            right={
                lobby && lobby.streak.current > 0 ? (
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={copy.lobby.streakLabel(lobby.streak.current)}
                        onPress={() => router.push("/streak")}
                        style={styles.streak}
                        hitSlop={8}
                        testID="lobby-streak"
                    >
                        <Icon name="flame" size={16} color={you.you} />
                        <Text style={styles.streakText}>{lobby.streak.current}</Text>
                    </Pressable>
                ) : null
            }
            testID="lobby-screen"
        >
            <View style={styles.banners}>
                {stopped ? <Banner text={stopped} tone="wash" testID="lobby-stopped" /> : null}
                <ProBanner />
                {lobby && lobby.pendingChallenges > 0 ? (
                    <Pressable
                        accessibilityRole="button"
                        onPress={() => router.push("/challenge")}
                        testID="lobby-challenge"
                    >
                        <Banner text={copy.lobby.challenges(lobby.pendingChallenges)} tone="you" />
                    </Pressable>
                ) : null}
                {maintenance ? (
                    <Banner
                        text={
                            maintenance.message ??
                            copy.lobby.maintenance(
                                maintenance.until === null
                                    ? null
                                    : new Date(maintenance.until).toLocaleTimeString([], {
                                          hour: "2-digit",
                                          minute: "2-digit",
                                      }),
                            )
                        }
                        testID="lobby-maintenance"
                    />
                ) : null}
                {failed && lobby && loadedAt !== null ? (
                    <Banner text={copy.lobby.stale(loadedAt)} tone="wash" testID="lobby-stale" />
                ) : null}
            </View>

            {loading ? (
                <Skeleton height={210} radius={RADIUS.panel} style={styles.skeleton} />
            ) : (
                <Panel tone="you" drift style={styles.hero} testID="lobby-card">
                    <View style={styles.heroTop}>
                        <Text style={styles.heroSmall}>
                            {copy.lobby.ratingOf(copy.game.modes[mode])}
                        </Text>
                        {lobby?.league && tier ? (
                            <Text style={styles.heroSmall}>
                                {copy.lobby.week(isoWeek(today), copy.game.tiers[tier])}
                            </Text>
                        ) : null}
                    </View>
                    <Num
                        size={92}
                        color={COLOR.white}
                        style={styles.heroRating}
                        testID="lobby-rating"
                    >
                        {stats ? ratingText(stats) : ""}
                    </Num>
                    {spark.length > SPARK_GAMES ? <Spark points={spark} /> : null}
                    <View style={styles.meta}>
                        {stats?.division ? (
                            <Text style={[styles.chip, styles.chipWhite]}>
                                {copy.game.divisions[stats.division]}
                            </Text>
                        ) : stats?.provisional ? (
                            <Text style={[styles.chip, styles.chipWhite]}>
                                {copy.lobby.provisional(stats.games)}
                            </Text>
                        ) : null}
                        {stats?.lastChange != null ? (
                            <Text style={styles.chip}>
                                {copy.lobby.lastChange(Math.round(stats.lastChange))}
                            </Text>
                        ) : null}
                        {lobby?.league ? (
                            <Text style={styles.chip}>
                                {copy.lobby.place(lobby.league.place, lobby.league.size)}
                            </Text>
                        ) : null}
                    </View>
                    {failed && !lobby ? (
                        <Text style={styles.heroSmall}>{copy.lobby.loadFailed}</Text>
                    ) : null}
                </Panel>
            )}

            <View style={styles.modes} accessibilityRole="tablist">
                {MODES.map((m) => {
                    const on = m === mode;
                    const s = lobby?.modes.find((x) => x.mode === m);
                    return (
                        <Pressable
                            key={m}
                            accessibilityRole="tab"
                            accessibilityState={{ selected: on }}
                            accessibilityLabel={copy.lobby.modeLabel(
                                copy.game.modes[m],
                                ratingText(s),
                            )}
                            onPress={() => pick(m)}
                            style={[styles.mode, on && styles.modeOn]}
                            testID={`lobby-mode-${m}`}
                        >
                            <Text style={[styles.modeName, on && { color: COLOR.white }]}>
                                {copy.game.modes[m]}
                            </Text>
                            {loading ? (
                                <Skeleton width={60} height={12} />
                            ) : (
                                <Text style={[styles.modeSmall, on && { color: you.you }]}>
                                    {s
                                        ? [
                                              ratingText(s),
                                              s.division ? copy.game.divisions[s.division] : null,
                                          ]
                                              .filter(Boolean)
                                              .join(" ")
                                        : ""}
                                </Text>
                            )}
                        </Pressable>
                    );
                })}
            </View>

            <View style={styles.section}>
                {guest ? (
                    <Text style={styles.guestLine}>{copy.lobby.guestLine}</Text>
                ) : (
                    <Segmented
                        options={[
                            { value: "rated", label: copy.lobby.rated },
                            { value: "unrated", label: copy.lobby.unrated },
                            { value: "friend", label: copy.lobby.friend },
                        ]}
                        value={queue}
                        onChange={pickQueue}
                        testID="lobby-queue"
                    />
                )}
            </View>

            <View style={styles.section}>
                {offline ? (
                    <View style={styles.offline}>
                        <Text style={styles.offlineText}>{copy.lobby.offline}</Text>
                        <Button
                            label={copy.lobby.practice}
                            kind="ink"
                            size="md"
                            onPress={() => router.push("/practice")}
                            testID="lobby-offline-practice"
                        />
                    </View>
                ) : (
                    <Button
                        label={
                            queue === "friend" && !guest
                                ? copy.lobby.challengeFriend
                                : copy.lobby.play(copy.game.modes[mode])
                        }
                        onPress={play}
                        disabled={loading || maintenance !== null}
                        trailing={<Icon name="arrow" size={16} color={COLOR.white} />}
                        testID="lobby-play"
                    />
                )}
            </View>

            {lobby && !guest ? (
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={copy.lobby.dailyTitle(lobby.daily.number)}
                    onPress={() => router.push("/daily")}
                    testID="lobby-daily"
                >
                    <Panel tone="outline" style={styles.daily}>
                        <Num size={30} color={you.you}>
                            {lobby.daily.number}
                        </Num>
                        <View style={styles.dailyText}>
                            <Text style={styles.dailyTitle}>
                                {copy.lobby.dailyTitle(lobby.daily.number)}
                            </Text>
                            <Text style={styles.dailyLine}>
                                {copy.lobby.dailyState[lobby.daily.state]}
                            </Text>
                        </View>
                        <Icon name="chevron" size={16} color={COLOR.ink} />
                    </Panel>
                </Pressable>
            ) : null}

            {lobby?.league && tier ? (
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={copy.lobby.leagueLabel(
                        lobby.league.place,
                        copy.game.tiers[tier],
                    )}
                    onPress={() => router.push("/league")}
                    style={styles.league}
                    testID="lobby-league"
                >
                    <Num size={22} color={you.you}>
                        {copy.lobby.ordinal(lobby.league.place)}
                    </Num>
                    <Text style={styles.leagueText}>
                        {copy.lobby.league(copy.game.tiers[tier])}
                    </Text>
                    <Text style={styles.leagueSmall}>{copy.lobby.leagueWeek}</Text>
                </Pressable>
            ) : null}

            <View style={styles.rows}>
                <Row
                    label={copy.lobby.practice}
                    detail={copy.lobby.practiceLine}
                    onPress={() => router.push("/practice")}
                    testID="lobby-practice"
                    last
                />
            </View>
        </Screen>
    );
}

/** Rated games in a mode before the card shows the sparkline; fewer read as noise. */
const SPARK_GAMES = 5;
/** The smallest rating range the sparkline spans, so a small swing doesn't fill its height. */
const SPARK_SPAN = 100;

/** The card's sparkline: your rating over the last rated games in this mode. */
function Spark({ points }: { points: number[] }) {
    const width = 120;
    const height = 44;
    const low = Math.min(...points);
    const high = Math.max(...points);
    const span = Math.max(SPARK_SPAN, high - low);
    const floor = (low + high) / 2 - span / 2;
    const xy = points.map((p, i) => ({
        x: 4 + (i / (points.length - 1)) * (width - 8),
        y: height - 4 - ((p - floor) / span) * (height - 8),
    }));
    const d = xy
        .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join(" ");
    const last = xy[xy.length - 1] as { x: number; y: number };
    return (
        <View
            style={styles.spark}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
        >
            <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
                <Path
                    d={d}
                    fill="none"
                    stroke={COLOR.white}
                    strokeWidth={3}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                />
                <Circle cx={last.x} cy={last.y} r={4} fill={COLOR.white} />
            </Svg>
            <Text style={styles.sparkCaption}>{copy.lobby.sparkCaption(points.length - 1)}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    streak: { flexDirection: "row", alignItems: "center", gap: 6 },
    streakText: { fontFamily: FONT.sans700, fontSize: 13, color: COLOR.ink },
    banners: { gap: SPACE.sm, marginHorizontal: 16, marginBottom: SPACE.sm },
    hero: { marginHorizontal: 16, minHeight: 210, paddingHorizontal: 20, paddingVertical: 18 },
    skeleton: { marginHorizontal: 16 },
    heroTop: { flexDirection: "row", justifyContent: "space-between" },
    heroSmall: { fontFamily: FONT.sans600, fontSize: 12.5, color: COLOR.white, opacity: 0.92 },
    heroRating: { marginTop: 14 },
    // Held from the top so chips that wrap onto a second row grow the card below it.
    spark: { position: "absolute", right: 16, top: 94, alignItems: "flex-end" },
    sparkCaption: {
        fontFamily: FONT.sans600,
        fontSize: 11,
        color: COLOR.white,
        opacity: 0.85,
        marginTop: 2,
    },
    meta: { flexDirection: "row", gap: 8, marginTop: 12, flexWrap: "wrap" },
    chip: {
        height: 26,
        lineHeight: 26,
        paddingHorizontal: 10,
        borderRadius: 3,
        overflow: "hidden",
        backgroundColor: "rgba(255,255,255,0.2)",
        fontFamily: FONT.sans600,
        fontSize: 12,
        color: COLOR.white,
    },
    chipWhite: { backgroundColor: COLOR.white, color: COLOR.ink },
    modes: { flexDirection: "row", gap: 8, marginHorizontal: 16, marginTop: 14 },
    mode: {
        flex: 1,
        height: 82,
        borderRadius: RADIUS.card,
        backgroundColor: COLOR.wash,
        padding: 12,
        justifyContent: "space-between",
    },
    modeOn: { backgroundColor: COLOR.ink },
    modeName: { fontFamily: FONT.display800, fontSize: 18, letterSpacing: -0.54, color: COLOR.ink },
    modeSmall: { fontFamily: FONT.sans600, fontSize: 11.5, color: COLOR.muted },
    section: { marginHorizontal: 16, marginTop: 10 },
    guestLine: { fontFamily: FONT.sans500, fontSize: 13, lineHeight: 19, color: COLOR.ink2 },
    offline: { gap: SPACE.sm },
    offlineText: { fontFamily: FONT.sans600, fontSize: 14, lineHeight: 20, color: COLOR.ink },
    daily: {
        marginHorizontal: 16,
        marginTop: 14,
        height: 64,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingHorizontal: 16,
    },
    dailyText: { flex: 1 },
    dailyTitle: { fontFamily: FONT.sans600, fontSize: 13, color: COLOR.ink },
    dailyLine: { fontFamily: FONT.sans500, fontSize: 11.5, color: COLOR.muted },
    league: {
        marginHorizontal: 16,
        marginTop: 10,
        height: 52,
        borderRadius: RADIUS.card,
        backgroundColor: COLOR.wash,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingHorizontal: 16,
    },
    leagueText: { fontFamily: FONT.sans700, fontSize: 13, color: COLOR.ink },
    leagueSmall: {
        marginLeft: "auto",
        fontFamily: FONT.sans500,
        fontSize: 11.5,
        color: COLOR.muted,
    },
    rows: { marginHorizontal: 16, marginTop: 10, marginBottom: SPACE.xl },
});
