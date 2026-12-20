import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState, useSyncExternalStore } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { Friend, Friends as FriendsData } from "@rally/contract/friends";
import type { IncomingChallenge, PlayerServerMessage } from "@rally/contract/player";
import type { PlayerCard } from "@rally/contract/primitives";

import { api } from "./api.ts";
import { copy } from "./copy.ts";
import { useNow } from "./duel.tsx";
import { Motion } from "./motion.tsx";
import { useSession } from "./session.ts";
import { useLive, type PlayerSocket } from "./socket.ts";
import { Text } from "./text.tsx";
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
    Panel,
    RADIUS,
    Row,
    SPACE,
    Screen,
    Skeleton,
    TYPE,
    TimeBar,
    useYou,
} from "./ui.tsx";

const t = copy.friends;

// Presence and challenges from the player's socket

type Outgoing = { id: string; to: PlayerCard; expiresAt: number };

export type LiveFriends = {
    online: ReadonlySet<string>;
    incoming: readonly IncomingChallenge[];
    outgoing: Outgoing | null;
};

const EMPTY: LiveFriends = { online: new Set(), incoming: [], outgoing: null };

function follow(state: LiveFriends, message: PlayerServerMessage): LiveFriends {
    switch (message.type) {
        case "hello":
            return {
                online: new Set(message.online),
                incoming: message.challenges,
                outgoing: message.outgoing,
            };
        case "presence": {
            const online = new Set(state.online);
            if (message.online) online.add(message.playerId);
            else online.delete(message.playerId);
            return { ...state, online };
        }
        case "challenge":
            return {
                ...state,
                incoming: [
                    ...state.incoming.filter(
                        (c) =>
                            c.id !== message.challenge.id &&
                            c.from.id !== message.challenge.from.id,
                    ),
                    message.challenge,
                ],
            };
        case "challengeSent":
            return {
                ...state,
                outgoing: { id: message.id, to: message.to, expiresAt: message.expiresAt },
            };
        case "challengeClosed":
            return {
                ...state,
                incoming: state.incoming.filter((c) => c.id !== message.id),
                outgoing: state.outgoing?.id === message.id ? null : state.outgoing,
            };
        case "matched":
            return state.outgoing ? { ...state, outgoing: null } : state;
        default:
            return state;
    }
}

type Store = { state: LiveFriends; listeners: Set<() => void> };

// One store per socket, kept for the socket's life so presence that changes while no screen is
// open is still counted.
const stores = new WeakMap<PlayerSocket, Store>();

function storeFor(socket: PlayerSocket): Store {
    const known = stores.get(socket);
    if (known) return known;
    let state = EMPTY;
    const hello = socket.last("hello");
    if (hello) state = follow(state, hello);
    const latest = socket.last("challenge");
    if (latest) state = follow(state, latest);
    const store: Store = { state, listeners: new Set() };
    socket.on((message) => {
        const next = follow(store.state, message);
        if (next === store.state) return;
        store.state = next;
        for (const listener of store.listeners) listener();
    });
    stores.set(socket, store);
    return store;
}

/**
 * Who's online, the challenges waiting for you and the one you sent, from the `/v1/live` socket.
 * Friends and Challenge both read it.
 */
export function useLiveFriends(): { live: PlayerSocket | null; state: LiveFriends } {
    const live = useLive();
    const subscribe = useCallback(
        (listener: () => void) => {
            if (!live) return () => undefined;
            const store = storeFor(live);
            store.listeners.add(listener);
            return () => {
                store.listeners.delete(listener);
            };
        },
        [live],
    );
    const read = () => (live ? storeFor(live).state : EMPTY);
    return { live, state: useSyncExternalStore(subscribe, read, read) };
}

/** Seconds left on a challenge, on this phone's clock; a challenge never lasts more than 60. */
export function secondsUntil(live: PlayerSocket | null, at: number, now: number): number {
    const local = live ? live.toLocal(at) : at;
    return Math.min(60, Math.max(0, Math.ceil((local - now) / 1000)));
}

