import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Platform, Pressable, Share, StyleSheet, View } from "react-native";

import type { SeatResultView } from "@rally/contract/duel";
import type { MatchRecord } from "@rally/contract/history";
import type { Lobby } from "@rally/contract/profile";
import type { Mode } from "@rally/contract/primitives";
import { expectedScore } from "@rally/rules/glicko";
import { XP } from "@rally/rules/xp";

import { api } from "./api.ts";
import { copy } from "./copy.ts";
import { takeWaiting } from "./deep-link.ts";
import { ReportActions } from "./report.tsx";
import {
    Cancelled,
    kindOf,
    leaveMatch,
    openSession,
    opponentSeat,
    seatName,
    useMatchView,
    useNow,
} from "./duel.tsx";
import {
    outcomeOf,
    ratingMaths,
    rowsFromRecord,
    secondsText,
    slowestTemplate,
    statsOf,
    timingBars,
    type MatchView,
    type Outcome,
    type RatingMaths,
    type ReachEnd,
    type RecallEnd,
    type Row,
} from "./match.ts";
import { RematchPanel } from "./rematch.tsx";
import { useSession } from "./session.ts";
import { Text } from "./text.tsx";
import {
    Button,
    Card,
    COLOR,
    FONT,
    HATCH,
    Icon,
    Label,
    LiveDot,
    Num,
    OpponentTag,
    Panel,
    RADIUS,
    Screen,
    Skeleton,
    SPACE,
    Stripes,
    feedback,
    useYou,
    type OpponentKind,
} from "./ui.tsx";

/**
 * The result (product.md 2.8): who won, the rating change with before and after and the inputs
 * Glicko-2 used, seconds per question for both players with your slow ones marked, accuracy,
 * average and best run, one drill for your slowest question type, and Rematch (2.9). Below the
 * fold: XP and league points, the streak and share. "Saving your rating" shows while the match
 * is still on its way to the database. A finished match opened from history draws from its record.
 */

type Summary = {
    mode: Mode;
    rated: boolean;
    ghost: boolean;
    you: number;
    them: number;
    themName: string;
    themId: string | null;
    themKind: OpponentKind;
    ending: MatchRecord["ending"];
    seats: SeatResultView[];
    saving: boolean;
    rows: Row[][];
    reach: ReachEnd[];
    recall: RecallEnd[];
};

function fromView(view: MatchView, record: MatchRecord | null): Summary | null {
    const result = view.result;
    if (!result) return null;
    const them = opponentSeat(view);
    const plate = view.seats.find((s) => s.seat === them);
    return {
        mode: view.mode,
        rated: view.rated,
        ghost: result.ghost,
        you: view.you,
        them,
        themName: seatName(plate),
        themId: plate?.player?.id ?? null,
        themKind: kindOf(plate),
        ending: result.ending,
        seats: result.seats,
        saving: result.saving && !view.saved,
        rows: record ? rowsFromRecord(record) : view.rows,
        reach: view.reach.ends,
        recall: view.recall.ends,
    };
}

function fromRecord(record: MatchRecord): Summary | null {
    const you = record.you;
    if (you === null) return null;
    const theirs = record.seats.find((s) => s.seat !== you);
    const them = theirs?.seat ?? (you === 0 ? 1 : 0);
    const mine = record.seats.find((s) => s.seat === you);
    const rows = rowsFromRecord(record);
    return {
        mode: record.mode,
        rated: record.rated,
        ghost: record.seats.some((s) => s.ghost),
        you,
        them,
        themName:
            theirs?.player === null
                ? copy.duel.pace
                : (theirs?.player?.username ?? copy.duel.deleted),
        themId: theirs?.player?.id ?? null,
        themKind: theirs?.player === null ? "pace" : theirs?.ghost ? "ghost" : "live",
        ending: record.ending,
        seats: record.seats.map((seat) => ({
            seat: seat.seat,
            result: seat.result,
            place: seat.result === 1 ? 1 : 2,
            score: (rows[seat.seat] ?? []).filter((r) => r.ms !== null).length,
            rating: seat.rating,
            ratingAfter: seat.ratingAfter,
            deviation: seat.deviation,
            deviationAfter: seat.deviationAfter,
            expected:
                seat.seat === you && mine?.rating != null && theirs?.rating != null
                    ? expectedScore(
                          { rating: mine.rating },
                          { rating: theirs.rating, deviation: theirs.deviation ?? 0, score: 0 },
                      )
                    : null,
        })),
        saving: false,
        rows,
        reach: [],
        recall: [],
    };
}

