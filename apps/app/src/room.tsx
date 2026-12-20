import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Pressable, Share, StyleSheet, View } from "react-native";

import { CLOSE_CODES, type ErrorCode } from "@rally/contract/errors";
import type { Mode } from "@rally/contract/primitives";
import type { RoomRefusal, RoomServerMessage, RoomSettings, RoomState } from "@rally/contract/room";
import { MODES } from "@rally/rules/modes";

import { track } from "./analytics.ts";
import { copy } from "./copy.ts";
import { roomCode, SITE } from "./deep-link.ts";
import { Motion } from "./motion.tsx";
import { useSession } from "./session.ts";
import { openRoom, useMessages, useSocketStatus, type RoomSocket } from "./socket.ts";
import { FixedType, Text } from "./text.tsx";
import {
    Avatar,
    Banner,
    Button,
    COLOR,
    FONT,
    Icon,
    Label,
    LiveDot,
    Notice,
    RADIUS,
    Screen,
    Segmented,
    Skeleton,
    SPACE,
    Tag,
    TYPE,
    useYou,
} from "./ui.tsx";

const t = copy.room;

/** How long a room may take to answer before the screen says it can't be opened. */
const JOIN_WAIT_MS = 8000;

// The room you're in: its socket and the latest state, kept while the app runs so Rooms can offer
// the way back after a match.

type RoomView = {
    room: RoomState | null;
    closed: "host" | "idle" | "removed" | null;
    refused: RoomRefusal | null;
};

type RoomSession = {
    code: string;
    socket: RoomSocket;
    view: RoomView;
    subscribe: (listener: () => void) => () => void;
    /** Asks again after a refusal or a join that timed out. */
    retry: () => void;
};

let current: RoomSession | null = null;

