import * as Clipboard from "expo-clipboard";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useNetworkState } from "expo-network";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Platform, Pressable, Share, StyleSheet, View } from "react-native";

import type { Daily as DailyData, DailyResult, DailyStep } from "@rally/contract/daily";
import { addDays, localDate } from "@rally/rules/calendar";
import { REACH_OPS, stepValue, type ReachOp } from "@rally/rules/reach";

import { track } from "./analytics.ts";
import { ApiError, api, useServerConfig } from "./api.ts";
import { copy } from "./copy.ts";
import { boardFromPath, clockText } from "./match.ts";
import { Motion } from "./motion.tsx";
import { ProCard } from "./pro-card.tsx";
import { deviceTimezone } from "./session.ts";
import { FixedType, Text } from "./text.tsx";
import {
    Avatar,
    Banner,
    Button,
    Card,
    COLOR,
    FONT,
    Label,
    Notice,
    Num,
    Panel,
    RADIUS,
    Screen,
    Skeleton,
    SPACE,
    TYPE,
    feedback,
    useYou,
    overhang,
} from "./ui.tsx";

/**
 * The daily puzzle (product.md 2.11), as the Rally Daily screen: "Daily No. 214" and the date, the
 * target on the hatch with the clock, the steps so far, the tiles and + − × ÷ with Undo. Five a day
 * is played first on its own screen, so the puzzle's clock (stamped by the server when it opens)
 * holds the puzzle alone. After the attempt: the result, five a day, the percentile, the share
 * grid, friends and the countdown. Also opened from a shared `/d/:number` link, where a past day
 * is the Pro archive.
 */

const DISPLAY: Record<ReachOp, string> = { "+": "+", "-": "−", "×": "×", "÷": "÷" };

/** Five a day's times for a date, played just before the puzzle opens. */
const fiveRuns = new Map<string, (number | null)[]>();

export function rememberFive(day: string, times: (number | null)[]): void {
    fiveRuns.set(day, times);
}

export function fiveFor(day: string): (number | null)[] | null {
    return fiveRuns.get(day) ?? null;
}

/** An attempt waiting for a connection, sent again when the network comes back. */
const pendingCloses = new Map<
    string,
    { path: DailyStep[]; gaveUp: boolean; five: (number | null)[] }
>();

/** Today's date on this device, the day the daily belongs to. */
export function today(): string {
    return localDate(Date.now(), deviceTimezone());
}

function dayFromNumber(number: number, launchDay: string): string {
    return addDays(launchDay, number - 1);
}

function untilText(ms: number): string {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    return h > 0 ? copy.daily.hours(h, m) : copy.daily.minutes(m, seconds % 60);
}

