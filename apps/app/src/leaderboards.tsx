import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { Leaderboard } from "@rally/contract/leaderboard";
import type { Mode } from "@rally/contract/primitives";
import { MODES } from "@rally/rules/modes";

import { api } from "./api.ts";
import { copy } from "./copy.ts";
import { Motion } from "./motion.tsx";
import { usePrefs } from "./prefs.ts";
import { useSession } from "./session.ts";
import { Text } from "./text.tsx";
import {
    Button,
    COLOR,
    FONT,
    Num,
    Panel,
    RADIUS,
    Screen,
    Segmented,
    Skeleton,
    SPACE,
    useYou,
} from "./ui.tsx";

const t = copy.leaderboards;

type Scope = Leaderboard["scope"];

/** Boards seen this session, so switching back draws at once while it refreshes. */
const seen = new Map<string, Leaderboard>();

/**
 * Leaderboards (product.md 3.3): one board per mode by rating, for friends, your country or
 * everyone. Global and country show the top 100 and your own place; friends show everyone. When
 * you're not on a board, it says why and what to do.
 */
export function Leaderboards() {
    const router = useRouter();
    const session = useSession();
    const prefs = usePrefs();
    const you = useYou();
    const [mode, setMode] = useState<Mode>(prefs.lastMode);
    const [scope, setScope] = useState<Scope>("global");
    const [boards, setBoards] = useState<ReadonlyMap<string, Leaderboard>>(() => new Map(seen));
    const [failed, setFailed] = useState<string | null>(null);
    const me = session.status === "in" ? session.me : null;
    const myId = me?.id ?? (session.status === "guest" ? session.playerId : null);
    const key = `${myId ?? ""}:${mode}:${scope}`;
    const country = me?.country ?? null;
    const noCountry = scope === "country" && country === null;
    const board = boards.get(key) ?? null;

    const fetchBoard = useCallback(() => {
        api("GET /v1/leaderboards/:mode", {
            params: { mode },
            query: { scope, ...(scope === "country" && country ? { country } : {}) },
        })
            .then((next) => {
                seen.set(key, next);
                setBoards(new Map(seen));
                setFailed(null);
            })
            .catch(() => setFailed(key));
    }, [key, mode, scope, country]);

    useEffect(() => {
        if (!noCountry) fetchBoard();
    }, [noCountry, fetchBoard]);

    const modeName = copy.game.modes[mode];
    const ineligible = board?.ineligible ?? null;

    return (
        <Screen title={t.title} back testID="leaderboards-screen">
            <View style={styles.section}>
                <Segmented
                    options={MODES.map((m) => ({ value: m, label: copy.game.modes[m] }))}
                    value={mode}
                    onChange={setMode}
                    testID="boards-mode"
                />
                <Segmented
                    options={(["global", "country", "friends"] as const).map((s) => ({
                        value: s,
                        label: t.scopes[s],
                    }))}
                    value={scope}
                    onChange={setScope}
                    testID="boards-scope"
                />
            </View>

            {noCountry ? (
                <View style={styles.section}>
                    <View style={styles.card}>
                        <Text style={styles.body}>{t.noCountry}</Text>
                    </View>
                </View>
            ) : board === null ? (
                <View style={styles.section}>
                    {failed === key ? (
                        <View style={styles.card}>
                            <Text style={styles.body}>{t.loadFailed}</Text>
                            <Button label={t.retry} kind="ink" size="md" onPress={fetchBoard} />
                        </View>
                    ) : (
                        <>
                            <Skeleton height={88} radius={RADIUS.panel} />
                            {[0, 1, 2, 3, 4].map((i) => (
                                <Skeleton key={i} height={38} radius={RADIUS.tile} />
                            ))}
                        </>
                    )}
                </View>
            ) : (
                <>
                    <View style={styles.section}>
                        {board.you ? (
                            <Panel tone="you" drift style={styles.you} testID="boards-you">
                                <Text style={styles.youSmall}>{t.you}</Text>
                                <View style={styles.youRow}>
                                    <Motion name="flip" replay={`${key}:${board.you.rank}`}>
                                        <Num size={44} color={COLOR.white}>
                                            {t.rank(board.you.rank)}
                                        </Num>
                                    </Motion>
                                    <View style={styles.youRight}>
                                        <Text style={styles.youStrong}>
                                            {t.top(
                                                Math.max(
                                                    1,
                                                    Math.ceil(
                                                        (board.you.rank / board.you.of) * 100,
                                                    ),
                                                ),
                                            )}
                                        </Text>
                                        <Text style={styles.youSmall}>
                                            {t.rating(Math.round(board.you.rating))}
                                        </Text>
                                    </View>
                                </View>
                                <Text style={styles.youSmall}>{t.of(board.you.of)}</Text>
                            </Panel>
                        ) : ineligible ? (
                            <View style={styles.card} testID="boards-ineligible">
                                <Text style={styles.body}>
                                    {ineligible === "provisional" || ineligible === "inactive"
                                        ? t.ineligible[ineligible](modeName)
                                        : t.ineligible[ineligible]}
                                </Text>
                            </View>
                        ) : null}
                    </View>

                    <View style={styles.rows} testID="boards-rows">
                        {board.rows.length === 0 ? (
                            <View style={styles.card}>
                                <Text style={styles.body}>
                                    {scope === "friends" ? t.emptyFriends : t.empty}
                                </Text>
                                {scope === "friends" && me ? (
                                    <Button
                                        label={t.addFriend}
                                        kind="ink"
                                        size="md"
                                        onPress={() => router.push("/add-friend")}
                                    />
                                ) : null}
                            </View>
                        ) : (
                            board.rows.map((row) => {
                                const isMe = row.player.id === myId;
                                const name = row.player.username ?? t.deleted;
                                const ink = isMe ? COLOR.white : COLOR.ink;
                                const soft = isMe ? "rgba(255,255,255,0.85)" : COLOR.muted;
                                return (
                                    <Pressable
                                        key={row.player.id}
                                        accessibilityRole="button"
                                        accessibilityLabel={t.row(
                                            row.rank,
                                            name,
                                            Math.round(row.rating),
                                        )}
                                        disabled={!row.player.username || isMe}
                                        onPress={() => router.push(`/u/${row.player.username}`)}
                                        style={({ pressed }) => [
                                            styles.row,
                                            isMe && { backgroundColor: you.you },
                                            pressed && !isMe && styles.pressed,
                                        ]}
                                        testID={isMe ? "boards-me" : `boards-row-${row.rank}`}
                                    >
                                        <Text style={[styles.rank, { color: soft }]}>
                                            {row.rank}
                                        </Text>
                                        <Text
                                            style={[styles.name, { color: ink }]}
                                            numberOfLines={1}
                                        >
                                            {isMe ? `${name} ${t.youTag}` : name}
                                            {row.country && scope !== "country" ? (
                                                <Text style={[styles.country, { color: soft }]}>
                                                    {`  ${row.country}`}
                                                </Text>
                                            ) : null}
                                        </Text>
                                        <Text style={[styles.rating, { color: ink }]}>
                                            {Math.round(row.rating)}
                                        </Text>
                                    </Pressable>
                                );
                            })
                        )}
                    </View>
                    <View style={[styles.section, styles.last]}>
                        <Text style={styles.help}>{t.refresh}</Text>
                    </View>
                </>
            )}
        </Screen>
    );
}