export function Results() {
    const { id } = useLocalSearchParams<{ id: string }>();
    const router = useRouter();
    const sessionState = useSession();
    const session = id ? openSession(id) : null;
    const view = useMatchView(session);
    const [record, setRecord] = useState<MatchRecord | null>(null);
    const [failed, setFailed] = useState(false);
    const [lobby, setLobby] = useState<Lobby | null>(null);
    const guest = sessionState.status !== "in";
    const saved = view?.saved ?? true;

    const load = useCallback(() => {
        if (!id) return;
        api("GET /v1/matches/:id", { params: { id } })
            .then((next) => {
                setRecord(next);
                setFailed(false);
            })
            .catch(() => setFailed(true));
    }, [id]);

    useEffect(() => {
        if (saved) load();
    }, [saved, load]);

    useEffect(() => {
        if (guest || !saved) return;
        api("GET /v1/lobby")
            .then(setLobby)
            .catch(() => undefined);
    }, [guest, saved]);

    useEffect(() => () => leaveMatch(id ?? ""), [id]);

    const next = view?.rematch.next ?? null;
    useEffect(() => {
        if (next) router.replace(`/duel/${next}`);
    }, [next, router]);

    const summary = useMemo(
        () => (view?.result ? fromView(view, record) : record ? fromRecord(record) : null),
        [view, record],
    );
    const rematchOpen =
        !!view?.result?.rematchUntil && view.rematch.closed === null && !view.rematch.next;
    const now = useNow(250, rematchOpen);

    const done = () => {
        if (id) leaveMatch(id);
        const waiting = takeWaiting();
        if (waiting) router.replace(waiting as Href);
        else if (Platform.OS === "web") router.replace("/");
        // Back to the lobby already under the result, so the stack never holds two.
        else router.dismissTo("/lobby");
    };
    const again = () => {
        if (id) leaveMatch(id);
        const mode = summary?.mode ?? "sprint";
        const ghost = guest || summary?.themKind !== "live";
        router.replace(
            `/search?mode=${mode}&rated=${summary?.rated && !guest ? 1 : 0}${ghost ? "&ghost=1" : ""}`,
        );
    };

    if (!summary) {
        return (
            <Screen
                title={copy.results.title}
                right={<DoneLink onPress={done} />}
                padded
                testID="results-screen"
            >
                {failed ? (
                    <View style={styles.gap}>
                        <Text style={styles.body}>{copy.results.loadFailed}</Text>
                        <Button label={copy.results.retry} onPress={load} kind="ink" size="md" />
                    </View>
                ) : (
                    <View style={styles.gap}>
                        <Skeleton height={150} radius={RADIUS.panel} />
                        <Skeleton height={44} />
                        <Skeleton height={140} />
                    </View>
                )}
            </Screen>
        );
    }

    const outcome = outcomeOf(summary, summary.you);
    if (outcome === "void" || outcome === "aborted") {
        return (
            <Screen
                title={outcome === "void" ? copy.results.cancelledTitle : copy.results.abortedTitle}
                right={<DoneLink onPress={done} />}
                testID="results-screen"
            >
                {outcome === "void" ? (
                    <Cancelled onDone={done} />
                ) : (
                    <View style={styles.cancelled}>
                        <Text style={styles.body}>{copy.results.aborted}</Text>
                        <Button label={copy.duel.backToLobby} onPress={done} kind="ink" size="md" />
                    </View>
                )}
            </Screen>
        );
    }

    const maths = summary.rated ? ratingMaths(summary.seats, summary.you) : null;
    const mine = summary.seats.find((s) => s.seat === summary.you);
    const theirs = summary.seats.find((s) => s.seat === summary.them);
    const score = `${Math.round(mine?.score ?? 0)}–${Math.round(theirs?.score ?? 0)}`;

    const detail =
        summary.mode === "sprint" ? (
            <SprintDetail summary={summary} onDrill={(t) => router.push(`/drill/${t}`)} />
        ) : summary.mode === "reach" ? (
            <ReachDetail summary={summary} />
        ) : (
            <RecallDetail summary={summary} />
        );
    // The rematch is open for 15 seconds. Sprint's detail is short; the round lists of Reach and
    // Recall run long, so their actions come first and Rematch is in view without scrolling.
    const actions = (
        <View style={styles.actions}>
            {guest ? (
                <View style={styles.gap}>
                    <Button
                        label={copy.results.save}
                        onPress={() => router.push("/save")}
                        testID="results-save"
                    />
                    <Text style={styles.note}>{copy.results.saveNote}</Text>
                    <Button
                        label={copy.rematch.playAgain}
                        kind="outline"
                        size="md"
                        onPress={again}
                        testID="results-again"
                    />
                    <Button
                        kind="quiet"
                        label={copy.results.notNow}
                        onPress={done}
                        testID="results-not-now"
                    />
                </View>
            ) : view ? (
                <RematchPanel
                    session={session}
                    view={view}
                    now={now}
                    them={summary.them}
                    onNewOpponent={again}
                />
            ) : (
                <Button
                    label={copy.rematch.newOpponent}
                    onPress={again}
                    size="md"
                    testID="results-new"
                />
            )}
        </View>
    );
    return (
        <Screen
            title={copy.results.outcome[outcome]}
            right={<DoneLink onPress={done} />}
            testID="results-screen"
        >
            <Top summary={summary} maths={maths} score={score} guest={guest} />
            {maths ? <Maths maths={maths} summary={summary} /> : null}
            {summary.mode === "sprint" ? detail : actions}
            {summary.mode === "sprint" ? actions : detail}
            <Below
                summary={summary}
                outcome={outcome}
                maths={maths}
                guest={guest}
                lobby={lobby}
                score={score}
            />
            {!guest && summary.themKind === "live" && summary.themId ? (
                <View style={styles.report}>
                    <ReportActions
                        playerId={summary.themId}
                        name={summary.themName}
                        matchId={id ?? null}
                    />
                </View>
            ) : null}
        </Screen>
    );
}

