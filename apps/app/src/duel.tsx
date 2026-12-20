import { useKeepAwake } from "expo-keep-awake";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState, Pressable, StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import type { DuelClientMessage, SeatPlate } from "@rally/contract/duel";

import { track, trackFirstDuel } from "./analytics.ts";
import { copy } from "./copy.ts";
import { duelShowing } from "./deep-link.ts";
import {
    clockText,
    emptyMatch,
    matchMoments,
    reduce,
    reachBestOf,
    type LocalEvent,
    type MatchView,
} from "./match.ts";
import { Motion, useTransition } from "./motion.tsx";
import { ReachBoard } from "./reach.tsx";
import { RecallBoard } from "./recall.tsx";
import { useSession } from "./session.ts";
import { openDuel, useSocketStatus, type DuelSocket } from "./socket.ts";
import { SprintBoard } from "./sprint.tsx";
import { FixedType, Text } from "./text.tsx";
import {
    Banner,
    Button,
    COLOR,
    FONT,
    Num,
    Plate,
    Scoreboard,
    SPACE,
    TimeBar,
    feedback,
    opponentKind,
    useYou,
    type OpponentKind,
} from "./ui.tsx";

/**
 * The live duel shell (product.md 2.3): the mode and rated line, the clock and Resign, the time
 * bar and the split scoreboard, with "Connecting" and the 3, 2, 1 before the start and the
 * reconnecting strips during play. Each mode's board (2.4 to 2.6) sits underneath.
 *
 * The match socket lives in a session outside the screen, because the result screen keeps it
 * open for the 15-second rematch after the duel screen has gone.
 */

// The match session

export type MatchSession = {
    matchId: string;
    socket: DuelSocket;
    view: MatchView;
    send: (message: DuelClientMessage) => void;
    dispatch: (event: LocalEvent) => void;
    subscribe: (listener: () => void) => () => void;
};

let current: MatchSession | null = null;

/** Matches whose end has been recorded, so a reopened socket doesn't send it twice. */
const finished = new Set<string>();

function record(before: MatchView, after: MatchView): void {
    for (const moment of matchMoments(before, after)) {
        if (moment.type === "started") {
            trackFirstDuel("started", moment.props).catch(() => undefined);
            continue;
        }
        if (finished.has(after.matchId)) continue;
        finished.add(after.matchId);
        track("match_finished", moment.props);
        if (moment.props.reason === "abort") {
            track("abort", { mode: moment.props.mode, kind: moment.props.kind });
        }
        trackFirstDuel("finished", moment.props).catch(() => undefined);
    }
}

function createSession(matchId: string): MatchSession {
    const socket = openDuel(matchId);
    const listeners = new Set<() => void>();
    const session: MatchSession = {
        matchId,
        socket,
        view: emptyMatch(matchId),
        send: (message) => socket.send(message),
        dispatch: (event) => apply(event),
        subscribe: (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
    };
    function apply(event: Parameters<typeof reduce>[1]) {
        const before = session.view;
        session.view = reduce(session.view, event, {
            now: Date.now(),
            toLocal: (server) => socket.toLocal(server),
        });
        record(before, session.view);
        for (const listener of listeners) listener();
    }
    socket.on((message) => apply(message));
    return session;
}

/** The session for a match, opening its socket the first time it's asked for. */
export function matchSession(matchId: string): MatchSession {
    if (current?.matchId === matchId) return current;
    current?.socket.close();
    current = createSession(matchId);
    return current;
}

/** The session for a match if one is open on this device, without opening one. */
export function openSession(matchId: string): MatchSession | null {
    return current?.matchId === matchId ? current : null;
}

/** Leaves a finished match: tells the other player, so Rematch turns into New opponent. */
export function leaveMatch(matchId: string): void {
    if (current?.matchId !== matchId) return;
    if (current.view.result) current.send({ type: "leave" });
    current.socket.close();
    current = null;
}

export function useMatchView(session: MatchSession | null): MatchView | null {
    return useSyncExternalStore(
        (listener) => (session ? session.subscribe(listener) : () => undefined),
        () => session?.view ?? null,
        () => session?.view ?? null,
    );
}

/** The local time, re-rendering every `ms` milliseconds while `on`. */
export function useNow(ms = 100, on = true): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!on) return;
        const timer = setInterval(() => setNow(Date.now()), ms);
        return () => clearInterval(timer);
    }, [ms, on]);
    return now;
}

// Seats

