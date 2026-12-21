import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Line } from "react-native-svg";

import type { League as LeagueData, LeagueRow } from "@rally/contract/league";
import { PROMOTED, TIERS } from "@rally/rules/leagues";

import { api } from "./api.ts";
import { copy } from "./copy.ts";
import { useNow } from "./duel.tsx";
import { Motion } from "./motion.tsx";
import { useSession } from "./session.ts";
import { Text } from "./text.tsx";
import {
    Banner,
    Button,
    COLOR,
    FONT,
    Num,
    Panel,
    RADIUS,
    Row,
    Screen,
    Skeleton,
    SPACE,
    Tag,
    TYPE,
    useYou,
} from "./ui.tsx";

const t = copy.league;

/** The table refreshes this often while the tab is open (product.md 3.2). */
const REFRESH_MS = 30_000;

/** Rows shown before "Show all": the top of the table, as in the design. */
const TOP_ROWS = 9;

function tierName(tier: number): string {
    const key = TIERS[Math.min(TIERS.length - 1, Math.max(0, tier))] ?? "club";
    return copy.game.tiers[key];
}

/** The ISO week number of the league week's Monday. */
function isoWeek(monday: string): number {
    const date = new Date(`${monday}T00:00:00Z`);
    const thursday = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 3);
    const year = new Date(thursday).getUTCFullYear();
    return Math.floor((thursday - Date.UTC(year, 0, 4)) / (7 * 86_400_000) + 0.5) + 1;
}

function endsText(at: string): string {
    return new Date(at).toLocaleString([], {
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
    });
}

function leftText(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000));
    const days = Math.floor(total / 86_400);
    const hours = Math.floor((total % 86_400) / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    return t.left(days, hours, minutes, total % 60);
}

type TableLine =
    | { kind: "row"; row: LeagueRow }
    | { kind: "promotion" }
    | { kind: "relegation" }
    | { kind: "gap"; key: string };

/**
 * The table with the promotion line after the last place going up and the relegation line before
 * the first going down. Folded, it shows the top, your place with a neighbour either side and the
 * first relegation place, with gaps between.
 */
function lines(rows: readonly LeagueRow[], me: string | null, full: boolean): TableLine[] {
    const lastUp = rows.reduce((last, row, i) => (row.move > 0 ? i : last), -1);
    const firstDown = rows.findIndex((row) => row.move < 0);
    const mine = rows.findIndex((row) => row.player.id === me);
    const shown = new Set<number>();
    rows.forEach((_, i) => {
        if (
            full ||
            i < TOP_ROWS ||
            (mine >= 0 && Math.abs(i - mine) <= 1) ||
            (firstDown >= 0 && i === firstDown)
        ) {
            shown.add(i);
        }
    });
    const out: TableLine[] = [];
    let previous = -1;
    for (const i of [...shown].sort((a, b) => a - b)) {
        if (i > previous + 1) out.push({ kind: "gap", key: `gap${i}` });
        if (i === firstDown) out.push({ kind: "relegation" });
        const row = rows[i];
        if (row) out.push({ kind: "row", row });
        if (i === lastUp && lastUp < rows.length - 1) out.push({ kind: "promotion" });
        previous = i;
    }
    if (previous < rows.length - 1) out.push({ kind: "gap", key: "end" });
    return out;
}

/** The dashed cut line (app.html `.lcut`): ink for promotion, your colour for relegation. */
function Cut({ label, down }: { label: string; down: boolean }) {
    const you = useYou();
    const [width, setWidth] = useState(0);
    return (
        <View style={styles.cut} accessibilityRole="text" accessibilityLabel={label}>
            <Text style={[styles.cutText, { color: down ? you.youDeep : COLOR.ink }]}>{label}</Text>
            <View style={styles.flex} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
                <Svg width={width} height={2}>
                    <Line
                        x1={0}
                        y1={1}
                        x2={width}
                        y2={1}
                        stroke={down ? you.you : COLOR.ink}
                        strokeWidth={2}
                        strokeDasharray="6 5"
                    />
                </Svg>
            </View>
        </View>
    );
}

/**
 * This week's league (product.md 3.2), as the design's League screen: the tier and week, your
 * place of 30 and how far you are from the promotion line, the time left, and the table with the
 * dashed promotion and relegation lines. It refreshes every 30 seconds while open.
 */