function DoneLink({ onPress }: { onPress: () => void }) {
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={copy.results.done}
            onPress={onPress}
            // Done sits where Resign was; a hold meant for Resign shouldn't skip the result.
            onLongPress={() => undefined}
            hitSlop={10}
            testID="results-done"
        >
            <Text style={styles.done}>{copy.results.done}</Text>
        </Pressable>
    );
}

/** The orange field: who it was against, the score, and the rating change with before and after. */
function Top({
    summary,
    maths,
    score,
    guest,
}: {
    summary: Summary;
    maths: RatingMaths | null;
    score: string;
    guest: boolean;
}) {
    const you = useYou();
    const waiting = summary.rated && !maths;
    return (
        <Panel
            tone="you"
            style={[styles.top, !maths && !waiting && styles.topSpread]}
            testID="results-top"
        >
            <View style={styles.topRow}>
                <View style={styles.vs}>
                    <Num size={30} color={COLOR.white}>
                        {copy.results.vs(summary.themName)}
                    </Num>
                    {summary.themKind !== "live" ? <OpponentTag kind={summary.themKind} /> : null}
                </View>
                <Text style={[styles.scoreChip, { color: you.youDeep }]} testID="results-score">
                    {score}
                </Text>
            </View>
            <View style={styles.change}>
                {maths ? (
                    <Num size={74} color={COLOR.white} testID="results-change">
                        {copy.results.change(maths.change)}
                    </Num>
                ) : waiting ? (
                    <Skeleton width={120} height={64} style={styles.changeWait} />
                ) : null}
                <Text style={styles.changeLine}>
                    {maths
                        ? copy.results.beforeAfter(summary.mode, maths.before, maths.after)
                        : waiting
                          ? copy.results.saving
                          : guest
                            ? copy.results.guestLine
                            : copy.results.unrated}
                </Text>
            </View>
            {summary.saving ? (
                <View
                    style={styles.saving}
                    accessibilityLiveRegion="polite"
                    testID="results-saving"
                >
                    <LiveDot />
                    <Text style={styles.savingText}>{copy.results.saving}</Text>
                </View>
            ) : null}
        </Panel>
    );
}