export function Daily() {
    const router = useRouter();
    const params = useLocalSearchParams<{ number?: string; start?: string }>();
    const { config } = useServerConfig();
    const network = useNetworkState();
    const offline = network.isConnected === false || network.isInternetReachable === false;
    const linked = params.number ? Number(params.number) : null;
    const day = useMemo(() => {
        if (linked && config && Number.isInteger(linked) && linked > 0) {
            return dayFromNumber(linked, config.launchDay);
        }
        return linked ? null : today();
    }, [linked, config]);
    const [daily, setDaily] = useState<DailyData | null>(null);
    const [problem, setProblem] = useState<"failed" | "pro" | "notOut" | null>(null);
    const [opening, setOpening] = useState(false);
    const [startedAt, setStartedAt] = useState<number | null>(null);
    const autoStarted = useRef(false);

    const load = useCallback(() => {
        if (!day) return;
        api("GET /v1/daily", { query: { day } })
            .then((next) => {
                setDaily(next);
                setProblem(null);
                if (next.state === "playing" && next.openedAt) {
                    setStartedAt((s) => s ?? Date.parse(next.openedAt as string));
                }
            })
            .catch((error: unknown) => {
                const code = error instanceof ApiError ? error.code : null;
                setProblem(
                    code === "pro_required"
                        ? "pro"
                        : code === "daily_not_servable"
                          ? "notOut"
                          : "failed",
                );
            });
    }, [day]);

    useFocusEffect(load);

    const open = useCallback(() => {
        if (!day) return;
        api("POST /v1/daily/open", { body: { day } })
            .then((next) => {
                track("daily_started", { day, archive: next.archive });
                setStartedAt(Date.now());
                setDaily(next);
            })
            .catch(() => setProblem("failed"))
            .finally(() => setOpening(false));
    }, [day]);

    // Five a day hands back here with ?start=1, and the puzzle opens at once.
    useEffect(() => {
        if (params.start !== "1" || autoStarted.current || !daily || !day) return;
        if (daily.state !== "open" || !fiveFor(day)) return;
        autoStarted.current = true;
        open();
    }, [params.start, daily, day, open]);

    const title = daily ? copy.daily.number(daily.number) : copy.daily.title;
    const right = daily ? copy.daily.date(daily.day) : day ? copy.daily.date(day) : undefined;

    let body: ReactNode;
    if (problem === "pro") {
        body = <ProCard line={copy.daily.proArchive} testID="daily-pro" />;
    } else if (problem === "notOut") {
        body = (
            <>
                <Notice tone="info" text={copy.daily.notOut} />
                <Button
                    kind="outline"
                    size="md"
                    label={copy.daily.today}
                    onPress={() => router.replace("/daily")}
                />
            </>
        );
    } else if (!daily && (offline || problem === "failed")) {
        body = (
            <>
                <Notice tone="info" text={offline ? copy.daily.offline : copy.daily.loadFailed} />
                <Button
                    kind="outline"
                    size="md"
                    label={offline ? copy.daily.practise : copy.daily.retry}
                    onPress={() => (offline ? router.push("/practice") : load())}
                    testID="daily-retry"
                />
            </>
        );
    } else if (!daily) {
        body = (
            <>
                <Skeleton height={168} radius={RADIUS.panel} />
                <Skeleton height={44} />
                <Skeleton height={44} />
                <Skeleton height={128} />
            </>
        );
    } else if (daily.state === "done" && daily.result) {
        body = (
            <Done
                daily={daily}
                result={daily.result}
                onArchive={() => router.push("/daily-archive")}
            />
        );
    } else if (daily.state === "playing" && daily.puzzle) {
        body = (
            <Playing
                daily={daily}
                startedAt={startedAt ?? Date.parse(daily.openedAt ?? "")}
                offline={offline}
                onClosed={(result) => setDaily({ ...daily, state: "done", result, share: null })}
                onReload={load}
            />
        );
    } else {
        body = (
            <Intro
                daily={daily}
                offline={offline}
                busy={opening || (params.start === "1" && !!day && !!fiveFor(day))}
                onStart={() => {
                    if (day && fiveFor(day)) {
                        setOpening(true);
                        open();
                    } else router.push(`/five?day=${daily.day}`);
                }}
            />
        );
    }

    return (
        <Screen title={title} right={right} back={linked !== null} padded testID="daily-screen">
            {daily?.archive ? <Notice tone="info" text={copy.daily.archiveNote} /> : null}
            {body}
        </Screen>
    );
}

function Intro({
    daily,
    offline,
    busy,
    onStart,
}: {
    daily: DailyData;
    offline: boolean;
    busy: boolean;
    onStart: () => void;
}) {
    return (
        <>
            <Panel tone="hatch" style={styles.target} testID="daily-intro">
                <Text style={styles.targetSmall}>{copy.daily.reachExactly}</Text>
                <Num size={104} color={COLOR.white}>
                    {copy.daily.hidden}
                </Num>
            </Panel>
            <View style={styles.introText}>
                <Text style={TYPE.heading}>{copy.daily.introTitle}</Text>
                <Text style={[TYPE.body, styles.muted]}>{copy.daily.intro}</Text>
                <Text style={[TYPE.body, styles.muted]}>{copy.daily.introOrder}</Text>
            </View>
            {offline ? <Notice tone="info" text={copy.daily.offline} /> : null}
            <Button
                label={busy ? copy.daily.starting : copy.daily.start}
                busy={busy}
                disabled={offline}
                onPress={onStart}
                testID="daily-start"
            />
            <FiveRow times={fiveFor(daily.day)} />
        </>
    );
}