const styles = StyleSheet.create({
    section: { marginHorizontal: 16, gap: SPACE.sm, marginTop: SPACE.sm },
    last: { marginBottom: SPACE.xl, marginTop: SPACE.md },
    body: { fontFamily: FONT.sans500, fontSize: 14, lineHeight: 21, color: COLOR.ink2 },
    help: { fontFamily: FONT.sans500, fontSize: 12.5, lineHeight: 18, color: COLOR.muted },
    card: { backgroundColor: COLOR.wash, borderRadius: RADIUS.panel, padding: 16, gap: SPACE.sm },
    you: { paddingHorizontal: 18, paddingVertical: 14, gap: 4 },
    youRow: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
    youRight: { alignItems: "flex-end" },
    youStrong: { fontFamily: FONT.sans800, fontSize: 15, color: COLOR.white },
    youSmall: { fontFamily: FONT.sans600, fontSize: 12.5, color: COLOR.white, opacity: 0.92 },
    rows: { marginHorizontal: 16, marginTop: 10, gap: 4 },
    row: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        height: 38,
        paddingHorizontal: 12,
        borderRadius: RADIUS.tile,
    },
    pressed: { backgroundColor: COLOR.wash },
    rank: { width: 34, fontFamily: FONT.display800, fontSize: 16 },
    name: { flex: 1, fontFamily: FONT.sans600, fontSize: 13.5 },
    country: { fontFamily: FONT.sans500, fontSize: 11 },
    rating: { width: 56, textAlign: "right", fontFamily: FONT.display800, fontSize: 16 },
});
