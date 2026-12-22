import { randomUUID } from "expo-crypto";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useNetworkState } from "expo-network";
import * as Speech from "expo-speech";
import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
    type ReactNode,
} from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import type { DailyStep } from "@rally/contract/daily";
import type { DrillUpload } from "@rally/contract/drills";
import type { Mode } from "@rally/contract/primitives";
import { pressKey, type Key } from "@rally/rules/keypad";
import { paceTimes, type PaceStat } from "@rally/rules/matchmaking";
import { createRandom } from "@rally/rules/random";
import { REACH_VERSION, reachPuzzle } from "@rally/rules/reach";
import {
    ANSWER_WINDOW_MS,
    BLANK_MS,
    RECALL_VERSION,
    recallBand,
    recallRound,
} from "@rally/rules/recall";
import {
    SPRINT_TEMPLATES,
    SPRINT_VERSION,
    WRONGS_TO_MISS,
    questionText,
    sprintBand,
    sprintStream,
    type Question,
} from "@rally/rules/sprint";

import { track } from "./analytics.ts";
import { api, credentials } from "./api.ts";
import { copy } from "./copy.ts";
import { PuzzleBoard } from "./daily.tsx";
import { useNow } from "./duel.tsx";
import { boardFromPath, clockText, median, secondsText } from "./match.ts";
import { Motion } from "./motion.tsx";
import { usePrefs } from "./prefs.ts";
import { useMyProfile } from "./profile.tsx";
import { FixedType, Text } from "./text.tsx";
import {
    AnswerField,
    Button,
    Card,
    COLOR,
    ComboPill,
    FONT,
    Keypad,
    Label,
    Lane,
    Lanes,
    Notice,
    Num,
    Panel,
    Screen,
    SPACE,
    TimeBar,
    Toggle,
    TYPE,
    feedback,
    useYou,
    overhang,
} from "./ui.tsx";

/**
 * One drill (product.md 2.13): two minutes of one Sprint question type, a mixed Sprint drill, short
 * Reach puzzles or Recall sequences at a fixed length. Solo, unrated and offline: the questions
 * come from the rules package on the device, and the finished drill is uploaded when there's a
 * connection. Sprint drills race a pace line drawn from recorded answers near your rating. This
 * file also holds the solo Sprint engine that five a day and the pace line use.
 */

export const DRILL_MS = 120_000;

// Drills waiting to upload

let pending: DrillUpload[] = [];
let syncing: Promise<void> | null = null;
const pendingListeners = new Set<() => void>();

function emitPending() {
    for (const listener of pendingListeners) listener();
}

/** Sends every finished drill that hasn't gone up yet. Safe to call often. */
export function syncDrills(): Promise<void> {
    if (pending.length === 0 || credentials() === null) return Promise.resolve();
    syncing ??= (async () => {
        try {
            const batch = pending.slice(0, 50);
            await api("POST /v1/drills", { body: { drills: batch } });
            const sent = new Set(batch.map((d) => d.id));
            pending = pending.filter((d) => !sent.has(d.id));
            emitPending();
        } finally {
            syncing = null;
        }
    })();
    return syncing;
}

/** Keeps a finished drill and tries to upload it; true when it reached the server. */
export async function queueDrill(drill: Omit<DrillUpload, "id">): Promise<boolean> {
    const made: DrillUpload = { ...drill, id: randomUUID() };
    pending = [...pending, made];
    emitPending();
    try {
        await syncDrills();
    } catch {
        return false;
    }
    return !pending.some((d) => d.id === made.id);
}

/** How many finished drills are waiting, and an upload whenever the connection is back. */
export function usePendingDrills(): number {
    const count = useSyncExternalStore(
        (listener) => {
            pendingListeners.add(listener);
            return () => {
                pendingListeners.delete(listener);
            };
        },
        () => pending.length,
        () => pending.length,
    );
    const network = useNetworkState();
    const online = network.isConnected !== false && network.isInternetReachable !== false;
    useEffect(() => {
        if (online && count > 0) syncDrills().catch(() => undefined);
    }, [online, count]);
    return count;
}

// Untimed, read aloud

let untimed = false;
const untimedListeners = new Set<() => void>();

export function useUntimed(): [boolean, (on: boolean) => void] {
    const value = useSyncExternalStore(
        (listener) => {
            untimedListeners.add(listener);
            return () => {
                untimedListeners.delete(listener);
            };
        },
        () => untimed,
        () => untimed,
    );
    const set = useCallback((on: boolean) => {
        untimed = on;
        for (const listener of untimedListeners) listener();
    }, []);
    return [value, set];
}

// The pace line

/** Used until there are recorded answers near the rating: a steady 3 seconds a question. */
const STEADY: PaceStat = { median: 3000, spread: 0.25 };
const PACE_RANGE = 150;
const PACE_MIN_ANSWERS = 20;