/** The dashed "Then five a day" row, with one slanted bar per question once they're played. */
function FiveRow({ times, score }: { times: readonly (number | null)[] | null; score?: number }) {
    const you = useYou();
    const correct = times ? times.filter((t) => t !== null).length : (score ?? 0);
    const shown = times ?? (score === undefined ? null : []);
    return (
        <View style={styles.next5} testID="daily-five">
            <Label>{copy.daily.fiveLabel}</Label>
            <View style={styles.d5}>
                {shown ? <Text style={styles.d5Score}>{copy.daily.fiveScore(correct)}</Text> : null}
                {Array.from({ length: 5 }, (_, i) => {
                    const t = times?.[i];
                    const right = times
                        ? t !== null && t !== undefined
                        : score !== undefined
                          ? i < score
                          : null;
                    return (
                        <View
                            key={i}
                            accessibilityLabel={copy.daily.fiveBar(i, right)}
                            style={[
                                styles.d5Bar,
                                right === true && { backgroundColor: you.you },
                                right === false && styles.d5Miss,
                            ]}
                        />
                    );
                })}
            </View>
        </View>
    );
}

function Playing({
    daily,
    startedAt,
    offline,
    onClosed,
    onReload,
}: {
    daily: DailyData;
    startedAt: number;
    offline: boolean;
    onClosed: (result: DailyResult) => void;
    onReload: () => void;
}) {
    const puzzle = daily.puzzle as NonNullable<DailyData["puzzle"]>;
    const [path, setPath] = useState<DailyStep[]>(() => pendingCloses.get(daily.day)?.path ?? []);
    const [closing, setClosing] = useState(pendingCloses.has(daily.day));
    const [failed, setFailed] = useState<string | null>(null);
    const [confirm, setConfirm] = useState(false);
    const [now, setNow] = useState(() => Date.now());
    const board = useMemo(() => boardFromPath(puzzle.tiles, puzzle.target, path), [puzzle, path]);
    useEffect(() => {
        if (closing) return;
        const timer = setInterval(() => setNow(Date.now()), 250);
        return () => clearInterval(timer);
    }, [closing]);

    // Sends the attempt kept in `pendingCloses`. State only changes once the server answers.
    const send = useCallback(() => {
        const waiting = pendingCloses.get(daily.day);
        if (!waiting) return;
        api("POST /v1/daily/close", { body: { day: daily.day, ...waiting } })
            .then((result) => {
                pendingCloses.delete(daily.day);
                feedback.found();
                track("daily_finished", {
                    day: daily.day,
                    archive: daily.archive,
                    solved: result.solved,
                    steps: result.steps,
                    ms: result.ms,
                    five: result.five.correct,
                });
                onClosed(result);
                onReload();
            })
            .catch((error: unknown) => {
                const code = error instanceof ApiError ? error.code : null;
                if (code === "offline") return;
                pendingCloses.delete(daily.day);
                if (code === "daily_already_played") {
                    setFailed(copy.daily.alreadyDone);
                    onReload();
                    return;
                }
                setClosing(false);
                setFailed(copy.daily.closeFailed);
            });
    }, [daily.day, daily.archive, onClosed, onReload]);

    const close = (gaveUp: boolean, steps: DailyStep[]) => {
        const five = fiveFor(daily.day) ?? [null, null, null, null, null];
        pendingCloses.set(daily.day, { path: steps, gaveUp, five });
        setClosing(true);
        setFailed(null);
        send();
    };

    // An attempt finished offline goes in when the connection returns.
    useEffect(() => {
        if (!offline) send();
    }, [offline, send]);

    // The attempt ends itself once the target is made or no step is left.
    const step = (next: DailyStep[]) => {
        setPath(next);
        const made = boardFromPath(puzzle.tiles, puzzle.target, next);
        const done = made.steps.at(-1)?.value === puzzle.target;
        if (done || made.used.filter((u) => !u).length <= 1) close(false, next);
    };

    const elapsed = Math.max(0, now - startedAt);
    const current = board.steps.at(-1)?.value ?? board.closest;

    return (
        <>
            <PuzzleBoard
                tiles={puzzle.tiles}
                target={puzzle.target}
                path={path}
                active={!closing}
                onPath={step}
                clock={clockText(elapsed, true)}
                status={
                    current === puzzle.target
                        ? copy.daily.exact
                        : copy.daily.nowAt(current, Math.abs(current - puzzle.target))
                }
                testID="daily-board"
            />
            {failed ? <Notice text={failed} /> : null}
            {closing && pendingCloses.has(daily.day) && offline ? (
                <Banner tone="wash" text={copy.daily.pending} testID="daily-pending" />
            ) : null}
            {closing ? (
                <Text style={[TYPE.small, styles.centre, styles.muted]}>{copy.daily.saving}</Text>
            ) : (
                <View style={styles.giveUp}>
                    <Button
                        kind="quiet"
                        label={confirm ? copy.daily.giveUpConfirm : copy.daily.giveUp}
                        accessibilityHint={copy.daily.giveUpHint}
                        onPress={() => {
                            if (confirm) close(true, path);
                            else setConfirm(true);
                        }}
                        testID="daily-give-up"
                    />
                </View>
            )}
            <FiveRow times={fiveFor(daily.day)} />
        </>
    );
}

