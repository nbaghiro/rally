import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { StyleSheet } from "react-native";

import { DAILY_VERSION, fiveADay } from "@rally/rules/daily";

import { copy } from "./copy.ts";
import { fiveFor, rememberFive, today } from "./daily.tsx";
import { RunScreen, SoloSprint } from "./drill.tsx";
import { clockText } from "./match.ts";
import { Text } from "./text.tsx";
import { Button, COLOR, FONT, Num, Panel, Screen, SPACE, TYPE } from "./ui.tsx";

/**
 * Five a day (product.md 2.11): five Sprint questions, timed, the same for everyone on the date.
 * They come from the rules package on the device, so nothing is fetched. They're played just
 * before the daily puzzle opens, so the puzzle's clock times the puzzle alone, and the times go to
 * the server with the puzzle's result.
 */
export function Five() {
    const router = useRouter();
    const params = useLocalSearchParams<{ day?: string }>();
    const day = params.day && /^\d{4}-\d{2}-\d{2}$/.test(params.day) ? params.day : today();
    const questions = useMemo(() => fiveADay(DAILY_VERSION, day), [day]);
    const [played, setPlayed] = useState(() => fiveFor(day));
    const [running, setRunning] = useState(false);

    const toPuzzle = () => router.replace(`/daily?start=1`);

    if (running) {
        return (
            <RunScreen testID="five-screen">
                <SoloSprint
                    questions={questions}
                    durationMs={null}
                    target={null}
                    pace={null}
                    label={copy.five.title}
                    onDone={(run) => {
                        const times = questions.map((_, i) => run.ms[i] ?? null);
                        rememberFive(day, times);
                        setPlayed(times);
                        setRunning(false);
                        setTimeout(toPuzzle, 900);
                    }}
                />
            </RunScreen>
        );
    }

    if (played) {
        const right = played.filter((t): t is number => t !== null);
        return (
            <Screen title={copy.five.title} back padded testID="five-screen">
                <Panel tone="you" drift testID="five-done">
                    <Num size={74} color={COLOR.white}>
                        {copy.daily.fiveScore(right.length)}
                    </Num>
                    <Text style={styles.line}>
                        {copy.five.doneLine(
                            right.length,
                            clockText(
                                right.reduce((s, t) => s + t, 0),
                                true,
                            ),
                        )}
                    </Text>
                </Panel>
                <Text style={[TYPE.small, styles.muted]}>{copy.five.toPuzzle}</Text>
                <Button label={copy.five.back} onPress={toPuzzle} testID="five-to-puzzle" />
            </Screen>
        );
    }

    return (
        <Screen title={copy.five.title} back padded testID="five-screen">
            <Panel tone="ink">
                <Text style={[TYPE.heading, styles.onInk]}>{copy.five.title}</Text>
                <Text style={[TYPE.body, styles.onInkSoft]}>{copy.five.line}</Text>
            </Panel>
            <Button label={copy.five.start} onPress={() => setRunning(true)} testID="five-start" />
        </Screen>
    );
}

const styles = StyleSheet.create({
    line: { fontFamily: FONT.sans600, fontSize: 14, color: COLOR.white, opacity: 0.92 },
    muted: { color: COLOR.muted },
    onInk: { color: COLOR.white },
    onInkSoft: { color: COLOR.white, opacity: 0.8, marginTop: SPACE.xs },
});