export type PaceModel = {
    rating: number;
    byTemplate: Map<number, PaceStat>;
    all: PaceStat;
    /** False when there weren't enough recorded answers and the steady pace stands in. */
    recorded: boolean;
};

const paceCache = new Map<number, PaceModel>();

function statOf(times: readonly number[]): PaceStat {
    const logs = times.map((t) => Math.log(Math.max(1, t)));
    const mean = logs.reduce((s, x) => s + x, 0) / logs.length;
    const variance = logs.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, logs.length - 1);
    return { median: median(times) ?? STEADY.median, spread: Math.sqrt(variance) };
}

/**
 * Answer times near a rating, from the recorded Sprint duels the app can read: every seat within
 * 150 points of the rating in your recent rated Sprint matches, by question type. Offline or with
 * too few answers it falls back to the steady pace, and says so on screen.
 */
export async function loadPace(rating: number): Promise<PaceModel> {
    const key = Math.round(rating / 25) * 25;
    const cached = paceCache.get(key);
    if (cached) return cached;
    const times = new Map<number, number[]>();
    try {
        const page = await api("GET /v1/history", {
            query: { mode: "sprint", rated: "true", limit: 8 },
        });
        const records = await Promise.all(
            page.items
                .filter((entry) => entry.openable)
                .slice(0, 6)
                .map((entry) =>
                    api("GET /v1/matches/:id", { params: { id: entry.matchId } }).catch(() => null),
                ),
        );
        for (const record of records) {
            if (!record || record.mode !== "sprint") continue;
            for (const seat of record.seats) {
                if (seat.rating === null || Math.abs(seat.rating - rating) > PACE_RANGE) continue;
                for (const answer of seat.answers) {
                    if (answer.ms === null || answer.ms <= 0) continue;
                    times.set(answer.template, [...(times.get(answer.template) ?? []), answer.ms]);
                }
            }
        }
    } catch {
        // Offline or signed out: the steady pace stands in.
    }
    const every = [...times.values()].flat();
    const recorded = every.length >= PACE_MIN_ANSWERS;
    const byTemplate = new Map<number, PaceStat>();
    if (recorded) {
        for (const [template, list] of times) {
            if (list.length >= 3) byTemplate.set(template, statOf(list));
        }
    }
    const model: PaceModel = {
        rating,
        byTemplate,
        all: recorded ? statOf(every) : STEADY,
        recorded,
    };
    if (recorded) paceCache.set(key, model);
    return model;
}

/** When the pace line answers each question, as running totals in ms from the start. */
export function paceSchedule(
    questions: readonly Question[],
    model: PaceModel,
    seed: number,
): number[] {
    const stats = questions.map((q) => model.byTemplate.get(q.template) ?? model.all);
    const random = createRandom(seed);
    let total = 0;
    return paceTimes(stats, () => random.float()).map((t) => (total += t));
}

export function newSeed(): number {
    return Math.floor(Math.random() * 2 ** 31);
}

// The solo Sprint engine

export type SprintRun = {
    /** Per question reached, in order: ms when right, null when missed or left unanswered. */
    ms: (number | null)[];
    correct: number;
    attempts: number;
    bestCombo: number;
    elapsed: number;
    paceCount: number;
    ended: "time" | "target" | "pace" | "questions" | "finish";
};

const COUNTDOWN_MS = 2100;
const CORRECT_FLASH_MS = 260;
const MISS_SHOW_MS = 1000;

function spoken(q: Question): string {
    return copy.drill.speak(q.a, copy.drill.spokenOps[q.op] ?? q.op, q.b);
}

/**
 * Sprint on the device: the question sliding in, the answer box and the keypad, as in the duel.
 * It submits when right; a wrong answer locks the keypad for a second and three on one question
 * show the answer and move on. With `pace` the lanes race a pace line; untimed, each question is
 * read aloud and there's no clock.
 */