/**
 * The Reach board from the design's daily screen: the target on the hatch with a clock, the steps
 * so far with the one being made, the tiles, and the operators with Undo. Pick a tile, an operator
 * and a second tile to make a new one; steps that would give zero, a negative or a fraction aren't
 * offered. The path is kept by value, as the server stores it. Used by the daily and Reach drills.
 */
export function PuzzleBoard({
    tiles,
    target,
    path,
    active,
    onPath,
    clock,
    status,
    testID,
}: {
    tiles: readonly number[];
    target: number;
    path: readonly DailyStep[];
    active: boolean;
    onPath: (path: DailyStep[]) => void;
    clock?: string;
    status: string;
    testID?: string;
}) {
    const you = useYou();
    const board = useMemo(() => boardFromPath(tiles, target, path), [tiles, target, path]);
    const [first, setFirst] = useState<number | null>(null);
    const [op, setOp] = useState<ReachOp | null>(null);
    const solved = board.steps.at(-1)?.value === target;
    const live = active && !solved;
    const firstValue = first === null ? null : (board.tiles[first] ?? null);

    const pickTile = (index: number) => {
        if (!live || board.used[index]) return;
        feedback.tap();
        if (first === null || op === null) {
            setFirst(index === first ? null : index);
            return;
        }
        if (index === first) {
            setFirst(null);
            setOp(null);
            return;
        }
        const a = board.tiles[first] as number;
        const b = board.tiles[index] as number;
        const value = stepValue(a, op, b);
        if (value === null) return;
        const next = [...path, { a, op, b }];
        if (value === target) feedback.correct();
        setFirst(value === target ? null : board.tiles.length);
        setOp(null);
        onPath(next);
    };

    const undo = () => {
        if (!live || path.length === 0) return;
        feedback.tap();
        setFirst(null);
        setOp(null);
        onPath(path.slice(0, -1));
    };

    return (
        <FixedType value>
            <View testID={testID}>
                <Panel tone="hatch" style={styles.target}>
                    {clock ? (
                        <Text
                            style={styles.clock}
                            accessibilityLabel={copy.daily.clockLabel(clock)}
                            testID="puzzle-clock"
                        >
                            {clock}
                        </Text>
                    ) : null}
                    <Text style={styles.targetSmall}>{copy.daily.reachExactly}</Text>
                    <Num size={104} color={COLOR.white} testID="puzzle-target">
                        {target}
                    </Num>
                    <Text style={styles.now} accessibilityLiveRegion="polite">
                        {status}
                    </Text>
                </Panel>
                <View style={styles.steps}>
                    {board.steps.map((step, i) => (
                        <View key={i} style={styles.step}>
                            <Text style={styles.stepKey}>{i + 1}</Text>
                            <Text style={styles.stepText}>
                                {`${board.tiles[step.a]} ${DISPLAY[step.op]} ${board.tiles[step.b]}`}
                            </Text>
                            <Text style={[styles.stepText, styles.stepEq, { color: you.you }]}>
                                {`= ${step.value}`}
                            </Text>
                        </View>
                    ))}
                    {firstValue !== null && live ? (
                        <View style={[styles.step, styles.stepCurrent, { borderColor: you.you }]}>
                            <Text style={styles.stepKey}>{board.steps.length + 1}</Text>
                            <Text style={styles.stepText}>
                                {op ? `${firstValue} ${DISPLAY[op]}` : `${firstValue}`}
                            </Text>
                            <Motion
                                name="blink"
                                style={[styles.stepCaret, { backgroundColor: you.you }]}
                            />
                        </View>
                    ) : null}
                </View>
                <View style={styles.tiles}>
                    {board.tiles.map((value, index) => {
                        const made = index >= tiles.length;
                        const used = board.used[index] === true;
                        if (used && made) return null;
                        const selected = index === first;
                        const offered =
                            first !== null &&
                            op !== null &&
                            index !== first &&
                            !used &&
                            stepValue(board.tiles[first] as number, op, value) !== null;
                        const dim =
                            first !== null && op !== null && index !== first && !offered && !used;
                        return (
                            <Pressable
                                key={index}
                                accessibilityRole="button"
                                accessibilityLabel={copy.reach.tileLabel(value, made, used)}
                                accessibilityState={{ disabled: used || !live, selected }}
                                onPress={() => pickTile(index)}
                                style={[
                                    styles.tile,
                                    used && styles.tileUsed,
                                    made && !used && { backgroundColor: you.you },
                                    selected && styles.tileSelected,
                                    dim && styles.dim,
                                ]}
                                testID={`puzzle-tile-${index}`}
                            >
                                {made && !used ? (
                                    <Text style={styles.madeTag}>{copy.reach.made}</Text>
                                ) : null}
                                <Text
                                    style={[
                                        styles.tileText,
                                        used && styles.tileTextUsed,
                                        ((made && !used) || selected) && { color: COLOR.white },
                                    ]}
                                >
                                    {value}
                                </Text>
                            </Pressable>
                        );
                    })}
                </View>
                <View style={styles.ops}>
                    {REACH_OPS.map((o) => {
                        const on = op === o;
                        const usable =
                            live &&
                            firstValue !== null &&
                            board.tiles.some(
                                (t, i) =>
                                    i !== first &&
                                    !board.used[i] &&
                                    stepValue(firstValue, o, t) !== null,
                            );
                        return (
                            <Pressable
                                key={o}
                                accessibilityRole="button"
                                accessibilityLabel={copy.reach.opLabel[o]}
                                accessibilityState={{ selected: on, disabled: !usable }}
                                onPress={() => {
                                    if (!usable) return;
                                    feedback.tap();
                                    setOp(on ? null : o);
                                }}
                                style={[
                                    styles.op,
                                    on && styles.opOn,
                                    !usable && firstValue !== null && styles.dim,
                                ]}
                                testID={`puzzle-op-${o}`}
                            >
                                <Text style={[styles.opText, on && { color: COLOR.white }]}>
                                    {DISPLAY[o]}
                                </Text>
                            </Pressable>
                        );
                    })}
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={copy.reach.undo}
                        accessibilityState={{ disabled: !live || path.length === 0 }}
                        onPress={undo}
                        style={[styles.op, styles.opWide]}
                        testID="puzzle-undo"
                    >
                        <Text style={styles.opSmall}>{copy.reach.undo}</Text>
                    </Pressable>
                </View>
            </View>
        </FixedType>
    );
}