/** Opponent, Expected, Result and Deviation; tapping opens how the change was worked out. */
function Maths({ maths, summary }: { maths: RatingMaths; summary: Summary }) {
    const [open, setOpen] = useState(false);
    const them = summary.seats.find((s) => s.seat === summary.them);
    return (
        <View>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={copy.results.howLabel}
                accessibilityState={{ expanded: open }}
                onPress={() => {
                    feedback.tap();
                    setOpen(!open);
                }}
                style={styles.mathRow}
                testID="results-maths"
            >
                <MathCell
                    label={copy.results.opponent}
                    value={maths.opponent === null ? "" : String(maths.opponent)}
                />
                <MathCell label={copy.results.expected} value={maths.expected.toFixed(2)} />
                <MathCell label={copy.results.result} value={copy.results.score(maths.score)} />
                <MathCell
                    label={copy.results.deviation}
                    value={`${maths.deviation} → ${maths.deviationAfter}`}
                />
            </Pressable>
            {open ? (
                <Card style={styles.how} testID="results-how">
                    <Text style={styles.howTitle}>{copy.results.howTitle}</Text>
                    <Text style={styles.howLine}>
                        {copy.results.howYou(maths.before, maths.deviation)}
                    </Text>
                    <Text style={styles.howLine}>
                        {copy.results.howThem(
                            summary.themName,
                            maths.opponent,
                            them?.deviation == null ? null : Math.round(them.deviation),
                        )}
                    </Text>
                    <Text style={styles.howLine}>
                        {copy.results.howExpected(maths.expected.toFixed(2))}
                    </Text>
                    <Text style={styles.howLine}>{copy.results.howResult(maths.score)}</Text>
                    <Text style={styles.howLine}>
                        {copy.results.howChange(
                            maths.change,
                            maths.deviation,
                            maths.deviationAfter,
                        )}
                    </Text>
                    {summary.ghost ? (
                        <Text style={styles.howStrong}>{copy.results.half}</Text>
                    ) : null}
                    <Text style={styles.howNote}>{copy.results.howGlicko}</Text>
                </Card>
            ) : null}
        </View>
    );
}

function MathCell({ label, value }: { label: string; value: string }) {
    return (
        <View style={styles.mathCell}>
            <Text style={styles.mathLabel}>{label}</Text>
            <Text style={styles.mathValue}>{value}</Text>
        </View>
    );
}

