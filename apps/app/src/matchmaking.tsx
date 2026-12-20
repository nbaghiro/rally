import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
    AppState,
    Platform,
    Pressable,
    StyleSheet,
    View,
    useWindowDimensions,
    type DimensionValue,
} from "react-native";
import Animated from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Text as SvgText } from "react-native-svg";

import type { SeatPlate } from "@rally/contract/duel";
import type { PlayerServerMessage } from "@rally/contract/player";
import type { Mode } from "@rally/contract/primitives";
import type { ModeStats } from "@rally/contract/profile";
import type { GhostOffer, Matched } from "@rally/contract/queue";
import { divisionFor } from "@rally/rules/divisions";
import { WINDOW_CAP } from "@rally/rules/matchmaking";
import { isMode } from "@rally/rules/modes";

import { track } from "./analytics.ts";
import { api } from "./api.ts";
import { copy } from "./copy.ts";
import { useNow } from "./duel.tsx";
import { clockText, searchRange } from "./match.ts";
import { Motion, useTransition } from "./motion.tsx";
import { playAsGuest, useSession } from "./session.ts";
import { useLive, useMessages, useSocketStatus } from "./socket.ts";
import { Text } from "./text.tsx";
import {
    Button,
    COLOR,
    FONT,
    Label,
    Num,
    OpponentBadge,
    Plate,
    SPACE,
    TYPE,
    feedback,
    opponentKind,
    useYou,
} from "./ui.tsx";

/**
 * Matchmaking (product.md 2.2): your plate slides in and the other side stays striped while the
 * timer counts up and the rating range widens by the queue's own rule. At 8 seconds a labelled
 * ghost is offered while the search goes on, at 30 a pace line if no ghost is in range, and at 90
 * the search stops. A match shows both plates for 3 seconds before the duel opens.
 *
 * `/search?mode=sprint&rated=1` starts a search; `ghost=1` takes the first ghost offered, which is
 * how a guest's first duel and Play again after a ghost work.
 */

type Stopped = Extract<PlayerServerMessage, { type: "searchStopped" }>;

/** The scale either side of your rating that the range bar draws. */
const SCALE = WINDOW_CAP + 50;

/** Below this window height the plates sit closer together so the range and buttons still fit. */
const SHORT_SCREEN = 760;

/** The VS mark (`.vs-big`): Kanit 900 at 58 with a 2 pt ink outline, over both plates. */
const VS = { size: 58, width: 110, height: 76, baseline: 60 } as const;

const RUSH = [
    { top: "12%", width: 90, color: "you", duration: 1600, delay: 0 },
    { top: "38%", width: 140, color: COLOR.wash2, duration: 1400, delay: -600 },
    { top: "52%", width: 70, color: COLOR.wash2, duration: 1100, delay: -300 },
    { top: "80%", width: 120, color: "tint", duration: 1800, delay: -1000 },
] as const;

