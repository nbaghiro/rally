import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { pressKey, type Key } from "@rally/rules/keypad";

import { copy } from "./copy.ts";
import { seatName, type MatchSession } from "./duel.tsx";
import { secondsText, type MatchView, type RecallSequence } from "./match.ts";
import { Motion } from "./motion.tsx";
import { usePrefs } from "./prefs.ts";
import { Text } from "./text.tsx";
import {
    AnswerField,
    COLOR,
    FONT,
    HATCH,
    Keypad,
    Label,
    SPACE,
    Stripes,
    feedback,
    useYou,
    overhang,
} from "./ui.tsx";

/**
 * Recall (product.md 2.6): numbers flash one at a time in a large area, then both players type the
 * sum within 8 seconds, with one try. The whole sequence arrives ahead with a server start time,
 * and each flash is scheduled against the synced clock so both players see it at the same moment.
 * Under reduced motion the flashes stay; only their slide is dropped.
 */

type Flash = { index: number; visible: boolean; done: boolean };

function flashAt(seq: RecallSequence, start: number, at: number): Flash {
    const slot = seq.flashMs + seq.blankMs;
    const into = at - start;
    if (into < 0) return { index: -1, visible: false, done: false };
    const index = Math.floor(into / slot);
    if (index >= seq.numbers.length) return { index, visible: false, done: true };
    return { index, visible: into - index * slot < seq.flashMs, done: false };
}

/** Re-renders exactly at each flash's start and end, not on a coarse tick. */
function useFlash(seq: RecallSequence | null, start: number): Flash {
    const [flash, setFlash] = useState<Flash>({ index: -1, visible: false, done: false });
    useEffect(() => {
        if (!seq) return;
        let timer: ReturnType<typeof setTimeout> | null = null;
        const slot = seq.flashMs + seq.blankMs;
        const tick = () => {
            const at = Date.now();
            const next = flashAt(seq, start, at);
            setFlash(next);
            if (next.done) return;
            const into = at - start;
            const boundary =
                into < 0
                    ? start
                    : next.visible
                      ? start + next.index * slot + seq.flashMs
                      : start + (next.index + 1) * slot;
            timer = setTimeout(tick, Math.max(0, boundary - Date.now()));
        };
        tick();
        return () => {
            if (timer) clearTimeout(timer);
        };
    }, [seq, start]);
    return flash;
}

export function RecallBoard({
    session,
    view,
    now,
    enabled,
    them,
}: {
    session: MatchSession;
    view: MatchView;
    now: number;
    enabled: boolean;
    them: number;
}) {
    const { keypad } = usePrefs();
    const seq = view.recall.sequence;
    const start = seq ? session.socket.toLocal(seq.startsAt) : 0;
    const flash = useFlash(seq, start);
    // Typing belongs to one sequence, so a new round starts with an empty field.
    const seqKey = seq ? `${seq.round}:${seq.startsAt}` : "";
    const [entry, setEntry] = useState<{
        key: string;
        typed: string;
        state: "typing" | "correct" | "wrong";
    }>({ key: "", typed: "", state: "typing" });
    const typed = entry.key === seqKey ? entry.typed : "";
    const state = entry.key === seqKey ? entry.state : "typing";
    const opened = useRef(0);
    const firstKey = useRef<number | null>(null);
    const lastKey = useRef<number | null>(null);
    const intervals = useRef<number[]>([]);

    useEffect(() => {
        firstKey.current = null;
        lastKey.current = null;
        intervals.current = [];
    }, [seqKey]);

    useEffect(() => {
        if (flash.done && seq) {
            opened.current = start + seq.numbers.length * (seq.flashMs + seq.blankMs);
        }
    }, [flash.done, seq, start]);

    const sum = seq ? seq.numbers.reduce((total, n) => total + n, 0) : 0;
    const answerBy = seq ? session.socket.toLocal(seq.answerBy) : 0;
    const end = view.recall.ends.find((e) => e.round === seq?.round);
    const answering =
        !!seq && flash.done && !view.recall.answered && !end && now < answerBy && enabled;

    const onKey = (key: Key) => {
        if (!answering || !seq) return;
        const at = Date.now();
        if (key !== "backspace" && key !== "minus") {
            if (firstKey.current === null) firstKey.current = at - opened.current;
            if (lastKey.current !== null) {
                intervals.current = [...intervals.current, at - lastKey.current].slice(-16);
            }
            lastKey.current = at;
        }
        const press = pressKey({ typed, lockedUntil: 0 }, key, sum, at, false);
        if (press.result === null) {
            setEntry({ key: seqKey, typed: press.state.typed, state: "typing" });
            return;
        }
        const value = press.value as number;
        const elapsed = Math.max(0, at - opened.current);
        session.send({
            type: "sum",
            round: seq.round,
            value,
            elapsed,
            firstKey: Math.max(0, firstKey.current ?? elapsed),
            keys: intervals.current,
        });
        const correct = press.result === "correct";
        session.dispatch({ type: "local:sum", round: seq.round, correct, ms: elapsed });
        setEntry({ key: seqKey, typed: String(value), state: correct ? "correct" : "wrong" });
        if (correct) feedback.correct();
        else feedback.wrong();
    };

    const youAlive = view.recall.alive.length === 0 || view.recall.alive.includes(view.you);
    const themAlive = view.recall.alive.length === 0 || view.recall.alive.includes(them);
    const line = !seq
        ? copy.recall.waiting
        : !flash.done
          ? copy.recall.watch(seq.numbers.length)
          : end
            ? endLine(end, view, them)
            : view.recall.answered
              ? copy.recall.waitingFor(seatName(view.seats[them]))
              : now >= answerBy
                ? copy.recall.outOfTime
                : copy.recall.typeSum;
    const shown = flash.visible && seq ? seq.numbers[flash.index] : null;

    return (
        <View style={styles.board} testID="recall-board">
            <View style={styles.head}>
                <Label>
                    {seq
                        ? copy.recall.roundLine(seq.round + 1, seq.numbers.length, seq.level > 0)
                        : copy.recall.getReady}
                </Label>
            </View>
            <View style={styles.markers}>
                <Markers
                    label={copy.duel.you}
                    count={view.scores[view.you] ?? 0}
                    alive={youAlive}
                    side="you"
                />
                <Markers
                    label={seatName(view.seats[them])}
                    count={view.scores[them] ?? 0}
                    alive={themAlive}
                    side="them"
                />
            </View>
            <View style={styles.stage} testID="recall-stage">
                {shown !== null && shown !== undefined ? (
                    <Motion key={flash.index} name="zoomin" distance={40}>
                        <Text style={styles.number} testID="recall-number">
                            {shown}
                        </Text>
                    </Motion>
                ) : flash.done && seq ? (
                    <View style={styles.answer}>
                        <AnswerField
                            value={end && state === "typing" ? "" : typed}
                            state={state}
                            wrongCount={state === "wrong" ? 1 : 0}
                            large={keypad.size === "large"}
                            caret={answering}
                        />
                    </View>
                ) : null}
                <Text style={styles.line} accessibilityLiveRegion="polite" testID="recall-line">
                    {line}
                </Text>
                {end ? (
                    <Text style={styles.sequence}>
                        {copy.recall.sequence(end.numbers.join(" + "), end.sum)}
                    </Text>
                ) : null}
            </View>
            <Keypad onKey={onKey} locked={!answering} />
        </View>
    );
}