/** The seat drawn on the right: the only opponent, or the leader among several in a room. */
export function opponentSeat(view: MatchView): number {
    const others = view.seats.filter((s) => s.seat !== view.you);
    const leader = [...others].sort(
        (a, b) => (view.scores[b.seat] ?? 0) - (view.scores[a.seat] ?? 0),
    )[0];
    return leader?.seat ?? (view.you === 0 ? 1 : 0);
}

export function seatName(plate: SeatPlate | undefined): string {
    if (!plate) return copy.duel.opponent;
    if (plate.player === null) return copy.duel.pace;
    return plate.player.username ?? copy.duel.deleted;
}

export function ratingText(plate: SeatPlate | undefined): string | null {
    if (!plate || plate.rating === null) return null;
    return `${Math.round(plate.rating)}${plate.provisional ? "?" : ""}`;
}

export function kindOf(plate: SeatPlate | undefined): OpponentKind {
    return plate ? opponentKind(plate) : "live";
}

// The screen

const RESIGN_HOLD_MS = 1000;

export function Duel() {
    const { id } = useLocalSearchParams<{ id: string }>();
    const router = useRouter();
    const sessionState = useSession();
    const session = id ? matchSession(id) : null;
    const view = useMatchView(session);
    const status = useSocketStatus(session?.socket ?? null);
    const you = useYou();
    const insets = useSafeAreaInsets();
    const now = useNow(100, view?.phase !== "ended");
    useKeepAwake();

    useEffect(() => {
        if (!id) return;
        duelShowing(`/duel/${id}`);
        return () => duelShowing(null);
    }, [id]);

    useEffect(() => {
        if (!session) return;
        const sub = AppState.addEventListener("change", (next) => {
            if (next === "background") session.send({ type: "focus", state: "background" });
            if (next === "active") {
                if (session.socket.status === "closed" && !session.view.result) {
                    session.socket.reconnect();
                }
                session.send({ type: "focus", state: "foreground" });
            }
        });
        return () => sub.remove();
    }, [session]);

    const result = view?.result ?? null;
    useEffect(() => {
        if (!result || !id) return;
        const outcome = result.seats.find((s) => s.seat === view?.you)?.result;
        if (outcome === 1) feedback.win();
        else if (outcome === 0) feedback.lose();
        const timer = setTimeout(() => router.replace(`/results/${id}`), 900);
        return () => clearTimeout(timer);
        // Only the arrival of the result matters here.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [result, id, router]);

    const startLocal =
        view?.startAt != null && session ? session.socket.toLocal(view.startAt) : null;
    const countdown = startLocal !== null && now < startLocal ? startLocal - now : null;
    const counting = countdown === null ? null : Math.max(1, Math.ceil(countdown / 1000));
    const lastCount = useRef<number | null>(null);
    useEffect(() => {
        if (counting === lastCount.current) return;
        if (counting !== null) feedback.count();
        else if (lastCount.current !== null) feedback.go();
        lastCount.current = counting;
    }, [counting]);

    if (!session || !view || !view.ready) {
        return (
            <SafeAreaView style={styles.page} testID="duel-screen">
                <Connecting view={null} />
            </SafeAreaView>
        );
    }

    const themSeat = opponentSeat(view);
    const them = view.seats.find((s) => s.seat === themSeat);
    const mine = view.seats.find((s) => s.seat === view.you);
    const kind = kindOf(them);
    const playing = startLocal !== null && now >= startLocal && view.phase !== "ended";
    const reconnecting = status === "reconnecting" || status === "connecting";
    const enabled = playing && !reconnecting;
    const timer = clockFor(view, session, now);
    const guest = sessionState.status === "guest" || sessionState.status === "out";

    return (
        <FixedType value>
            <SafeAreaView style={styles.page} edges={["top", "left", "right"]} testID="duel-screen">
                <View style={styles.top}>
                    <Text style={styles.topText} testID="duel-mode-line">
                        {copy.duel.modeLine(view.mode, view.rated, kind)}
                    </Text>
                    <Text
                        style={[styles.timer, { color: timer.low ? you.you : COLOR.ink }]}
                        testID="duel-timer"
                    >
                        {timer.text}
                    </Text>
                    {view.phase === "countdown" || view.phase === "playing" ? (
                        <Resign
                            onResign={() => {
                                track("resign", { mode: view.mode, kind: view.kind });
                                session.send({ type: "resign" });
                            }}
                        />
                    ) : (
                        <View style={styles.resignSpace} />
                    )}
                </View>
                <TimeBar fraction={timer.fraction} />
                {reconnecting && view.phase !== "ended" ? (
                    <Banner text={copy.duel.reconnecting} testID="duel-reconnecting" />
                ) : null}
                {!reconnecting && view.connected[themSeat] === false && kind === "live" ? (
                    <Banner
                        text={copy.duel.theyReconnect(seatName(them))}
                        tone="wash"
                        testID="duel-opponent-away"
                    />
                ) : null}
                {view.problem === "match_over" && !view.result ? (
                    <Banner text={copy.duel.over} tone="wash" />
                ) : null}
                <View>
                    <Scoreboard
                        you={{
                            name: copy.duel.you,
                            rating: ratingText(mine),
                            score: view.scores[view.you] ?? 0,
                        }}
                        them={{
                            name: seatName(them),
                            rating: ratingText(them),
                            score: view.scores[themSeat] ?? 0,
                        }}
                        kind={kind}
                        testID="duel-scoreboard"
                    />
                    {view.seats.length > 2 ? (
                        <Text style={styles.roomLine}>{copy.duel.roomLine(view.seats.length)}</Text>
                    ) : null}
                </View>
                <View style={[styles.body, { paddingBottom: insets.bottom + 16 }]}>
                    {view.mode === "sprint" ? (
                        <SprintBoard
                            session={session}
                            view={view}
                            now={now}
                            enabled={enabled}
                            them={themSeat}
                            hint={guest && view.kind === "ghost"}
                        />
                    ) : view.mode === "reach" ? (
                        <ReachBoard
                            session={session}
                            view={view}
                            now={now}
                            enabled={enabled}
                            them={themSeat}
                        />
                    ) : (
                        <RecallBoard
                            session={session}
                            view={view}
                            now={now}
                            enabled={enabled}
                            them={themSeat}
                        />
                    )}
                    {counting !== null || view.phase === "connecting" ? (
                        <View style={styles.overlay} testID="duel-countdown">
                            {counting !== null ? (
                                <Motion name="zoomin" replay={counting} style={styles.countBox}>
                                    <Num size={120} color={you.you}>
                                        {counting}
                                    </Num>
                                </Motion>
                            ) : (
                                <Connecting view={view} />
                            )}
                        </View>
                    ) : null}
                </View>
            </SafeAreaView>
        </FixedType>
    );
}

function clockFor(
    view: MatchView,
    session: MatchSession,
    now: number,
): { text: string; fraction: number; low: boolean } {
    const local = (t: number) => session.socket.toLocal(t);
    if (view.mode === "reach") {
        const round = view.reach.round;
        if (!round)
            return { text: copy.duel.bestOf(reachBestOf(view.settings)), fraction: 1, low: false };
        const total = round.endsAt - round.startsAt;
        const left = view.phase === "between" ? 0 : local(round.endsAt) - now;
        return {
            text: clockText(Math.min(left, total)),
            fraction: total > 0 ? left / total : 0,
            low: left > 0 && left <= 10_000,
        };
    }
    if (view.mode === "recall") {
        const seq = view.recall.sequence;
        if (!seq || view.phase === "between") {
            return {
                text: copy.duel.roundOf(view.recall.ends.length + 1),
                fraction: 1,
                low: false,
            };
        }
        const lastFlash = local(seq.startsAt) + seq.numbers.length * (seq.flashMs + seq.blankMs);
        if (now < lastFlash) {
            return { text: copy.duel.roundOf(seq.round + 1), fraction: 1, low: false };
        }
        const total = local(seq.answerBy) - lastFlash;
        const left = local(seq.answerBy) - now;
        return {
            text: clockText(left),
            fraction: total > 0 ? left / total : 0,
            low: left > 0 && left <= 3_000,
        };
    }
    if (view.startAt === null || view.endsAt === null) {
        return { text: clockText(90_000), fraction: 1, low: false };
    }
    const total = view.endsAt - view.startAt;
    const left = Math.min(total, local(view.endsAt) - now);
    return { text: clockText(left), fraction: left / total, low: left > 0 && left <= 15_000 };
}

/** Resign: hold for one second to confirm, so a stray tap never ends a match. */
function Resign({ onResign }: { onResign: () => void }) {
    const you = useYou();
    const [holding, setHolding] = useState(false);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const fill = useTransition("width", RESIGN_HOLD_MS, "linear");
    const stop = () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        setHolding(false);
    };
    useEffect(() => stop, []);
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={copy.duel.resign}
            accessibilityHint={copy.duel.resignHint}
            onPressIn={() => {
                feedback.tap();
                setHolding(true);
                timer.current = setTimeout(() => {
                    timer.current = null;
                    setHolding(false);
                    feedback.lose();
                    onResign();
                }, RESIGN_HOLD_MS);
            }}
            onPressOut={stop}
            hitSlop={10}
            style={styles.resign}
            testID="duel-resign"
        >
            <Animated.View
                style={[
                    styles.resignFill,
                    { backgroundColor: you.youTint, width: holding ? "100%" : "0%" },
                    holding ? fill : null,
                ]}
            />
            <Text style={styles.topText}>{holding ? copy.duel.keepHolding : copy.duel.resign}</Text>
        </Pressable>
    );
}