export function SoloSprint({
    questions,
    durationMs,
    target,
    pace,
    untimedMode = false,
    label,
    scoreboard,
    onDone,
}: {
    questions: readonly Question[];
    durationMs: number | null;
    target: number | null;
    pace: readonly number[] | null;
    untimedMode?: boolean;
    label: string;
    /** Drawn under the time bar with your right answers and the pace line's. */
    scoreboard?: (mine: number, theirs: number) => ReactNode;
    onDone: (run: SprintRun) => void;
}) {
    const { keypad } = usePrefs();
    const insets = useSafeAreaInsets();
    const you = useYou();
    const [startAt] = useState(() => Date.now() + (untimedMode ? 600 : COUNTDOWN_MS));
    const now = useNow(100);
    const running = now >= startAt;
    const elapsed = running ? now - startAt : 0;
    const [idx, setIdx] = useState(0);
    const [typed, setTyped] = useState("");
    const [lockedUntil, setLockedUntil] = useState(0);
    const [wrongs, setWrongs] = useState(0);
    const [wrongCount, setWrongCount] = useState(0);
    const [combo, setCombo] = useState(0);
    const [missed, setMissed] = useState<{ answer: number; until: number } | null>(null);
    const [flash, setFlash] = useState<{ value: string; state: "correct" | "wrong" } | null>(null);
    const [last, setLast] = useState<{ idx: number; ms: number } | null>(null);
    const [stats, setStats] = useState({
        ms: [] as (number | null)[],
        attempts: 0,
        bestCombo: 0,
        correct: 0,
    });
    const shownAt = useRef(startAt);
    const done = useRef(false);
    const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const question = questions[idx];
    const negative = useMemo(() => questions.some((q) => q.answer < 0), [questions]);
    const paceCount = pace ? pace.filter((t) => t <= elapsed).length : 0;

    useEffect(() => {
        shownAt.current = Math.max(Date.now(), startAt);
    }, [idx, startAt]);

    useEffect(() => {
        if (!untimedMode || !running || !question) return;
        Speech.stop().catch(() => undefined);
        Speech.speak(spoken(question));
    }, [untimedMode, running, question]);

    useEffect(
        () => () => {
            if (flashTimer.current) clearTimeout(flashTimer.current);
            Speech.stop().catch(() => undefined);
        },
        [],
    );

    const finish = useCallback(
        (ended: SprintRun["ended"]) => {
            if (done.current) return;
            done.current = true;
            const ms = [...stats.ms];
            if (ms.length <= idx && idx < questions.length) ms[idx] = null;
            onDone({
                ms: Array.from(ms, (t) => t ?? null),
                correct: stats.correct,
                attempts: stats.attempts,
                bestCombo: stats.bestCombo,
                elapsed: Math.min(elapsed, durationMs ?? elapsed),
                paceCount: Math.min(paceCount, target ?? paceCount),
                ended,
            });
        },
        [onDone, idx, questions.length, elapsed, durationMs, paceCount, target, stats],
    );

    useEffect(() => {
        if (!running || done.current) return;
        if (durationMs !== null && !untimedMode && elapsed >= durationMs) finish("time");
        else if (target !== null && stats.correct >= target) finish("target");
        else if (target !== null && pace && paceCount >= target) finish("pace");
        else if (idx >= questions.length) finish("questions");
    }, [
        running,
        stats,
        elapsed,
        durationMs,
        untimedMode,
        target,
        pace,
        paceCount,
        idx,
        questions,
        finish,
    ]);

    // After a miss the answer shows for a second, then the next question comes.
    useEffect(() => {
        if (!missed) return;
        const timer = setTimeout(
            () => {
                setMissed(null);
                setWrongs(0);
                setIdx((i) => i + 1);
            },
            Math.max(0, missed.until - Date.now()),
        );
        return () => clearTimeout(timer);
    }, [missed]);

    const showFlash = (value: string, state: "correct" | "wrong", ms: number) => {
        if (flashTimer.current) clearTimeout(flashTimer.current);
        setFlash({ value, state });
        flashTimer.current = setTimeout(() => setFlash(null), ms);
    };

    const onKey = (key: Key) => {
        if (!running || !question || missed || done.current) return;
        const at = Date.now();
        const press = pressKey({ typed, lockedUntil }, key, question.answer, at, negative);
        if (press.result === null) {
            setTyped(press.state.typed);
            if (flash?.state === "correct") setFlash(null);
            return;
        }
        const value = String(press.value);
        setTyped("");
        if (press.result === "correct") {
            const ms = Math.max(0, at - shownAt.current);
            feedback.correct();
            showFlash(value, "correct", CORRECT_FLASH_MS);
            const next = wrongs === 0 ? combo + 1 : 1;
            setStats((t) => {
                const times = [...t.ms];
                times[idx] = ms;
                return {
                    ms: times,
                    attempts: t.attempts + 1,
                    correct: t.correct + 1,
                    bestCombo: Math.max(t.bestCombo, next),
                };
            });
            setCombo(next);
            setWrongs(0);
            setLast({ idx, ms });
            setIdx((i) => i + 1);
            return;
        }
        feedback.wrong();
        setStats((t) => ({ ...t, attempts: t.attempts + 1 }));
        setWrongCount((n) => n + 1);
        setCombo(0);
        const count = wrongs + 1;
        if (count >= WRONGS_TO_MISS) {
            setStats((t) => {
                const times = [...t.ms];
                times[idx] = null;
                return { ...t, ms: times };
            });
            setMissed({ answer: question.answer, until: at + MISS_SHOW_MS });
            return;
        }
        setWrongs(count);
        setLockedUntil(press.state.lockedUntil);
        showFlash(value, "wrong", press.state.lockedUntil - at);
    };

    const locked = now < lockedUntil;
    const lastQuestion = last ? questions[last.idx] : undefined;
    const comboLabel =
        combo > 1
            ? copy.sprint.combo(combo)
            : stats.attempts > 0
              ? copy.sprint.comboReset
              : copy.sprint.comboNone;
    const field = missed
        ? { value: String(missed.answer), state: "wrong" as const }
        : (flash ?? { value: typed, state: "typing" as const });
    const line = missed
        ? copy.sprint.answerWas(missed.answer)
        : locked
          ? copy.sprint.locked
          : copy.sprint.hint;
    const laneTotal =
        target ??
        Math.min(40, Math.max(10, pace?.filter((t) => t <= (durationMs ?? 0)).length ?? 20));
    const countdown = Math.ceil((startAt - now) / 700);
    const clock = untimedMode
        ? null
        : durationMs !== null
          ? clockText(durationMs - elapsed)
          : clockText(elapsed, true);

    return (
        <View style={[styles.run, { paddingBottom: Math.max(insets.bottom, SPACE.md) }]}>
            <View style={styles.top}>
                <Label>{label}</Label>
                {clock ? (
                    <Text
                        style={[
                            styles.timer,
                            durationMs !== null &&
                                durationMs - elapsed < 10_000 && { color: you.you },
                        ]}
                    >
                        {clock}
                    </Text>
                ) : (
                    <Button
                        kind="quiet"
                        size="sm"
                        label={copy.drill.finish}
                        onPress={() => finish("finish")}
                        testID="drill-finish"
                    />
                )}
            </View>
            {durationMs !== null && !untimedMode ? (
                <TimeBar fraction={running ? 1 - elapsed / durationMs : 1} />
            ) : null}
            {scoreboard ? (
                <View style={styles.scoreboard}>
                    {scoreboard(stats.correct, Math.min(target ?? paceCount, paceCount))}
                </View>
            ) : null}
            {pace ? (
                <Lanes
                    you={Math.min(laneTotal, stats.correct)}
                    them={Math.min(laneTotal, paceCount)}
                    total={laneTotal}
                />
            ) : (
                <View style={styles.lane}>
                    <Lane
                        count={Math.min(laneTotal, stats.correct)}
                        total={target ?? Math.min(laneTotal, questions.length)}
                        side="you"
                        testID="lane-you"
                    />
                </View>
            )}
            <View style={styles.feed}>
                <ComboPill count={combo} label={comboLabel} />
                {last && lastQuestion ? (
                    <Text style={styles.last}>
                        {copy.sprint.last(
                            questionText(lastQuestion),
                            lastQuestion.answer,
                            secondsText(last.ms),
                        )}
                    </Text>
                ) : null}
            </View>
            <View style={styles.question}>
                {!running ? (
                    <Motion name="zoomin" replay={countdown} key={countdown}>
                        <Text style={styles.expr} accessibilityLiveRegion="polite">
                            {untimedMode ? copy.drill.ready : String(Math.max(1, countdown))}
                        </Text>
                    </Motion>
                ) : question ? (
                    <Motion name="zoomin" replay={question.index}>
                        <Text
                            style={[styles.expr, keypad.size === "large" && styles.exprLarge]}
                            testID="drill-question"
                            accessibilityLabel={copy.sprint.questionLabel(questionText(question))}
                        >
                            {questionText(question)}
                        </Text>
                    </Motion>
                ) : null}
                <View style={styles.answer}>
                    <AnswerField
                        value={field.value}
                        state={field.state}
                        wrongCount={wrongCount}
                        large={keypad.size === "large"}
                        testID="drill-answer"
                    />
                </View>
                <Text
                    style={[styles.hint, (locked || missed) && styles.hintLock]}
                    accessibilityLiveRegion="polite"
                >
                    {line}
                </Text>
            </View>
            <Keypad onKey={onKey} locked={!running || locked || !!missed} minus={negative} />
        </View>
    );
}