function SprintDetail({
    summary,
    onDrill,
}: {
    summary: Summary;
    onDrill: (template: number) => void;
}) {
    const you = useYou();
    const mine = summary.rows[summary.you] ?? [];
    const theirs = summary.rows[summary.them] ?? [];
    const bars = timingBars(mine, theirs);
    const top = Math.max(3000, ...bars.flatMap((b) => [b.you ?? 0, b.them ?? 0]));
    const stats = statsOf(mine);
    const slowest = slowestTemplate(mine);
    const slowBands = [
        { color: you.you, width: 3 },
        { color: you.youTint, width: 2 },
    ];
    return (
        <>
            <Card style={styles.chart} testID="results-chart">
                <View style={styles.chartHead}>
                    <Label>{copy.results.perQuestion}</Label>
                    <View style={styles.legend}>
                        <LegendKey color={you.you} label={copy.duel.you} />
                        <LegendKey color={COLOR.ink} label={summary.themName} />
                    </View>
                </View>
                <View
                    style={styles.bars}
                    accessible
                    accessibilityLabel={copy.results.chartLabel(
                        stats.averageMs === null ? null : secondsText(stats.averageMs),
                        bars.filter((b) => b.slow).length,
                    )}
                >
                    {bars.map((bar) => (
                        <View key={bar.idx} style={styles.barPair}>
                            <View
                                style={[
                                    styles.bar,
                                    {
                                        height: `${((bar.you ?? 0) / top) * 100}%`,
                                        backgroundColor: bar.slow ? "transparent" : you.you,
                                    },
                                ]}
                            >
                                {bar.slow ? <Stripes bands={slowBands} /> : null}
                            </View>
                            <View
                                style={[
                                    styles.bar,
                                    {
                                        height: `${((bar.them ?? 0) / top) * 100}%`,
                                        backgroundColor: COLOR.ink,
                                    },
                                ]}
                            />
                        </View>
                    ))}
                </View>
                <View style={styles.axis}>
                    <Text style={styles.axisText}>{copy.results.q(1)}</Text>
                    <Text style={styles.axisText}>
                        {copy.results.q(Math.ceil(bars.length / 2))}
                    </Text>
                    <Text style={styles.axisText}>{copy.results.q(bars.length)}</Text>
                </View>
            </Card>
            <View style={styles.stats}>
                <Stat label={copy.results.accuracy} value={`${stats.correct}/${stats.attempts}`} />
                <Stat
                    label={copy.results.average}
                    value={
                        stats.averageMs === null
                            ? copy.results.noValue
                            : secondsText(stats.averageMs)
                    }
                />
                <Stat label={copy.results.bestCombo} value={String(stats.bestCombo)} />
            </View>
            {slowest ? (
                <Card style={styles.drill} testID="results-drill">
                    <View style={styles.drillText}>
                        <Text style={styles.drillTitle}>
                            {copy.results.slowest(copy.results.templates[slowest.template] ?? "")}
                        </Text>
                        <Text style={styles.drillLine}>
                            {copy.results.slowestLine(
                                secondsText(slowest.ms),
                                secondsText(slowest.others),
                            )}
                        </Text>
                    </View>
                    <Button
                        label={copy.results.drill}
                        kind="ink"
                        size="sm"
                        onPress={() => onDrill(slowest.template)}
                        testID="results-drill-start"
                    />
                </Card>
            ) : null}
        </>
    );
}

function LegendKey({ color, label }: { color: string; label: string }) {
    return (
        <View style={styles.legendKey}>
            <View style={[styles.legendSwatch, { backgroundColor: color }]} />
            <Text style={styles.legendText} numberOfLines={1}>
                {label}
            </Text>
        </View>
    );
}

function Stat({ label, value }: { label: string; value: string }) {
    return (
        <View style={styles.stat}>
            <Text style={styles.statLabel}>{label}</Text>
            <Text style={styles.statValue}>{value}</Text>
        </View>
    );
}