/** Before the countdown: both plates and "Connecting". */
function Connecting({ view }: { view: MatchView | null }) {
    const mine = view?.seats.find((s) => s.seat === view.you);
    const themSeat = view ? opponentSeat(view) : 1;
    const them = view?.seats.find((s) => s.seat === themSeat);
    return (
        <View style={styles.connecting} testID="duel-connecting">
            <View style={styles.plates}>
                <Plate
                    side="you"
                    small={copy.duel.plateYou}
                    name={mine?.player?.username ?? copy.duel.you}
                    {...(ratingText(mine) ? { detail: ratingText(mine) as string } : {})}
                />
                <Plate
                    side="them"
                    small={them ? copy.kit.opponent[kindOf(them)] : copy.duel.connecting}
                    name={them ? seatName(them) : copy.duel.unknown}
                    kind={kindOf(them)}
                    searching={!them}
                    {...(ratingText(them) ? { detail: ratingText(them) as string } : {})}
                    style={styles.plateThem}
                />
            </View>
            <Text style={styles.connectingText} accessibilityLiveRegion="polite">
                {copy.duel.connecting}
            </Text>
        </View>
    );
}

/** The duel's "This match was cancelled" state, shared with the result screen. */
export function Cancelled({ onDone }: { onDone: () => void }) {
    return (
        <View style={styles.cancelled}>
            <Text style={styles.cancelledText}>{copy.duel.cancelled}</Text>
            <Button label={copy.duel.backToLobby} onPress={onDone} kind="ink" size="md" />
        </View>
    );
}