/** A full-height screen for a run, so the question area and keypad fill it on every platform. */
export function RunScreen({ testID, children }: { testID: string; children: ReactNode }) {
    return (
        <SafeAreaView style={styles.runScreen} edges={["top", "left", "right"]} testID={testID}>
            <FixedType value>{children}</FixedType>
        </SafeAreaView>
    );
}

// Reach and Recall drills

export type ShortRun = { ms: (number | null)[]; correct: number };

function ReachDrill({ onDone }: { onDone: (run: ShortRun) => void }) {
    const insets = useSafeAreaInsets();
    const [seed] = useState(newSeed);
    const [startAt] = useState(() => Date.now());
    const now = useNow(250);
    const elapsed = now - startAt;
    const [round, setRound] = useState(0);
    const [path, setPath] = useState<DailyStep[]>([]);
    const [shownAt, setShownAt] = useState(startAt);
    const [results, setResults] = useState<(number | null)[]>([]);
    const done = useRef(false);
    const puzzle = useMemo(() => reachPuzzle(REACH_VERSION, seed, 0, round), [seed, round]);
    const board = useMemo(() => boardFromPath(puzzle.tiles, puzzle.target, path), [puzzle, path]);
    const solved = board.steps.at(-1)?.value === puzzle.target;

    const next = useCallback((ms: number | null) => {
        setResults((list) => [...list, ms]);
        setRound((r) => r + 1);
        setPath([]);
        setShownAt(Date.now());
    }, []);

    useEffect(() => {
        if (!solved) return;
        const ms = Date.now() - shownAt;
        const timer = setTimeout(() => next(ms), 500);
        return () => clearTimeout(timer);
    }, [solved, shownAt, next]);

    useEffect(() => {
        if (done.current || elapsed < DRILL_MS) return;
        done.current = true;
        const ms = [...results, ...(solved ? [now - shownAt] : path.length > 0 ? [null] : [])];
        onDone({ ms, correct: ms.filter((t) => t !== null).length });
    }, [elapsed, solved, path, now, shownAt, onDone, results]);

    const current = board.steps.at(-1)?.value ?? board.closest;
    const correct = results.filter((t) => t !== null).length;
    return (
        <View style={[styles.run, { paddingBottom: Math.max(insets.bottom, SPACE.md) }]}>
            <View style={styles.top}>
                <Label>{`${copy.drill.puzzleOf(round + 1)} · ${copy.drill.right(correct)}`}</Label>
                <Text style={styles.timer}>{clockText(DRILL_MS - elapsed)}</Text>
            </View>
            <TimeBar fraction={1 - elapsed / DRILL_MS} />
            <View style={styles.puzzle}>
                <PuzzleBoard
                    key={round}
                    tiles={puzzle.tiles}
                    target={puzzle.target}
                    path={path}
                    active={!solved && elapsed < DRILL_MS}
                    onPath={setPath}
                    status={
                        solved
                            ? copy.drill.solved
                            : copy.daily.nowAt(current, Math.abs(current - puzzle.target))
                    }
                    testID="drill-puzzle"
                />
                <View style={styles.skip}>
                    <Button
                        kind="quiet"
                        label={copy.drill.skip}
                        disabled={solved}
                        onPress={() => next(null)}
                        testID="drill-skip"
                    />
                </View>
            </View>
        </View>
    );
}