function ReachDetail({ summary }: { summary: Summary }) {
    const mine = summary.rows[summary.you] ?? [];
    const theirs = summary.rows[summary.them] ?? [];
    const rounds =
        summary.reach.length > 0
            ? summary.reach.map((end) => end.round)
            : [...new Set([...mine, ...theirs].map((r) => r.idx))].sort((a, b) => a - b);
    // A duel resigned before the first round ended has nothing to list.
    if (rounds.length === 0) return null;
    return (
        <View style={styles.rounds} testID="results-rounds">
            <Label>{copy.results.rounds}</Label>
            {rounds.map((round) => {
                const end = summary.reach.find((e) => e.round === round);
                const me = mine.find((r) => r.idx === round);
                const them = theirs.find((r) => r.idx === round);
                const winner = end
                    ? end.winner === null
                        ? copy.results.sharedRound
                        : end.winner === summary.you
                          ? copy.results.youTook
                          : copy.results.theyTook(summary.themName)
                    : me?.ms != null
                      ? copy.results.youTook
                      : them?.ms != null
                        ? copy.results.theyTook(summary.themName)
                        : copy.results.sharedRound;
                return (
                    <Card key={round} style={styles.roundCard}>
                        <View style={styles.roundHead}>
                            <Text style={styles.roundTitle}>{copy.results.roundN(round + 1)}</Text>
                            <Text style={styles.roundWinner}>{winner}</Text>
                        </View>
                        {end ? (
                            <Text style={styles.roundTarget}>
                                {copy.results.target(end.target)}
                            </Text>
                        ) : null}
                        {[summary.you, summary.them].map((seat) => {
                            const path = end?.seats.find((s) => s.seat === seat);
                            const row = (seat === summary.you ? mine : theirs).find(
                                (r) => r.idx === round,
                            );
                            const name = seat === summary.you ? copy.duel.you : summary.themName;
                            const ms = path?.solvedMs ?? row?.ms ?? null;
                            return (
                                <View key={seat} style={styles.pathLine}>
                                    <PathMark mine={seat === summary.you} />
                                    <Text
                                        style={styles.pathName}
                                        numberOfLines={1}
                                        ellipsizeMode="tail"
                                    >
                                        {name}
                                    </Text>
                                    <Text style={styles.pathSteps} numberOfLines={2}>
                                        {path
                                            ? path.path.length > 0
                                                ? path.path
                                                      .map(
                                                          (s) =>
                                                              `${s.a} ${s.op === "-" ? "−" : s.op} ${s.b}`,
                                                      )
                                                      .join(", ")
                                                : copy.results.noSteps
                                            : ""}
                                    </Text>
                                    <Text style={styles.pathTime}>
                                        {ms !== null
                                            ? secondsText(ms)
                                            : path
                                              ? copy.results.bestTile(path.best)
                                              : copy.results.missed}
                                    </Text>
                                </View>
                            );
                        })}
                    </Card>
                );
            })}
        </View>
    );
}

function RecallDetail({ summary }: { summary: Summary }) {
    const mine = summary.rows[summary.you] ?? [];
    const theirs = summary.rows[summary.them] ?? [];
    const reached = Math.max(0, ...[...mine, ...theirs].map((r) => r.idx + 1));
    const rounds = Array.from({ length: reached }, (_, i) => i);
    if (reached === 0) return null;
    return (
        <View style={styles.rounds} testID="results-rounds">
            <Label>{copy.results.reached(reached)}</Label>
            {rounds.map((round) => {
                const end = summary.recall.find((e) => e.round === round);
                const me = mine.find((r) => r.idx === round);
                const them = theirs.find((r) => r.idx === round);
                return (
                    <Card key={round} style={styles.roundCard}>
                        <View style={styles.roundHead}>
                            <Text style={styles.roundTitle}>{copy.results.roundN(round + 1)}</Text>
                            {end?.replay ? (
                                <Text style={styles.roundWinner}>{copy.results.replayed}</Text>
                            ) : null}
                        </View>
                        {end ? (
                            <Text style={styles.roundTarget}>
                                {copy.recall.sequence(end.numbers.join(" + "), end.sum)}
                            </Text>
                        ) : null}
                        {[
                            { seat: summary.you, row: me, name: copy.duel.you },
                            { seat: summary.them, row: them, name: summary.themName },
                        ].map(({ seat, row, name }) => (
                            <View key={seat} style={styles.pathLine}>
                                <PathMark mine={seat === summary.you} />
                                <Text
                                    style={styles.pathName}
                                    numberOfLines={1}
                                    ellipsizeMode="tail"
                                >
                                    {name}
                                </Text>
                                <Text style={styles.pathTime}>
                                    {row?.ms != null ? secondsText(row.ms) : copy.results.missed}
                                </Text>
                            </View>
                        ))}
                    </Card>
                );
            })}
        </View>
    );
}

function PathMark({ mine }: { mine: boolean }) {
    const you = useYou();
    return (
        <View style={[styles.pathMark, mine ? { backgroundColor: you.you } : styles.pathMarkThem]}>
            {mine ? null : <Stripes bands={HATCH} />}
        </View>
    );
}

