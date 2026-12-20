import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";

import type { ErrorCode } from "@rally/contract/errors";
import type { Friend } from "@rally/contract/friends";
import type { PlayerServerMessage } from "@rally/contract/player";
import type { Mode, PlayerCard } from "@rally/contract/primitives";
import type { Matched } from "@rally/contract/queue";
import { isMode, MODES } from "@rally/rules/modes";

import { track } from "./analytics.ts";
import { api } from "./api.ts";
import { copy } from "./copy.ts";
import { useNow } from "./duel.tsx";
import {
    byPresence,
    FriendAvatar,
    IncomingCard,
    nameOf,
    secondsUntil,
    useLiveFriends,
} from "./friends.tsx";
import { Motion } from "./motion.tsx";
import { usePrefs } from "./prefs.ts";
import { useSession } from "./session.ts";
import { askForPush } from "./push.ts";
import { useMessages, useSocketStatus } from "./socket.ts";
import { Text } from "./text.tsx";
import {
    Banner,
    Button,
    COLOR,
    FONT,
    Label,
    Notice,
    Plate,
    RADIUS,
    Screen,
    Segmented,
    Skeleton,
    SPACE,
    TimeBar,
    TYPE,
    feedback,
} from "./ui.tsx";

const t = copy.challenge;

type Closed = { reason: "declined" | "expired" | "busy" | "cancelled"; name: string };

function problemFor(code: ErrorCode, name: string): string {
    switch (code) {
        case "challenges_off":
        case "blocked":
            return t.errors.challenges_off(name);
        case "rated_limit":
            return t.errors.rated_limit(name);
        case "challenge_pending":
            return t.errors.challenge_pending;
        case "in_duel":
            return t.errors.in_duel;
        case "challenge_expired":
            return t.errors.challenge_expired;
        case "not_found":
            return t.errors.not_found;
        default:
            return t.errors.generic;
    }
}

/**
 * Challenge a friend (product.md 2.10): pick the friend, the mode and rated or unrated, then wait
 * up to 60 seconds with your plate in and theirs still striped. Challenges sent to you show here
 * too, from the lobby's banner, the Friends tab or a push (`/challenge?id=…`), and accepting
 * shows both plates before the duel opens. The first challenge you send is when Rally asks for
 * notifications. Leaving while you wait cancels the challenge.
 */