function Done({
    daily,
    result,
    onArchive,
}: {
    daily: DailyData;
    result: DailyResult;
    onArchive: () => void;
}) {
    const you = useYou();
    const [now, setNow] = useState(() => Date.now());
    const [copied, setCopied] = useState(false);
    const target = daily.puzzle?.target ?? result.closest;
    const nextIn = Date.parse(daily.nextAt) - now;

    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, []);

    const share = async () => {
        if (!daily.share) return;
        track("daily_shared", { day: daily.day, platform: Platform.OS });
        if (Platform.OS === "web") {
            const nav = globalThis.navigator as Navigator | undefined;
            if (nav?.share) {
                await nav.share({ text: daily.share }).catch(() => undefined);
                return;
            }
            await Clipboard.setStringAsync(daily.share);
            setCopied(true);
            return;
        }
        await Share.share({ message: daily.share }).catch(() => undefined);
    };

    const fiveTimes = fiveFor(daily.day);

    return (
        <>
            <Panel tone="you" drift style={styles.result} testID="daily-result">
                <View style={styles.resultTop}>
                    <Text style={styles.resultTitle}>
                        {result.solved ? copy.daily.solvedTitle : copy.daily.unsolvedTitle}
                    </Text>
                    {result.percentile !== null ? (
                        <Text style={[styles.badge, { color: you.youDeep }]}>
                            {`${Math.floor(result.percentile)}%`}
                        </Text>
                    ) : null}
                </View>
                <Motion name="flip">
                    <Num size={64} color={COLOR.white}>
                        {result.solved ? target : result.closest}
                    </Num>
                </Motion>
                <Text style={styles.resultLine} testID="daily-result-line">
                    {result.solved
                        ? copy.daily.solvedLine(target, result.steps, clockText(result.ms, true))
                        : copy.daily.unsolvedLine(
                              result.closest,
                              Math.abs(result.closest - target),
                              clockText(result.ms, true),
                          )}
                </Text>
            </Panel>
            {result.solved ? (
                <Text style={[TYPE.small, styles.muted]}>
                    {result.percentile !== null
                        ? copy.daily.percentile(result.percentile)
                        : copy.daily.percentileNone}
                </Text>
            ) : null}
            {result.path.length > 0 ? (
                <View style={styles.steps}>
                    {result.path.map((step, i) => {
                        const value = stepValue(step.a, step.op, step.b);
                        return (
                            <View key={i} style={styles.step}>
                                <Text style={styles.stepKey}>{i + 1}</Text>
                                <Text style={styles.stepText}>
                                    {`${step.a} ${DISPLAY[step.op]} ${step.b}`}
                                </Text>
                                <Text style={[styles.stepText, styles.stepEq, { color: you.you }]}>
                                    {`= ${value ?? ""}`}
                                </Text>
                            </View>
                        );
                    })}
                </View>
            ) : null}
            <FiveRow times={fiveTimes} score={result.five.correct} />
            <Text style={[TYPE.small, styles.muted]}>
                {copy.daily.fiveLine(result.five.correct, clockText(result.five.ms, true))}
            </Text>
            {daily.share ? (
                <Card style={styles.share} testID="daily-share">
                    <Label>{copy.daily.shareLabel}</Label>
                    <Text style={styles.shareText} selectable>
                        {daily.share}
                    </Text>
                    <Button
                        kind="ink"
                        size="md"
                        label={copy.daily.share}
                        onPress={() => {
                            share().catch(() => undefined);
                        }}
                        testID="daily-share-button"
                    />
                    {copied ? (
                        <Text style={[TYPE.caption, styles.muted]}>{copy.daily.copied}</Text>
                    ) : null}
                </Card>
            ) : null}
            {!daily.archive ? (
                <View style={styles.section}>
                    <Label>{copy.daily.friendsTitle}</Label>
                    {daily.friends.length === 0 ? (
                        <Text style={[TYPE.small, styles.muted]}>{copy.daily.friendsEmpty}</Text>
                    ) : (
                        daily.friends.map((friend) => (
                            <View key={friend.player.id} style={styles.friend}>
                                <Avatar name={friend.player.username} size={32} tone="wash" />
                                <View style={styles.friendText}>
                                    <Text style={TYPE.bodyStrong}>
                                        {friend.player.username ?? copy.daily.deleted}
                                    </Text>
                                    <Text style={[TYPE.caption, styles.muted]}>
                                        {friend.result.solved
                                            ? copy.daily.friendSolved(
                                                  friend.result.steps,
                                                  clockText(friend.result.ms, true),
                                              )
                                            : copy.daily.friendUnsolved(
                                                  friend.result.closest,
                                                  clockText(friend.result.ms, true),
                                              )}
                                    </Text>
                                </View>
                                <Text style={styles.friendFive}>
                                    {copy.daily.friendFive(friend.result.five.correct)}
                                </Text>
                            </View>
                        ))
                    )}
                </View>
            ) : null}
            {!daily.archive ? (
                <Panel tone="outline" style={styles.next} testID="daily-next">
                    <Num size={22} color={you.you}>
                        {untilText(nextIn)}
                    </Num>
                    <Text style={TYPE.small}>{copy.daily.next(untilText(nextIn))}</Text>
                </Panel>
            ) : null}
            <Button
                kind="quiet"
                label={copy.daily.archive}
                onPress={onArchive}
                testID="daily-archive"
            />
        </>
    );
}