/** Below the fold: XP and league points, the streak, and share. */
function Below({
    summary,
    outcome,
    maths,
    guest,
    lobby,
    score,
}: {
    summary: Summary;
    outcome: Outcome;
    maths: RatingMaths | null;
    guest: boolean;
    lobby: Lobby | null;
    score: string;
}) {
    if (guest) return null;
    const win = outcome === "won";
    const xp = summary.rated
        ? (XP.rated + (win ? XP.win : 0)) * (summary.ghost ? 0.5 : 1)
        : XP.unrated;
    const share = () => {
        Share.share({
            message: copy.results.shareText(summary.mode, outcome, score, maths?.change ?? null),
        }).catch(() => undefined);
    };
    return (
        <View style={styles.below} testID="results-below">
            <View style={styles.belowRow}>
                <View style={styles.belowText}>
                    <Text style={styles.belowLabel}>{copy.results.xp}</Text>
                    {summary.rated ? null : (
                        <Text style={styles.belowDetail}>{copy.results.xpUnratedCap}</Text>
                    )}
                </View>
                <Text style={styles.belowValue}>
                    {summary.rated ? copy.results.xpRated(xp) : copy.results.xpUnrated(xp)}
                </Text>
            </View>
            {lobby ? (
                <View style={styles.belowRow}>
                    <Icon name="flame" size={16} color={COLOR.ink} />
                    <Text style={styles.belowLabel}>{copy.results.streak}</Text>
                    <Text style={styles.belowValue}>
                        {copy.results.streakLine(lobby.streak.current, lobby.streak.playedToday)}
                    </Text>
                </View>
            ) : null}
            <Button
                label={copy.results.share}
                kind="outline"
                size="md"
                icon={<Icon name="share" size={18} color={COLOR.ink} />}
                onPress={share}
                testID="results-share"
            />
        </View>
    );
}