export function nameOf(player: PlayerCard, deleted: string): string {
    return player.username ?? deleted;
}

/** Online friends first, then by name. */
export function byPresence(friends: readonly Friend[], online: ReadonlySet<string>): Friend[] {
    return [...friends].sort((a, b) => {
        const on = Number(online.has(b.player.id)) - Number(online.has(a.player.id));
        if (on !== 0) return on;
        return (a.player.username ?? "~").localeCompare(b.player.username ?? "~");
    });
}

/** A friend's tile with the pulsing dot when they're online. */
export function FriendAvatar({ name, online }: { name: string | null; online: boolean }) {
    return (
        <View>
            <Avatar name={name} size={40} />
            {online ? (
                <View style={styles.dot}>
                    <LiveDot size={10} />
                </View>
            ) : null}
        </View>
    );
}

/** A challenge waiting for an answer, on the hatch because it's from the other side. */
export function IncomingCard({
    challenge,
    seconds,
    onAccept,
    onDecline,
}: {
    challenge: IncomingChallenge;
    seconds: number;
    onAccept: () => void;
    onDecline: () => void;
}) {
    const name = nameOf(challenge.from, t.deleted);
    return (
        <Motion name="zoomin">
            <Panel tone="hatch" style={styles.incoming} testID="incoming-challenge">
                <View style={styles.incomingTop}>
                    <View style={styles.incomingText}>
                        <Text style={styles.incomingName}>{t.challengeFrom(name)}</Text>
                        <Text style={styles.incomingLine}>
                            {t.challengeKind(copy.game.modes[challenge.mode], challenge.rated)}
                        </Text>
                    </View>
                    <Text style={styles.incomingLeft} accessibilityLiveRegion="polite">
                        {t.secondsLeft(seconds)}
                    </Text>
                </View>
                <TimeBar fraction={seconds / 60} />
                <View style={styles.incomingActions}>
                    <View style={styles.flex}>
                        <Button
                            label={t.accept}
                            size="md"
                            onPress={onAccept}
                            testID="challenge-accept"
                        />
                    </View>
                    <View style={styles.flex}>
                        <Button
                            label={t.decline}
                            kind="outline"
                            size="md"
                            onPress={onDecline}
                            testID="challenge-decline"
                        />
                    </View>
                </View>
            </Panel>
        </Motion>
    );
}

type Confirm = { id: string; action: "remove" | "block" };

/**
 * Friends (product.md 4.1): challenges waiting for you, requests, then every friend with their
 * online status and streak and a Challenge button. A friend's row opens their profile, remove and
 * block. Leaderboards and rooms sit underneath.
 */