export function League() {
    const router = useRouter();
    const session = useSession();
    const you = useYou();
    const [data, setData] = useState<LeagueData | null>(null);
    const [failed, setFailed] = useState(false);
    const [full, setFull] = useState(false);
    const signedIn = session.status === "in";
    const me = signedIn ? session.me.id : null;
    const ends = data ? Date.parse(data.endsAt) : 0;
    const now = useNow(1000, data !== null);

    const load = useCallback(() => {
        if (!signedIn) return;
        api("GET /v1/league")
            .then((next) => {
                setData(next);
                setFailed(false);
            })
            .catch(() => setFailed(true));
    }, [signedIn]);

    useFocusEffect(
        useCallback(() => {
            load();
            const timer = setInterval(load, REFRESH_MS);
            return () => clearInterval(timer);
        }, [load]),
    );

    if (!signedIn) {
        return (
            <Screen title={t.title} padded testID="league-screen">
                <Text style={styles.body}>{t.guest}</Text>
                <View style={styles.gap}>
                    <Button label={t.save} onPress={() => router.push("/save")} />
                </View>
            </Screen>
        );
    }

    if (!data) {
        return (
            <Screen title={t.title} testID="league-screen">
                <View style={styles.section}>
                    {failed ? (
                        <View style={styles.gap}>
                            <Text style={styles.body}>{t.loadFailed}</Text>
                            <Button label={t.retry} kind="ink" size="md" onPress={load} />
                        </View>
                    ) : (
                        <>
                            <Skeleton height={72} radius={RADIUS.panel} />
                            {[0, 1, 2, 3, 4, 5].map((i) => (
                                <Skeleton key={i} height={38} radius={RADIUS.tile} />
                            ))}
                        </>
                    )}
                </View>
            </Screen>
        );
    }

    const tier = tierName(data.tier);
    const top = data.tier >= TIERS.length - 1;
    const mine = data.rows.find((row) => row.player.id === me) ?? null;
    const left = leftText(ends - now);
    const ended = now >= ends;
    const moved = data.lastMove
        ? t.moved(data.lastMove.move, tierName(data.lastMove.tier + Math.sign(data.lastMove.move)))
        : null;
    const table = lines(data.rows, me, full);

    return (
        <Screen title={t.heading(tier)} right={t.week(isoWeek(data.week))} testID="league-screen">
            <View style={styles.section}>
                {failed ? <Banner text={t.stale} tone="wash" testID="league-stale" /> : null}
                {moved && (data.state === "none" || ended) ? (
                    <Banner text={moved} tone="you" testID="league-moved" />
                ) : null}
                {data.state === "settling" ? (
                    <Banner text={t.settling} tone="wash" testID="league-settling" />
                ) : ended && data.state === "open" ? (
                    <Banner text={t.settled} tone="wash" testID="league-settled" />
                ) : null}
            </View>

            {data.state === "none" ? (
                <View style={styles.section}>
                    <Panel tone="you" stripes drift style={styles.join} testID="league-none">
                        <Text style={styles.joinTitle}>{t.none}</Text>
                        <Text style={styles.joinLine}>{t.noneLine}</Text>
                        <Button
                            label={t.play}
                            kind="ink"
                            size="md"
                            onPress={() => router.push("/lobby")}
                            testID="league-play"
                        />
                    </Panel>
                    <Text style={styles.help}>{t.rules(endsText(data.endsAt))}</Text>
                </View>
            ) : (
                <>
                    <Panel tone="ink" style={styles.head} testID="league-head">
                        <View style={styles.flex}>
                            <Motion name="flip" replay={mine?.place ?? 0}>
                                <Num size={26} color={COLOR.white}>
                                    {mine ? t.place(mine.place, data.rows.length) : tier}
                                </Num>
                            </Motion>
                            <Text style={styles.headSmall}>
                                {top
                                    ? t.topTier
                                    : data.promotionGap !== null
                                      ? t.gap(data.promotionGap)
                                      : data.rows.length <= PROMOTED
                                        ? t.allUp
                                        : ""}
                            </Text>
                        </View>
                        <View
                            style={styles.headRight}
                            accessible
                            accessibilityLabel={`${t.leftLabel(left)}. ${t.ends(endsText(data.endsAt))}`}
                        >
                            <Motion name="flip" replay={left}>
                                <Num size={22} color={COLOR.white}>
                                    {left}
                                </Num>
                            </Motion>
                            <Text style={styles.headSmall}>{t.ends(endsText(data.endsAt))}</Text>
                        </View>
                    </Panel>

                    <View style={styles.rows} testID="league-table">
                        {table.map((line) => {
                            if (line.kind === "gap") {
                                return (
                                    <Text
                                        key={line.key}
                                        style={styles.gapDots}
                                        accessible={false}
                                        allowFontScaling={false}
                                    >
                                        {t.marks.gap}
                                    </Text>
                                );
                            }
                            if (line.kind === "promotion") {
                                return (
                                    <Cut
                                        key="promotion"
                                        label={t.promotion(tierName(data.tier + 1))}
                                        down={false}
                                    />
                                );
                            }
                            if (line.kind === "relegation") {
                                return (
                                    <Cut
                                        key="relegation"
                                        label={t.relegation(tierName(data.tier - 1))}
                                        down
                                    />
                                );
                            }
                            const row = line.row;
                            const isMe = row.player.id === me;
                            const name = row.player.username ?? t.deleted;
                            const ink = isMe ? COLOR.white : COLOR.ink;
                            const soft = isMe ? "rgba(255,255,255,0.85)" : COLOR.muted;
                            return (
                                <View
                                    key={row.player.id}
                                    style={[styles.row, isMe && { backgroundColor: you.you }]}
                                    accessible
                                    accessibilityLabel={t.row(
                                        row.place,
                                        name,
                                        row.points,
                                        row.move,
                                    )}
                                    testID={isMe ? "league-me" : `league-row-${row.place}`}
                                >
                                    <Text style={[styles.place, { color: soft }]}>{row.place}</Text>
                                    <View style={styles.nameCell}>
                                        <Text
                                            style={[styles.name, { color: ink }]}
                                            numberOfLines={1}
                                        >
                                            {isMe ? `${name} ${t.you}` : name}
                                            <Text style={[styles.rating, { color: soft }]}>
                                                {` ${row.rating}`}
                                            </Text>
                                        </Text>
                                        {row.badge ? (
                                            <Tag label={t.badge} tone={isMe ? "ink" : "you"} />
                                        ) : null}
                                    </View>
                                    <Motion name="flip" replay={isMe ? row.points : undefined}>
                                        <Text style={[styles.points, { color: ink }]}>
                                            {row.points}
                                        </Text>
                                    </Motion>
                                    <Text
                                        style={[
                                            styles.move,
                                            {
                                                color: isMe
                                                    ? soft
                                                    : row.move > 0
                                                      ? COLOR.ink
                                                      : row.move < 0
                                                        ? you.youDeep
                                                        : COLOR.muted,
                                            },
                                        ]}
                                    >
                                        {row.move > 0
                                            ? t.marks.up
                                            : row.move < 0
                                              ? t.marks.down
                                              : t.marks.same}
                                    </Text>
                                </View>
                            );
                        })}
                    </View>

                    {data.rows.length > TOP_ROWS + 1 ? (
                        <View style={styles.more}>
                            <Button
                                label={full ? t.less : t.more(data.rows.length)}
                                kind="quiet"
                                size="sm"
                                onPress={() => setFull(!full)}
                                testID="league-more"
                            />
                        </View>
                    ) : null}
                    <View style={styles.section}>
                        <Text style={styles.help}>
                            {t.rules(endsText(data.endsAt), data.rows.length)}
                        </Text>
                    </View>
                </>
            )}

            <View style={[styles.section, styles.links]}>
                <Row
                    label={t.leaderboards}
                    detail={t.leaderboardsLine}
                    onPress={() => router.push("/leaderboards")}
                    testID="league-leaderboards"
                    last
                />
            </View>
        </Screen>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    section: { marginHorizontal: 16, gap: SPACE.sm, marginBottom: SPACE.sm },
    gap: { gap: SPACE.md, marginTop: SPACE.md },
    body: { fontFamily: FONT.sans500, fontSize: 14, lineHeight: 21, color: COLOR.ink2 },
    help: { fontFamily: FONT.sans500, fontSize: 12.5, lineHeight: 18, color: COLOR.muted },
    join: { padding: 18, gap: SPACE.sm },
    joinTitle: { ...TYPE.subheading, color: COLOR.white },
    joinLine: { fontFamily: FONT.sans500, fontSize: 13.5, lineHeight: 20, color: COLOR.white },
    head: {
        marginHorizontal: 16,
        paddingHorizontal: 16,
        paddingVertical: 14,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
    },
    headRight: { alignItems: "flex-end" },
    headSmall: {
        fontFamily: FONT.sans600,
        fontSize: 12,
        color: "rgba(255,255,255,0.65)",
        marginTop: 2,
    },
    rows: { marginHorizontal: 16, marginTop: 10, gap: 4 },
    row: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        minHeight: 38,
        paddingVertical: 6,
        paddingHorizontal: 12,
        borderRadius: RADIUS.tile,
    },
    place: { minWidth: 24, fontFamily: FONT.display800, fontSize: 16 },
    nameCell: { flex: 1, flexDirection: "row", alignItems: "center", gap: 6 },
    name: { fontFamily: FONT.sans600, fontSize: 13.5, flexShrink: 1 },
    rating: { fontFamily: FONT.mono400, fontSize: 10.5 },
    points: { minWidth: 46, textAlign: "right", fontFamily: FONT.display800, fontSize: 16 },
    move: { minWidth: 40, textAlign: "right", fontFamily: FONT.mono500, fontSize: 10.5 },
    cut: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        marginVertical: 4,
        marginHorizontal: 12,
    },
    cutText: { ...TYPE.label, fontSize: 10, letterSpacing: 0.7 },
    gapDots: {
        textAlign: "center",
        color: COLOR.muted,
        fontSize: 13,
        letterSpacing: 2.6,
        height: 16,
        lineHeight: 12,
    },
    more: { alignItems: "center", marginTop: SPACE.xs },
    links: { marginTop: SPACE.md, marginBottom: 120 },
});
