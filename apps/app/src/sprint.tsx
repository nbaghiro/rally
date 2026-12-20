import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { WRONG_LOCK_MS, pressKey, type Key } from "@rally/rules/keypad";
import { questionText } from "@rally/rules/sprint";

import { copy } from "./copy.ts";
import type { MatchSession } from "./duel.tsx";
import { secondsText, sprintTarget, type MatchView } from "./match.ts";
import { Motion } from "./motion.tsx";
import { usePrefs } from "./prefs.ts";
import { Text } from "./text.tsx";
import { AnswerField, COLOR, ComboPill, FONT, Keypad, Lanes, SPACE, feedback } from "./ui.tsx";

/**
 * Sprint (product.md 2.4): both lanes of slanted bars, the combo pill and your last answer, the
 * question sliding in from the right, the answer box and the keypad. The answer submits the moment
 * it's right; a wrong one locks the keypad for a second, and after three on one question the
 * answer shows for a second and the next question comes.
 */

const FIRST_HINT_MS = 3000;
const CORRECT_FLASH_MS = 260;

export function SprintBoard({
    session,
    view,
    now,
    enabled,
    them,
    hint,
}: {
    session: MatchSession;
    view: MatchView;
    now: number;
    enabled: boolean;
    them: number;
    hint: boolean;
}) {
    const { keypad } = usePrefs();
    const sprint = view.sprint;
    const question = sprint.questions[sprint.idx];
    // Typing belongs to one question, so a new question starts with an empty field.
    const [entry, setEntry] = useState({ idx: -1, typed: "" });
    const typed = entry.idx === question?.idx ? entry.typed : "";
    const setTyped = (next: string) => setEntry({ idx: question?.idx ?? -1, typed: next });
    const [flash, setFlash] = useState<{ value: string; state: "correct" | "wrong" } | null>(null);
    const [wrongs, setWrongs] = useState(0);
    const shownAt = useRef(0);
    const firstKey = useRef<number | null>(null);
    const lastKey = useRef<number | null>(null);
    const intervals = useRef<number[]>([]);
    const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const startLocal = view.startAt === null ? 0 : session.socket.toLocal(view.startAt);
    const missed = sprint.missed;
    const locked = now < sprint.lockedUntil;

    // A new question: its clock starts when it can first be answered.
    useEffect(() => {
        shownAt.current = Math.max(Date.now(), startLocal, sprint.lockedUntil);
        firstKey.current = null;
        lastKey.current = null;
        intervals.current = [];
        // Only a new question index restarts the clock.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [question?.idx, startLocal]);

    // After a miss, the next question comes once the answer has been shown.
    useEffect(() => {
        if (!missed) return;
        const wait = Math.max(0, missed.until - Date.now());
        const timer = setTimeout(
            () => session.dispatch({ type: "local:advance", idx: missed.idx }),
            wait,
        );
        return () => clearTimeout(timer);
    }, [missed, session]);

    useEffect(
        () => () => {
            if (flashTimer.current) clearTimeout(flashTimer.current);
        },
        [],
    );

    const showFlash = (value: string, state: "correct" | "wrong", ms: number) => {
        if (flashTimer.current) clearTimeout(flashTimer.current);
        setFlash({ value, state });
        flashTimer.current = setTimeout(() => setFlash(null), ms);
    };

    const negative = Object.values(sprint.questions).some((q) => q.answer < 0);

    const onKey = (key: Key) => {
        if (!enabled || !question || missed) return;
        const at = Date.now();
        if (key !== "backspace" && key !== "minus") {
            if (firstKey.current === null) firstKey.current = at - shownAt.current;
            if (lastKey.current !== null) {
                intervals.current = [...intervals.current, at - lastKey.current].slice(-16);
            }
            lastKey.current = at;
        }
        const press = pressKey(
            { typed, lockedUntil: sprint.lockedUntil },
            key,
            question.answer,
            at,
            negative,
        );
        if (press.result === null) {
            setTyped(press.state.typed);
            if (flash?.state === "correct") setFlash(null);
            return;
        }
        const elapsed = Math.max(0, at - shownAt.current);
        const value = press.value as number;
        session.send({
            type: "answer",
            idx: question.idx,
            value,
            elapsed,
            firstKey: Math.max(0, firstKey.current ?? elapsed),
            keys: intervals.current,
        });
        setTyped("");
        if (press.result === "correct") {
            feedback.correct();
            showFlash(String(value), "correct", CORRECT_FLASH_MS);
            session.dispatch({ type: "local:correct", idx: question.idx, ms: elapsed });
        } else {
            feedback.wrong();
            setWrongs((n) => n + 1);
            showFlash(String(value), "wrong", WRONG_LOCK_MS);
            session.dispatch({
                type: "local:wrong",
                idx: question.idx,
                at,
                lockMs: WRONG_LOCK_MS,
            });
            firstKey.current = null;
            lastKey.current = null;
            intervals.current = [];
        }
    };

    const target = sprintTarget(view.settings) ?? 20;
    const lastQuestion = sprint.last ? sprint.questions[sprint.last.idx] : undefined;
    const comboLabel =
        sprint.combo > 1
            ? copy.sprint.combo(sprint.combo)
            : sprint.attempts > 0
              ? copy.sprint.comboReset
              : copy.sprint.comboNone;
    const showHint = hint && sprint.idx === 0 && now - startLocal < FIRST_HINT_MS;
    const field = missed
        ? { value: String(missed.answer), state: "wrong" as const }
        : flash
          ? flash
          : { value: typed, state: "typing" as const };
    const line = missed
        ? copy.sprint.answerWas(missed.answer)
        : locked
          ? copy.sprint.locked
          : showHint
            ? copy.sprint.firstHint
            : copy.sprint.hint;

    return (
        <View style={styles.board} testID="sprint-board">
            <Lanes
                you={Math.min(target, view.scores[view.you] ?? 0)}
                them={Math.min(target, view.scores[them] ?? 0)}
                total={target}
            />
            <View style={styles.feed}>
                <ComboPill count={sprint.combo} label={comboLabel} />
                {sprint.last && lastQuestion ? (
                    <Text style={styles.last} testID="sprint-last">
                        {copy.sprint.last(
                            questionText(lastQuestion),
                            lastQuestion.answer,
                            secondsText(sprint.last.ms),
                        )}
                    </Text>
                ) : null}
            </View>
            <View style={styles.question}>
                {question ? (
                    <Motion name="zoomin" replay={question.idx}>
                        <Text
                            style={[styles.expr, keypad.size === "large" && styles.exprLarge]}
                            testID="sprint-question"
                            accessibilityLabel={copy.sprint.questionLabel(questionText(question))}
                        >
                            {questionText(question)}
                        </Text>
                    </Motion>
                ) : (
                    <Text style={styles.waiting}>{copy.sprint.waiting}</Text>
                )}
                <View style={styles.answer}>
                    <AnswerField
                        value={field.value}
                        state={field.state}
                        wrongCount={wrongs}
                        large={keypad.size === "large"}
                    />
                </View>
                <Text
                    style={[styles.hint, (locked || missed) && styles.hintLock]}
                    accessibilityLiveRegion="polite"
                    testID="sprint-hint"
                >
                    {line}
                </Text>
            </View>
            <Keypad onKey={onKey} locked={locked || !enabled || !!missed} minus={negative} />
        </View>
    );
}

const styles = StyleSheet.create({
    board: { flex: 1 },
    feed: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        paddingHorizontal: SPACE.lg,
        paddingTop: SPACE.md,
        minHeight: 44,
    },
    last: { fontFamily: FONT.mono400, fontSize: 11, color: COLOR.muted },
    question: { flex: 1, alignItems: "center", justifyContent: "center", overflow: "hidden" },
    expr: {
        fontFamily: FONT.display800,
        fontSize: 64,
        lineHeight: 70,
        letterSpacing: -1.9,
        color: COLOR.ink,
        fontVariant: ["tabular-nums"],
    },
    exprLarge: { fontSize: 76, lineHeight: 84 },
    waiting: { fontFamily: FONT.sans600, fontSize: 15, color: COLOR.muted },
    answer: { marginTop: 16 },
    hint: {
        fontFamily: FONT.sans500,
        fontSize: 11.5,
        color: COLOR.muted,
        marginTop: 10,
        textAlign: "center",
    },
    hintLock: { fontFamily: FONT.sans700, color: COLOR.ink },
});