function createRoomSession(code: string): RoomSession {
    const socket = openRoom(code);
    const listeners = new Set<() => void>();
    const notify = () => {
        for (const listener of listeners) listener();
    };
    const session: RoomSession = {
        code,
        socket,
        view: { room: null, closed: null, refused: null },
        subscribe: (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        retry: () => {
            session.view = { ...session.view, refused: null };
            notify();
            socket.reconnect();
        },
    };
    socket.on((message) => {
        if (message.type === "room" && session.view.room === null) {
            track("room_joined", { mode: message.settings.mode, size: message.members.length });
        }
        if (message.type === "room") session.view = { ...session.view, room: message };
        else if (message.type === "closed")
            session.view = { ...session.view, closed: message.reason };
        else if (message.type === "refused") session.view = { ...session.view, refused: message };
        else return;
        notify();
    });
    return session;
}

/**
 * The session for a code, made on first use. A room left behind keeps its socket until the screen
 * that showed it unmounts, so nothing here changes another screen's state while rendering.
 */
function roomSession(code: string): RoomSession {
    if (current?.code === code) return current;
    current = createRoomSession(code);
    return current;
}

function endRoom(): void {
    current?.socket.close();
    current = null;
}

function useRoomView(session: RoomSession | null): RoomView | null {
    return useSyncExternalStore(
        (listener) => (session ? session.subscribe(listener) : () => undefined),
        () => session?.view ?? null,
        () => session?.view ?? null,
    );
}

/** The room you joined last, if it's still open. */
export function lastRoom(): string | null {
    return current &&
        current.view.closed === null &&
        current.view.refused === null &&
        current.view.room
        ? current.code
        : null;
}

// Host settings

export function defaultSettings(mode: Mode, rated = false): RoomSettings {
    switch (mode) {
        case "sprint":
            return {
                mode,
                length: { kind: "target", value: 20 },
                band: "auto",
                templates: null,
                rated,
            };
        case "reach":
            return { mode, bestOf: 5, band: "auto", rated };
        case "recall":
            return { mode, band: "auto", rated };
    }
}

type SprintLength = Extract<RoomSettings, { mode: "sprint" }>["length"];

const SPRINT_LENGTHS: readonly { value: string; label: string; length: SprintLength }[] = [
    { value: "t10", label: "10", length: { kind: "target", value: 10 } },
    { value: "t20", label: "20", length: { kind: "target", value: 20 } },
    { value: "t30", label: "30", length: { kind: "target", value: 30 } },
    { value: "s60", label: "60s", length: { kind: "time", seconds: 60 } },
    { value: "s90", label: "90s", length: { kind: "time", seconds: 90 } },
    { value: "s120", label: "120s", length: { kind: "time", seconds: 120 } },
];

function lengthKey(length: SprintLength): string {
    return length.kind === "target" ? `t${length.value}` : `s${length.seconds}`;
}

function bandCount(mode: Mode): number {
    return mode === "reach" ? 3 : 4;
}

function lengthText(settings: RoomSettings): string {
    if (settings.mode === "sprint") {
        return settings.length.kind === "target"
            ? t.lengths.target(settings.length.value)
            : t.lengths.time(settings.length.seconds);
    }
    if (settings.mode === "reach") return t.lengths.bestOf(settings.bestOf);
    return t.lengths.standard;
}

function summary(settings: RoomSettings): string {
    return t.summary([
        copy.game.modes[settings.mode],
        lengthText(settings),
        settings.band === "auto" ? t.automatic : (t.bands[settings.band] ?? ""),
        settings.rated ? t.rated : t.unrated,
    ]);
}

/**
 * The host's choices (product.md 2.10): mode, length, difficulty and rated. Used to make a room
 * and, for the host, inside it. Each change is sent as it's made.
 */
export function RoomSettingsForm({
    settings,
    onChange,
}: {
    settings: RoomSettings;
    onChange: (next: RoomSettings) => void;
}) {
    const bands = bandCount(settings.mode);
    return (
        <View style={styles.form}>
            <View style={styles.field}>
                <Label>{t.mode}</Label>
                <Segmented
                    options={MODES.map((m) => ({ value: m, label: copy.game.modes[m] }))}
                    value={settings.mode}
                    onChange={(mode) => onChange(defaultSettings(mode, settings.rated))}
                    testID="room-mode"
                />
            </View>
            <View style={styles.field}>
                <Label>{t.length}</Label>
                {settings.mode === "sprint" ? (
                    <>
                        <Segmented
                            options={SPRINT_LENGTHS.map(({ value, label }) => ({ value, label }))}
                            value={lengthKey(settings.length)}
                            onChange={(key) => {
                                const picked = SPRINT_LENGTHS.find((l) => l.value === key);
                                if (picked) onChange({ ...settings, length: picked.length });
                            }}
                            testID="room-length"
                        />
                        <Text style={styles.help}>{t.lengthLine}</Text>
                    </>
                ) : settings.mode === "reach" ? (
                    <Segmented
                        options={([3, 5, 7] as const).map((n) => ({
                            value: String(n),
                            label: t.lengths.bestOf(n),
                        }))}
                        value={String(settings.bestOf)}
                        onChange={(value) => {
                            const bestOf = Number(value);
                            if (bestOf === 3 || bestOf === 5 || bestOf === 7) {
                                onChange({ ...settings, bestOf });
                            }
                        }}
                        testID="room-length"
                    />
                ) : (
                    <Text style={styles.help}>{t.recallLength}</Text>
                )}
            </View>
            <View style={styles.field}>
                <Label>{t.difficulty}</Label>
                <Segmented
                    options={[
                        { value: "auto", label: t.auto },
                        ...t.bands.slice(0, bands).map((label, i) => ({ value: String(i), label })),
                    ]}
                    value={String(settings.band)}
                    onChange={(value) => {
                        const band = value === "auto" ? "auto" : Number(value);
                        onChange({ ...settings, band } as RoomSettings);
                    }}
                    testID="room-band"
                />
                {settings.band === "auto" ? <Text style={styles.help}>{t.autoLine}</Text> : null}
            </View>
            <View style={styles.field}>
                <Label>{t.rating}</Label>
                <Segmented
                    options={[
                        { value: "unrated", label: t.unrated },
                        { value: "rated", label: t.rated },
                    ]}
                    value={settings.rated ? "rated" : "unrated"}
                    onChange={(value) => onChange({ ...settings, rated: value === "rated" })}
                    testID="room-rated"
                />
                {settings.rated ? <Text style={styles.help}>{t.ratedLine}</Text> : null}
            </View>
        </View>
    );
}

function problemFor(code: ErrorCode): string {
    switch (code) {
        case "not_host":
        case "room_playing":
        case "pro_required":
        case "conflict":
        case "in_duel":
        case "bad_request":
            return t.errors[code];
        default:
            return t.errors.generic;
    }
}

function clock(at: number): string {
    return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/**
 * A room (product.md 2.10), from `/room/:code` or a shared `/r/:code` link: the code in large
 * type with a share button, the players with their ready flags, the host's settings and the
 * room's results. The host starts the match once everyone here is ready; every member then
 * opens the duel, and this screen stays underneath for Play again.
 */
export function Room() {
    const router = useRouter();
    const params = useLocalSearchParams<{ code?: string }>();
    const session = useSession();
    const you = useYou();
    const code = roomCode(params.code ?? "");
    const live = code ? roomSession(code) : null;
    const view = useRoomView(live);
    const socket = live?.socket ?? null;
    const status = useSocketStatus(socket);
    const [problem, setProblem] = useState<string | null>(null);
    const [timedOut, setTimedOut] = useState<RoomSocket | null>(null);
    const [closing, setClosing] = useState(false);
    const me = session.status === "in" ? session.me.id : null;
    const room = view?.room ?? null;
    const removed = status === "closed" && socket?.closeCode === CLOSE_CODES.room_closed;
    const closed = view?.closed ?? (removed ? "removed" : null);
    const refused = view?.refused ?? null;
    const stuck = timedOut !== null && timedOut === socket && status !== "open";

    // The socket is open while this screen is, including under a duel it started, so a player
    // who has left the screen is shown as away and isn't pulled into the next match.
    useEffect(() => {
        if (!socket) return;
        if (socket.status === "closed") socket.reconnect();
        const timer = setTimeout(() => setTimedOut(socket), JOIN_WAIT_MS);
        return () => {
            clearTimeout(timer);
            socket.close();
            const over = current?.view.closed || current?.view.refused || socket.closeCode !== null;
            if (current?.socket === socket && over) {
                endRoom();
            }
        };
    }, [socket]);

    const onMessage = useCallback(
        (message: RoomServerMessage) => {
            if (message.type === "started") {
                setProblem(null);
                router.push(`/duel/${message.matchId}`);
            }
            if (message.type === "error") setProblem(problemFor(message.code));
            if (message.type === "room") setProblem(null);
        },
        [router],
    );
    useMessages(socket, onMessage);

    const retry = () => {
        setTimedOut(null);
        live?.retry();
    };

    const share = () => {
        if (!code) return;
        Share.share({ message: t.shareText(code, `${SITE}/r/${code}`) }).catch(() => undefined);
    };

    const leave = () => {
        socket?.send({ type: "leave" });
        endRoom();
        if (router.canGoBack()) router.back();
        else router.replace("/rooms");
    };

    if (!code || closed || refused || (stuck && !room)) {
        const text = refused
            ? refused.reason === "full"
                ? t.refused.full(refused.capacity)
                : t.refused[refused.reason]
            : closed
              ? t.closed[closed]
              : t.notFound;
        const canRetry =
            code !== null &&
            !closed &&
            refused?.reason !== "not_found" &&
            refused?.reason !== "closed";
        return (
            <Screen title={t.title} back padded testID="room-screen">
                <View style={styles.card} testID="room-unavailable">
                    <Text style={styles.body} accessibilityLiveRegion="polite">
                        {text}
                    </Text>
                    <View style={styles.row}>
                        {canRetry ? (
                            <View style={styles.flex}>
                                <Button
                                    label={t.retry}
                                    kind="ink"
                                    size="md"
                                    onPress={retry}
                                    testID="room-retry"
                                />
                            </View>
                        ) : null}
                        <View style={styles.flex}>
                            <Button
                                label={t.other}
                                kind="outline"
                                size="md"
                                onPress={() => router.replace("/rooms")}
                                testID="room-other"
                            />
                        </View>
                    </View>
                </View>
            </Screen>
        );
    }

    const host = room?.host === me;
    const here = room?.members.filter((m) => m.connected) ?? [];
    const mine = room?.members.find((m) => m.player.id === me);
    const notReady = here.filter((m) => m.player.id !== room?.host && !m.ready).length;
    const tooMany = room?.settings.rated === true && here.length !== 2;
    const canStart =
        room?.state === "lobby" &&
        status === "open" &&
        here.length >= 2 &&
        notReady === 0 &&
        !tooMany;
    const hostName =
        room?.members.find((m) => m.player.id === room.host)?.player.username ?? t.deleted;
    const seats = room ? Math.max(0, room.capacity - room.members.length) : 0;

    return (
        <Screen
            title={t.title}
            back
            right={
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t.share}
                    onPress={share}
                    style={styles.share}
                    hitSlop={8}
                    testID="room-share"
                >
                    <Icon name="share" size={18} color={you.you} />
                    <Text style={[styles.shareText, { color: you.you }]}>{t.share}</Text>
                </Pressable>
            }
            testID="room-screen"
        >
            <View style={styles.page}>
                <View
                    style={styles.code}
                    accessible
                    accessibilityLabel={t.codeLabel(code)}
                    testID="room-code"
                >
                    <FixedType value>
                        {code.split("").map((letter, i) => (
                            <Motion
                                key={`${letter}${i}`}
                                name="flip"
                                delay={i * 70}
                                style={styles.letterBox}
                            >
                                <Text style={styles.letter}>{letter}</Text>
                            </Motion>
                        ))}
                    </FixedType>
                </View>
                <Text style={styles.codeLine}>
                    {room
                        ? `${t.code} · ${t.players(room.members.length, room.capacity)}`
                        : t.joining(code)}
                </Text>

                {status === "reconnecting" ? <Banner text={t.reconnecting} tone="wash" /> : null}
                {problem ? <Notice text={problem} /> : null}

                {room === null ? (
                    <View style={styles.list}>
                        {[0, 1].map((i) => (
                            <Skeleton key={i} height={56} />
                        ))}
                    </View>
                ) : (
                    <>
                        <View style={styles.list} testID="room-members">
                            {room.members.map((member) => {
                                const isMe = member.player.id === me;
                                const isHost = member.player.id === room.host;
                                const name = member.player.username ?? t.deleted;
                                return (
                                    <Motion
                                        key={member.player.id}
                                        name="zoomin"
                                        style={[
                                            styles.member,
                                            isMe && { backgroundColor: you.youTint },
                                        ]}
                                        testID={`room-member-${member.player.username ?? member.player.id}`}
                                    >
                                        <View>
                                            <Avatar
                                                name={member.player.username}
                                                size={40}
                                                tone={
                                                    isMe ? "you" : member.connected ? "ink" : "wash"
                                                }
                                            />
                                            {member.connected ? (
                                                <View style={styles.dot}>
                                                    <LiveDot size={10} />
                                                </View>
                                            ) : null}
                                        </View>
                                        <Text
                                            style={[styles.memberName, styles.flex]}
                                            numberOfLines={1}
                                        >
                                            {isMe ? `${name} ${t.you}` : name}
                                        </Text>
                                        {isHost ? <Tag label={t.host} tone="ink" /> : null}
                                        {!member.connected ? (
                                            <Tag label={t.away} tone="wash" />
                                        ) : isHost ? null : member.ready ? (
                                            <View style={styles.readyTag}>
                                                <Icon name="check" size={14} color={COLOR.white} />
                                                <Text style={styles.readyText}>{t.ready}</Text>
                                            </View>
                                        ) : (
                                            <Tag label={t.notReady} tone="outline" />
                                        )}
                                    </Motion>
                                );
                            })}
                            {Array.from({ length: seats }, (_, i) => (
                                <View key={`seat${i}`} style={styles.seat}>
                                    <Text style={styles.seatText}>{t.openSeat}</Text>
                                </View>
                            ))}
                        </View>
                        <Text style={styles.help}>{t.capacityLine(room.capacity)}</Text>

                        {room.state === "playing" ? (
                            <View style={styles.card}>
                                <Text style={styles.body}>{t.playing}</Text>
                                {room.matchId && mine ? (
                                    <Button
                                        label={t.rejoin}
                                        size="md"
                                        onPress={() => router.push(`/duel/${room.matchId}`)}
                                        testID="room-rejoin"
                                    />
                                ) : null}
                            </View>
                        ) : host ? (
                            <View style={styles.actions}>
                                <Button
                                    label={t.start}
                                    onPress={() => {
                                        setProblem(null);
                                        socket?.send({ type: "start" });
                                    }}
                                    disabled={!canStart}
                                    trailing={<Icon name="arrow" size={16} color={COLOR.white} />}
                                    testID="room-start"
                                />
                                <Text style={styles.help} accessibilityLiveRegion="polite">
                                    {here.length < 2
                                        ? t.needTwo
                                        : tooMany
                                          ? t.ratedTwo
                                          : notReady > 0
                                            ? t.waitingReady(notReady)
                                            : t.allReady}
                                </Text>
                            </View>
                        ) : (
                            <View style={styles.actions}>
                                <Button
                                    label={mine?.ready ? t.unready : t.readyAction}
                                    kind={mine?.ready ? "outline" : "primary"}
                                    onPress={() =>
                                        socket?.send({ type: "ready", ready: !mine?.ready })
                                    }
                                    disabled={status !== "open"}
                                    testID="room-ready"
                                />
                                <Text style={styles.help}>{t.waitingHost(hostName)}</Text>
                            </View>
                        )}

                        <View style={styles.section}>
                            <Text style={TYPE.subheading}>{t.settings}</Text>
                            {host && room.state === "lobby" ? (
                                <RoomSettingsForm
                                    settings={room.settings}
                                    onChange={(settings) =>
                                        socket?.send({ type: "settings", settings })
                                    }
                                />
                            ) : (
                                <Text style={styles.body} testID="room-summary">
                                    {summary(room.settings)}
                                </Text>
                            )}
                        </View>

                        {room.board.length > 0 ? (
                            <View style={styles.section} testID="room-board">
                                <Text style={TYPE.subheading}>{t.board}</Text>
                                {room.board.map((standing, i) => (
                                    <View key={standing.player.id} style={styles.standing}>
                                        <Text style={styles.place}>{i + 1}</Text>
                                        <Text
                                            style={[styles.memberName, styles.flex]}
                                            numberOfLines={1}
                                        >
                                            {standing.player.username ?? t.deleted}
                                        </Text>
                                        <Text style={styles.help}>
                                            {t.boardRow(
                                                standing.wins,
                                                standing.played,
                                                standing.points,
                                            )}
                                        </Text>
                                    </View>
                                ))}
                            </View>
                        ) : null}

                        {room.state === "lobby" ? (
                            <Text style={styles.help}>{t.closesAt(clock(room.closesAt))}</Text>
                        ) : null}

                        <View style={styles.footer}>
                            {closing ? (
                                <View style={styles.card}>
                                    <Text style={styles.body}>{t.confirmClose}</Text>
                                    <View style={styles.row}>
                                        <Button
                                            label={t.close}
                                            kind="ink"
                                            size="sm"
                                            onPress={() => socket?.send({ type: "close" })}
                                            testID="room-close-confirm"
                                        />
                                        <Button
                                            label={t.cancel}
                                            kind="quiet"
                                            size="sm"
                                            onPress={() => setClosing(false)}
                                        />
                                    </View>
                                </View>
                            ) : (
                                <View style={styles.row}>
                                    <Button
                                        label={t.leave}
                                        kind="quiet"
                                        size="sm"
                                        onPress={leave}
                                        testID="room-leave"
                                    />
                                    {host ? (
                                        <Button
                                            label={t.close}
                                            kind="quiet"
                                            size="sm"
                                            onPress={() => setClosing(true)}
                                            testID="room-close"
                                        />
                                    ) : null}
                                </View>
                            )}
                        </View>
                    </>
                )}
            </View>
        </Screen>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    page: { marginHorizontal: 16, gap: SPACE.md, marginBottom: SPACE.xl },
    body: { fontFamily: FONT.sans500, fontSize: 14, lineHeight: 21, color: COLOR.ink2 },
    help: { fontFamily: FONT.sans500, fontSize: 12.5, lineHeight: 18, color: COLOR.muted },
    card: { backgroundColor: COLOR.wash, borderRadius: RADIUS.panel, padding: 16, gap: SPACE.sm },
    row: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
    share: { flexDirection: "row", alignItems: "center", gap: 4 },
    shareText: { fontFamily: FONT.sans700, fontSize: 14 },
    // The skew pushes each tile's corners out by 64 × tan(8°) / 2, about 4.5 pt.
    code: {
        flexDirection: "row",
        justifyContent: "space-between",
        marginTop: SPACE.sm,
        paddingHorizontal: 5,
    },
    letterBox: {
        width: 50,
        height: 64,
        borderRadius: RADIUS.card,
        backgroundColor: COLOR.wash,
        alignItems: "center",
        justifyContent: "center",
        transform: [{ skewX: "-8deg" }],
    },
    letter: { fontFamily: FONT.display900, fontSize: 40, lineHeight: 48, color: COLOR.ink },
    codeLine: { fontFamily: FONT.sans600, fontSize: 13, color: COLOR.muted, textAlign: "center" },
    list: { gap: SPACE.xs },
    member: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 12,
        paddingVertical: SPACE.sm,
        minHeight: 58,
        borderRadius: RADIUS.card,
        backgroundColor: COLOR.wash,
    },
    dot: { position: "absolute", right: -3, top: -3 },
    memberName: { fontFamily: FONT.sans700, fontSize: 15, color: COLOR.ink },
    readyTag: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        height: 24,
        paddingHorizontal: 8,
        borderRadius: RADIUS.sharp,
        backgroundColor: COLOR.ink,
    },
    readyText: { ...TYPE.label, color: COLOR.white },
    seat: {
        minHeight: 58,
        paddingVertical: SPACE.sm,
        borderRadius: RADIUS.card,
        borderWidth: 2,
        borderStyle: "dashed",
        borderColor: COLOR.wash2,
        alignItems: "center",
        justifyContent: "center",
    },
    seatText: { fontFamily: FONT.sans600, fontSize: 13, color: COLOR.muted },
    actions: { gap: SPACE.sm },
    section: { gap: SPACE.sm, marginTop: SPACE.sm },
    form: { gap: SPACE.md },
    field: { gap: SPACE.xs },
    standing: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        height: 40,
        paddingHorizontal: 12,
        borderRadius: RADIUS.tile,
        backgroundColor: COLOR.wash,
    },
    place: { fontFamily: FONT.display800, fontSize: 16, color: COLOR.muted, width: 20 },
    footer: { marginTop: SPACE.sm },
});
