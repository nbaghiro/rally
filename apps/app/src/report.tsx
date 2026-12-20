import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { ReportReason } from "@rally/contract/reports";

import { track } from "./analytics.ts";
import { api, errorCode } from "./api.ts";
import { copy } from "./copy.ts";
import { Motion } from "./motion.tsx";
import { Text } from "./text.tsx";
import {
    Button,
    COLOR,
    feedback,
    Field,
    FONT,
    Icon,
    Notice,
    Panel,
    RADIUS,
    Screen,
    SPACE,
    Toggle,
    TYPE,
    useYou,
} from "./ui.tsx";

const t = copy.report;
const REASONS: readonly ReportReason[] = ["cheating", "username", "harassment", "other"];

export async function blockPlayer(playerId: string): Promise<void> {
    await api("POST /v1/blocks", { body: { playerId } });
}

/**
 * Report a player (product.md 5.3), opened as a sheet from a profile, a result or a room with
 * `?player=<id>&name=<username>` and `&match=<id>` when it is about a duel. The reason picks the
 * queue, a note is needed only for "something else", and blocking can go with it.
 */
export function Report() {
    const router = useRouter();
    const params = useLocalSearchParams<{ player?: string; name?: string; match?: string }>();
    const playerId = params.player ?? null;
    const name = params.name ?? null;
    const matchId = params.match ?? null;
    const [reason, setReason] = useState<ReportReason | null>(null);
    const [note, setNote] = useState("");
    const [block, setBlock] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const [noteProblem, setNoteProblem] = useState<string | null>(null);
    const [sent, setSent] = useState<{ blocked: boolean } | null>(null);
    const who = name ?? copy.daily.deleted;

    const close = () => (router.canGoBack() ? router.back() : router.replace("/"));

    if (!playerId) {
        return (
            <Screen title={t.title} back padded testID="report-screen">
                <Notice text={t.missing} />
            </Screen>
        );
    }

    if (sent) {
        return (
            <Screen header={<SheetTitle text={t.title} />} padded testID="report-screen">
                <Motion name="flip" distance={16}>
                    <Panel tone="ink" style={styles.sent} testID="report-sent">
                        <View style={styles.check}>
                            <Icon name="check" size={22} color={COLOR.ink} />
                        </View>
                        <Text style={styles.sentTitle} accessibilityRole="header">
                            {t.sentTitle}
                        </Text>
                        <Text style={styles.sentBody}>{t.sentBody}</Text>
                        {sent.blocked ? (
                            <Text style={styles.sentBody}>{t.sentBlocked(who)}</Text>
                        ) : null}
                    </Panel>
                </Motion>
                <View style={styles.footer}>
                    <Button label={t.done} kind="ink" onPress={close} testID="report-done" />
                </View>
            </Screen>
        );
    }

    const send = async () => {
        if (!reason) return;
        const trimmed = note.trim();
        if (reason === "other" && trimmed.length === 0) {
            setNoteProblem(t.noteNeeded);
            return;
        }
        setBusy(true);
        setProblem(null);
        try {
            await api("POST /v1/reports", {
                body: {
                    subjectId: playerId,
                    reason,
                    ...(matchId ? { matchId } : {}),
                    ...(trimmed ? { note: trimmed } : {}),
                },
            });
            let blocked = false;
            if (block) {
                blocked = await blockPlayer(playerId)
                    .then(() => true)
                    .catch(() => false);
            }
            track("report_sent", { reason, match: matchId !== null, block: blocked });
            feedback.tap();
            setSent({ blocked });
        } catch (error) {
            setProblem(errorCode(error) === "report_limit" ? t.limit : t.failed);
        } finally {
            setBusy(false);
        }
    };

    return (
        <Screen
            header={<SheetTitle text={name ? t.titleFor(name) : t.title} />}
            right={
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={copy.kit.close}
                    onPress={close}
                    hitSlop={10}
                    testID="report-close"
                >
                    <Icon name="close" size={22} color={COLOR.ink} />
                </Pressable>
            }
            padded
            testID="report-screen"
        >
            <Text style={styles.line}>{t.line}</Text>
            <Text style={styles.label}>{t.reasonLabel}</Text>
            <View style={styles.reasons} accessibilityRole="radiogroup">
                {REASONS.map((key, index) => (
                    <ReasonRow
                        key={key}
                        reason={key}
                        index={index}
                        selected={reason === key}
                        onPress={() => {
                            setReason(key);
                            setNoteProblem(null);
                        }}
                    />
                ))}
            </View>
            {matchId ? <Text style={styles.small}>{t.withMatch}</Text> : null}
            {reason ? (
                <View style={styles.form}>
                    <Field
                        label={reason === "other" ? t.note : t.noteOptional}
                        placeholder={t.notePlaceholder}
                        value={note}
                        onChangeText={(text) => {
                            setNote(text);
                            setNoteProblem(null);
                        }}
                        multiline
                        maxLength={500}
                        problem={noteProblem}
                        testID="report-note"
                    />
                    <View style={styles.blockRow}>
                        <View style={styles.flex}>
                            <Text style={styles.blockLabel}>{t.alsoBlock(who)}</Text>
                            <Text style={styles.small}>{t.alsoBlockHelp}</Text>
                        </View>
                        <Toggle
                            value={block}
                            onChange={setBlock}
                            label={t.alsoBlock(who)}
                            testID="report-block"
                        />
                    </View>
                </View>
            ) : null}
            {problem ? <Notice text={problem} /> : null}
            <View style={styles.footer}>
                <Button
                    label={busy ? t.sending : t.send}
                    busy={busy}
                    disabled={!reason || busy}
                    onPress={() => {
                        send().catch(() => undefined);
                    }}
                    testID="report-send"
                />
            </View>
        </Screen>
    );
}

