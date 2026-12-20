import { useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { useReducedMotion as useSystemReducedMotion } from "react-native-reanimated";

import type { Settings, SettingsPatch } from "@rally/contract/account";
import { MAX_DIGITS, type Key } from "@rally/rules/keypad";

import { copy } from "./copy.ts";
import { setPrefs, usePrefs } from "./prefs.ts";
import { Text } from "./text.tsx";
import {
    AnswerField,
    Button,
    COLOR,
    HATCH,
    Keypad,
    Label,
    Notice,
    Panel,
    Row,
    Screen,
    Segmented,
    SPACE,
    Stripes,
    Toggle,
    TYPE,
} from "./ui.tsx";

const t = copy.settingsGameplay;

/** The practice keypad's typing: digits up to the duel's limit, a leading minus, and backspace. */
function typeKey(value: string, key: Key): string {
    if (key === "backspace") return value.slice(0, -1);
    if (key === "minus") return value.startsWith("-") ? value.slice(1) : `-${value}`;
    return value.replace("-", "").length >= MAX_DIGITS ? value : `${value}${key}`;
}

function Section({ title, help, children }: { title: string; help?: string; children: ReactNode }) {
    return (
        <View style={styles.section}>
            <Text style={[TYPE.subheading, styles.sectionTitle]} accessibilityRole="header">
                {title}
            </Text>
            {children}
            {help ? <Text style={[TYPE.small, styles.help]}>{help}</Text> : null}
        </View>
    );
}

function Choice<T extends string>({
    label,
    options,
    value,
    onChange,
    testID,
}: {
    label: string;
    options: readonly { value: T; label: string }[];
    value: T;
    onChange: (value: T) => void;
    testID: string;
}) {
    return (
        <View style={styles.choice}>
            <Label>{label}</Label>
            <Segmented options={options} value={value} onChange={onChange} testID={testID} />
        </View>
    );
}

/**
 * Gameplay and accessibility (product.md 5.1): the keypad's hand, order and size with a keypad to
 * try, reduced motion with the override, the you colour, haptics and sounds, and how text size and
 * screen readers work. Each change applies at once and is saved to the account.
 */
export function SettingsGameplay() {
    const router = useRouter();
    const prefs = usePrefs();
    const system = useSystemReducedMotion();
    const [problem, setProblem] = useState<string | null>(null);
    const [typed, setTyped] = useState("");

    function change(patch: SettingsPatch) {
        setProblem(null);
        setPrefs(patch).catch(() => setProblem(t.saveFailed));
    }

    const keypad = (patch: Partial<Settings["keypad"]>) => change({ keypad: patch });

    return (
        <Screen title={t.title} back padded testID="settings-gameplay-screen">
            {problem ? <Notice text={problem} /> : null}

            <Section title={t.keypad}>
                <Choice
                    label={t.hand}
                    options={[
                        { value: "right", label: t.right },
                        { value: "left", label: t.left },
                    ]}
                    value={prefs.keypad.hand}
                    onChange={(hand) => keypad({ hand })}
                    testID="gameplay-hand"
                />
                <Text style={[TYPE.small, styles.help]}>{t.handHelp}</Text>
                <Choice
                    label={t.order}
                    options={[
                        { value: "phone", label: t.phone },
                        { value: "calculator", label: t.calculator },
                    ]}
                    value={prefs.keypad.layout}
                    onChange={(layout) => keypad({ layout })}
                    testID="gameplay-layout"
                />
                <Choice
                    label={t.size}
                    options={[
                        { value: "standard", label: t.standard },
                        { value: "large", label: t.large },
                    ]}
                    value={prefs.keypad.size}
                    onChange={(size) => keypad({ size })}
                    testID="gameplay-size"
                />
                <Text style={[TYPE.small, styles.help]}>{t.sizeHelp}</Text>
                <View style={styles.preview} testID="gameplay-preview">
                    <Label>{t.preview}</Label>
                    <View style={styles.previewAnswer}>
                        <AnswerField
                            value={typed}
                            large={prefs.keypad.size === "large"}
                            testID="gameplay-preview-answer"
                        />
                    </View>
                    <Keypad
                        minus
                        hardware={false}
                        onKey={(key: Key) => setTyped((value) => typeKey(value, key))}
                        testID="gameplay-keypad"
                    />
                    <Text style={[TYPE.small, styles.help]}>{t.previewHelp}</Text>
                </View>
            </Section>

            <Section title={t.motion} help={`${t.motionHelp} ${t.motionNow(system)}`}>
                <Segmented
                    options={[
                        { value: "system", label: t.motionSystem },
                        { value: "on", label: t.motionOn },
                        { value: "off", label: t.motionOff },
                    ]}
                    value={prefs.reducedMotion}
                    onChange={(reducedMotion) => change({ reducedMotion })}
                    testID="gameplay-motion"
                />
            </Section>

            <Section title={t.colours} help={t.coloursHelp}>
                <Segmented
                    options={[
                        { value: "orange", label: t.orange },
                        { value: "blue", label: t.blue },
                    ]}
                    value={prefs.palette}
                    onChange={(palette) => change({ palette })}
                    testID="gameplay-palette"
                />
                <View
                    style={styles.swatches}
                    accessible
                    accessibilityLabel={`${t.you}, ${prefs.palette === "blue" ? t.blue : t.orange}. ${t.them}`}
                >
                    <Panel tone="you" style={styles.swatch}>
                        <Text style={styles.swatchText}>{t.you}</Text>
                    </Panel>
                    <View style={[styles.swatch, styles.them]}>
                        <Stripes bands={HATCH} />
                        <Text style={styles.swatchText}>{t.them}</Text>
                    </View>
                </View>
            </Section>

            <Section title={t.feedback}>
                <Row
                    label={t.haptics}
                    detail={t.hapticsHelp}
                    right={
                        <Toggle
                            label={t.haptics}
                            value={prefs.haptics}
                            onChange={(haptics) => change({ haptics })}
                            testID="gameplay-haptics"
                        />
                    }
                />
                <Row
                    label={t.sounds}
                    detail={t.soundsHelp}
                    right={
                        <Toggle
                            label={t.sounds}
                            value={prefs.sounds}
                            onChange={(sounds) => change({ sounds })}
                            testID="gameplay-sounds"
                        />
                    }
                    last
                />
            </Section>

            <Section title={t.text}>
                <Text style={[TYPE.body, styles.body]}>
                    {Platform.OS === "ios"
                        ? t.textIos
                        : Platform.OS === "android"
                          ? t.textAndroid
                          : t.textWeb}
                </Text>
            </Section>

            <Section title={t.readers}>
                <Text style={[TYPE.body, styles.body]}>{t.readersBody}</Text>
                <View style={styles.practice}>
                    <Button
                        kind="outline"
                        size="md"
                        label={t.practice}
                        onPress={() => router.push("/practice")}
                        testID="gameplay-practice"
                    />
                </View>
            </Section>
        </Screen>
    );
}

const styles = StyleSheet.create({
    section: { marginTop: SPACE.xl, gap: SPACE.md },
    sectionTitle: { color: COLOR.ink },
    help: { color: COLOR.muted },
    body: { color: COLOR.ink2 },
    choice: { gap: SPACE.xs },
    preview: {
        marginTop: SPACE.sm,
        padding: SPACE.md,
        borderRadius: 6,
        backgroundColor: COLOR.wash,
        gap: SPACE.md,
    },
    previewAnswer: { alignItems: "center" },
    swatches: { flexDirection: "row", gap: SPACE.sm },
    swatch: {
        flex: 1,
        height: 64,
        borderRadius: 4,
        overflow: "hidden",
        justifyContent: "center",
        paddingHorizontal: SPACE.lg,
    },
    them: { backgroundColor: COLOR.hatchA },
    swatchText: { ...TYPE.subheading, color: COLOR.white },
    practice: { marginTop: SPACE.xs, alignItems: "flex-start" },
});
