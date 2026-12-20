import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { SPRINT_TEMPLATES } from "@rally/rules/sprint";

import { api } from "./api.ts";
import { copy } from "./copy.ts";
import { usePendingDrills, useUntimed } from "./drill.tsx";
import { median, rowsFromRecord, secondsText, type Row as AnswerRow } from "./match.ts";
import { useMyProfile } from "./profile.tsx";
import { playerId } from "./session.ts";
import { Text } from "./text.tsx";
import {
    Banner,
    Button,
    Card,
    COLOR,
    FONT,
    Icon,
    Label,
    Num,
    OpponentBadge,
    RADIUS,
    Row,
    Screen,
    SPACE,
    Toggle,
    TYPE,
} from "./ui.tsx";

/**
 * Practice (product.md 2.13): the suggested drill, racing a pace line at a chosen rating, and every
 * drill by topic. Nothing here changes a rating, and every drill runs offline. The suggestion is
 * your slowest question type over your recent rated Sprint duels, once it has 15 right answers.
 */

const SUGGEST_MIN = 15;
const STEP = 100;
const LOWEST = 800;
const HIGHEST = 2400;

type Suggestion = { template: number; ms: number; others: number } | null;

const memory: { player: string | null; suggestion: Suggestion | undefined } = {
    player: null,
    suggestion: undefined,
};

/** The slowest question type with at least 15 right answers, against the median of the rest. */
export function suggestTemplate(rows: readonly AnswerRow[]): Suggestion {
    const byTemplate = new Map<number, number[]>();
    for (const row of rows) {
        if (row.ms === null || row.template === null) continue;
        byTemplate.set(row.template, [...(byTemplate.get(row.template) ?? []), row.ms]);
    }
    let worst: { template: number; ms: number } | null = null;
    for (const [template, times] of byTemplate) {
        if (times.length < SUGGEST_MIN) continue;
        const ms = median(times) as number;
        if (!worst || ms > worst.ms) worst = { template, ms };
    }
    if (!worst) return null;
    const slowest = worst.template;
    const others = median(
        rows.flatMap((r) =>
            r.ms !== null && r.template !== null && r.template !== slowest ? [r.ms] : [],
        ),
    );
    if (others === null || worst.ms <= others) return null;
    return { template: worst.template, ms: worst.ms, others };
}

async function loadSuggestion(): Promise<Suggestion> {
    const page = await api("GET /v1/history", {
        query: { mode: "sprint", rated: "true", limit: 8 },
    });
    const records = await Promise.all(
        page.items
            .filter((entry) => entry.openable)
            .map((entry) =>
                api("GET /v1/matches/:id", { params: { id: entry.matchId } }).catch(() => null),
            ),
    );
    const rows: AnswerRow[] = [];
    for (const record of records) {
        if (!record || record.you === null) continue;
        rows.push(...(rowsFromRecord(record)[record.you] ?? []));
    }
    return suggestTemplate(rows);
}

function templateName(id: number): string {
    const name = copy.results.templates[id] ?? "";
    return name.charAt(0).toUpperCase() + name.slice(1);
}