const styles = StyleSheet.create({
    gap: { gap: SPACE.sm },
    report: { marginHorizontal: 16, marginBottom: SPACE.xxl },
    body: { fontFamily: FONT.sans500, fontSize: 16, lineHeight: 24, color: COLOR.ink2 },
    note: { fontFamily: FONT.sans500, fontSize: 13, lineHeight: 19, color: COLOR.muted },
    cancelled: { gap: SPACE.lg, padding: SPACE.lg },
    done: { fontFamily: FONT.sans600, fontSize: 13, color: COLOR.muted },
    top: { marginHorizontal: 16, minHeight: 150, paddingHorizontal: 20, paddingVertical: 16 },
    topSpread: { justifyContent: "space-between" },
    topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    vs: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, flexShrink: 1 },
    scoreChip: {
        fontFamily: FONT.sans700,
        fontSize: 13,
        backgroundColor: COLOR.white,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 3,
        overflow: "hidden",
    },
    change: { flexDirection: "row", alignItems: "flex-end", gap: 12, marginTop: 10 },
    changeWait: { backgroundColor: "rgba(255,255,255,0.25)" },
    changeLine: {
        fontFamily: FONT.sans600,
        fontSize: 14,
        color: COLOR.white,
        opacity: 0.9,
        paddingBottom: 8,
        flexShrink: 1,
    },
    saving: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
    savingText: { fontFamily: FONT.sans600, fontSize: 12.5, color: COLOR.white },
    mathRow: { flexDirection: "row", marginHorizontal: 16, marginTop: 12 },
    mathCell: { flex: 1 },
    mathLabel: { fontFamily: FONT.sans500, fontSize: 11, color: COLOR.muted },
    mathValue: { fontFamily: FONT.display800, fontSize: 17, color: COLOR.ink, marginTop: 1 },
    how: { marginHorizontal: 16, marginTop: 10, padding: 14, gap: 6 },
    howTitle: { fontFamily: FONT.display800, fontSize: 18, color: COLOR.ink },
    howLine: { fontFamily: FONT.sans500, fontSize: 13.5, lineHeight: 20, color: COLOR.ink2 },
    howStrong: { fontFamily: FONT.sans700, fontSize: 13.5, lineHeight: 20, color: COLOR.ink },
    howNote: { fontFamily: FONT.sans500, fontSize: 12.5, lineHeight: 19, color: COLOR.muted },
    chart: {
        marginHorizontal: 16,
        marginTop: 14,
        paddingHorizontal: 14,
        paddingTop: 14,
        paddingBottom: 10,
    },
    chartHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    legend: { flexDirection: "row", gap: 10, flexShrink: 1 },
    legendKey: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 },
    legendSwatch: { width: 10, height: 6, transform: [{ skewX: "-20deg" }] },
    legendText: { fontFamily: FONT.sans600, fontSize: 11, color: COLOR.muted, maxWidth: 90 },
    bars: { flexDirection: "row", gap: 3, height: 100, alignItems: "flex-end", marginTop: 10 },
    barPair: { flex: 1, flexDirection: "row", gap: 1, height: "100%", alignItems: "flex-end" },
    bar: {
        flex: 1,
        borderTopLeftRadius: 2,
        borderTopRightRadius: 2,
        overflow: "hidden",
        minHeight: 0,
    },
    axis: { flexDirection: "row", justifyContent: "space-between", marginTop: 6 },
    axisText: { fontFamily: FONT.mono400, fontSize: 10, color: COLOR.muted },
    stats: { flexDirection: "row", gap: 8, marginHorizontal: 16, marginTop: 10 },
    stat: {
        flex: 1,
        backgroundColor: COLOR.wash,
        borderRadius: RADIUS.card,
        paddingHorizontal: 12,
        paddingVertical: 10,
    },
    statLabel: { fontFamily: FONT.sans500, fontSize: 11, color: COLOR.muted },
    statValue: { fontFamily: FONT.display800, fontSize: 22, color: COLOR.ink },
    drill: {
        marginHorizontal: 16,
        marginTop: 10,
        paddingHorizontal: 14,
        paddingVertical: 12,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
    },
    drillText: { flex: 1 },
    drillTitle: { fontFamily: FONT.sans700, fontSize: 13.5, color: COLOR.ink },
    drillLine: { fontFamily: FONT.sans500, fontSize: 12.5, lineHeight: 18, color: COLOR.ink },
    actions: { marginHorizontal: 16, marginTop: 12 },
    rounds: { marginHorizontal: 16, marginTop: 14, gap: 8 },
    roundCard: { padding: 12, gap: 6 },
    roundHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    roundTitle: { fontFamily: FONT.display800, fontSize: 17, color: COLOR.ink },
    roundWinner: { fontFamily: FONT.sans600, fontSize: 12.5, color: COLOR.ink2 },
    roundTarget: { fontFamily: FONT.sans500, fontSize: 12.5, color: COLOR.muted },
    pathLine: { flexDirection: "row", alignItems: "center", gap: 8 },
    pathMark: {
        width: 14,
        height: 10,
        borderRadius: 2,
        overflow: "hidden",
        transform: [{ skewX: "-20deg" }],
    },
    pathMarkThem: { backgroundColor: COLOR.ink },
    pathName: { fontFamily: FONT.sans700, fontSize: 13, color: COLOR.ink, width: 96 },
    pathSteps: { flex: 1, fontFamily: FONT.sans500, fontSize: 12.5, color: COLOR.ink2 },
    pathTime: { marginLeft: "auto", fontFamily: FONT.sans600, fontSize: 12.5, color: COLOR.ink },
    below: {
        marginHorizontal: 16,
        marginTop: SPACE.xl,
        paddingTop: SPACE.lg,
        borderTopWidth: 1,
        borderTopColor: COLOR.line,
        gap: SPACE.md,
        paddingBottom: SPACE.xl,
    },
    belowRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    belowText: { flexShrink: 1, gap: 2 },
    belowLabel: { fontFamily: FONT.sans600, fontSize: 14, color: COLOR.ink },
    belowDetail: { fontFamily: FONT.sans500, fontSize: 12.5, lineHeight: 17, color: COLOR.muted },
    belowValue: { marginLeft: "auto", fontFamily: FONT.sans600, fontSize: 14, color: COLOR.ink2 },
});