/** The sheet's title, with room above it because a sheet has no top inset to sit under. */
function SheetTitle({ text }: { text: string }) {
    return (
        <Text style={[TYPE.title, styles.sheetTitle]} accessibilityRole="header" numberOfLines={1}>
            {text}
        </Text>
    );
}

function ReasonRow({
    reason,
    index,
    selected,
    onPress,
}: {
    reason: ReportReason;
    index: number;
    selected: boolean;
    onPress: () => void;
}) {
    const you = useYou();
    return (
        <Motion name="segin" delay={index * 50} distance={8} duration={320}>
            <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={t.reasons[reason]}
                accessibilityHint={t.reasonHelp[reason]}
                onPress={() => {
                    feedback.tap();
                    onPress();
                }}
                style={({ pressed }) => [
                    styles.reason,
                    selected ? { borderColor: you.you, backgroundColor: you.youTint } : null,
                    pressed && styles.pressed,
                ]}
                testID={`report-reason-${reason}`}
            >
                <View style={[styles.radio, selected ? { borderColor: you.you } : null]}>
                    {selected ? (
                        <View style={[styles.radioDot, { backgroundColor: you.you }]} />
                    ) : null}
                </View>
                <View style={styles.flex}>
                    <Text style={styles.reasonName}>{t.reasons[reason]}</Text>
                    <Text style={styles.small}>{t.reasonHelp[reason]}</Text>
                </View>
            </Pressable>
        </Motion>
    );
}

/**
 * Report and Block for another player, as quiet actions under a profile or a result. Blocking
 * asks first, inline, and the other player isn't told.
 */