function endLine(
    end: NonNullable<MatchView["recall"]["ends"][number]>,
    view: MatchView,
    them: number,
): string {
    const mine = end.seats.find((s) => s.seat === view.you);
    const theirs = end.seats.find((s) => s.seat === them);
    if (end.replay) return copy.recall.replay;
    if (mine?.correct && theirs?.correct) {
        return copy.recall.bothRight(
            mine.ms === null ? null : secondsText(mine.ms),
            theirs.ms === null ? null : secondsText(theirs.ms),
        );
    }
    if (mine?.correct) return copy.recall.youSurvived;
    if (theirs?.correct) return copy.recall.theySurvived(seatName(view.seats[them]));
    return copy.recall.bothMissed;
}

/** Survival markers: one slanted bar per round a player got right. */
function Markers({
    label,
    count,
    alive,
    side,
}: {
    label: string;
    count: number;
    alive: boolean;
    side: "you" | "them";
}) {
    const you = useYou();
    const shown = Math.min(20, Math.max(count, 0));
    return (
        <View
            style={styles.markerRow}
            accessible
            accessibilityLabel={copy.recall.markersLabel(label, count, alive)}
        >
            <Text style={[styles.markerName, !alive && styles.out]} numberOfLines={1}>
                {label}
            </Text>
            <View style={styles.markerBars}>
                {Array.from({ length: Math.max(shown, 1) }, (_, i) =>
                    i < shown ? (
                        <View
                            key={i}
                            style={[
                                styles.marker,
                                side === "you" ? { backgroundColor: you.you } : styles.markerThem,
                            ]}
                        >
                            {side === "them" ? <Stripes bands={HATCH} /> : null}
                        </View>
                    ) : (
                        <View key={i} style={[styles.marker, styles.markerEmpty]} />
                    ),
                )}
            </View>
            <Text style={styles.markerCount}>{count}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    board: { flex: 1 },
    head: { paddingHorizontal: SPACE.lg, paddingTop: SPACE.md },
    markers: { paddingHorizontal: SPACE.lg, paddingTop: SPACE.sm, gap: 6 },
    markerRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    markerName: { width: 76, fontFamily: FONT.sans600, fontSize: 12, color: COLOR.ink2 },
    out: { color: COLOR.muted, textDecorationLine: "line-through" },
    markerBars: { flex: 1, flexDirection: "row", gap: 3 },
    marker: {
        width: 12,
        height: 8,
        overflow: "hidden",
        transform: [{ skewX: "-24deg" }],
    },
    markerThem: { backgroundColor: COLOR.ink },
    markerEmpty: { backgroundColor: COLOR.wash2 },
    markerCount: { fontFamily: FONT.display800, fontSize: 16, color: COLOR.ink, minWidth: 20 },
    stage: { flex: 1, alignItems: "center", justifyContent: "center", overflow: "hidden" },
    number: {
        fontFamily: FONT.display900,
        fontSize: 120,
        ...overhang(120),
        lineHeight: 128,
        letterSpacing: -4,
        color: COLOR.ink,
        fontVariant: ["tabular-nums"],
    },
    answer: { marginBottom: SPACE.sm },
    line: {
        fontFamily: FONT.sans600,
        fontSize: 13,
        color: COLOR.ink2,
        marginTop: 10,
        textAlign: "center",
        paddingHorizontal: SPACE.lg,
    },
    sequence: {
        fontFamily: FONT.sans500,
        fontSize: 12,
        color: COLOR.muted,
        marginTop: 6,
        textAlign: "center",
        paddingHorizontal: SPACE.lg,
    },
});