function RecallDrill({ rating, onDone }: { rating: number; onDone: (run: ShortRun) => void }) {
    const insets = useSafeAreaInsets();
    const { keypad } = usePrefs();
    const [seed] = useState(newSeed);
    const [startAt] = useState(() => Date.now());
    const band = recallBand(rating);
    const now = useNow(40);
    const elapsed = now - startAt;
    const [round, setRound] = useState(0);
    const [roundAt, setRoundAt] = useState(() => Date.now() + 800);
    const [typed, setTyped] = useState("");
    const [typedAnswer, setAnswer] = useState<{ ms: number | null; late: boolean } | null>(null);
    const [results, setResults] = useState<(number | null)[]>([]);
    const done = useRef(false);
    const seq = useMemo(
        () => recallRound(RECALL_VERSION, seed, band, 0, round),
        [seed, band, round],
    );
    const slot = seq.flashMs + BLANK_MS;
    const into = now - roundAt;
    const index = into < 0 ? -1 : Math.floor(into / slot);
    const flashing = index < seq.numbers.length;
    const visible = index >= 0 && flashing && into - index * slot < seq.flashMs;
    const opensAt = roundAt + seq.numbers.length * slot;
    const late = !flashing && !typedAnswer && now >= opensAt + ANSWER_WINDOW_MS;
    const answer = typedAnswer ?? (late ? { ms: null, late: true } : null);
    const answered = answer !== null;
    const answerMs = answer?.ms ?? null;

    useEffect(() => {
        if (!answered) return;
        const timer = setTimeout(() => {
            const list = [...results, answerMs];
            setResults(list);
            if (Date.now() - startAt >= DRILL_MS) {
                if (!done.current) {
                    done.current = true;
                    onDone({ ms: list, correct: list.filter((t) => t !== null).length });
                }
                return;
            }
            setAnswer(null);
            setTyped("");
            setRound((r) => r + 1);
            setRoundAt(Date.now() + 600);
        }, 1400);
        return () => clearTimeout(timer);
    }, [answered, answerMs, results, startAt, onDone]);

    const onKey = (key: Key) => {
        if (flashing || answer) return;
        const at = Date.now();
        const press = pressKey({ typed, lockedUntil: 0 }, key, seq.sum, at, false);
        if (press.result === null) {
            setTyped(press.state.typed);
            return;
        }
        if (press.result === "correct") feedback.correct();
        else feedback.wrong();
        setTyped(String(press.value));
        setAnswer({ ms: press.result === "correct" ? at - opensAt : null, late: false });
    };

    const shown = visible ? seq.numbers[index] : null;
    const line = flashing
        ? copy.drill.recallWatch(seq.numbers.length)
        : !answer
          ? copy.drill.recallType
          : answer.late
            ? copy.drill.recallLate(seq.sum)
            : answer.ms !== null
              ? copy.drill.recallRight
              : copy.drill.recallWrong(seq.sum);
    const correct = results.filter((t) => t !== null).length;
    return (
        <View style={[styles.run, { paddingBottom: Math.max(insets.bottom, SPACE.md) }]}>
            <View style={styles.top}>
                <Label>{`${copy.drill.roundOf(round + 1)} · ${copy.drill.right(correct)}`}</Label>
                <Text style={styles.timer}>{clockText(Math.max(0, DRILL_MS - elapsed))}</Text>
            </View>
            <TimeBar fraction={1 - elapsed / DRILL_MS} />
            <View style={styles.question}>
                {shown !== null && shown !== undefined ? (
                    <Motion key={`${round}-${index}`} name="zoomin" distance={40}>
                        <Text style={styles.flash} testID="drill-recall-number">
                            {shown}
                        </Text>
                    </Motion>
                ) : !flashing ? (
                    <AnswerField
                        value={typed}
                        state={!answer ? "typing" : answer.ms !== null ? "correct" : "wrong"}
                        wrongCount={answer && answer.ms === null ? 1 : 0}
                        large={keypad.size === "large"}
                        caret={!answer}
                        testID="drill-answer"
                    />
                ) : null}
                <Text style={styles.recallLine} accessibilityLiveRegion="polite">
                    {line}
                </Text>
            </View>
            <Keypad onKey={onKey} locked={flashing || !!answer} />
        </View>
    );
}