export function Matchmaking() {
    const params = useLocalSearchParams<{ mode?: string; rated?: string; ghost?: string }>();
    const router = useRouter();
    const session = useSession();
    const live = useLive();
    const status = useSocketStatus(live);
    const you = useYou();
    const mode: Mode = params.mode && isMode(params.mode) ? params.mode : "sprint";
    const signedIn = session.status === "in";
    const rated = params.rated !== "0" && signedIn;
    const takeGhost = params.ghost === "1" || !signedIn;

    const [since, setSince] = useState<number | null>(null);
    const [provisional, setProvisional] = useState(false);
    const [ghost, setGhost] = useState<GhostOffer | null>(null);
    const [pace, setPace] = useState<number | null>(null);
    const [stopped, setStopped] = useState<Stopped | null>(null);
    const [matched, setMatched] = useState<Matched | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    const [stats, setStats] = useState<ModeStats | null>(null);
    const sent = useRef(false);
    const accepted = useRef(false);
    const joined = useRef<{ since: number; provisional: boolean } | null>(null);
    const statsRef = useRef<ModeStats | null>(null);
    useEffect(() => {
        statsRef.current = stats;
    }, [stats]);
    const [taken, setTaken] = useState(false);
    const now = useNow(250, !matched);

    // The web player's first duel starts with nobody signed in.
    useEffect(() => {
        if (session.status !== "out") return;
        playAsGuest().catch(() => setProblem(copy.matchmaking.offline));
    }, [session.status]);

    useEffect(() => {
        if (session.status !== "in" && session.status !== "guest") return;
        api("GET /v1/lobby")
            .then((lobby) => setStats(lobby.modes.find((m) => m.mode === mode) ?? null))
            .catch(() => undefined);
    }, [session.status, mode]);

    useEffect(() => {
        if (!live || status !== "open" || sent.current) return;
        sent.current = true;
        live.send({ type: "search", mode, rated });
    }, [live, status, mode, rated]);

    // The socket closes when the app goes to the background, which ends the search too.
    const backgrounded = useRef(false);
    useEffect(() => {
        const sub = AppState.addEventListener("change", (next) => {
            if (next === "background") backgrounded.current = true;
        });
        return () => sub.remove();
    }, []);

    // Losing the connection ends the search, and the lobby says so.
    const searching = since !== null && !matched && !stopped;
    useEffect(() => {
        if (searching && (status === "reconnecting" || status === "closed")) {
            // The root closes the socket as the app leaves, which can land before this hears of it.
            const away = backgrounded.current || AppState.currentState !== "active";
            const reason = away ? "background" : "disconnected";
            router.replace(`/lobby?stopped=${reason}`);
        }
    }, [searching, status, router]);

    const onMessage = useCallback(
        (message: PlayerServerMessage) => {
            switch (message.type) {
                case "searching": {
                    const local = live ? live.toLocal(message.since) : Date.now();
                    if (!joined.current) {
                        track("queue_joined", { mode: message.mode, rated: message.rated });
                    }
                    joined.current = { since: local, provisional: message.provisional };
                    setSince(local);
                    setProvisional(message.provisional);
                    setStopped(null);
                    return;
                }
                case "ghostOffer":
                    setGhost(message);
                    track("ghost_offered", { mode: message.mode, auto: takeGhost });
                    if (takeGhost && !accepted.current) {
                        accepted.current = true;
                        setTaken(true);
                        track("ghost_accepted", { mode: message.mode, auto: true });
                        live?.send({ type: "acceptGhost", offer: message.offer });
                    }
                    return;
                case "paceOffer":
                    setPace(message.rating);
                    track("pace_offered", { mode: message.mode });
                    return;
                case "searchStopped":
                    if (message.reason === "cancelled") return;
                    if (message.reason === "disconnected" || message.reason === "background") {
                        router.replace(`/lobby?stopped=${message.reason}`);
                        return;
                    }
                    setStopped(message);
                    return;
                case "matched": {
                    feedback.found();
                    setMatched(message);
                    const search = joined.current;
                    const waited = search ? Math.max(0, Date.now() - search.since) : 0;
                    const mine = statsRef.current;
                    const range = searchRange(
                        mine?.rating ?? 1200,
                        waited / 1000,
                        search?.provisional === true || mine?.provisional === true,
                    );
                    track("match_found", {
                        mode: message.mode,
                        rated: message.rated,
                        kind: message.kind,
                        waitMs: Math.round(waited),
                        range: Math.round(range.window),
                    });
                    return;
                }
                case "error":
                    setProblem(
                        message.code === "account_required"
                            ? copy.matchmaking.accountRequired
                            : message.code === "in_duel"
                              ? copy.matchmaking.inDuel
                              : (message.message ?? copy.matchmaking.problem),
                    );
                    return;
                default:
                    return;
            }
        },
        [live, takeGhost, router],
    );
    useMessages(live, onMessage);

    useEffect(() => {
        if (!matched || !live) return;
        const wait = Math.max(0, live.toLocal(matched.revealUntil) - Date.now());
        const timer = setTimeout(() => router.replace(`/duel/${matched.matchId}`), wait);
        return () => clearTimeout(timer);
    }, [matched, live, router]);

    const leave = () => {
        if (!matched && !stopped) {
            const waited = since === null ? 0 : Math.max(0, Date.now() - since);
            track("search_cancelled", { mode, waitMs: Math.round(waited) });
        }
        if (!matched) live?.send({ type: "cancel" });
        if (router.canGoBack()) router.back();
        else router.replace(Platform.OS === "web" ? "/" : "/lobby");
    };

    const rating = stats?.rating ?? 1200;
    const seconds = since === null ? 0 : Math.max(0, (now - since) / 1000);
    const range = searchRange(rating, seconds, provisional || stats?.provisional === true);
    const me = session.status === "in" ? session.me.username : null;
    const myDetail = copy.matchmaking.plateDetail(
        Math.round(rating),
        stats?.provisional ?? true,
        stats?.division ? copy.game.divisions[stats.division] : null,
    );

    const short = useWindowDimensions().height < SHORT_SCREEN;

    return (
        <SafeAreaView style={styles.page} testID="matchmaking-screen">
            <View style={styles.rush} pointerEvents="none" accessibilityElementsHidden>
                {RUSH.map((line, i) => (
                    <Motion
                        key={i}
                        name="rush"
                        duration={line.duration}
                        delay={line.delay}
                        style={[
                            styles.rushLine,
                            {
                                top: line.top,
                                width: line.width,
                                backgroundColor:
                                    line.color === "you"
                                        ? you.you
                                        : line.color === "tint"
                                          ? you.youTint
                                          : line.color,
                            },
                        ]}
                    />
                ))}
            </View>
            <View style={styles.title}>
                <Text style={TYPE.title} accessibilityRole="header">
                    {matched ? copy.matchmaking.found : copy.matchmaking.title}
                </Text>
                <Num size={22} testID="search-timer">
                    {clockText(seconds * 1000, true)}
                </Num>
            </View>
            <View style={[styles.stack, short && styles.stackShort]}>
                <Plate
                    side="you"
                    small={copy.matchmaking.plateYou(copy.game.modes[mode])}
                    name={me ?? copy.matchmaking.guest}
                    detail={myDetail}
                    testID="plate-you"
                />
                {matched ? (
                    <OpponentPlate plate={matched.opponent} />
                ) : (
                    <Plate
                        side="them"
                        small={copy.matchmaking.searchingNear}
                        name={copy.matchmaking.unknown}
                        detail={copy.matchmaking.range(range.low, range.high)}
                        searching
                        style={styles.plateThem}
                        testID="plate-them"
                    />
                )}
                <View
                    style={styles.vs}
                    pointerEvents="none"
                    accessible
                    accessibilityLabel={copy.matchmaking.vs}
                >
                    <Svg width={VS.width} height={VS.height}>
                        <SvgText
                            x={VS.width / 2}
                            y={VS.baseline}
                            textAnchor="middle"
                            fontFamily={FONT.display900}
                            fontSize={VS.size}
                            letterSpacing={-0.04 * VS.size}
                            fill={you.you}
                            stroke={COLOR.ink}
                            strokeWidth={2}
                            strokeLinejoin="round"
                        >
                            {copy.matchmaking.vs}
                        </SvgText>
                    </Svg>
                </View>
            </View>

            {matched ? (
                <Text style={styles.reveal} accessibilityLiveRegion="polite">
                    {copy.matchmaking.starting(copy.game.modes[matched.mode], matched.rated)}
                </Text>
            ) : (
                <>
                    <RangeBar rating={rating} window={range.window} />
                    {problem ? <Text style={styles.problem}>{problem}</Text> : null}
                    {stopped ? <StoppedNote stopped={stopped} now={now} /> : null}
                    {ghost && !taken ? (
                        <Offer
                            kind="ghost"
                            title={copy.matchmaking.ghostTitle(
                                ghost.ghost.player?.username ?? copy.duel.deleted,
                            )}
                            line={copy.matchmaking.ghostLine(
                                Math.round(ghost.ghost.rating ?? rating),
                                rated,
                            )}
                            action={copy.matchmaking.play}
                            onPress={() => {
                                accepted.current = true;
                                setTaken(true);
                                track("ghost_accepted", { mode: ghost.mode, auto: false });
                                live?.send({ type: "acceptGhost", offer: ghost.offer });
                            }}
                            testID="ghost-offer"
                        />
                    ) : null}
                    {pace !== null && !ghost ? (
                        <Offer
                            kind="pace"
                            title={copy.matchmaking.paceTitle}
                            line={copy.matchmaking.paceLine(Math.round(pace))}
                            action={copy.matchmaking.play}
                            onPress={() => {
                                live?.send({ type: "cancel" });
                                router.replace(`/pace?mode=${mode}&rating=${Math.round(pace)}`);
                            }}
                            testID="pace-offer"
                        />
                    ) : null}
                    {stopped?.reason === "limit" ? (
                        <View style={styles.limitActions}>
                            <Button
                                label={copy.matchmaking.practise}
                                kind="ink"
                                size="md"
                                onPress={() => router.replace("/practice")}
                                testID="search-practise"
                            />
                        </View>
                    ) : null}
                </>
            )}
            <View style={styles.bottom}>
                {matched ? null : (
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={
                            stopped ? copy.matchmaking.back : copy.matchmaking.cancel
                        }
                        onPress={leave}
                        hitSlop={12}
                        testID="search-cancel"
                    >
                        <Text style={styles.cancel}>
                            {stopped ? copy.matchmaking.back : copy.matchmaking.cancel}
                        </Text>
                    </Pressable>
                )}
            </View>
        </SafeAreaView>
    );
}

