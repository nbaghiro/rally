import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Polyline } from "react-native-svg";

import type { HistoryEntry } from "@rally/contract/history";
import type { Mode } from "@rally/contract/primitives";
import { MODES } from "@rally/rules/modes";

import { api } from "./api.ts";
import { copy } from "./copy.ts";
import { ProCard } from "./pro-card.tsx";
import { ResultTile } from "./profile.tsx";
import { usePro } from "./purchase.ts";
import { Text } from "./text.tsx";
import {
    Button,
    Card,
    COLOR,
    FONT,
    Label,
    Notice,
    OpponentTag,
    Row,
    Screen,
    Segmented,
    Skeleton,
    SPACE,
    TYPE,
    useYou,
} from "./ui.tsx";

/**
 * Your past duels (product.md 2.14): every match with mode, opponent (or ghost or pace line),
 * score, result and rating change, filtered by mode and rated or unrated. The list is free and
 * complete. Free players open the full result for their last 20 duels; Pro opens every one and
 * adds a rating trend per mode, and the Pro card stands where those would be.
 */

type ModeFilter = Mode | "all";
type RatedFilter = "all" | "rated" | "unrated";

const PAGE = 30;

export function History() {
    const router = useRouter();
    const { pro } = usePro();
    const [mode, setMode] = useState<ModeFilter>("all");
    const [rated, setRated] = useState<RatedFilter>("all");
    const [items, setItems] = useState<HistoryEntry[] | null>(null);
    const [next, setNext] = useState<string | null>(null);
    const [failed, setFailed] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const request = useRef(0);

    const load = useCallback(
        (cursor?: string) => {
            const id = ++request.current;
            if (cursor) setLoadingMore(true);
            api("GET /v1/history", {
                query: {
                    limit: PAGE,
                    ...(mode === "all" ? {} : { mode }),
                    ...(rated === "all" ? {} : { rated: rated === "rated" ? "true" : "false" }),
                    ...(cursor ? { cursor } : {}),
                },
            })
                .then((page) => {
                    if (id !== request.current) return;
                    setItems((current) =>
                        cursor ? [...(current ?? []), ...page.items] : page.items,
                    );
                    setNext(page.next);
                    setFailed(false);
                })
                .catch(() => {
                    if (id === request.current) setFailed(true);
                })
                .finally(() => setLoadingMore(false));
        },
        [mode, rated],
    );

    useFocusEffect(
        useCallback(() => {
            load();
        }, [load]),
    );

    const pick =
        <T,>(set: (value: T) => void) =>
        (value: T) => {
            setItems(null);
            set(value);
        };

    const lockedAt = items?.findIndex((entry) => !entry.openable) ?? -1;
    const isPro = pro?.pro === true;

    return (
        <Screen title={copy.history.title} back testID="history-screen">
            <View style={styles.filters}>
                <Segmented
                    options={[
                        { value: "all" as const, label: copy.history.all },
                        ...MODES.map((m) => ({ value: m, label: copy.game.modes[m] })),
                    ]}
                    value={mode}
                    onChange={pick(setMode)}
                    testID="history-mode"
                />
                <Segmented
                    options={[
                        { value: "all" as const, label: copy.history.all },
                        { value: "rated" as const, label: copy.history.rated },
                        { value: "unrated" as const, label: copy.history.unrated },
                    ]}
                    value={rated}
                    onChange={pick(setRated)}
                    testID="history-rated"
                />
            </View>
            <View style={styles.body}>
                {mode !== "all" && items ? (
                    isPro ? (
                        <Trend mode={mode} items={items} />
                    ) : (
                        <ProCard line={copy.history.trendPro} testID="history-trend-pro" />
                    )
                ) : null}
                {items === null && failed ? (
                    <>
                        <Notice tone="info" text={copy.history.loadFailed} />
                        <Button
                            kind="outline"
                            size="md"
                            label={copy.history.retry}
                            onPress={() => load()}
                        />
                    </>
                ) : items === null ? (
                    <View style={styles.skeletons}>
                        {Array.from({ length: 6 }, (_, i) => (
                            <Skeleton key={i} height={48} />
                        ))}
                    </View>
                ) : items.length === 0 ? (
                    <Text style={[TYPE.body, styles.muted]}>{copy.history.empty}</Text>
                ) : (
                    <View>
                        {items.map((entry, i) => (
                            <View key={entry.matchId}>
                                {i === lockedAt && !isPro ? (
                                    <View style={styles.pro}>
                                        <ProCard line={copy.history.proLine} testID="history-pro" />
                                    </View>
                                ) : null}
                                <HistoryRow
                                    entry={entry}
                                    last={i === items.length - 1}
                                    onOpen={
                                        entry.openable
                                            ? () => router.push(`/results/${entry.matchId}`)
                                            : undefined
                                    }
                                />
                            </View>
                        ))}
                        {next ? (
                            <View style={styles.more}>
                                <Button
                                    kind="outline"
                                    size="md"
                                    label={copy.history.more}
                                    busy={loadingMore}
                                    onPress={() => load(next)}
                                    testID="history-more"
                                />
                            </View>
                        ) : null}
                    </View>
                )}
            </View>
        </Screen>
    );
}