// The screen

type Kind =
    | { type: "template"; template: number }
    | { type: "mixed" }
    | { type: "reach" }
    | { type: "recall" };

function kindOf(param: string | undefined): Kind | null {
    if (param === "mixed" || param === "reach" || param === "recall") return { type: param };
    const id = Number(param);
    if (Number.isInteger(id) && SPRINT_TEMPLATES.some((t) => t.id === id)) {
        return { type: "template", template: id };
    }
    return null;
}

function titleOf(kind: Kind): string {
    if (kind.type === "template") {
        const name = copy.results.templates[kind.template] ?? copy.drill.title;
        return name.charAt(0).toUpperCase() + name.slice(1);
    }
    return copy.drill[kind.type];
}

function modeOf(kind: Kind): Mode {
    return kind.type === "reach" ? "reach" : kind.type === "recall" ? "recall" : "sprint";
}

type Finished = {
    correct: number;
    reached: number;
    averageMs: number | null;
    bestCombo: number | null;
    pace: number | null;
    synced: boolean | null;
};

export function Drill() {
    const router = useRouter();
    const params = useLocalSearchParams<{ template?: string }>();
    const kind = kindOf(params.template);
    const { profile } = useMyProfile();
    const rating = (mode: Mode) => profile?.modes.find((m) => m.mode === mode)?.rating ?? 1200;
    const [timedOff, setUntimed] = useUntimed();
    const sprint = kind?.type === "template" || kind?.type === "mixed";
    const untimedMode = sprint && timedOff;
    const [phase, setPhase] = useState<"intro" | "run" | "done">("intro");
    const [run, setRun] = useState(0);
    const [seed, setSeed] = useState(newSeed);
    const [model, setModel] = useState<PaceModel | null>(null);
    const [finished, setFinished] = useState<Finished | null>(null);
    const startedAt = useRef(new Date().toISOString());
    const sprintRating = rating("sprint");

    useEffect(() => {
        if (!sprint) return;
        let live = true;
        loadPace(sprintRating)
            .then((next) => {
                if (live) setModel(next);
            })
            .catch(() => undefined);
        return () => {
            live = false;
        };
    }, [sprint, sprintRating]);

    const template = kind?.type === "template" ? kind.template : null;
    const questions = useMemo(() => {
        if (!sprint) return [];
        return sprintStream(SPRINT_VERSION, seed, sprintBand(sprintRating), {
            length: 160,
            ...(template !== null ? { templates: [template] } : {}),
        });
    }, [template, sprint, seed, sprintRating]);
    const pace = useMemo(
        () => (model && questions.length > 0 ? paceSchedule(questions, model, seed + 1) : null),
        [model, questions, seed],
    );
    const paceTarget = pace ? pace.filter((t) => t <= DRILL_MS).length : null;

    const upload = useCallback(
        (ms: (number | null)[], done: Omit<Finished, "synced">) => {
            setFinished({ ...done, synced: null });
            setPhase("done");
            feedback.found();
            if (!kind) return;
            track("drill_finished", {
                kind: kind.type,
                template: kind.type === "template" ? kind.template : null,
                correct: done.correct,
                reached: done.reached,
            });
            if (ms.length === 0) return;
            queueDrill({
                mode: modeOf(kind),
                template: kind.type === "template" ? kind.template : null,
                startedAt: startedAt.current,
                ms,
            })
                .then((synced) => setFinished((f) => (f ? { ...f, synced } : f)))
                .catch(() => setFinished((f) => (f ? { ...f, synced: false } : f)));
        },
        [kind],
    );

    const start = () => {
        if (kind) {
            track("drill_started", {
                kind: kind.type,
                template: kind.type === "template" ? kind.template : null,
                untimed: untimedMode,
            });
        }
        startedAt.current = new Date().toISOString();
        setSeed(newSeed());
        setRun((r) => r + 1);
        setFinished(null);
        setPhase("run");
    };

    if (!kind) {
        return (
            <Screen title={copy.drill.title} back padded testID="drill-screen">
                <Notice tone="info" text={copy.drill.unknown} />
                <Button
                    kind="outline"
                    size="md"
                    label={copy.drill.practice}
                    onPress={() => router.replace("/practice")}
                />
            </Screen>
        );
    }

    if (phase === "run") {
        return (
            <RunScreen testID="drill-screen">
                {sprint ? (
                    <SoloSprint
                        key={run}
                        questions={questions}
                        durationMs={untimedMode ? null : DRILL_MS}
                        target={null}
                        pace={untimedMode ? null : pace}
                        untimedMode={untimedMode}
                        label={titleOf(kind)}
                        onDone={(result) => {
                            const right = result.ms.filter((t): t is number => t !== null);
                            upload(result.ms, {
                                correct: result.correct,
                                reached: result.attempts,
                                averageMs: right.length
                                    ? right.reduce((s, t) => s + t, 0) / right.length
                                    : null,
                                bestCombo: result.bestCombo,
                                pace: untimedMode ? null : result.paceCount,
                            });
                        }}
                    />
                ) : kind.type === "reach" ? (
                    <ReachDrill
                        key={run}
                        onDone={(result) =>
                            upload(result.ms, {
                                correct: result.correct,
                                reached: result.ms.length,
                                averageMs: median(result.ms.filter((t): t is number => t !== null)),
                                bestCombo: null,
                                pace: null,
                            })
                        }
                    />
                ) : (
                    <RecallDrill
                        key={run}
                        rating={rating("recall")}
                        onDone={(result) =>
                            upload(result.ms, {
                                correct: result.correct,
                                reached: result.ms.length,
                                averageMs: median(result.ms.filter((t): t is number => t !== null)),
                                bestCombo: null,
                                pace: null,
                            })
                        }
                    />
                )}
            </RunScreen>
        );
    }

    if (phase === "done" && finished) {
        return (
            <Screen title={titleOf(kind)} back padded testID="drill-screen">
                <Summary finished={finished} />
                <Button label={copy.drill.again} onPress={start} testID="drill-again" />
                <Button
                    kind="outline"
                    size="md"
                    label={copy.drill.practice}
                    onPress={() =>
                        router.canGoBack() ? router.back() : router.replace("/practice")
                    }
                    testID="drill-practice"
                />
            </Screen>
        );
    }

    const line =
        kind.type === "reach"
            ? copy.drill.lineReach
            : kind.type === "recall"
              ? copy.drill.lineRecall
              : untimedMode
                ? copy.drill.lineUntimed
                : copy.drill.lineTimed;
    return (
        <Screen title={titleOf(kind)} right={copy.practice.right} back padded testID="drill-screen">
            <Panel tone="ink" testID="drill-intro">
                <Text style={[TYPE.heading, styles.onInk]}>{titleOf(kind)}</Text>
                <Text style={[TYPE.body, styles.onInkSoft]}>{line}</Text>
                {sprint && !untimedMode && paceTarget !== null && model ? (
                    <Text
                        style={[TYPE.small, styles.onInkSoft, styles.paceLine]}
                        testID="drill-pace"
                    >
                        {model.recorded
                            ? copy.drill.paceTarget(paceTarget, Math.round(model.rating))
                            : copy.drill.paceEstimated(paceTarget)}
                    </Text>
                ) : null}
            </Panel>
            {sprint ? (
                <Card style={styles.toggleRow}>
                    <Text style={[TYPE.bodyStrong, styles.flex]}>{copy.drill.untimed}</Text>
                    <Toggle
                        value={timedOff}
                        onChange={setUntimed}
                        label={copy.drill.untimed}
                        testID="drill-untimed"
                    />
                </Card>
            ) : null}
            <Text style={[TYPE.small, styles.muted]}>{copy.drill.noRating}</Text>
            <Button label={copy.drill.start} onPress={start} testID="drill-start" />
        </Screen>
    );
}