function OpponentPlate({ plate }: { plate: SeatPlate }) {
    const kind = opponentKind(plate);
    const name =
        plate.player === null ? copy.duel.pace : (plate.player.username ?? copy.duel.deleted);
    const division =
        plate.rating !== null && !plate.provisional
            ? copy.game.divisions[divisionFor(plate.rating)]
            : null;
    return (
        <Plate
            side="them"
            small={copy.matchmaking.opponent}
            name={name}
            {...(plate.rating === null
                ? {}
                : {
                      detail: copy.matchmaking.plateDetail(
                          Math.round(plate.rating),
                          plate.provisional,
                          division,
                      ),
                  })}
            kind={kind}
            style={styles.plateThem}
            testID="plate-them"
        />
    );
}

/** The range around your rating: it widens with the queue's rule and breathes as in the design. */
function RangeBar({ rating, window }: { rating: number; window: number }) {
    const you = useYou();
    const grow = useTransition("width", 500, "ease-out");
    // The breathing band spans 24% to 40% of this box, so at its widest it is the real range.
    const box: DimensionValue = `${(window / SCALE / 0.4) * 100}%`;
    const low = Math.round((rating - SCALE) / 50) * 50;
    const high = Math.round((rating + SCALE) / 50) * 50;
    return (
        <View style={styles.range} testID="search-range">
            <Label>{copy.matchmaking.rangeLabel(window)}</Label>
            <View style={styles.track}>
                <Animated.View style={[styles.window, { width: box }, grow]}>
                    <Motion name="widen" style={styles.band} />
                </Animated.View>
                <View style={[styles.marker, { backgroundColor: you.you }]} />
            </View>
            <View style={styles.ends}>
                <Text style={styles.end}>{low}</Text>
                <Text style={styles.end}>{Math.round(rating)}</Text>
                <Text style={styles.end}>{high}</Text>
            </View>
        </View>
    );
}