export function ReportActions({
    playerId,
    name,
    matchId,
    onBlocked,
}: {
    playerId: string;
    name: string;
    matchId?: string | null;
    onBlocked?: () => void;
}) {
    const router = useRouter();
    const [confirming, setConfirming] = useState(false);
    const [busy, setBusy] = useState(false);
    const [state, setState] = useState<"blocked" | "failed" | null>(null);
    const report = () => {
        const query = new URLSearchParams({ player: playerId, name });
        if (matchId) query.set("match", matchId);
        router.push(`/report?${query.toString()}`);
    };
    const block = async () => {
        setBusy(true);
        try {
            await blockPlayer(playerId);
            setState("blocked");
            setConfirming(false);
            onBlocked?.();
        } catch {
            setState("failed");
        } finally {
            setBusy(false);
        }
    };
    return (
        <View style={styles.actions} testID="report-actions">
            {state === "blocked" ? (
                <Notice tone="info" text={t.blockDone(name)} />
            ) : confirming ? (
                <View style={styles.confirm} testID="block-confirm">
                    <Text style={styles.confirmText}>{t.blockConfirm(name)}</Text>
                    {state === "failed" ? <Notice text={t.blockFailed} /> : null}
                    <View style={styles.confirmButtons}>
                        <Button
                            label={t.blockYes}
                            kind="ink"
                            size="sm"
                            busy={busy}
                            onPress={() => {
                                block().catch(() => undefined);
                            }}
                            testID="block-yes"
                        />
                        <Button
                            label={t.blockNo}
                            kind="quiet"
                            size="sm"
                            onPress={() => {
                                setConfirming(false);
                                setState(null);
                            }}
                            testID="block-no"
                        />
                    </View>
                </View>
            ) : (
                <View style={styles.links}>
                    <Button
                        label={t.open(name)}
                        kind="quiet"
                        size="sm"
                        onPress={report}
                        testID="report-open"
                    />
                    <Button
                        label={t.block(name)}
                        kind="quiet"
                        size="sm"
                        onPress={() => setConfirming(true)}
                        testID="block-open"
                    />
                </View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    sheetTitle: { flexShrink: 1, paddingTop: SPACE.md },
    line: { ...TYPE.body, color: COLOR.ink2 },
    label: { ...TYPE.label, color: COLOR.muted, marginTop: SPACE.xl, marginBottom: SPACE.sm },
    small: { ...TYPE.small, color: COLOR.muted, fontFamily: FONT.sans500 },
    reasons: { gap: SPACE.sm, marginBottom: SPACE.sm },
    reason: {
        flexDirection: "row",
        gap: SPACE.md,
        alignItems: "center",
        padding: SPACE.md,
        borderRadius: RADIUS.card,
        borderWidth: 2,
        borderColor: COLOR.wash2,
        backgroundColor: COLOR.white,
    },
    reasonName: { ...TYPE.bodyStrong, color: COLOR.ink },
    radio: {
        width: 22,
        height: 22,
        borderRadius: 11,
        borderWidth: 2,
        borderColor: COLOR.ink,
        alignItems: "center",
        justifyContent: "center",
    },
    radioDot: { width: 10, height: 10, borderRadius: 5 },
    pressed: { transform: [{ translateY: 1 }] },
    form: { gap: SPACE.lg, marginTop: SPACE.lg },
    blockRow: { flexDirection: "row", gap: SPACE.md, alignItems: "center" },
    blockLabel: { ...TYPE.bodyStrong, color: COLOR.ink },
    footer: { marginTop: SPACE.xl, marginBottom: SPACE.xl },
    sent: { padding: SPACE.xl, gap: SPACE.sm },
    check: {
        width: 40,
        height: 40,
        borderRadius: RADIUS.tile,
        backgroundColor: COLOR.white,
        alignItems: "center",
        justifyContent: "center",
        transform: [{ skewX: "-8deg" }],
        marginBottom: SPACE.sm,
    },
    sentTitle: { ...TYPE.heading, color: COLOR.white },
    sentBody: { ...TYPE.body, color: COLOR.white, opacity: 0.9 },
    actions: { marginTop: SPACE.md },
    links: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm },
    confirm: {
        gap: SPACE.sm,
        padding: SPACE.md,
        borderRadius: RADIUS.card,
        backgroundColor: COLOR.wash,
    },
    confirmText: { ...TYPE.body, color: COLOR.ink },
    confirmButtons: { flexDirection: "row", gap: SPACE.sm, alignItems: "center" },
});