export function Challenge() {
    const router = useRouter();
    const params = useLocalSearchParams<{
        id?: string;
        answer?: string;
        to?: string;
        name?: string;
        mode?: string;
    }>();
    const prefs = usePrefs();
    const session = useSession();
    const myName = session.status === "in" ? (session.me.username ?? "") : "";
    const { live, state } = useLiveFriends();
    const status = useSocketStatus(live);
    const [friends, setFriends] = useState<Friend[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [picked, setTarget] = useState<PlayerCard | null | undefined>(undefined);
    const [mode, setMode] = useState<Mode>(
        params.mode && isMode(params.mode) ? params.mode : prefs.lastMode,
    );
    const [rated, setRated] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const [closed, setClosed] = useState<Closed | null>(null);
    const [matched, setMatched] = useState<Matched | null>(null);
    const [sending, setSending] = useState(false);
    const acting = useRef<string | null>(null);
    const outgoingProps = useRef<{ mode: Mode; rated: boolean } | null>(null);
    const answered = useRef(false);
    const asked = useRef(false);
    const now = useNow(1000, !matched);

    const load = useCallback(() => {
        api("GET /v1/friends")
            .then((data) => {
                setFriends(data.friends);
                setFailed(false);
            })
            .catch(() => setFailed(true));
    }, []);

    useEffect(load, [load]);

    // A friend chosen from Friends, or anyone whose profile allowed the challenge, until another
    // is picked here.
    const target =
        picked !== undefined
            ? picked
            : (friends?.find((f) => f.player.id === params.to)?.player ??
              (params.to && params.name ? { id: params.to, username: params.name } : null));

    const lastOutgoing = useRef(state.outgoing);
    useEffect(() => {
        if (state.outgoing) lastOutgoing.current = state.outgoing;
    }, [state.outgoing]);
    const outgoing =
        state.outgoing && secondsUntil(live, state.outgoing.expiresAt, now) > 0
            ? state.outgoing
            : null;
    const incoming = state.incoming.filter((c) => secondsUntil(live, c.expiresAt, now) > 0);
    const linked = params.id ? (state.incoming.find((c) => c.id === params.id) ?? null) : null;

    // Accept from a push or the Friends tab once the socket is open.
    useEffect(() => {
        if (params.answer !== "accept" || !linked || answered.current || status !== "open") return;
        answered.current = true;
        acting.current = nameOf(linked.from, t.deleted);
        track("challenge_accepted", { mode: linked.mode, rated: linked.rated, from: "link" });
        live?.send({ type: "answerChallenge", id: linked.id, accept: true });
    }, [params.answer, linked, status, live]);

    // Ask for notifications the first time a challenge goes out.
    useEffect(() => {
        if (!outgoing || asked.current || Platform.OS === "web") return;
        asked.current = true;
        askForPush("first_challenge").catch(() => "denied");
    }, [outgoing]);

    // Leaving while waiting cancels the challenge.
    const waiting = useRef(false);
    useEffect(() => {
        waiting.current = outgoing !== null && matched === null;
    }, [outgoing, matched]);
    useEffect(
        () => () => {
            if (waiting.current) live?.send({ type: "cancelChallenge" });
        },
        [live],
    );

    const onMessage = useCallback((message: PlayerServerMessage) => {
        switch (message.type) {
            case "challengeSent":
                if (outgoingProps.current) track("challenge_sent", outgoingProps.current);
                outgoingProps.current = null;
                acting.current = null;
                setSending(false);
                setProblem(null);
                return;
            case "challengeClosed": {
                const sent = lastOutgoing.current;
                if (sent?.id !== message.id || message.reason === "accepted") return;
                setClosed({ reason: message.reason, name: nameOf(sent.to, t.deleted) });
                return;
            }
            case "matched":
                if (message.kind !== "friend") return;
                acting.current = null;
                feedback.found();
                setMatched(message);
                return;
            case "error": {
                const name = acting.current;
                if (name === null) return;
                acting.current = null;
                setSending(false);
                setProblem(problemFor(message.code, name));
                return;
            }
            default:
                return;
        }
    }, []);
    useMessages(live, onMessage);

    // Both plates show until the reveal ends, then the duel opens.
    useEffect(() => {
        if (!matched || !live) return;
        const wait = Math.max(0, live.toLocal(matched.revealUntil) - Date.now());
        const timer = setTimeout(() => router.replace(`/duel/${matched.matchId}`), wait);
        return () => clearTimeout(timer);
    }, [matched, live, router]);

    const send = () => {
        if (!target || !live) return;
        setProblem(null);
        setClosed(null);
        setSending(true);
        acting.current = nameOf(target, t.deleted);
        outgoingProps.current = { mode, rated };
        live.send({ type: "challenge", to: target.id, mode, rated });
    };

    const answer = (id: string, accept: boolean, from: PlayerCard) => {
        setProblem(null);
        acting.current = accept ? nameOf(from, t.deleted) : null;
        const challenge = state.incoming.find((c) => c.id === id);
        if (accept && challenge) {
            track("challenge_accepted", {
                mode: challenge.mode,
                rated: challenge.rated,
                from: "screen",
            });
        }
        live?.send({ type: "answerChallenge", id, accept });
    };

    const offline = status !== "open";

    if (matched) {
        return (
            <Screen title={t.found} back={false} scroll={false} padded testID="challenge-matched">
                <View style={styles.plates}>
                    <Plate
                        side="you"
                        small={t.plateYou(copy.game.modes[matched.mode])}
                        name={myName}
                    />
                    <Plate
                        side="them"
                        small={t.plateThem}
                        name={matched.opponent.player?.username ?? t.deleted}
                        kind="live"
                    />
                </View>
                <Motion name="zoomin" delay={400}>
                    <Text style={styles.starting}>
                        {t.starting(copy.game.modes[matched.mode], matched.rated)}
                    </Text>
                </Motion>
            </Screen>
        );
    }

    return (
        <Screen title={t.title} back padded testID="challenge-screen">
            <View style={styles.stack}>
                {offline ? (
                    <Banner text={t.offline} tone="wash" testID="challenge-offline" />
                ) : null}
                {problem ? <Notice text={problem} /> : null}

                {incoming.map((challenge) => (
                    <IncomingCard
                        key={challenge.id}
                        challenge={challenge}
                        seconds={secondsUntil(live, challenge.expiresAt, now)}
                        onAccept={() => answer(challenge.id, true, challenge.from)}
                        onDecline={() => answer(challenge.id, false, challenge.from)}
                    />
                ))}

                {params.id && !linked && incoming.length === 0 && !outgoing && !target ? (
                    <View style={styles.card} testID="challenge-expired">
                        <Text style={TYPE.subheading}>{t.expired}</Text>
                        <Text style={styles.body}>{t.expiredLine}</Text>
                    </View>
                ) : null}

                {outgoing ? (
                    <View style={styles.waiting} testID="challenge-waiting">
                        <Text style={TYPE.heading}>
                            {t.waiting(nameOf(outgoing.to, t.deleted))}
                        </Text>
                        <View style={styles.plates}>
                            <Plate
                                side="you"
                                small={t.plateYou(copy.game.modes[mode])}
                                name={myName}
                            />
                            <Plate
                                side="them"
                                small={t.plateThem}
                                name={nameOf(outgoing.to, t.deleted)}
                                searching
                            />
                        </View>
                        <TimeBar fraction={secondsUntil(live, outgoing.expiresAt, now) / 60} />
                        <Text style={styles.body}>{t.waitingLine}</Text>
                        <Button
                            label={t.cancel}
                            kind="outline"
                            size="md"
                            onPress={() => live?.send({ type: "cancelChallenge" })}
                            testID="challenge-cancel"
                        />
                    </View>
                ) : closed ? (
                    <View style={styles.card} testID="challenge-closed">
                        <Text style={styles.closed}>
                            {closed.reason === "cancelled"
                                ? t.closed.cancelled
                                : t.closed[closed.reason](closed.name)}
                        </Text>
                        <View style={styles.row}>
                            <View style={styles.flex}>
                                <Button
                                    label={t.again}
                                    size="md"
                                    onPress={() => setClosed(null)}
                                    testID="challenge-again"
                                />
                            </View>
                            <View style={styles.flex}>
                                <Button
                                    label={t.friends}
                                    kind="outline"
                                    size="md"
                                    onPress={() => router.replace("/friends")}
                                />
                            </View>
                        </View>
                    </View>
                ) : target ? (
                    <View style={styles.compose}>
                        <View style={styles.target}>
                            <FriendAvatar
                                name={target.username}
                                online={state.online.has(target.id)}
                            />
                            <Text style={[styles.targetName, styles.flex]} numberOfLines={1}>
                                {nameOf(target, t.deleted)}
                            </Text>
                            <Button
                                label={t.change}
                                kind="quiet"
                                size="sm"
                                onPress={() => setTarget(null)}
                                testID="challenge-change"
                            />
                        </View>
                        <View style={styles.field}>
                            <Label>{t.mode}</Label>
                            <Segmented
                                options={MODES.map((m) => ({
                                    value: m,
                                    label: copy.game.modes[m],
                                }))}
                                value={mode}
                                onChange={setMode}
                                testID="challenge-mode"
                            />
                        </View>
                        <View style={styles.field}>
                            <Label>{t.rating}</Label>
                            <Segmented
                                options={[
                                    { value: "unrated", label: t.unrated },
                                    { value: "rated", label: t.rated },
                                ]}
                                value={rated ? "rated" : "unrated"}
                                onChange={(value) => setRated(value === "rated")}
                                testID="challenge-rated"
                            />
                            <Text style={styles.help}>{rated ? t.ratedLine : t.unratedLine}</Text>
                        </View>
                        <Button
                            label={t.send(nameOf(target, t.deleted))}
                            onPress={send}
                            busy={sending}
                            disabled={offline}
                            testID="challenge-send"
                        />
                    </View>
                ) : (
                    <View style={styles.compose}>
                        <View>
                            <Text style={TYPE.subheading}>{t.pick}</Text>
                            <Text style={styles.body}>{t.pickLine}</Text>
                        </View>
                        {friends === null && !failed ? (
                            [0, 1, 2].map((i) => <Skeleton key={i} height={56} />)
                        ) : friends === null ? (
                            <Button
                                label={copy.friends.retry}
                                kind="ink"
                                size="md"
                                onPress={load}
                            />
                        ) : friends.length === 0 ? (
                            <View style={styles.card}>
                                <Text style={styles.body}>{t.noFriends}</Text>
                                <Button
                                    label={t.addFriend}
                                    kind="ink"
                                    size="md"
                                    onPress={() => router.push("/add-friend")}
                                />
                            </View>
                        ) : (
                            byPresence(friends, state.online)
                                .filter((f) => f.player.username !== null)
                                .map((friend) => (
                                    <Pressable
                                        key={friend.player.id}
                                        accessibilityRole="button"
                                        accessibilityLabel={`${nameOf(friend.player, t.deleted)}, ${copy.friends.detail(state.online.has(friend.player.id), friend.streak)}`}
                                        onPress={() => setTarget(friend.player)}
                                        style={({ pressed }) => [
                                            styles.pick,
                                            pressed && styles.pressed,
                                        ]}
                                        testID={`challenge-pick-${friend.player.username ?? friend.player.id}`}
                                    >
                                        <FriendAvatar
                                            name={friend.player.username}
                                            online={state.online.has(friend.player.id)}
                                        />
                                        <View style={styles.flex}>
                                            <Text style={styles.targetName}>
                                                {nameOf(friend.player, t.deleted)}
                                            </Text>
                                            <Text style={styles.help}>
                                                {copy.friends.detail(
                                                    state.online.has(friend.player.id),
                                                    friend.streak,
                                                )}
                                            </Text>
                                        </View>
                                    </Pressable>
                                ))
                        )}
                    </View>
                )}
            </View>
        </Screen>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    stack: { gap: SPACE.md, marginTop: SPACE.sm, marginBottom: SPACE.xl },
    body: { fontFamily: FONT.sans500, fontSize: 14, lineHeight: 21, color: COLOR.ink2 },
    help: { fontFamily: FONT.sans500, fontSize: 12.5, lineHeight: 18, color: COLOR.muted },
    card: { backgroundColor: COLOR.wash, borderRadius: RADIUS.panel, padding: 16, gap: SPACE.sm },
    closed: { fontFamily: FONT.sans700, fontSize: 15, lineHeight: 22, color: COLOR.ink },
    row: { flexDirection: "row", gap: SPACE.sm },
    waiting: { gap: SPACE.md },
    plates: { gap: 18, alignItems: "center", marginVertical: SPACE.md },
    starting: { ...TYPE.subheading, textAlign: "center", color: COLOR.ink },
    compose: { gap: SPACE.md },
    target: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        padding: 12,
        borderRadius: RADIUS.card,
        backgroundColor: COLOR.wash,
    },
    targetName: { fontFamily: FONT.sans700, fontSize: 15, color: COLOR.ink },
    field: { gap: SPACE.xs },
    pick: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: RADIUS.card,
    },
    pressed: { backgroundColor: COLOR.wash },
});
