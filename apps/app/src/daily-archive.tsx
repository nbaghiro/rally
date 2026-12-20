import { useRouter, type Href } from "expo-router";
import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";

import { addDays } from "@rally/rules/calendar";

import { useServerConfig } from "./api.ts";
import { copy } from "./copy.ts";
import { today } from "./daily.tsx";
import { ProCard } from "./pro-card.tsx";
import { usePro } from "./purchase.ts";
import { Text } from "./text.tsx";
import { Button, COLOR, Notice, RADIUS, Row, Screen, Skeleton, SPACE, TYPE } from "./ui.tsx";

const t = copy.dailyArchive;

const PAGE = 30;

/** Every daily before today, newest first, with its number counted from launch day. */
export function pastDays(launchDay: string, todayDay: string): { day: string; number: number }[] {
    const days: { day: string; number: number }[] = [];
    let day = launchDay;
    let number = 1;
    while (day < todayDay) {
        days.push({ day, number });
        day = addDays(day, 1);
        number += 1;
    }
    return days.reverse();
}

/**
 * The daily archive (product.md 2.11), a Pro feature: every past daily since launch, newest first.
 * A past day plays the same way as today's, but it's unscored and doesn't count for the streak.
 */
export function DailyArchive() {
    const router = useRouter();
    const { config } = useServerConfig();
    const { pro, loading } = usePro();
    const [shown, setShown] = useState(PAGE);
    const days = useMemo(() => (config ? pastDays(config.launchDay, today()) : null), [config]);

    let body;
    if (loading || !config) {
        body = (
            <View style={styles.gap}>
                <Skeleton height={56} radius={RADIUS.card} />
                <Skeleton height={56} radius={RADIUS.card} />
                <Skeleton height={56} radius={RADIUS.card} />
            </View>
        );
    } else if (!pro?.pro) {
        body = <ProCard line={copy.daily.proArchive} testID="daily-archive-pro" />;
    } else if (!days || days.length === 0) {
        body = <Notice tone="info" text={t.empty} />;
    } else {
        body = (
            <View>
                {days.slice(0, shown).map((entry, index, list) => (
                    <Row
                        key={entry.day}
                        label={copy.daily.number(entry.number)}
                        detail={copy.daily.date(entry.day)}
                        onPress={() => router.push(`/d/${entry.number}` as Href)}
                        testID={`daily-archive-${entry.number}`}
                        last={index === list.length - 1}
                    />
                ))}
                {days.length > shown ? (
                    <Button
                        kind="outline"
                        size="md"
                        label={t.more}
                        onPress={() => setShown((n) => n + PAGE)}
                        testID="daily-archive-more"
                    />
                ) : null}
            </View>
        );
    }

    return (
        <Screen title={t.title} back padded testID="daily-archive-screen">
            <Text style={[TYPE.body, styles.ink2]}>{t.line}</Text>
            <View style={styles.list}>{body}</View>
        </Screen>
    );
}

const styles = StyleSheet.create({
    ink2: { color: COLOR.ink2 },
    list: { marginTop: SPACE.lg },
    gap: { gap: SPACE.sm },
});
