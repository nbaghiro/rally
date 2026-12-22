import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { SPRINT_RULES, SPRINT_VERSION, sprintBand, sprintStream } from "@rally/rules/sprint";

import { track } from "./analytics.ts";
import { copy } from "./copy.ts";
import {
    SoloSprint,
    loadPace,
    newSeed,
    paceSchedule,
    queueDrill,
    RunScreen,
    type PaceModel,
    type SprintRun,
} from "./drill.tsx";
import { clockText } from "./match.ts";
import { Motion } from "./motion.tsx";
import { useMyProfile } from "./profile.tsx";
import { Text } from "./text.tsx";
import {
    Button,
    COLOR,
    FONT,
    Num,
    Panel,
    Plate,
    Scoreboard,
    Screen,
    SPACE,
    TYPE,
    feedback,
    useYou,
    overhang,
} from "./ui.tsx";

/**
 * Race a pace line (product.md 2.2 and 2.13): Sprint to 20 right in 90 seconds against a line of
 * answer times near a chosen rating. It runs on the device, never changes a rating and is uploaded
 * as a drill. Opened from matchmaking when no ghost is in range, or from Practice. Reach and Recall
 * offers open that mode's drill, which has no pace line of its own.
 */

const TARGET = SPRINT_RULES.target ?? 20;

export function Pace() {
    const router = useRouter();
    const you = useYou();
    const params = useLocalSearchParams<{ mode?: string; rating?: string }>();
    const { profile } = useMyProfile();
    const mine = profile?.modes.find((m) => m.mode === "sprint");
    const asked = Number(params.rating);
    const rating = Number.isFinite(asked) && asked > 0 ? asked : (mine?.rating ?? 1200);
    const [phase, setPhase] = useState<"intro" | "run" | "done">("intro");
    const [seed, setSeed] = useState(newSeed);
    const [model, setModel] = useState<PaceModel | null>(null);
    const [run, setRun] = useState<SprintRun | null>(null);
    const startedAt = useRef(new Date().toISOString());

    useEffect(() => {
        let live = true;
        loadPace(rating)
            .then((next) => {
                if (live) setModel(next);
            })
            .catch(() => undefined);
        return () => {
            live = false;
        };
    }, [rating]);

    const questions = useMemo(
        () => sprintStream(SPRINT_VERSION, seed, sprintBand(rating), { length: 60 }),
        [seed, rating],
    );
    const pace = useMemo(
        () => (model ? paceSchedule(questions, model, seed + 1) : null),
        [model, questions, seed],
    );

    const done = useCallback((result: SprintRun) => {
        setRun(result);
        setPhase("done");
        track("drill_finished", {
            kind: "pace",
            template: null,
            correct: result.correct,
            reached: result.ms.length,
            beat: result.correct >= TARGET,
        });
        if (result.correct >= TARGET) feedback.win();
        if (result.ms.length > 0) {
            queueDrill({
                mode: "sprint",
                template: null,
                startedAt: startedAt.current,
                ms: result.ms,
            }).catch(() => undefined);
        }
    }, []);

    if (params.mode === "reach" || params.mode === "recall") {
        return <Redirect href={`/drill/${params.mode}`} />;
    }

    const race = () => {
        track("drill_started", { kind: "pace", template: null, rating: Math.round(rating) });
        startedAt.current = new Date().toISOString();
        setSeed(newSeed());
        setRun(null);
        setPhase("run");
    };

    if (phase === "run" && pace) {
        return (
            <RunScreen testID="pace-screen">
                <SoloSprint
                    questions={questions}
                    durationMs={SPRINT_RULES.durationMs}
                    target={TARGET}
                    pace={pace}
                    label={copy.pace.title}
                    scoreboard={(yours, theirs) => (
                        <Scoreboard
                            you={{ name: copy.duel.you, score: yours }}
                            them={{
                                name: copy.pace.name,
                                rating: copy.pace.plateDetail(Math.round(rating)),
                                score: theirs,
                            }}
                            kind="pace"
                            testID="pace-scoreboard"
                        />
                    )}
                    onDone={done}
                />
            </RunScreen>
        );
    }

    if (phase === "done" && run) {
        const won = run.correct >= TARGET;
        return (
            <Screen title={copy.pace.title} back padded testID="pace-screen">
                <Panel tone="you" drift testID="pace-result">
                    <Text style={styles.outcome}>
                        {won
                            ? copy.pace.won
                            : run.ended === "time"
                              ? copy.pace.timeUp
                              : copy.pace.lost}
                    </Text>
                    <Motion name="flip">
                        <Num size={74} color={COLOR.white}>
                            {copy.pace.score(run.correct, run.paceCount)}
                        </Num>
                    </Motion>
                    <Text style={styles.detail}>{clockText(run.elapsed, true)}</Text>
                </Panel>
                <Text style={[TYPE.small, styles.muted]}>{copy.drill.xp}</Text>
                <Button label={copy.pace.again} onPress={race} testID="pace-again" />
                <Button
                    kind="outline"
                    size="md"
                    label={copy.pace.practice}
                    onPress={() => router.replace("/practice")}
                    testID="pace-practice"
                />
            </Screen>
        );
    }

    return (
        <Screen title={copy.pace.title} back padded testID="pace-screen">
            <View style={styles.plates}>
                <Plate side="you" small={copy.pace.plateYou} name={copy.duel.you} />
                <Motion name="vsin" style={styles.vs}>
                    <Text style={[styles.vsText, { color: you.you }]}>{copy.pace.vs}</Text>
                </Motion>
                <Plate
                    side="them"
                    kind="pace"
                    small={copy.pace.plateThem}
                    name={copy.pace.name}
                    detail={copy.pace.plateDetail(Math.round(rating))}
                />
            </View>
            <Text style={[TYPE.body, styles.muted]}>{copy.pace.line}</Text>
            {model ? (
                <Text style={[TYPE.small, styles.muted]} testID="pace-source">
                    {model.recorded
                        ? copy.drill.paceTarget(
                              (pace ?? []).filter((t) => t <= 120_000).length,
                              Math.round(model.rating),
                          )
                        : copy.drill.paceEstimated((pace ?? []).filter((t) => t <= 120_000).length)}
                </Text>
            ) : null}
            <Button label={copy.pace.race} busy={!pace} onPress={race} testID="pace-race" />
        </Screen>
    );
}

const styles = StyleSheet.create({
    plates: { gap: SPACE.lg, marginVertical: SPACE.md },
    vs: { alignSelf: "center" },
    vsText: { fontFamily: FONT.display900, fontSize: 48 },
    muted: { color: COLOR.muted },
    outcome: {
        fontFamily: FONT.display900,
        fontSize: 28,
        color: COLOR.white,
        letterSpacing: -1,
        ...overhang(28),
    },
    detail: { fontFamily: FONT.sans600, fontSize: 14, color: COLOR.white, opacity: 0.9 },
});