export function Friends() {
    const router = useRouter();
    const session = useSession();
    const you = useYou();
    const { live, state } = useLiveFriends();
    const [data, setData] = useState<FriendsData | null>(null);
    const [failed, setFailed] = useState(false);
    const [open, setOpen] = useState<string | null>(null);
    const [confirm, setConfirm] = useState<Confirm | null>(null);
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState<{ text: string; tone: "info" | "problem" } | null>(null);
    const signedIn = session.status === "in";
    const now = useNow(1000, state.incoming.length > 0 || state.outgoing !== null);

    const load = useCallback(() => {
        if (!signedIn) return;
        api("GET /v1/friends")
            .then((next) => {
                setData(next);
                setFailed(false);
            })
            .catch(() => setFailed(true));
    }, [signedIn]);

    useFocusEffect(load);

    if (!signedIn) {
        return (
            <Screen title={t.title} padded testID="friends-screen">
                <Text style={styles.body}>{t.guest}</Text>
                <View style={styles.gap}>
                    <Button label={t.save} onPress={() => router.push("/save")} />
                </View>
            </Screen>
        );
    }

    const incoming = state.incoming.filter((c) => secondsUntil(live, c.expiresAt, now) > 0);
    const outgoing =
        state.outgoing && secondsUntil(live, state.outgoing.expiresAt, now) > 0
            ? state.outgoing
            : null;
    const friends = data ? byPresence(data.friends, state.online) : [];
    const asked = data?.requests.filter((r) => r.direction === "in").length ?? 0;
    const sent = data?.requests.filter((r) => r.direction === "out").length ?? 0;
    const onlineCount = friends.filter((f) => state.online.has(f.player.id)).length;

    const answer = (challenge: IncomingChallenge, accept: boolean) => {
        if (accept) {
            router.push(`/challenge?id=${challenge.id}&answer=accept`);
            return;
        }
        live?.send({ type: "answerChallenge", id: challenge.id, accept: false });
    };

    const act = (friend: Friend, action: Confirm["action"]) => {
        const name = nameOf(friend.player, t.deleted);
        setBusy(true);
        const request =
            action === "remove"
                ? api("DELETE /v1/friends/:playerId", { params: { playerId: friend.player.id } })
                : api("POST /v1/blocks", { body: { playerId: friend.player.id } });
        request
            .then(() => {
                setData((d) =>
                    d
                        ? {
                              ...d,
                              friends: d.friends.filter((f) => f.player.id !== friend.player.id),
                          }
                        : d,
                );
                setNotice({
                    text: action === "remove" ? t.removed(name) : t.blocked(name),
                    tone: "info",
                });
                setOpen(null);
                setConfirm(null);
            })
            .catch(() => setNotice({ text: t.actionFailed, tone: "problem" }))
            .finally(() => setBusy(false));
    };

    return (
        <Screen
            title={t.title}
            right={
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t.addLabel}
                    onPress={() => router.push("/add-friend")}
                    style={styles.add}
                    hitSlop={8}
                    testID="friends-add"
                >
                    <Icon name="plus" size={18} color={you.you} />
                    <Text style={[styles.addText, { color: you.you }]}>{t.add}</Text>
                </Pressable>
            }
            testID="friends-screen"
        >
            <View style={styles.section}>
                {notice ? <Notice text={notice.text} tone={notice.tone} /> : null}
                {outgoing ? (
                    <Pressable
                        accessibilityRole="button"
                        onPress={() => router.push(`/challenge?to=${outgoing.to.id}`)}
                        testID="friends-outgoing"
                    >
                        <Panel tone="you" style={styles.outgoing}>
                            <Text style={styles.outgoingText}>
                                {t.waiting(nameOf(outgoing.to, t.deleted))}
                            </Text>
                            <Text style={styles.outgoingLeft}>
                                {t.secondsLeft(secondsUntil(live, outgoing.expiresAt, now))}
                            </Text>
                        </Panel>
                    </Pressable>
                ) : null}
                {incoming.map((challenge) => (
                    <IncomingCard
                        key={challenge.id}
                        challenge={challenge}
                        seconds={secondsUntil(live, challenge.expiresAt, now)}
                        onAccept={() => answer(challenge, true)}
                        onDecline={() => answer(challenge, false)}
                    />
                ))}
            </View>

            {asked > 0 || sent > 0 ? (
                <View style={styles.section}>
                    <Row
                        label={asked > 0 ? t.requests(asked) : t.sent(sent)}
                        detail={asked > 0 ? t.requestsLine : t.sentLine}
                        icon={
                            asked > 0 ? (
                                <View style={[styles.count, { backgroundColor: you.you }]}>
                                    <Text style={styles.countText}>{asked}</Text>
                                </View>
                            ) : undefined
                        }
                        onPress={() => router.push("/friend-requests")}
                        testID="friends-requests"
                        last
                    />
                </View>
            ) : null}

            <View style={styles.section}>
                {failed && data !== null ? (
                    <Banner text={t.stale} tone="wash" testID="friends-stale" />
                ) : null}
                {data === null && !failed ? (
                    <View style={styles.list}>
                        {[0, 1, 2].map((i) => (
                            <Skeleton key={i} height={56} />
                        ))}
                    </View>
                ) : failed && data === null ? (
                    <View style={styles.gap}>
                        <Text style={styles.body}>{t.loadFailed}</Text>
                        <Button label={t.retry} kind="ink" size="md" onPress={load} />
                    </View>
                ) : friends.length === 0 ? (
                    <View style={styles.empty} testID="friends-empty">
                        <Text style={TYPE.subheading}>{t.empty}</Text>
                        <Text style={styles.body}>{t.emptyLine}</Text>
                        <Button
                            label={t.addLabel}
                            kind="ink"
                            size="md"
                            onPress={() => router.push("/add-friend")}
                        />
                    </View>
                ) : (
                    <>
                        <Label style={styles.listLabel}>
                            {t.list(friends.length, onlineCount)}
                        </Label>
                        <View style={styles.list}>
                            {friends.map((friend) => (
                                <FriendRow
                                    key={friend.player.id}
                                    friend={friend}
                                    online={state.online.has(friend.player.id)}
                                    open={open === friend.player.id}
                                    confirm={
                                        confirm?.id === friend.player.id ? confirm.action : null
                                    }
                                    busy={busy}
                                    onToggle={() => {
                                        setConfirm(null);
                                        setOpen(
                                            open === friend.player.id ? null : friend.player.id,
                                        );
                                    }}
                                    onChallenge={() =>
                                        router.push(`/challenge?to=${friend.player.id}`)
                                    }
                                    onProfile={() =>
                                        friend.player.username
                                            ? router.push(`/u/${friend.player.username}`)
                                            : undefined
                                    }
                                    onAsk={(action) => setConfirm({ id: friend.player.id, action })}
                                    onCancel={() => setConfirm(null)}
                                    onConfirm={(action) => act(friend, action)}
                                />
                            ))}
                        </View>
                    </>
                )}
            </View>

            <View style={[styles.section, styles.links]}>
                <Row
                    label={t.leaderboards}
                    detail={t.leaderboardsLine}
                    onPress={() => router.push("/leaderboards")}
                    testID="friends-leaderboards"
                />
                <Row
                    label={t.rooms}
                    detail={t.roomsLine}
                    onPress={() => router.push("/rooms")}
                    testID="friends-rooms"
                    last
                />
            </View>
        </Screen>
    );
}