function Offer({
    kind,
    title,
    line,
    action,
    onPress,
    testID,
}: {
    kind: "ghost" | "pace";
    title: string;
    line: string;
    action: string;
    onPress: () => void;
    testID: string;
}) {
    return (
        <View style={styles.offer} testID={testID}>
            <OpponentBadge kind={kind} />
            <View style={styles.offerText}>
                <Text style={styles.offerTitle}>{title}</Text>
                <Text style={styles.offerLine}>{line}</Text>
            </View>
            <Button
                label={action}
                kind="ink"
                size="sm"
                onPress={onPress}
                testID={`${testID}-play`}
            />
        </View>
    );
}

function StoppedNote({ stopped, now }: { stopped: Stopped; now: number }) {
    const text =
        stopped.reason === "cooldown" && stopped.retryAt !== null
            ? copy.matchmaking.cooldown(clockText(Math.max(0, stopped.retryAt - now)))
            : stopped.reason === "held"
              ? copy.matchmaking.held
              : copy.matchmaking.limit;
    return (
        <Text style={styles.problem} accessibilityLiveRegion="polite" testID="search-stopped">
            {text}
        </Text>
    );
}

const styles = StyleSheet.create({
    page: { flex: 1, backgroundColor: COLOR.white, overflow: "hidden" },
    rush: { ...StyleSheet.absoluteFill, overflow: "hidden" },
    rushLine: {
        position: "absolute",
        left: "110%",
        height: 4,
        borderRadius: 2,
        opacity: 0.9,
        transform: [{ skewX: "-20deg" }],
    },
    title: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 20,
        paddingTop: SPACE.xxs,
        paddingBottom: SPACE.md,
    },
    stack: { marginTop: 60, height: 320 },
    stackShort: { marginTop: 36, height: 292 },
    plateThem: { marginTop: 52 },
    vs: {
        position: "absolute",
        left: 0,
        right: 0,
        top: 116 - 8,
        alignItems: "center",
        zIndex: 2,
        elevation: 2,
    },
    reveal: {
        fontFamily: FONT.sans600,
        fontSize: 15,
        color: COLOR.ink2,
        textAlign: "center",
        marginTop: SPACE.xl,
    },
    range: { marginTop: 22, marginHorizontal: 20 },
    track: {
        height: 14,
        borderRadius: 3,
        backgroundColor: COLOR.wash,
        marginTop: 10,
        alignItems: "center",
        overflow: "visible",
    },
    window: { position: "absolute", top: 0, bottom: 0, alignSelf: "center" },
    band: {
        position: "absolute",
        top: 0,
        bottom: 0,
        left: "30%",
        right: "30%",
        borderRadius: 3,
        backgroundColor: COLOR.wash2,
    },
    marker: {
        position: "absolute",
        top: -4,
        width: 6,
        height: 22,
        borderRadius: 2,
        transform: [{ skewX: "-14deg" }],
    },
    ends: { flexDirection: "row", justifyContent: "space-between", marginTop: 8 },
    end: { fontFamily: FONT.mono400, fontSize: 11, color: COLOR.muted },
    offer: {
        marginTop: 18,
        marginHorizontal: 16,
        borderRadius: 6,
        borderWidth: 2,
        borderColor: COLOR.ink,
        backgroundColor: COLOR.white,
        padding: 16,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
    },
    offerText: { flex: 1 },
    offerTitle: { fontFamily: FONT.sans700, fontSize: 14, color: COLOR.ink },
    offerLine: { fontFamily: FONT.sans500, fontSize: 13, lineHeight: 18, color: COLOR.ink },
    problem: {
        fontFamily: FONT.sans600,
        fontSize: 14,
        lineHeight: 20,
        color: COLOR.ink,
        marginHorizontal: 20,
        marginTop: 18,
    },
    limitActions: { marginHorizontal: 16, marginTop: 12 },
    bottom: { marginTop: "auto", alignItems: "center", paddingBottom: 44 },
    cancel: { fontFamily: FONT.sans600, fontSize: 14, color: COLOR.muted },
});
