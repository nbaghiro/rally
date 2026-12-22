import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import type { Profile } from "@rally/contract/profile";
import { MODES } from "@rally/rules/modes";

import { api, errorCode } from "./api.ts";
import { copy } from "./copy.ts";
import { Motion } from "./motion.tsx";
import { RatingTile, ResultTile } from "./profile.tsx";
import { ReportActions } from "./report.tsx";
import { useSession } from "./session.ts";
import { Text } from "./text.tsx";
import {
    Avatar,
    Button,
    COLOR,
    FONT,
    HATCH,
    Icon,
    Label,
    Notice,
    Num,
    Panel,
    RADIUS,
    Row,
    Screen,
    Skeleton,
    SPACE,
    Stripes,
    TYPE,
    overhang,
} from "./ui.tsx";

const t = copy.player;

/**
 * Another player's profile (product.md 3.4), from `/u/:username`: their ratings, streak length,
 * level and recent duels, your head-to-head, Add friend and Challenge, and Report and Block.
 */
export function Player() {
    const router = useRouter();
    const session = useSession();
    const { username } = useLocalSearchParams<{ username: string }>();
    const [profile, setProfile] = useState<Profile | null>(null);
    const [state, setState] = useState<"loading" | "ready" | "missing" | "failed">("loading");
    const [blocked, setBlocked] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);

    const load = useCallback(() => {
        if (!username) return;
        Promise.all([
            api("GET /v1/players/:username", { params: { username } }),
            api("GET /v1/blocks").catch(() => ({ blocks: [] })),
        ])
            .then(([next, blocks]) => {
                setProfile(next);
                setBlocked(blocks.blocks.some((b) => b.player.id === next.player.id));
                setState("ready");
            })
            .catch((error: unknown) =>
                setState(errorCode(error) === "not_found" ? "missing" : "failed"),
            );
    }, [username]);

    useEffect(() => {
        load();
    }, [load]);

    const me = session.status === "in" ? session.me.id : null;
    const self = profile?.player.id === me;

    const friendAction = async () => {
        if (!profile) return;
        const relation = profile.relation?.friend ?? "none";
        setBusy(true);
        setProblem(null);
        try {
            if (relation === "asking") {
                await api("POST /v1/friends/:playerId/accept", {
                    params: { playerId: profile.player.id },
                    body: {},
                });
            } else {
                await api("POST /v1/friends", { body: { playerId: profile.player.id } });
            }
            load();
        } catch (error) {
            setProblem(errorCode(error) === "friend_limit" ? t.friendLimit : t.friendFailed);
        } finally {
            setBusy(false);
        }
    };

    const unblock = async () => {
        if (!profile) return;
        setBusy(true);
        try {
            await api("DELETE /v1/blocks/:playerId", { params: { playerId: profile.player.id } });
            setBlocked(false);
            load();
        } catch {
            setProblem(t.friendFailed);
        } finally {
            setBusy(false);
        }
    };

    if (state !== "ready" || !profile) {
        return (
            <Screen title={username ?? t.title} back padded testID="player-screen">
                {state === "loading" ? (
                    <View style={styles.gap}>
                        <Skeleton height={58} />
                        <Skeleton height={96} radius={RADIUS.panel} />
                        <Skeleton height={84} />
                    </View>
                ) : (
                    <View style={styles.gap}>
                        <Notice
                            tone="info"
                            text={state === "missing" ? t.notFound : t.loadFailed}
                        />
                        {state === "failed" ? (
                            <Button
                                kind="outline"
                                size="md"
                                label={t.retry}
                                onPress={() => {
                                    setState("loading");
                                    load();
                                }}
                            />
                        ) : null}
                    </View>
                )}
            </Screen>
        );
    }

    const name = profile.player.username ?? copy.daily.deleted;
    const since = new Date(profile.since);
    const relation = profile.relation;
    const h2h = relation?.headToHead;
    const played = h2h ? h2h.won + h2h.lost + h2h.drew : 0;
    const friend = relation?.friend ?? "none";
    const modes = MODES.map((mode) => profile.modes.find((m) => m.mode === mode));

    return (
        <Screen back testID="player-screen">
            <View style={styles.top}>
                <Avatar name={name} />
                <View style={styles.flex}>
                    <Text style={styles.name} accessibilityRole="header" numberOfLines={1}>
                        {name}
                    </Text>
                    <Text style={styles.since}>
                        {t.since(
                            copy.you.months[since.getMonth()] ?? "",
                            since.getFullYear(),
                            profile.duels,
                        )}
                    </Text>
                </View>
            </View>

            {self ? (
                <View style={styles.pad}>
                    <Notice tone="info" text={t.you} />
                    <Button
                        kind="outline"
                        size="md"
                        label={t.openYou}
                        onPress={() => router.replace("/you")}
                    />
                </View>
            ) : blocked ? (
                <View style={styles.pad}>
                    <Notice tone="info" text={t.blockedLine(name)} />
                    <Button
                        kind="outline"
                        size="md"
                        label={t.unblock}
                        busy={busy}
                        onPress={() => {
                            unblock().catch(() => undefined);
                        }}
                        testID="player-unblock"
                    />
                </View>
            ) : (
                <>
                    <Motion name="flip" distance={12}>
                        <Panel tone="hatch" style={styles.h2h} testID="player-h2h">
                            <Label color={COLOR.white}>{t.headToHead}</Label>
                            {h2h && played > 0 ? (
                                <View style={styles.h2hRow}>
                                    <Num size={40} color={COLOR.white}>
                                        {`${h2h.won}–${h2h.lost}`}
                                    </Num>
                                    <Text style={styles.h2hLine}>
                                        {t.headToHeadLine(h2h.won, h2h.lost, h2h.drew)}
                                    </Text>
                                </View>
                            ) : (
                                <Text style={styles.h2hLine}>{t.headToHeadNone}</Text>
                            )}
                        </Panel>
                    </Motion>
                    <View style={styles.actions}>
                        <View style={styles.flex}>
                            <Button
                                label={
                                    friend === "friends"
                                        ? t.friends
                                        : friend === "asked"
                                          ? t.asked
                                          : friend === "asking"
                                            ? t.accept
                                            : t.addFriend
                                }
                                kind={friend === "none" || friend === "asking" ? "ink" : "outline"}
                                size="md"
                                busy={busy}
                                disabled={friend === "friends" || friend === "asked" || busy}
                                icon={
                                    friend === "friends" ? (
                                        <Icon name="check" size={16} color={COLOR.ink} />
                                    ) : null
                                }
                                onPress={() => {
                                    friendAction().catch(() => undefined);
                                }}
                                testID="player-friend"
                            />
                        </View>
                        <View style={styles.flex}>
                            <Button
                                label={t.challenge}
                                size="md"
                                disabled={!relation?.canChallenge}
                                icon={<Icon name="bolt" size={16} color={COLOR.white} />}
                                onPress={() =>
                                    router.push(
                                        `/challenge?to=${profile.player.id}&name=${encodeURIComponent(profile.player.username ?? "")}`,
                                    )
                                }
                                testID="player-challenge"
                            />
                        </View>
                    </View>
                    {relation && !relation.canChallenge ? (
                        <Text style={[styles.note, styles.padX]}>{t.challengeOff}</Text>
                    ) : null}
                    {problem ? (
                        <View style={styles.padX}>
                            <Notice text={problem} />
                        </View>
                    ) : null}
                </>
            )}

            <Label style={[styles.padX, styles.section]}>{t.ratings}</Label>
            <View style={styles.ratings}>
                {modes.map((stats, i) =>
                    stats ? <RatingTile key={stats.mode} stats={stats} index={i} /> : null,
                )}
            </View>
            <View style={styles.facts}>
                <View style={styles.fact}>
                    <Icon name="flame" size={18} color={COLOR.ink} />
                    <Text style={styles.factText}>{t.streak(profile.streak.current)}</Text>
                </View>
                <View style={styles.fact}>
                    <View style={styles.levelMark}>
                        <Stripes bands={HATCH} />
                    </View>
                    <Text style={styles.factText}>{t.level(profile.level.level)}</Text>
                </View>
            </View>

            <Label style={[styles.padX, styles.section]}>{t.recent}</Label>
            <View style={styles.padX}>
                {profile.recent.length === 0 ? (
                    <Text style={styles.note}>{t.recentEmpty}</Text>
                ) : (
                    profile.recent.slice(0, 5).map((duel, i, list) => {
                        const kind =
                            duel.opponent === null ? "pace" : duel.ghost ? "ghost" : "live";
                        const other =
                            kind === "pace"
                                ? copy.you.paceName
                                : (duel.opponent?.username ?? copy.daily.deleted);
                        return (
                            <Row
                                key={duel.matchId}
                                label={other}
                                detail={copy.you.recentLine(
                                    copy.game.modes[duel.mode],
                                    duel.score[0],
                                    duel.score[1],
                                )}
                                icon={<ResultTile result={duel.result} />}
                                last={i === list.length - 1}
                            />
                        );
                    })
                )}
            </View>

            {self || session.status !== "in" ? null : (
                <View style={[styles.padX, styles.report]}>
                    <ReportActions
                        playerId={profile.player.id}
                        name={name}
                        onBlocked={() => setBlocked(true)}
                    />
                </View>
            )}
        </Screen>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    gap: { gap: SPACE.sm },
    pad: { paddingHorizontal: 16, gap: SPACE.sm, marginTop: SPACE.md },
    padX: { paddingHorizontal: 16 },
    top: {
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.md,
        paddingHorizontal: 16,
        marginTop: SPACE.sm,
    },
    name: {
        fontFamily: FONT.display900,
        fontSize: 28,
        letterSpacing: -1,
        color: COLOR.ink,
        ...overhang(28),
    },
    since: { ...TYPE.small, color: COLOR.muted, fontFamily: FONT.sans500 },
    h2h: { marginHorizontal: 16, marginTop: SPACE.lg, padding: SPACE.lg, gap: SPACE.xs },
    h2hRow: { flexDirection: "row", alignItems: "baseline", gap: SPACE.md },
    h2hLine: { ...TYPE.bodyStrong, color: COLOR.white },
    actions: { flexDirection: "row", gap: SPACE.sm, paddingHorizontal: 16, marginTop: SPACE.md },
    note: { ...TYPE.small, color: COLOR.muted, marginTop: SPACE.sm },
    section: { marginTop: SPACE.xl, marginBottom: SPACE.xs },
    ratings: { flexDirection: "row", gap: 8, marginHorizontal: 16, marginTop: SPACE.xs },
    facts: { flexDirection: "row", gap: SPACE.lg, paddingHorizontal: 16, marginTop: SPACE.md },
    fact: { flexDirection: "row", alignItems: "center", gap: SPACE.xs },
    factText: { ...TYPE.bodyStrong, color: COLOR.ink },
    levelMark: {
        width: 16,
        height: 16,
        borderRadius: 3,
        overflow: "hidden",
        backgroundColor: COLOR.hatchA,
    },
    report: { marginTop: SPACE.lg, marginBottom: SPACE.xxl },
});
