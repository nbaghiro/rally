import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";

import type { RoomSettings } from "@rally/contract/room";

import { track } from "./analytics.ts";
import { api, errorCode } from "./api.ts";
import { copy } from "./copy.ts";
import { roomCode } from "./deep-link.ts";
import { usePrefs } from "./prefs.ts";
import { defaultSettings, lastRoom, RoomSettingsForm } from "./room.tsx";
import { Text } from "./text.tsx";
import { Button, COLOR, Field, FONT, Notice, Row, Screen, SPACE, TYPE } from "./ui.tsx";

const t = copy.rooms;

/**
 * Rooms (product.md 2.10): make one with the host's settings, or join one with its code. A room
 * you're still in after a match is offered first.
 */
export function Rooms() {
    const router = useRouter();
    const prefs = usePrefs();
    const [settings, setSettings] = useState<RoomSettings>(() => defaultSettings(prefs.lastMode));
    const [making, setMaking] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const [text, setText] = useState("");
    const [invalid, setInvalid] = useState(false);
    const [back, setBack] = useState<string | null>(lastRoom());

    useFocusEffect(
        useCallback(() => {
            setBack(lastRoom());
        }, []),
    );

    const make = () => {
        setProblem(null);
        setMaking(true);
        api("POST /v1/rooms", { body: { settings } })
            .then(({ code }) => {
                track("room_created", { mode: settings.mode, rated: settings.rated });
                router.push(`/room/${code}`);
            })
            .catch((error: unknown) =>
                setProblem(errorCode(error) === "pro_required" ? t.proRequired : t.failed),
            )
            .finally(() => setMaking(false));
    };

    const join = () => {
        const code = roomCode(text);
        if (!code) {
            setInvalid(true);
            return;
        }
        setInvalid(false);
        router.push(`/room/${code}`);
    };

    return (
        <Screen title={t.title} back padded testID="rooms-screen">
            <Text style={styles.line}>{t.line}</Text>
            {back ? (
                <View style={styles.section}>
                    <Row
                        label={t.back(back)}
                        detail={t.backLine}
                        onPress={() => router.push(`/room/${back}`)}
                        testID="rooms-back"
                        last
                    />
                </View>
            ) : null}

            <View style={styles.section}>
                <Text style={TYPE.subheading}>{t.join}</Text>
                <Field
                    label={t.code}
                    value={text}
                    onChangeText={(value) => {
                        setInvalid(false);
                        setText(value.toUpperCase().slice(0, 8));
                    }}
                    placeholder={t.placeholder}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    autoComplete="off"
                    returnKeyType="go"
                    onSubmitEditing={join}
                    problem={invalid ? t.invalid : null}
                    large
                    testID="rooms-code"
                />
                <Button
                    label={t.joinAction}
                    kind="ink"
                    disabled={text.replace(/[\s-]/g, "").length !== 6}
                    onPress={join}
                    testID="rooms-join"
                />
            </View>

            <View style={[styles.section, styles.last]}>
                <Text style={TYPE.subheading}>{t.make}</Text>
                {problem ? <Notice text={problem} /> : null}
                <RoomSettingsForm settings={settings} onChange={setSettings} />
                <Button label={t.make} onPress={make} busy={making} testID="rooms-make" />
            </View>
        </Screen>
    );
}

const styles = StyleSheet.create({
    line: { fontFamily: FONT.sans500, fontSize: 14, lineHeight: 21, color: COLOR.ink2 },
    section: { gap: SPACE.md, marginTop: SPACE.xl },
    last: { marginBottom: SPACE.xl },
});
