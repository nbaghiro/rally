import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { REACH_OPS, stepValue, type ReachOp } from "@rally/rules/reach";

import { copy } from "./copy.ts";
import { seatName, type MatchSession } from "./duel.tsx";
import { boardFromPath, reachBestOf, type MatchView, type ReachEnd } from "./match.ts";
import { Motion } from "./motion.tsx";
import { Text } from "./text.tsx";
import { COLOR, FONT, Num, Panel, RADIUS, SPACE, Stripes, HATCH, feedback, useYou } from "./ui.tsx";

/**
 * Reach (product.md 2.5), laid out as the Rally daily screen with the scoreboard on top: the target
 * on the hatch with the round clock, your steps so far, the tiles, and + − × ÷ with Undo and Reset.
 * Pick a tile, an operator and a second tile to make a new one; steps that would give zero, a
 * negative or a fraction aren't offered. The other player's distance shows live; their path shows
 * in the pause after the round.
 */

/** The device clock, read when a step is made. */
function localNow(): number {
    return Date.now();
}

const DISPLAY: Record<ReachOp, string> = { "+": "+", "-": "−", "×": "×", "÷": "÷" };

export function ReachBoard({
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
    const you = useYou();
    const round = view.reach.round;
    const board = useMemo(
        () => (round ? boardFromPath(round.tiles, round.target, view.reach.path) : null),
        [round, view.reach.path],
    );
    // The selection belongs to one round, so a new round starts with nothing picked.
    const roundKey = round ? `${round.round}:${round.attempt}:${round.startsAt}` : "";
    const [selection, setSelection] = useState<{
        key: string;
        first: number | null;
        op: ReachOp | null;
    }>({ key: "", first: null, op: null });
    const first = selection.key === roundKey ? selection.first : null;
    const op = selection.key === roundKey ? selection.op : null;
    const setFirst = (next: number | null) =>
        setSelection((s) => ({ key: roundKey, first: next, op: s.key === roundKey ? s.op : null }));
    const setOp = (next: ReachOp | null) =>
        setSelection((s) => ({
            key: roundKey,
            first: s.key === roundKey ? s.first : null,
            op: next,
        }));

    const end = view.reach.ends.find((e) => e.round === round?.round);
    const pausing = view.phase === "between" && end !== undefined;
    const inRound =
        !!round &&
        !pausing &&
        now >= session.socket.toLocal(round.startsAt) &&
        now < session.socket.toLocal(round.endsAt);
    const solved = !!board && !!round && board.steps.at(-1)?.value === round.target;
    const active = enabled && inRound && !solved;

    if (!round || !board) {
        return (
            <View style={styles.wait} testID="reach-board">
                <Text style={styles.muted}>{copy.reach.waiting}</Text>
            </View>
        );
    }

    const myDistance = Math.abs(board.closest - round.target);
    const theirDistance = view.reach.distances[them];
    const current = board.steps.at(-1)?.value ?? board.closest;
    const firstValue = first === null ? null : (board.tiles[first] ?? null);

    const pickTile = (index: number) => {
        if (!active || board.used[index]) return;
        const at = localNow();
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
        if (stepValue(a, op, b) === null) return;
        const step = { a, op, b };
        session.send({
            type: "step",
            round: round.round,
            ...step,
            elapsed: Math.max(0, at - session.socket.toLocal(round.startsAt)),
        });
        session.dispatch({ type: "local:step", step });
        const next = boardFromPath(round.tiles, round.target, [...view.reach.path, step]);
        const made = next.tiles.length - 1;
        if (next.tiles[made] === round.target) feedback.correct();
        setFirst(next.tiles[made] === round.target ? null : made);
        setOp(null);
    };

    const pickOp = (next: ReachOp) => {
        if (!active || first === null) return;
        feedback.tap();
        setOp(next === op ? null : next);
    };

    const undo = () => {
        if (!active || board.steps.length === 0) return;
        feedback.tap();
        session.send({ type: "undo", round: round.round });
        session.dispatch({ type: "local:undo" });
        setFirst(null);
        setOp(null);
    };

    const reset = () => {
        if (!active || board.steps.length === 0) return;
        feedback.tap();
        session.send({ type: "reset", round: round.round });
        session.dispatch({ type: "local:reset" });
        setFirst(null);
        setOp(null);
    };

    const bestOf = reachBestOf(view.settings);

    return (
        <ScrollView
            style={styles.board}
            contentContainerStyle={styles.content}
            testID="reach-board"
            scrollEnabled={pausing}
        >
            <Text style={styles.roundLine}>
                {copy.reach.roundLine(round.round + 1, bestOf, round.attempt > 0)}
            </Text>
            <Panel tone="hatch" style={styles.target} testID="reach-target">
                <Text style={styles.targetSmall}>{copy.reach.reachExactly}</Text>
                <Num size={104} color={COLOR.white}>
                    {round.target}
                </Num>
                <Text style={styles.now} testID="reach-distance-you">
                    {myDistance === 0
                        ? copy.reach.exact
                        : copy.reach.nowAt(current, Math.abs(current - round.target))}
                </Text>
                <Text style={styles.theirs} testID="reach-distance-them">
                    {theirDistance === undefined
                        ? ""
                        : theirDistance === 0
                          ? copy.reach.theyExact(seatName(view.seats[them]))
                          : copy.reach.away(seatName(view.seats[them]), theirDistance)}
                </Text>
            </Panel>

            {pausing && end ? (
                <RoundPaths end={end} view={view} them={them} />
            ) : (
                <>
                    <View style={styles.steps}>
                        {board.steps.map((step, i) => (
                            <View key={i} style={styles.step}>
                                <Text style={styles.stepKey}>{i + 1}</Text>
                                <Text style={styles.stepText}>
                                    {`${board.tiles[step.a]} ${DISPLAY[step.op]} ${board.tiles[step.b]}`}
                                </Text>
                                <Text
                                    style={[
                                        styles.stepText,
                                        { color: you.you, marginLeft: "auto" },
                                    ]}
                                >
                                    {`= ${step.value}`}
                                </Text>
                            </View>
                        ))}
                        {firstValue !== null && !solved ? (
                            <View
                                style={[styles.step, styles.stepCurrent, { borderColor: you.you }]}
                            >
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
                            if (board.used[index] && index >= round.tiles.length) return null;
                            const used = board.used[index] === true;
                            const made = index >= round.tiles.length;
                            const selected = index === first;
                            const offered =
                                first !== null &&
                                op !== null &&
                                index !== first &&
                                !used &&
                                stepValue(board.tiles[first] as number, op, value) !== null;
                            const dim =
                                first !== null &&
                                op !== null &&
                                index !== first &&
                                !offered &&
                                !used;
                            return (
                                <Pressable
                                    key={index}
                                    accessibilityRole="button"
                                    accessibilityLabel={copy.reach.tileLabel(value, made, used)}
                                    accessibilityState={{ disabled: used || !active, selected }}
                                    onPress={() => pickTile(index)}
                                    style={[
                                        styles.tile,
                                        used && styles.tileUsed,
                                        made && !used && { backgroundColor: you.you },
                                        selected && styles.tileSelected,
                                        dim && styles.tileDim,
                                    ]}
                                    testID={`reach-tile-${index}`}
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
                                    onPress={() => (usable ? pickOp(o) : undefined)}
                                    style={[
                                        styles.op,
                                        on && styles.opOn,
                                        !usable && first !== null && styles.tileDim,
                                    ]}
                                    testID={`reach-op-${o}`}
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
                            onPress={undo}
                            style={[styles.op, styles.opWide]}
                            testID="reach-undo"
                        >
                            <Text style={styles.opSmall}>{copy.reach.undo}</Text>
                        </Pressable>
                    </View>
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={copy.reach.reset}
                        onPress={reset}
                        style={styles.reset}
                        hitSlop={8}
                        testID="reach-reset"
                    >
                        <Text style={styles.resetText}>{copy.reach.reset}</Text>
                    </Pressable>
                </>
            )}
        </ScrollView>
    );
}

/** The pause between rounds: who took it and both players' paths with their times. */
function RoundPaths({ end, view, them }: { end: ReachEnd; view: MatchView; them: number }) {
    const you = useYou();
    const title = end.replay
        ? copy.reach.replay
        : end.winner === null
          ? copy.reach.shared
          : end.winner === view.you
            ? copy.reach.youTook(end.round + 1)
            : copy.reach.theyTook(seatName(view.seats[end.winner]), end.round + 1);
    return (
        <View style={styles.paths} testID="reach-round-end">
            <Text style={styles.pathsTitle} accessibilityLiveRegion="polite">
                {title}
            </Text>
            {[view.you, them].map((seat) => {
                const path = end.seats.find((s) => s.seat === seat);
                const mine = seat === view.you;
                return (
                    <View key={seat} style={styles.pathCard}>
                        <View style={styles.pathHead}>
                            <View
                                style={[
                                    styles.pathMark,
                                    mine ? { backgroundColor: you.you } : styles.pathMarkThem,
                                ]}
                            >
                                {mine ? null : <Stripes bands={HATCH} />}
                            </View>
                            <Text style={styles.pathName}>
                                {mine ? copy.duel.you : seatName(view.seats[seat])}
                            </Text>
                            <Text style={styles.pathTime}>
                                {path?.solvedMs != null
                                    ? copy.reach.solvedIn(path.solvedMs)
                                    : path
                                      ? copy.reach.closest(
                                            path.best,
                                            Math.abs(path.best - end.target),
                                        )
                                      : ""}
                            </Text>
                        </View>
                        {(path?.path ?? []).length === 0 ? (
                            <Text style={styles.pathEmpty}>{copy.reach.noSteps}</Text>
                        ) : (
                            (path?.path ?? []).map((step, i) => (
                                <Text key={i} style={styles.pathStep}>
                                    {copy.reach.stepLine(
                                        step.a,
                                        DISPLAY[step.op],
                                        step.b,
                                        stepValue(step.a, step.op, step.b) ?? 0,
                                    )}
                                </Text>
                            ))
                        )}
                    </View>
                );
            })}
        </View>
    );
}

const styles = StyleSheet.create({
    board: { flex: 1 },
    content: { paddingBottom: SPACE.xl },
    wait: { flex: 1, alignItems: "center", justifyContent: "center" },
    muted: { fontFamily: FONT.sans600, fontSize: 15, color: COLOR.muted },
    roundLine: {
        fontFamily: FONT.sans700,
        fontSize: 10.5,
        letterSpacing: 0.75,
        textTransform: "uppercase",
        color: COLOR.muted,
        marginHorizontal: SPACE.lg,
        marginTop: SPACE.md,
        marginBottom: SPACE.sm,
    },
    target: {
        marginHorizontal: 16,
        height: 168,
        alignItems: "center",
        justifyContent: "center",
    },
    targetSmall: { fontFamily: FONT.sans600, fontSize: 12, color: COLOR.white, opacity: 0.85 },
    now: {
        position: "absolute",
        left: 16,
        bottom: 12,
        fontFamily: FONT.sans500,
        fontSize: 11,
        color: COLOR.white,
        opacity: 0.85,
    },
    theirs: {
        position: "absolute",
        right: 16,
        bottom: 12,
        fontFamily: FONT.sans500,
        fontSize: 11,
        color: COLOR.white,
        opacity: 0.85,
    },
    steps: { marginHorizontal: 16, marginTop: 14, gap: 6 },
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
    stepKey: { fontFamily: FONT.sans500, fontSize: 10.5, color: COLOR.muted, width: 16 },
    stepText: { fontFamily: FONT.display800, fontSize: 19, color: COLOR.ink },
    stepCaret: { width: 3, height: 22, marginLeft: 6, transform: [{ skewX: "-12deg" }] },
    tiles: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginHorizontal: 16, marginTop: 16 },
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
    tileDim: { opacity: 0.35 },
    tileText: { fontFamily: FONT.display800, fontSize: 24, color: COLOR.ink },
    tileTextUsed: { color: "#C4C4C4" },
    madeTag: {
        position: "absolute",
        top: 5,
        right: 8,
        fontFamily: FONT.sans500,
        fontSize: 9,
        color: COLOR.white,
        opacity: 0.8,
    },
    ops: { flexDirection: "row", gap: 6, marginHorizontal: 16, marginTop: 10 },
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
    reset: { alignSelf: "center", marginTop: SPACE.md, paddingVertical: SPACE.xs },
    resetText: { fontFamily: FONT.sans600, fontSize: 14, color: COLOR.muted },
    paths: { marginHorizontal: 16, marginTop: 14, gap: 8 },
    pathsTitle: {
        fontFamily: FONT.display800,
        fontSize: 22,
        color: COLOR.ink,
        letterSpacing: -0.6,
    },
    pathCard: { backgroundColor: COLOR.wash, borderRadius: RADIUS.card, padding: 12, gap: 4 },
    pathHead: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
    pathMark: {
        width: 14,
        height: 10,
        borderRadius: 2,
        overflow: "hidden",
        transform: [{ skewX: "-20deg" }],
    },
    pathMarkThem: { backgroundColor: COLOR.ink },
    pathName: { fontFamily: FONT.sans700, fontSize: 14, color: COLOR.ink },
    pathTime: { marginLeft: "auto", fontFamily: FONT.sans600, fontSize: 12, color: COLOR.muted },
    pathStep: { fontFamily: FONT.display800, fontSize: 17, color: COLOR.ink },
    pathEmpty: { fontFamily: FONT.sans500, fontSize: 13, color: COLOR.muted },
});