function FriendRow({
    friend,
    online,
    open,
    confirm,
    busy,
    onToggle,
    onChallenge,
    onProfile,
    onAsk,
    onCancel,
    onConfirm,
}: {
    friend: Friend;
    online: boolean;
    open: boolean;
    confirm: Confirm["action"] | null;
    busy: boolean;
    onToggle: () => void;
    onChallenge: () => void;
    onProfile: () => void;
    onAsk: (action: Confirm["action"]) => void;
    onCancel: () => void;
    onConfirm: (action: Confirm["action"]) => void;
}) {
    const name = nameOf(friend.player, t.deleted);
    const deleted = friend.player.username === null;
    return (
        <View style={[styles.friend, open && styles.friendOpen]}>
            <View style={styles.friendTop}>
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${name}, ${t.detail(online, friend.streak)}`}
                    accessibilityHint={t.more(name)}
                    accessibilityState={{ expanded: open }}
                    onPress={onToggle}
                    style={styles.friendMain}
                    testID={`friend-${friend.player.username ?? friend.player.id}`}
                >
                    <FriendAvatar name={friend.player.username} online={online} />
                    <View style={styles.flex}>
                        <Text style={styles.friendName} numberOfLines={1}>
                            {name}
                        </Text>
                        <Text style={styles.friendDetail}>{t.detail(online, friend.streak)}</Text>
                    </View>
                </Pressable>
                {deleted ? null : (
                    <Button
                        label={t.challenge}
                        kind="ink"
                        size="sm"
                        onPress={onChallenge}
                        accessibilityHint={t.challengeLabel(name)}
                        testID={`friend-challenge-${friend.player.username ?? friend.player.id}`}
                    />
                )}
            </View>
            {open ? (
                confirm ? (
                    <View style={styles.confirm}>
                        <Text style={styles.body}>
                            {confirm === "remove" ? t.confirmRemove(name) : t.confirmBlock(name)}
                        </Text>
                        <View style={styles.actions}>
                            <Button
                                label={confirm === "remove" ? t.remove : t.block}
                                kind="ink"
                                size="sm"
                                busy={busy}
                                onPress={() => onConfirm(confirm)}
                                testID={`friend-confirm-${confirm}`}
                            />
                            <Button label={t.cancel} kind="quiet" size="sm" onPress={onCancel} />
                        </View>
                    </View>
                ) : (
                    <View style={styles.actions}>
                        {deleted ? null : (
                            <Button
                                label={t.profile}
                                kind="outline"
                                size="sm"
                                onPress={onProfile}
                            />
                        )}
                        <Button
                            label={t.remove}
                            kind="quiet"
                            size="sm"
                            onPress={() => onAsk("remove")}
                            testID="friend-remove"
                        />
                        <Button
                            label={t.block}
                            kind="quiet"
                            size="sm"
                            onPress={() => onAsk("block")}
                            testID="friend-block"
                        />
                    </View>
                )
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    section: { marginHorizontal: 16, gap: SPACE.sm, marginBottom: SPACE.sm },
    gap: { gap: SPACE.md, marginTop: SPACE.md },
    body: { fontFamily: FONT.sans500, fontSize: 14, lineHeight: 21, color: COLOR.ink2 },
    add: { flexDirection: "row", alignItems: "center", gap: 4 },
    addText: { fontFamily: FONT.sans700, fontSize: 14 },
    dot: { position: "absolute", right: -3, top: -3 },
    incoming: { padding: 16, gap: 12 },
    incomingTop: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
    incomingText: { flex: 1 },
    incomingName: {
        fontFamily: FONT.display800,
        fontSize: 20,
        letterSpacing: -0.6,
        color: COLOR.white,
    },
    incomingLine: { fontFamily: FONT.sans600, fontSize: 13, color: "rgba(255,255,255,0.75)" },
    incomingLeft: { fontFamily: FONT.sans700, fontSize: 13, color: COLOR.white },
    incomingActions: { flexDirection: "row", gap: SPACE.sm },
    outgoing: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 16,
        paddingVertical: SPACE.sm,
        minHeight: 52,
    },
    outgoingText: { fontFamily: FONT.sans700, fontSize: 14, color: COLOR.white, flex: 1 },
    outgoingLeft: { fontFamily: FONT.sans600, fontSize: 13, color: COLOR.white },
    count: {
        minWidth: 26,
        height: 26,
        borderRadius: 13,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 6,
    },
    countText: { fontFamily: FONT.sans800, fontSize: 13, color: COLOR.white },
    listLabel: { marginTop: SPACE.sm },
    list: { gap: SPACE.xs },
    empty: {
        gap: SPACE.sm,
        padding: 18,
        borderRadius: RADIUS.panel,
        backgroundColor: COLOR.wash,
    },
    friend: {
        borderRadius: RADIUS.card,
        marginHorizontal: -12,
        paddingHorizontal: 12,
        paddingVertical: 8,
    },
    friendOpen: { backgroundColor: COLOR.wash },
    friendTop: { flexDirection: "row", alignItems: "center", gap: 12 },
    friendMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
    friendName: { fontFamily: FONT.sans700, fontSize: 15, color: COLOR.ink },
    friendDetail: { fontFamily: FONT.sans500, fontSize: 12.5, color: COLOR.muted },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm, marginTop: SPACE.sm },
    confirm: { marginTop: SPACE.sm, gap: SPACE.xs },
    links: { marginTop: SPACE.md, marginBottom: 120 },
});