function HistoryRow({
    entry,
    last,
    onOpen,
}: {
    entry: HistoryEntry;
    last: boolean;
    onOpen: (() => void) | undefined;
}) {
    const kind = entry.opponent === null ? "pace" : entry.ghost ? "ghost" : "live";
    const name =
        entry.opponent === null
            ? copy.you.paceName
            : (entry.opponent.username ?? copy.daily.deleted);
    const mode = copy.game.modes[entry.mode];
    const line = copy.history.line(
        mode,
        entry.score[0],
        entry.score[1],
        [copy.history.kinds[entry.kind] ?? "", entry.rated ? "" : copy.history.unratedTag]
            .filter(Boolean)
            .join(" · "),
    );
    const change = entry.change === null ? "" : copy.you.change(entry.change);
    return (
        <Row
            label={name}
            detail={onOpen ? line : `${line} · ${copy.history.locked}`}
            icon={<ResultTile result={entry.result} />}
            right={
                <View style={styles.right}>
                    {kind !== "live" ? <OpponentTag kind={kind} /> : null}
                    <Text style={styles.change}>{change}</Text>
                </View>
            }
            {...(onOpen ? { onPress: onOpen } : {})}
            last={last}
            testID={`history-${entry.matchId}`}
        />
    );
}

/** Rating over the loaded rated duels in one mode, worked back from each change. */
function Trend({ mode, items }: { mode: Mode; items: readonly HistoryEntry[] }) {
    const you = useYou();
    const [width, setWidth] = useState(0);
    const changes = items.filter((e) => e.rated && e.mode === mode && e.change !== null);
    if (changes.length < 3) {
        return (
            <Card>
                <Label>{copy.history.trend(copy.game.modes[mode])}</Label>
                <Text style={[TYPE.small, styles.muted, styles.trendEmpty]}>
                    {copy.history.trendEmpty}
                </Text>
            </Card>
        );
    }
    // Newest first: each step back removes that duel's change.
    const relative = [0];
    for (const entry of changes) {
        relative.unshift((relative[0] as number) - (entry.change as number));
    }
    const low = Math.min(...relative);
    const high = Math.max(...relative);
    const span = Math.max(1, high - low);
    const height = 90;
    const points = relative.map((value, i) => ({
        x: width === 0 ? 0 : (i / (relative.length - 1)) * (width - 8) + 4,
        y: 6 + (1 - (value - low) / span) * (height - 12),
    }));
    const total = relative[relative.length - 1] as number;
    const lastPoint = points[points.length - 1];
    return (
        <Card testID="history-trend">
            <View style={styles.trendHead}>
                <Label>{copy.history.trend(copy.game.modes[mode])}</Label>
                <Text style={styles.trendTotal}>{copy.you.change(total)}</Text>
            </View>
            <View
                style={styles.chart}
                onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
                accessible
                accessibilityLabel={copy.history.trendLabel(
                    copy.game.modes[mode],
                    copy.you.change(total),
                    changes.length,
                )}
            >
                {width > 0 ? (
                    <Svg width={width} height={height}>
                        <Polyline
                            points={points.map((p) => `${p.x},${p.y}`).join(" ")}
                            fill="none"
                            stroke={you.you}
                            strokeWidth={2.5}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                        />
                        {lastPoint ? (
                            <Circle cx={lastPoint.x} cy={lastPoint.y} r={4} fill={you.you} />
                        ) : null}
                    </Svg>
                ) : null}
            </View>
        </Card>
    );
}

const styles = StyleSheet.create({
    filters: { paddingHorizontal: 16, gap: SPACE.sm },
    body: { paddingHorizontal: 16, paddingTop: SPACE.md, gap: SPACE.md },
    skeletons: { gap: SPACE.sm },
    muted: { color: COLOR.muted },
    pro: { marginVertical: SPACE.md },
    more: { marginTop: SPACE.md },
    right: { flexDirection: "row", alignItems: "center", gap: 8 },
    change: {
        fontFamily: FONT.display800,
        fontSize: 16,
        color: COLOR.ink,
        minWidth: 30,
        textAlign: "right",
    },
    trendHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    trendTotal: { fontFamily: FONT.display800, fontSize: 16, color: COLOR.ink },
    trendEmpty: { marginTop: SPACE.xs },
    chart: { height: 90, marginTop: SPACE.sm },
});
