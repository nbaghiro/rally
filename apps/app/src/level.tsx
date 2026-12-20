import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";

import { copy } from "./copy.ts";
import { Motion } from "./motion.tsx";
import { useMyProfile } from "./profile.tsx";
import { useSession } from "./session.ts";
import { Text } from "./text.tsx";
import {
    Button,
    COLOR,
    FONT,
    Notice,
    Num,
    Panel,
    Progress,
    RADIUS,
    Screen,
    Skeleton,
    SPACE,
    TYPE,
} from "./ui.tsx";

/**
 * XP and level (product.md 3.6): your level, progress to the next and lifetime XP, what each
 * activity earns, and how levels grow. XP measures activity, not skill, and this week's XP is the
 * league score. Levels unlock nothing that affects play.
 */
export function Level() {
    const router = useRouter();
    const session = useSession();
    const { profile, failed, reload } = useMyProfile();
    const level = profile?.level;

    return (
        <Screen title={copy.level.title} back padded testID="level-screen">
            {!level ? (
                failed ? (
                    <>
                        <Notice tone="info" text={copy.level.loadFailed} />
                        <Button
                            kind="outline"
                            size="md"
                            label={copy.level.retry}
                            onPress={reload}
                        />
                    </>
                ) : (
                    <Skeleton height={160} radius={RADIUS.panel} />
                )
            ) : (
                <>
                    <Panel tone="ink" testID="level-card">
                        <Motion name="flip" replay={level.level}>
                            <Num size={74} color={COLOR.white}>
                                {copy.level.level(level.level)}
                            </Num>
                        </Motion>
                        <Text style={styles.line}>{copy.level.total(level.xp)}</Text>
                        <View style={styles.progress}>
                            <Progress
                                value={level.into / level.needed}
                                label={copy.level.progressLabel(level.into, level.needed)}
                            />
                        </View>
                        <Text style={styles.line}>
                            {copy.level.toNext(level.needed - level.into, level.level + 1)}
                        </Text>
                    </Panel>
                    <Text style={[TYPE.body, styles.muted]}>{copy.level.what}</Text>
                </>
            )}

            <View style={styles.section}>
                <Text style={TYPE.heading}>{copy.level.earn}</Text>
                <View>
                    {copy.level.table.map(([activity, xp], i) => (
                        <View
                            key={activity}
                            style={[styles.row, i === copy.level.table.length - 1 && styles.last]}
                        >
                            <Text style={[TYPE.bodyStrong, styles.flex]}>{activity}</Text>
                            <Text style={[TYPE.small, styles.value]}>{xp}</Text>
                        </View>
                    ))}
                </View>
                <Text style={[TYPE.small, styles.muted]}>{copy.level.pairLimit}</Text>
            </View>

            <View style={styles.section}>
                <Text style={TYPE.heading}>{copy.level.levels}</Text>
                <Text style={[TYPE.body, styles.muted]}>{copy.level.levelsLine}</Text>
            </View>

            {session.status === "in" ? (
                <Button
                    kind="outline"
                    size="md"
                    label={copy.level.league}
                    onPress={() => router.push("/league")}
                    testID="level-league"
                />
            ) : null}
        </Screen>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    muted: { color: COLOR.muted },
    line: { fontFamily: FONT.sans600, fontSize: 14, color: COLOR.white, opacity: 0.75 },
    progress: { marginVertical: SPACE.sm },
    section: { gap: SPACE.sm, marginTop: SPACE.md },
    row: {
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.md,
        minHeight: 48,
        borderBottomWidth: 1,
        borderBottomColor: COLOR.line,
    },
    last: { borderBottomWidth: 0 },
    value: { color: COLOR.ink2, textAlign: "right" },
});
