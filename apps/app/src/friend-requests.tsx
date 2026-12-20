import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";

import type { FriendRequest } from "@rally/contract/friends";

import { api, errorCode } from "./api.ts";
import { copy } from "./copy.ts";
import { Motion } from "./motion.tsx";
import { Text } from "./text.tsx";
import {
    Avatar,
    Button,
    COLOR,
    FONT,
    Label,
    Notice,
    RADIUS,
    Screen,
    Skeleton,
    SPACE,
    TYPE,
} from "./ui.tsx";

const t = copy.friendRequests;

function askedOn(at: string): string {
    return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** Friend requests in and out (product.md 4.1): accept or decline theirs, cancel yours. */
export function FriendRequests() {
    const router = useRouter();
    const [requests, setRequests] = useState<FriendRequest[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const [notice, setNotice] = useState<{ text: string; tone: "info" | "problem" } | null>(null);

    const load = useCallback(() => {
        api("GET /v1/friends")
            .then((data) => {
                setRequests(data.requests);
                setFailed(false);
            })
            .catch(() => setFailed(true));
    }, []);

    useFocusEffect(load);

    const answer = (request: FriendRequest, accept: boolean) => {
        const playerId = request.player.id;
        const name = request.player.username ?? t.deleted;
        setBusy(playerId);
        setNotice(null);
        const call = accept
            ? api("POST /v1/friends/:playerId/accept", { params: { playerId }, body: {} })
            : api("DELETE /v1/friends/:playerId", { params: { playerId } });
        call.then(
            () => {
                setRequests((list) => list?.filter((r) => r.player.id !== playerId) ?? null);
                setNotice({
                    text: accept
                        ? t.accepted(name)
                        : request.direction === "in"
                          ? t.declined(name)
                          : t.cancelled(name),
                    tone: "info",
                });
            },
            (error: unknown) => {
                const code = errorCode(error);
                if (code === "request_not_found" || code === "not_found") {
                    setRequests((list) => list?.filter((r) => r.player.id !== playerId) ?? null);
                }
                setNotice({
                    text:
                        code === "friend_limit"
                            ? t.limit
                            : code === "request_not_found" || code === "not_found"
                              ? t.gone
                              : t.actionFailed,
                    tone: "problem",
                });
            },
        ).finally(() => setBusy(null));
    };

    const incoming = requests?.filter((r) => r.direction === "in") ?? [];
    const outgoing = requests?.filter((r) => r.direction === "out") ?? [];

    return (
        <Screen title={t.title} back padded testID="friend-requests-screen">
            {notice ? <Notice text={notice.text} tone={notice.tone} /> : null}
            {requests === null && !failed ? (
                <View style={styles.list}>
                    {[0, 1].map((i) => (
                        <Skeleton key={i} height={64} />
                    ))}
                </View>
            ) : requests === null ? (
                <View style={styles.gap}>
                    <Text style={styles.body}>{t.loadFailed}</Text>
                    <Button label={t.retry} kind="ink" size="md" onPress={load} />
                </View>
            ) : requests.length === 0 ? (
                <View style={styles.empty} testID="requests-empty">
                    <Text style={TYPE.subheading}>{t.empty}</Text>
                    <Text style={styles.body}>{t.emptyLine}</Text>
                    <Button
                        label={t.add}
                        kind="ink"
                        size="md"
                        onPress={() => router.push("/add-friend")}
                    />
                </View>
            ) : (
                <>
                    {incoming.length > 0 ? (
                        <View style={styles.block}>
                            <Label>{t.incoming}</Label>
                            {incoming.map((request) => (
                                <RequestRow
                                    key={request.player.id}
                                    request={request}
                                    busy={busy === request.player.id}
                                    onAnswer={(accept) => answer(request, accept)}
                                />
                            ))}
                        </View>
                    ) : null}
                    {outgoing.length > 0 ? (
                        <View style={styles.block}>
                            <Label>{t.outgoing}</Label>
                            {outgoing.map((request) => (
                                <RequestRow
                                    key={request.player.id}
                                    request={request}
                                    busy={busy === request.player.id}
                                    onAnswer={(accept) => answer(request, accept)}
                                />
                            ))}
                        </View>
                    ) : null}
                </>
            )}
        </Screen>
    );
}

function RequestRow({
    request,
    busy,
    onAnswer,
}: {
    request: FriendRequest;
    busy: boolean;
    onAnswer: (accept: boolean) => void;
}) {
    const name = request.player.username ?? t.deleted;
    const slug = request.player.username ?? request.player.id;
    return (
        <Motion name="zoomin" style={styles.row} testID={`request-${slug}`}>
            <View style={styles.rowTop}>
                <Avatar name={request.player.username} size={40} />
                <View style={styles.flex}>
                    <Text style={styles.name} numberOfLines={1}>
                        {name}
                    </Text>
                    <Text style={styles.detail}>{t.asked(askedOn(request.askedAt))}</Text>
                </View>
            </View>
            <View style={styles.actions}>
                {request.direction === "in" ? (
                    <>
                        <Button
                            label={t.accept}
                            size="sm"
                            busy={busy}
                            onPress={() => onAnswer(true)}
                            testID={`request-accept-${slug}`}
                        />
                        <Button
                            label={t.decline}
                            kind="outline"
                            size="sm"
                            disabled={busy}
                            onPress={() => onAnswer(false)}
                            testID={`request-decline-${slug}`}
                        />
                    </>
                ) : (
                    <Button
                        label={t.cancel}
                        kind="outline"
                        size="sm"
                        busy={busy}
                        onPress={() => onAnswer(false)}
                        testID={`request-cancel-${slug}`}
                    />
                )}
            </View>
        </Motion>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    gap: { gap: SPACE.md, marginTop: SPACE.md },
    body: { fontFamily: FONT.sans500, fontSize: 14, lineHeight: 21, color: COLOR.ink2 },
    list: { gap: SPACE.xs, marginTop: SPACE.md },
    empty: {
        gap: SPACE.sm,
        padding: 18,
        marginTop: SPACE.md,
        borderRadius: RADIUS.panel,
        backgroundColor: COLOR.wash,
    },
    block: { gap: SPACE.sm, marginTop: SPACE.lg },
    row: { backgroundColor: COLOR.wash, borderRadius: RADIUS.card, padding: 12, gap: 10 },
    rowTop: { flexDirection: "row", alignItems: "center", gap: 12 },
    name: { fontFamily: FONT.sans700, fontSize: 15, color: COLOR.ink },
    detail: { fontFamily: FONT.sans500, fontSize: 12.5, color: COLOR.muted },
    actions: { flexDirection: "row", gap: SPACE.sm },
});