export function Practice() {
    const router = useRouter();
    const { profile } = useMyProfile();
    const pendingCount = usePendingDrills();
    const [untimed, setUntimed] = useUntimed();
    const [suggestion, setSuggestion] = useState<Suggestion | undefined>(() =>
        memory.player === playerId() ? memory.suggestion : undefined,
    );
    const mine = profile?.modes.find((m) => m.mode === "sprint")?.rating ?? 1200;
    const [rating, setRating] = useState<number | null>(null);
    const paceRating = rating ?? Math.round(mine / STEP) * STEP;

    useEffect(() => {
        let live = true;
        loadSuggestion()
            .then((next) => {
                memory.player = playerId();
                memory.suggestion = next;
                if (live) setSuggestion(next);
            })
            .catch(() => {
                if (live) setSuggestion((s) => s ?? null);
            });
        return () => {
            live = false;
        };
    }, []);

    const groups = ["+", "-", "×", "÷"].map((op) => ({
        op,
        templates: SPRINT_TEMPLATES.filter((t) => t.op === op),
    }));

    return (
        <Screen
            title={copy.practice.title}
            right={copy.practice.right}
            back
            testID="practice-screen"
        >
            {pendingCount > 0 ? (
                <Banner
                    tone="wash"
                    text={copy.practice.pending(pendingCount)}
                    testID="practice-pending"
                />
            ) : null}
            <View style={styles.body}>
                <Text style={[TYPE.small, styles.muted]}>{copy.practice.intro}</Text>

                <Card style={styles.drill} testID="practice-suggested">
                    <View style={styles.flex}>
                        <Label>{copy.practice.suggested}</Label>
                        <Text style={styles.drillTitle}>
                            {suggestion
                                ? templateName(suggestion.template)
                                : copy.practice.balanced}
                        </Text>
                        <Text style={styles.drillLine}>
                            {suggestion
                                ? copy.practice.suggestedLine(
                                      secondsText(suggestion.ms),
                                      secondsText(suggestion.others),
                                  )
                                : copy.practice.balancedLine}
                        </Text>
                    </View>
                    <Button
                        kind="ink"
                        size="sm"
                        label={copy.practice.go}
                        onPress={() =>
                            router.push(`/drill/${suggestion ? suggestion.template : "mixed"}`)
                        }
                        testID="practice-suggested-go"
                    />
                </Card>

                <View style={styles.pace} testID="practice-pace">
                    <OpponentBadge kind="pace" />
                    <View style={styles.flex}>
                        <Text style={styles.paceTitle}>{copy.practice.paceTitle}</Text>
                        <Text style={styles.drillLine}>{copy.practice.paceLine(paceRating)}</Text>
                        <View style={styles.stepper}>
                            <StepButton
                                label={copy.pace.lower}
                                sign="−"
                                disabled={paceRating <= LOWEST}
                                onPress={() => setRating(Math.max(LOWEST, paceRating - STEP))}
                                testID="practice-pace-lower"
                            />
                            <Num size={22} testID="practice-pace-rating">
                                {paceRating}
                            </Num>
                            <StepButton
                                label={copy.pace.higher}
                                sign="+"
                                disabled={paceRating >= HIGHEST}
                                onPress={() => setRating(Math.min(HIGHEST, paceRating + STEP))}
                                testID="practice-pace-higher"
                            />
                        </View>
                    </View>
                    <Button
                        kind="ink"
                        size="sm"
                        label={copy.practice.paceRace}
                        onPress={() => router.push(`/pace?mode=sprint&rating=${paceRating}`)}
                        testID="practice-pace-go"
                    />
                </View>

                <Card style={styles.toggle}>
                    <View style={styles.flex}>
                        <Text style={TYPE.bodyStrong}>{copy.practice.untimed}</Text>
                        <Text style={styles.drillLine}>{copy.practice.untimedLine}</Text>
                    </View>
                    <Toggle
                        value={untimed}
                        onChange={setUntimed}
                        label={copy.practice.untimed}
                        testID="practice-untimed"
                    />
                </Card>

                <Label style={styles.section}>{copy.practice.topics}</Label>
                <Row
                    label={copy.practice.mixed}
                    detail={copy.practice.mixedLine}
                    onPress={() => router.push("/drill/mixed")}
                    testID="practice-mixed"
                />
                {groups.map((group) => (
                    <View key={group.op}>
                        <Text style={styles.group}>{copy.practice.groups[group.op]}</Text>
                        {group.templates.map((t, i) => (
                            <Row
                                key={t.id}
                                label={templateName(t.id)}
                                detail={copy.practice.templateLine}
                                onPress={() => router.push(`/drill/${t.id}`)}
                                last={i === group.templates.length - 1}
                                testID={`practice-template-${t.id}`}
                            />
                        ))}
                    </View>
                ))}
                <Text style={styles.group}>{copy.practice.other}</Text>
                <Row
                    label={copy.practice.reach}
                    detail={copy.practice.reachLine}
                    onPress={() => router.push("/drill/reach")}
                    testID="practice-reach"
                />
                <Row
                    label={copy.practice.recall}
                    detail={copy.practice.recallLine}
                    onPress={() => router.push("/drill/recall")}
                    last
                    testID="practice-recall"
                />
            </View>
        </Screen>
    );
}

function StepButton({
    label,
    sign,
    disabled,
    onPress,
    testID,
}: {
    label: string;
    sign: string;
    disabled: boolean;
    onPress: () => void;
    testID: string;
}) {
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled }}
            disabled={disabled}
            onPress={onPress}
            hitSlop={8}
            style={({ pressed }) => [
                styles.step,
                disabled && styles.off,
                pressed && styles.pressed,
            ]}
            testID={testID}
        >
            {sign === "+" ? (
                <Icon name="plus" size={18} color={COLOR.ink} />
            ) : (
                <Text style={styles.stepText}>{sign}</Text>
            )}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    body: { paddingHorizontal: 16, gap: SPACE.md },
    flex: { flex: 1 },
    muted: { color: COLOR.muted },
    drill: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
    drillTitle: { fontFamily: FONT.sans700, fontSize: 13.5, color: COLOR.ink, marginTop: 2 },
    drillLine: { fontFamily: FONT.sans500, fontSize: 12.5, lineHeight: 17, color: COLOR.ink2 },
    pace: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        padding: 16,
        borderRadius: RADIUS.card,
        borderWidth: 2,
        borderColor: COLOR.ink,
        backgroundColor: COLOR.white,
    },
    paceTitle: { fontFamily: FONT.sans700, fontSize: 14, color: COLOR.ink },
    stepper: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: SPACE.sm },
    step: {
        width: 32,
        height: 32,
        borderRadius: RADIUS.key,
        borderWidth: 1.5,
        borderColor: COLOR.line,
        alignItems: "center",
        justifyContent: "center",
    },
    stepText: { fontFamily: FONT.sans700, fontSize: 20, lineHeight: 22, color: COLOR.ink },
    off: { opacity: 0.35 },
    pressed: { opacity: 0.6 },
    toggle: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
    section: { marginTop: SPACE.sm },
    group: {
        fontFamily: FONT.display800,
        fontSize: 18,
        letterSpacing: -0.5,
        color: COLOR.ink,
        marginTop: SPACE.md,
    },
});
