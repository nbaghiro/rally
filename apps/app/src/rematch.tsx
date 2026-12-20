import { StyleSheet, View } from "react-native";

import { track } from "./analytics.ts";
import { copy } from "./copy.ts";
import { kindOf, seatName, type MatchSession } from "./duel.tsx";
import type { MatchView } from "./match.ts";
import { Text } from "./text.tsx";
import { Button, COLOR, FONT, Progress, SPACE } from "./ui.tsx";

/**
 * Rematch (product.md 2.9): open for 15 seconds after the result. When one player taps it the
 * other's button says so; when both have, the new match starts in the same mode with a new seed.
 * If the pair has played its 3 rated games today, the rematch is unrated and says why. If the
 * other player leaves, Rematch turns into New opponent. Ghosts and pace lines get Play again.
 */
export function RematchPanel({
    session,
    view,
    now,
    them,
    onNewOpponent,
}: {
    session: MatchSession | null;
    view: MatchView;
    now: number;
    them: number;
    onNewOpponent: () => void;
}) {
    const result = view.result;
    const plate = view.seats.find((s) => s.seat === them);
    const name = seatName(plate);
    const kind = kindOf(plate);
    const recorded = kind !== "live" || view.kind === "ghost";

    if (!session || !result || recorded || view.kind === "room") {
        return (
            <View style={styles.row}>
                <View style={styles.grow}>
                    <Button
                        label={recorded ? copy.rematch.playAgain : copy.rematch.newOpponent}
                        onPress={onNewOpponent}
                        size="md"
                        testID="results-new"
                    />
                </View>
            </View>
        );
    }

    const until = result.rematchUntil === null ? 0 : session.socket.toLocal(result.rematchUntil);
    const left = Math.max(0, until - now);
    const closed = view.rematch.closed !== null || left <= 0;
    const mine = view.rematch.want[view.you] === true;
    const theirs = view.rematch.want[them] === true;
    const label = mine
        ? copy.rematch.waiting(name)
        : theirs
          ? copy.rematch.theyWant(name)
          : copy.rematch.rematch;
    const note =
        view.rematch.closed === "left"
            ? copy.rematch.left(name)
            : view.rematch.closed === "declined"
              ? copy.rematch.declined
              : view.rated && !result.rematchRated
                ? copy.rematch.unratedToday(name)
                : null;

    if (closed) {
        return (
            <View style={styles.wrap}>
                {note ? <Text style={styles.note}>{note}</Text> : null}
                <Button
                    label={copy.rematch.newOpponent}
                    onPress={onNewOpponent}
                    size="md"
                    testID="results-new"
                />
            </View>
        );
    }

    return (
        <View style={styles.wrap} testID="rematch">
            <View style={styles.row}>
                <View style={styles.grow}>
                    <Button
                        label={label}
                        busy={false}
                        disabled={mine}
                        onPress={() => {
                            track("rematch_requested", { mode: view.mode, rated: view.rated });
                            session.send({ type: "rematch", want: true });
                            session.dispatch({ type: "local:rematch", want: true });
                        }}
                        size="md"
                        testID="results-rematch"
                        accessibilityHint={copy.rematch.hint(Math.ceil(left / 1000))}
                    />
                </View>
                <View style={styles.grow}>
                    <Button
                        label={copy.rematch.newOpponent}
                        kind="outline"
                        onPress={onNewOpponent}
                        size="md"
                        testID="results-new"
                    />
                </View>
            </View>
            <View style={styles.timer}>
                <View style={styles.grow}>
                    <Progress value={left / 15_000} height={4} label={copy.rematch.window} />
                </View>
                <Text style={styles.seconds}>{copy.rematch.seconds(Math.ceil(left / 1000))}</Text>
            </View>
            {note ? <Text style={styles.note}>{note}</Text> : null}
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { gap: SPACE.sm },
    row: { flexDirection: "row", gap: SPACE.sm },
    grow: { flex: 1 },
    timer: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
    seconds: { fontFamily: FONT.sans600, fontSize: 12, color: COLOR.muted, minWidth: 28 },
    note: { fontFamily: FONT.sans500, fontSize: 13, lineHeight: 19, color: COLOR.ink2 },
});