function Summary({ finished }: { finished: Finished }) {
    const you = useYou();
    const accuracy =
        finished.reached > 0 ? Math.round((finished.correct / finished.reached) * 100) : 0;
    const versus = finished.pace === null ? null : finished.correct - finished.pace;
    return (
        <>
            <Panel tone="you" drift testID="drill-summary">
                <Motion name="flip">
                    <Num size={74} color={COLOR.white}>
                        {finished.correct}
                    </Num>
                </Motion>
                <Text style={styles.summaryLine}>{copy.drill.right(finished.correct)}</Text>
                {versus !== null ? (
                    <Text style={styles.summaryLine} testID="drill-versus">
                        {versus > 0
                            ? copy.drill.aheadOfPace(versus)
                            : versus < 0
                              ? copy.drill.behindPace(-versus)
                              : copy.drill.levelPace}
                    </Text>
                ) : null}
            </Panel>
            <View style={styles.stats}>
                <Stat label={copy.drill.accuracy} value={`${accuracy}%`} />
                <Stat
                    label={copy.drill.average}
                    value={finished.averageMs === null ? "–" : secondsText(finished.averageMs)}
                />
                {finished.pace !== null ? (
                    <Stat label={copy.drill.pace} value={String(finished.pace)} />
                ) : finished.bestCombo !== null ? (
                    <Stat label={copy.drill.bestCombo} value={String(finished.bestCombo)} />
                ) : null}
            </View>
            <Text style={[TYPE.small, styles.muted]}>{copy.drill.xp}</Text>
            {finished.synced !== null ? (
                <Text style={[TYPE.small, { color: finished.synced ? COLOR.muted : you.youDeep }]}>
                    {finished.synced ? copy.drill.synced : copy.drill.queued}
                </Text>
            ) : null}
        </>
    );
}