const styles = StyleSheet.create({
    page: { flex: 1, backgroundColor: COLOR.white },
    top: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: SPACE.lg,
        paddingTop: SPACE.xxs,
        paddingBottom: 10,
    },
    topText: { fontFamily: FONT.sans500, fontSize: 13, color: COLOR.ink2 },
    timer: {
        minWidth: 56,
        textAlign: "center",
        fontFamily: FONT.display800,
        fontSize: 20,
        lineHeight: 24,
        letterSpacing: 0,
        fontVariant: ["tabular-nums"],
    },
    resign: {
        minWidth: 64,
        alignItems: "flex-end",
        justifyContent: "center",
        paddingVertical: SPACE.xs,
        overflow: "hidden",
        borderRadius: 3,
    },
    resignFill: { position: "absolute", left: 0, top: 0, bottom: 0 },
    resignSpace: { minWidth: 64 },
    roomLine: {
        fontFamily: FONT.sans600,
        fontSize: 12,
        color: COLOR.muted,
        textAlign: "right",
        marginHorizontal: SPACE.lg,
        marginTop: SPACE.xs,
    },
    body: { flex: 1 },
    overlay: {
        ...StyleSheet.absoluteFill,
        backgroundColor: "rgba(255,255,255,0.94)",
        alignItems: "center",
        justifyContent: "center",
    },
    countBox: { alignItems: "center", justifyContent: "center" },
    connecting: { flex: 1, width: "100%", justifyContent: "center", gap: SPACE.xl },
    plates: { overflow: "hidden", paddingVertical: SPACE.sm },
    plateThem: { marginTop: 52 },
    connectingText: {
        fontFamily: FONT.sans600,
        fontSize: 15,
        color: COLOR.muted,
        textAlign: "center",
    },
    cancelled: { gap: SPACE.lg, padding: SPACE.lg },
    cancelledText: { fontFamily: FONT.sans500, fontSize: 16, lineHeight: 24, color: COLOR.ink2 },
});
