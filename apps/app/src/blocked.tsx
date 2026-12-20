import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import type { PlayerCard } from "@rally/contract/primitives";

import { api } from "./api.ts";
import { copy } from "./copy.ts";
import { longDate } from "./pro-card.tsx";
import { Text } from "./text.tsx";
import { Avatar, Button, COLOR, Notice, Row, Screen, Skeleton, SPACE, TYPE } from "./ui.tsx";

const t = copy.blocked;

type Block = { player: PlayerCard; at: string };

/**
 * Blocked players (product.md 4.1 and 5.3): who you've blocked, with Unblock. A blocked player
 * can't challenge you, ask to be friends or be matched with you, and isn't told.
 */
export function Blocked() {
    const [blocks, setBlocks] = useState<Block[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const [problem, setProblem] = useState<string | null>(null);

    const load = useCallback(() => {
        api("GET /v1/blocks")
            .then((reply) => setBlocks(reply.blocks))
            .catch(() => setFailed(true));
    }, []);

    useEffect(() => {
        load();
    }, [load]);

    const unblock = async (playerId: string) => {
        setBusy(playerId);
        setProblem(null);
        try {
            await api("DELETE /v1/blocks/:playerId", { params: { playerId } });
            setBlocks((list) => list?.filter((b) => b.player.id !== playerId) ?? null);
        } catch {
            setProblem(t.failed);
        } finally {
            setBusy(null);
        }
    };

    return (
        <Screen title={t.title} back padded testID="blocked-screen">
            <Text style={styles.line}>{t.line}</Text>
            {problem ? <Notice text={problem} /> : null}
            <View style={styles.list}>
                {failed ? (
                    <View style={styles.gap}>
                        <Notice tone="info" text={t.loadFailed} />
                        <Button
                            kind="outline"
                            size="md"
                            label={t.retry}
                            onPress={() => {
                                setFailed(false);
                                load();
                            }}
                        />
                    </View>
                ) : blocks === null ? (
                    <View style={styles.gap}>
                        <Skeleton height={56} />
                        <Skeleton height={56} />
                    </View>
                ) : blocks.length === 0 ? (
                    <Text style={styles.muted} testID="blocked-empty">
                        {t.empty}
                    </Text>
                ) : (
                    blocks.map((block, index) => {
                        const name = block.player.username ?? copy.daily.deleted;
                        return (
                            <Row
                                key={block.player.id}
                                label={name}
                                detail={t.since(longDate(block.at))}
                                icon={<Avatar name={name} size={36} />}
                                right={
                                    <Button
                                        label={t.unblock}
                                        kind="outline"
                                        size="sm"
                                        busy={busy === block.player.id}
                                        disabled={busy !== null}
                                        onPress={() => {
                                            unblock(block.player.id).catch(() => undefined);
                                        }}
                                        accessibilityHint={t.unblockLabel(name)}
                                        testID={`blocked-unblock-${index}`}
                                    />
                                }
                                last={index === blocks.length - 1}
                            />
                        );
                    })
                )}
            </View>
        </Screen>
    );
}

const styles = StyleSheet.create({
    line: { ...TYPE.body, color: COLOR.ink2 },
    muted: { ...TYPE.body, color: COLOR.muted },
    list: { marginTop: SPACE.lg },
    gap: { gap: SPACE.sm },
});