function Stat({ label, value }: { label: string; value: string }) {
    return (
        <Card style={styles.stat}>
            <Text style={styles.statLabel}>{label}</Text>
            <Text style={styles.statValue}>{value}</Text>
        </Card>
    );
}

const styles = StyleSheet.create({
    runScreen: { flex: 1, backgroundColor: COLOR.white },
    run: { flex: 1 },
    top: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 18,
        paddingTop: SPACE.sm,
        paddingBottom: 10,
        minHeight: 44,
    },
    timer: {
        fontFamily: FONT.display800,
        fontSize: 20,
        color: COLOR.ink,
        fontVariant: ["tabular-nums"],
    },
    lane: { marginTop: 12, marginHorizontal: 18 },
    scoreboard: { marginTop: 12 },
    feed: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        paddingHorizontal: SPACE.lg,
        paddingTop: SPACE.md,
        minHeight: 44,
    },
    last: { fontFamily: FONT.sans500, fontSize: 11, color: COLOR.muted },
    question: { flex: 1, alignItems: "center", justifyContent: "center", overflow: "hidden" },
    expr: {
        fontFamily: FONT.display800,
        fontSize: 64,
        ...overhang(64),
        lineHeight: 70,
        letterSpacing: -1.9,
        color: COLOR.ink,
        fontVariant: ["tabular-nums"],
    },
    exprLarge: { fontSize: 76, lineHeight: 84 },
    answer: { marginTop: 16 },
    hint: {
        fontFamily: FONT.sans500,
        fontSize: 11.5,
        color: COLOR.muted,
        marginTop: 10,
        textAlign: "center",
    },
    hintLock: { fontFamily: FONT.sans700, color: COLOR.ink },
    flash: {
        fontFamily: FONT.display900,
        fontSize: 120,
        ...overhang(120),
        lineHeight: 128,
        letterSpacing: -4,
        color: COLOR.ink,
        fontVariant: ["tabular-nums"],
    },
    recallLine: {
        fontFamily: FONT.sans600,
        fontSize: 13,
        color: COLOR.ink2,
        marginTop: 10,
        textAlign: "center",
        paddingHorizontal: SPACE.lg,
    },
    puzzle: { paddingHorizontal: 16, paddingTop: SPACE.md },
    skip: { alignItems: "center", marginTop: SPACE.sm },
    onInk: { color: COLOR.white },
    onInkSoft: { color: COLOR.white, opacity: 0.8, marginTop: SPACE.xs },
    paceLine: { marginTop: SPACE.md },
    toggleRow: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
    flex: { flex: 1 },
    muted: { color: COLOR.muted },
    summaryLine: { fontFamily: FONT.sans600, fontSize: 14, color: COLOR.white, opacity: 0.92 },
    stats: { flexDirection: "row", gap: SPACE.sm },
    stat: { flex: 1, paddingVertical: 10, paddingHorizontal: 12 },
    statLabel: { fontFamily: FONT.sans500, fontSize: 11, color: COLOR.muted },
    statValue: { fontFamily: FONT.display800, fontSize: 22, color: COLOR.ink },
});