const styles = StyleSheet.create({
    muted: { color: COLOR.muted },
    centre: { textAlign: "center" },
    introText: { gap: SPACE.xs },
    target: {
        height: 168,
        alignItems: "center",
        justifyContent: "center",
        padding: 0,
    },
    targetSmall: { fontFamily: FONT.sans600, fontSize: 12, color: COLOR.white, opacity: 0.85 },
    clock: {
        position: "absolute",
        right: 16,
        top: 14,
        fontFamily: FONT.display800,
        fontSize: 16,
        color: COLOR.white,
        fontVariant: ["tabular-nums"],
    },
    now: {
        position: "absolute",
        left: 16,
        bottom: 12,
        fontFamily: FONT.mono400,
        fontSize: 11,
        color: COLOR.white,
        opacity: 0.8,
    },
    steps: { marginTop: SPACE.md, gap: 6 },
    step: {
        height: 44,
        borderRadius: RADIUS.tile,
        backgroundColor: COLOR.wash,
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 14,
        gap: 10,
    },
    stepCurrent: { backgroundColor: COLOR.white, borderWidth: 2 },
    stepKey: { fontFamily: FONT.mono400, fontSize: 10.5, color: COLOR.muted, width: 16 },
    stepText: { fontFamily: FONT.display800, fontSize: 19, color: COLOR.ink },
    stepEq: { marginLeft: "auto" },
    stepCaret: { width: 3, height: 22, marginLeft: 6, transform: [{ skewX: "-12deg" }] },
    tiles: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 16 },
    tile: {
        width: "31.6%",
        height: 60,
        borderRadius: RADIUS.card,
        backgroundColor: COLOR.wash,
        alignItems: "center",
        justifyContent: "center",
    },
    tileUsed: { backgroundColor: "transparent", borderWidth: 2, borderColor: COLOR.wash2 },
    tileSelected: { backgroundColor: COLOR.ink },
    dim: { opacity: 0.35 },
    tileText: { fontFamily: FONT.display800, fontSize: 24, color: COLOR.ink },
    tileTextUsed: { color: "#C4C4C4" },
    madeTag: {
        position: "absolute",
        top: 5,
        right: 8,
        fontFamily: FONT.mono400,
        fontSize: 9,
        color: COLOR.white,
        opacity: 0.8,
    },
    ops: { flexDirection: "row", gap: 6, marginTop: 10 },
    op: {
        flex: 1,
        height: 50,
        borderRadius: RADIUS.card,
        backgroundColor: COLOR.white,
        borderWidth: 2,
        borderColor: COLOR.line,
        alignItems: "center",
        justifyContent: "center",
    },
    opWide: { flex: 1.3 },
    opOn: { backgroundColor: COLOR.ink, borderColor: COLOR.ink },
    opText: { fontFamily: FONT.sans700, fontSize: 22, color: COLOR.ink },
    opSmall: { fontFamily: FONT.sans700, fontSize: 13, color: COLOR.muted },
    giveUp: { alignItems: "center" },
    next5: {
        height: 44,
        borderRadius: RADIUS.tile,
        borderWidth: 2,
        borderStyle: "dashed",
        borderColor: COLOR.line,
        paddingHorizontal: 14,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
    },
    d5: { flexDirection: "row", alignItems: "center", gap: 5 },
    d5Score: { fontFamily: FONT.display800, fontSize: 14, color: COLOR.ink, marginRight: 4 },
    d5Bar: {
        width: 22,
        height: 10,
        borderRadius: 2,
        backgroundColor: COLOR.wash2,
        transform: [{ skewX: "-20deg" }],
    },
    d5Miss: { backgroundColor: COLOR.ink },
    result: { gap: SPACE.xs },
    resultTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    resultTitle: {
        fontFamily: FONT.display900,
        fontSize: 30,
        ...overhang(30),
        color: COLOR.white,
        letterSpacing: -1,
    },
    badge: {
        fontFamily: FONT.sans700,
        fontSize: 13,
        backgroundColor: COLOR.white,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: RADIUS.sharp,
        overflow: "hidden",
    },
    resultLine: { fontFamily: FONT.sans600, fontSize: 14, color: COLOR.white, opacity: 0.9 },
    share: { gap: SPACE.sm },
    shareText: { fontFamily: FONT.sans600, fontSize: 15, lineHeight: 24, color: COLOR.ink },
    section: { gap: SPACE.xs },
    friend: {
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.md,
        minHeight: 52,
        borderBottomWidth: 1,
        borderBottomColor: COLOR.line,
    },
    friendText: { flex: 1 },
    friendFive: { fontFamily: FONT.display800, fontSize: 16, color: COLOR.ink },
    next: { flexDirection: "row", alignItems: "center", gap: SPACE.md, paddingVertical: SPACE.md },
});
