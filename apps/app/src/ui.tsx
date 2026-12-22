import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
    ActivityIndicator,
    Keyboard,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    TextInput,
    View,
    type DimensionValue,
    type ScrollViewInstance,
    type StyleProp,
    type TextInputProps,
    type TextStyle,
    type ViewStyle,
} from "react-native";
import Animated from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Circle, Path, Polygon, Rect } from "react-native-svg";

import { MARK } from "@rally/brand/mark";
import type { SoundName } from "@rally/brand/sounds";
import { COLOR, FONT, PALETTES } from "@rally/brand/tokens";
import { keyFromHardware, type Key } from "@rally/rules/keypad";

import { copy } from "./copy.ts";
import { stripePeriod, stripePolygons, type Band } from "./stripes.ts";
import { Motion, useRise, useTransition } from "./motion.tsx";
import { currentPrefs, usePrefs } from "./prefs.ts";
import { MAX_FONT_SCALE, Text } from "./text.tsx";

/**
 * The Rally kit: tokens, type, the primitives every screen is built from, and haptics and sounds.
 * Everything matches .scratchpad/rally (app.html, surfaces.html and shared.css). Orange is you and
 * hatched ink is them; the blue alternative swaps only "you", and the opponent always keeps the
 * hatch and a name label, so colour is never the only cue. Screens use these rather than styling
 * their own buttons, cards or keys.
 */

// Tokens

export { COLOR, FONT };

export const SPACE = { xxs: 2, xs: 4, sm: 8, md: 14, lg: 18, xl: 28, xxl: 40 } as const;

export const RADIUS = { sharp: 3, key: 4, tile: 5, card: 6, panel: 8 } as const;

/**
 * Text styles from the design: Kanit italic for display and numbers, Manrope for text and
 * JetBrains Mono for small labels.
 */
/**
 * Room for the italic's overhang. Kanit's slanted glyphs reach up to 8% of the size past their
 * advance, and the tight letter spacing pulls the last one further out, so display text clips on
 * the right without padding. The negative margin keeps the layout width unchanged.
 */
export function overhang(size: number) {
    return { paddingRight: 0.08 * size, marginRight: -0.08 * size };
}

export const TYPE = StyleSheet.create({
    hero: {
        fontFamily: FONT.display900,
        fontSize: 92,
        letterSpacing: -3.7,
        lineHeight: 96,
        ...overhang(92),
    },
    display: {
        fontFamily: FONT.display900,
        fontSize: 34,
        letterSpacing: -0.6,
        lineHeight: 40,
        ...overhang(34),
    },
    title: {
        fontFamily: FONT.display900,
        fontSize: 30,
        letterSpacing: -1.35,
        lineHeight: 36,
        ...overhang(30),
    },
    heading: {
        fontFamily: FONT.display800,
        fontSize: 22,
        letterSpacing: -0.66,
        lineHeight: 28,
        ...overhang(22),
    },
    subheading: {
        fontFamily: FONT.display800,
        fontSize: 18,
        letterSpacing: -0.54,
        lineHeight: 24,
        ...overhang(18),
    },
    body: { fontFamily: FONT.sans500, fontSize: 15, lineHeight: 22 },
    bodyStrong: { fontFamily: FONT.sans700, fontSize: 15, lineHeight: 22 },
    small: { fontFamily: FONT.sans600, fontSize: 13, lineHeight: 18 },
    caption: { fontFamily: FONT.sans500, fontSize: 11.5, lineHeight: 16 },
    /** The design's small mono labels (`.lbl`). */
    label: {
        fontFamily: FONT.mono400,
        fontSize: 10.5,
        letterSpacing: 0.735,
        textTransform: "uppercase",
    },
});

export type Side = "you" | "them";

const WEB = Platform.OS === "web";

/** Your colours in the chosen palette: orange by default, blue as the alternative. */
export function useYou() {
    return PALETTES[usePrefs().palette];
}

// Haptics and sounds

const SOUND_FILES: Record<SoundName, number> = {
    key: require("../assets/sounds/key.wav"),
    correct: require("../assets/sounds/correct.wav"),
    wrong: require("../assets/sounds/wrong.wav"),
    count: require("../assets/sounds/count.wav"),
    go: require("../assets/sounds/go.wav"),
    found: require("../assets/sounds/found.wav"),
    win: require("../assets/sounds/win.wav"),
    lose: require("../assets/sounds/lose.wav"),
};

const players = new Map<SoundName, AudioPlayer>();
let audioReady = false;

function play(name: SoundName): void {
    if (!currentPrefs().sounds) return;
    try {
        if (!audioReady) {
            audioReady = true;
            // Rally's sounds mix with music and follow the ring/silent switch.
            setAudioModeAsync({
                playsInSilentMode: false,
                interruptionMode: "mixWithOthers",
            }).catch(() => undefined);
        }
        let player = players.get(name);
        if (!player) {
            player = createAudioPlayer(SOUND_FILES[name]);
            player.volume = 0.6;
            players.set(name, player);
        }
        player.seekTo(0).catch(() => undefined);
        player.play();
    } catch {
        // A sound is never the only sign that something happened.
    }
}

function buzz(run: () => Promise<void>): void {
    if (!currentPrefs().haptics || Platform.OS === "web") return;
    run().catch(() => undefined);
}

/**
 * Haptics and sounds, each switched off separately in Settings. Keys respond on touch-down with a
 * light tap (product.md 2.3); a wrong answer buzzes; a win and a found match use success.
 */
export const feedback = {
    tap: () => buzz(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
    key: () => {
        buzz(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
        play("key");
    },
    correct: () => {
        buzz(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
        play("correct");
    },
    wrong: () => {
        buzz(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
        play("wrong");
    },
    count: () => {
        buzz(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft));
        play("count");
    },
    go: () => {
        buzz(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy));
        play("go");
    },
    found: () => {
        buzz(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
        play("found");
    },
    win: () => {
        buzz(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
        play("win");
    },
    lose: () => {
        buzz(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
        play("lose");
    },
} as const;

// Stripes and the hatch

/** The opponent: 7 of ink and 3 of lighter ink at -62 degrees (shared.css `--hatch`). */
export const HATCH: readonly Band[] = [
    { color: COLOR.hatchA, width: 7 },
    { color: COLOR.hatchB, width: 3 },
];
/** A plate still searching for an opponent (app.html `.plate.o.search`). */
export const SEARCHING: readonly Band[] = [
    { color: COLOR.wash, width: 12 },
    { color: COLOR.wash2, width: 12 },
];
/** The faint light stripes on the lobby and result cards. */
export const LIGHT: readonly Band[] = [
    { color: "transparent", width: 30 },
    { color: "rgba(255,255,255,0.14)", width: 2 },
    { color: "transparent", width: 5 },
    { color: "rgba(255,255,255,0.14)", width: 2 },
    { color: "transparent", width: 41 },
];
/** The faint light stripes over the Reach target (app.html `.target::before`). */
export const FAINT: readonly Band[] = [
    { color: "transparent", width: 34 },
    { color: "rgba(255,255,255,0.08)", width: 4 },
];
/** The pace line's tile: thin upright stripes (surfaces.html `.opp3 .pace`). */
export const PACE: readonly Band[] = [
    { color: "transparent", width: 5 },
    { color: COLOR.wash2, width: 2 },
];

function StripeArt({ bands, angle }: { bands: readonly Band[]; angle: number }) {
    const [size, setSize] = useState({ width: 0, height: 0 });
    const polygons = stripePolygons(bands, angle, size.width, size.height);
    return (
        <View
            style={StyleSheet.absoluteFill}
            onLayout={(event) => {
                const { width, height } = event.nativeEvent.layout;
                if (width !== size.width || height !== size.height) setSize({ width, height });
            }}
        >
            {polygons.length > 0 ? (
                <Svg width={size.width} height={size.height}>
                    {polygons.map((polygon, i) => (
                        <Polygon key={i} points={polygon.points} fill={polygon.color} />
                    ))}
                </Svg>
            ) : null}
        </View>
    );
}

/**
 * Stripes filling their parent, drawn as explicit SVG polygons (a rotated pattern tile renders as
 * a sawtooth on iOS). `angle` is the CSS gradient angle from the design. `drift` moves them
 * sideways forever, as the searching plate and lobby card do.
 */
export function Stripes({
    bands = HATCH,
    angle = -62,
    drift,
    style,
}: {
    bands?: readonly Band[];
    angle?: number;
    drift?: "stripemove" | "sw";
    style?: StyleProp<ViewStyle>;
}) {
    const step = stripePeriod(bands, angle);
    const loops = drift === "sw" ? Math.max(1, Math.round(120 / step)) : 2;
    const travel = drift ? step * loops : 0;
    const art = <StripeArt bands={bands} angle={angle} />;
    return (
        <View style={[StyleSheet.absoluteFill, styles.clip, style]} pointerEvents="none">
            {drift ? (
                <Motion
                    name={drift}
                    distance={travel}
                    duration={drift === "sw" ? (travel / 15) * 1000 : undefined}
                    style={[
                        styles.drift,
                        drift === "sw" ? { left: -travel, right: 0 } : { left: 0, right: -travel },
                    ]}
                >
                    {art}
                </Motion>
            ) : (
                art
            )}
        </View>
    );
}

// Text

export function Num({
    children,
    size = 30,
    color = COLOR.ink,
    style,
    testID,
}: {
    children: ReactNode;
    size?: number;
    color?: string;
    style?: StyleProp<TextStyle>;
    testID?: string;
}) {
    return (
        <Text
            testID={testID}
            style={[
                styles.num,
                {
                    fontSize: size,
                    lineHeight: size * 1.05,
                    letterSpacing: -0.04 * size,
                    color,
                    ...overhang(size),
                },
                style,
            ]}
        >
            {children}
        </Text>
    );
}

export function Label({
    children,
    color = COLOR.muted,
    style,
}: {
    children: ReactNode;
    color?: string;
    style?: StyleProp<TextStyle>;
}) {
    return <Text style={[TYPE.label, { color }, style]}>{children}</Text>;
}

// Marks and icons

/** The two plates: the other player behind in ink, you in front in your colour. */
export function Mark({
    size = 34,
    you = COLOR.signal,
    them = COLOR.ink,
    label,
}: {
    size?: number;
    you?: string;
    them?: string;
    label?: string;
}) {
    return (
        <Svg
            width={size}
            height={(size * MARK.height) / MARK.width}
            viewBox={`0 0 ${MARK.width} ${MARK.height}`}
            {...(label ? { accessibilityRole: "image" as const, accessibilityLabel: label } : {})}
        >
            <Path d={MARK.them} fill={them} />
            <Path d={MARK.you} fill={you} />
        </Svg>
    );
}

/** The mark beside RALLY in Kanit Black, as at the top of the lobby. */
export function Logo({ size = 22, onInk = false }: { size?: number; onInk?: boolean }) {
    return (
        <View
            style={styles.logo}
            accessible
            accessibilityRole="header"
            accessibilityLabel={copy.app.name}
        >
            <Mark size={size * 1.3} them={onInk ? COLOR.white : COLOR.ink} />
            <Text
                style={[
                    styles.logoText,
                    { fontSize: size, color: onInk ? COLOR.white : COLOR.ink },
                ]}
            >
                {copy.app.name.toUpperCase()}
            </Text>
        </View>
    );
}

export type IconName =
    | "play"
    | "daily"
    | "league"
    | "friends"
    | "you"
    | "arrow"
    | "chevron"
    | "back"
    | "bolt"
    | "flame"
    | "person"
    | "pace"
    | "backspace"
    | "settings"
    | "close"
    | "share"
    | "check"
    | "plus";

/** The design's icons, drawn on a 24-point grid unless noted, in the current text colour. */
export function Icon({
    name,
    size = 24,
    color = COLOR.ink,
}: {
    name: IconName;
    size?: number;
    color?: string;
}) {
    const stroke = { stroke: color, fill: "none", strokeWidth: 2 } as const;
    const round = { strokeLinecap: "round", strokeLinejoin: "round" } as const;
    switch (name) {
        case "play":
            return (
                <Svg width={size} height={size} viewBox="0 0 24 24">
                    <Path
                        d="M7 5h10l-1.5 14h-7z"
                        fill={color}
                        transform="skewX(-10) translate(3 0)"
                    />
                </Svg>
            );
        case "daily":
            return (
                <Svg width={size} height={size} viewBox="0 0 24 24">
                    <Rect x={4} y={4} width={16} height={16} rx={4} {...stroke} />
                    <Path d="M8 12h8M12 8v8" {...stroke} />
                </Svg>
            );
        case "league":
            return (
                <Svg width={size} height={size} viewBox="0 0 24 24">
                    <Path d="M5 19V11M12 19V5M19 19v-6" {...stroke} {...round} />
                </Svg>
            );
        case "friends":
            return (
                <Svg width={size} height={size} viewBox="0 0 24 24">
                    <Circle cx={9} cy={9} r={3.5} {...stroke} />
                    <Circle cx={17} cy={11} r={2.5} {...stroke} />
                    <Path
                        d="M3 19c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5M15 15c2.4 0 4.4 1.2 5 4"
                        {...stroke}
                    />
                </Svg>
            );
        case "you":
            return (
                <Svg width={size} height={size} viewBox="0 0 24 24">
                    <Circle cx={12} cy={8.5} r={4} {...stroke} />
                    <Path d="M4 20c1.4-3.8 4.4-5.6 8-5.6s6.6 1.8 8 5.6" {...stroke} />
                </Svg>
            );
        case "arrow":
            return (
                <Svg width={size} height={size} viewBox="0 0 16 16">
                    <Path d="M3 8h10M9 4l4 4-4 4" {...stroke} strokeWidth={2.2} {...round} />
                </Svg>
            );
        case "chevron":
            return (
                <Svg width={size} height={size} viewBox="0 0 16 16">
                    <Path d="m6 3 5 5-5 5" {...stroke} {...round} />
                </Svg>
            );
        case "back":
            return (
                <Svg width={size} height={size} viewBox="0 0 16 16">
                    <Path d="m10 3-5 5 5 5" {...stroke} {...round} />
                </Svg>
            );
        case "bolt":
            return (
                <Svg width={size} height={size} viewBox="0 0 12 12">
                    <Path d="M6.8 1 2.5 7h3l-.8 4L9.5 5h-3z" fill={color} />
                </Svg>
            );
        case "flame":
            return (
                <Svg width={size} height={size} viewBox="0 0 16 16">
                    <Path
                        d="M8 1.5c1.2 2.4 3.6 3.6 3.6 6.8A3.6 3.6 0 0 1 8 12a3.6 3.6 0 0 1-3.6-3.7C4.4 6.5 5.6 5.6 6 4c.9.8 1.2 1.7 1.2 2.6C7.8 5 8 3.2 8 1.5z"
                        fill={color}
                    />
                    <Path d="M4 13.5h8" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
                </Svg>
            );
        case "person":
            return (
                <Svg width={size} height={size} viewBox="0 0 26 26">
                    <Circle cx={13} cy={10} r={5} {...stroke} />
                    <Path d="M4 23c1.8-4.2 5-6.5 9-6.5s7.2 2.3 9 6.5" {...stroke} />
                </Svg>
            );
        case "pace":
            return (
                <Svg width={size} height={size} viewBox="0 0 24 24">
                    <Path d="M6 7h12M3 12h14M7 17h12" {...stroke} {...round} />
                </Svg>
            );
        case "backspace":
            return (
                <Svg width={size} height={(size * 16) / 22} viewBox="0 0 22 16">
                    <Path
                        d="M7 1h13a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H7L1 8z"
                        {...stroke}
                        strokeWidth={1.8}
                        strokeLinejoin="round"
                    />
                    <Path
                        d="m10 5 6 6m0-6-6 6"
                        {...stroke}
                        strokeWidth={1.8}
                        strokeLinecap="round"
                    />
                </Svg>
            );
        case "settings":
            return (
                <Svg width={size} height={size} viewBox="0 0 24 24">
                    <Circle cx={12} cy={12} r={3} {...stroke} />
                    <Path
                        d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"
                        {...stroke}
                        strokeWidth={1.8}
                    />
                </Svg>
            );
        case "close":
            return (
                <Svg width={size} height={size} viewBox="0 0 24 24">
                    <Path d="M6 6l12 12M18 6 6 18" {...stroke} {...round} />
                </Svg>
            );
        case "share":
            return (
                <Svg width={size} height={size} viewBox="0 0 24 24">
                    <Path d="M12 3v12M7 8l5-5 5 5M5 15v5h14v-5" {...stroke} {...round} />
                </Svg>
            );
        case "check":
            return (
                <Svg width={size} height={size} viewBox="0 0 24 24">
                    <Path d="m5 12 5 5 9-10" {...stroke} strokeWidth={2.4} {...round} />
                </Svg>
            );
        case "plus":
            return (
                <Svg width={size} height={size} viewBox="0 0 24 24">
                    <Path d="M12 5v14M5 12h14" {...stroke} {...round} />
                </Svg>
            );
    }
}

// Buttons and inputs

/**
 * `primary` is the orange 60-point bar from app.html, `ink` the dark one, `outline` the white one
 * ringed in ink, and `quiet` a text button. `size="md"` is the 52-point result-screen height.
 */
export type ButtonKind = "primary" | "ink" | "outline" | "quiet";

export function Button({
    label,
    onPress,
    kind = "primary",
    size = "lg",
    busy = false,
    disabled = false,
    icon,
    trailing,
    testID,
    accessibilityHint,
}: {
    label: string;
    onPress: () => void;
    kind?: ButtonKind;
    size?: "lg" | "md" | "sm";
    busy?: boolean;
    disabled?: boolean;
    icon?: ReactNode;
    trailing?: ReactNode;
    testID?: string;
    accessibilityHint?: string;
}) {
    const you = useYou();
    const off = disabled || busy;
    const ink = kind === "primary" || kind === "ink" ? COLOR.white : COLOR.ink;
    return (
        <Pressable
            testID={testID}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityHint={accessibilityHint}
            accessibilityState={{ disabled: off, busy }}
            disabled={off}
            onPressIn={() => feedback.tap()}
            onPress={onPress}
            style={({ pressed }) => [
                styles.button,
                styles[`button_${size}`],
                styles[kind],
                kind === "primary" ? { backgroundColor: you.you, shadowColor: you.you } : null,
                pressed && kind !== "quiet" ? styles.pressed : null,
                off && !busy ? styles.off : null,
            ]}
        >
            {busy ? (
                <ActivityIndicator color={ink} />
            ) : (
                <View style={styles.buttonRow}>
                    {icon}
                    <Text
                        style={[
                            styles.buttonLabel,
                            size !== "lg" && styles.buttonLabelSmall,
                            kind === "quiet" && styles.quietLabel,
                            { color: kind === "quiet" ? COLOR.ink2 : ink },
                        ]}
                    >
                        {label}
                    </Text>
                    {trailing}
                </View>
            )}
        </Pressable>
    );
}

/** A labelled text field: white, ringed in ink like the duel's answer box, with an orange caret. */
export function Field({
    label,
    help,
    problem,
    large = false,
    ...input
}: TextInputProps & {
    label: string;
    help?: string | null;
    problem?: string | null;
    large?: boolean;
}) {
    const you = useYou();
    return (
        <View style={styles.fieldWrap}>
            <Text style={[TYPE.label, styles.fieldLabel]}>{label}</Text>
            <TextInput
                accessibilityLabel={label}
                placeholderTextColor={COLOR.muted}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                selectionColor={you.you}
                cursorColor={you.you}
                {...input}
                style={[
                    styles.input,
                    large && styles.inputLarge,
                    problem ? { borderColor: you.youDeep } : null,
                ]}
            />
            {problem ? (
                <Text
                    style={[styles.fieldProblem, { color: you.youDeep }]}
                    accessibilityLiveRegion="polite"
                >
                    {problem}
                </Text>
            ) : help ? (
                <Text style={styles.fieldHelp}>{help}</Text>
            ) : null}
        </View>
    );
}

/** A message above a form or list: what happened and what to do next. */
export function Notice({ text, tone = "problem" }: { text: string; tone?: "problem" | "info" }) {
    const you = useYou();
    return (
        <Text
            accessibilityLiveRegion="polite"
            accessibilityRole="alert"
            testID="notice"
            style={[
                styles.notice,
                tone === "info" ? styles.noticeInfo : { backgroundColor: you.youTint },
            ]}
        >
            {text}
        </Text>
    );
}

/** The Rated, Unrated, Friend switch (app.html `.opts`), for any short set of choices. */
export function Segmented<T extends string>({
    options,
    value,
    onChange,
    testID,
}: {
    options: readonly { value: T; label: string }[];
    value: T;
    onChange: (value: T) => void;
    testID?: string;
}) {
    return (
        <View style={styles.segmented} accessibilityRole="tablist" testID={testID}>
            {options.map((option) => {
                const on = option.value === value;
                return (
                    <Pressable
                        key={option.value}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: on }}
                        testID={testID ? `${testID}-${option.value}` : undefined}
                        onPress={() => {
                            feedback.tap();
                            onChange(option.value);
                        }}
                        style={[styles.segment, on && styles.segmentOn]}
                    >
                        <Text style={[styles.segmentText, on && styles.segmentTextOn]}>
                            {option.label}
                        </Text>
                    </Pressable>
                );
            })}
        </View>
    );
}

/** An on and off switch in your colour. */
export function Toggle({
    value,
    onChange,
    label,
    disabled = false,
    testID,
}: {
    value: boolean;
    onChange: (value: boolean) => void;
    label: string;
    disabled?: boolean;
    testID?: string;
}) {
    const you = useYou();
    const slide = useTransition(["backgroundColor", "transform"], 160, "ease-out");
    return (
        <Pressable
            accessibilityRole="switch"
            accessibilityLabel={label}
            accessibilityState={{ checked: value, disabled }}
            disabled={disabled}
            testID={testID}
            onPress={() => {
                feedback.tap();
                onChange(!value);
            }}
            style={[disabled && styles.off]}
            hitSlop={8}
        >
            <Animated.View
                style={[styles.toggle, { backgroundColor: value ? you.you : COLOR.wash2 }, slide]}
            >
                <Animated.View
                    style={[styles.knob, { transform: [{ translateX: value ? 20 : 0 }] }, slide]}
                />
            </Animated.View>
        </Pressable>
    );
}

// Layout

/**
 * A screen with the design's title row (`.ttl`): a Kanit title on the left and a short line or a
 * control on the right. `header` replaces the title, as the lobby's logo does. Stack screens get a
 * back button above the title.
 */
export function Screen({
    title,
    header,
    right,
    back = false,
    scroll = true,
    padded = false,
    children,
    footer,
    testID,
}: {
    title?: string;
    header?: ReactNode;
    right?: ReactNode;
    back?: boolean;
    scroll?: boolean;
    padded?: boolean;
    children?: ReactNode;
    footer?: ReactNode;
    testID?: string;
}) {
    const router = useRouter();
    const top = (
        <>
            {back ? (
                <BackButton
                    label={copy.kit.back}
                    onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
                />
            ) : null}
            {title || header || right ? (
                <View style={[styles.titleRow, WEB && styles.titleRowWeb]}>
                    {header ?? (
                        <Text
                            style={[TYPE.title, styles.titleText]}
                            accessibilityRole="header"
                            numberOfLines={2}
                        >
                            {title}
                        </Text>
                    )}
                    {typeof right === "string" ? (
                        <Text style={styles.titleRight}>{right}</Text>
                    ) : (
                        right
                    )}
                </View>
            ) : null}
        </>
    );
    const body = <View style={[styles.screenBody, padded && styles.padded]}>{children}</View>;
    // The web player keeps each screen to a phone-width column, as the design draws it.
    const column = WEB ? styles.column : null;
    return (
        <SafeAreaView style={styles.screen} edges={["top", "left", "right"]} testID={testID}>
            {scroll ? (
                <ScrollView
                    contentContainerStyle={[styles.scrollContent, column]}
                    keyboardShouldPersistTaps="handled"
                >
                    {top}
                    {body}
                </ScrollView>
            ) : (
                <View style={[styles.screen, column]}>
                    {top}
                    {body}
                </View>
            )}
            {footer}
        </SafeAreaView>
    );
}

/** The chevron and label at the top left of every screen but the duel. */
function BackButton({
    label,
    onPress,
    style,
}: {
    label: string;
    onPress: () => void;
    style?: StyleProp<ViewStyle>;
}) {
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={onPress}
            style={[styles.backButton, style]}
            hitSlop={10}
            testID="back"
        >
            <Icon name="back" size={20} color={COLOR.ink} />
            <Text style={styles.backText}>{label}</Text>
        </Pressable>
    );
}

/** Room under a focused field for its help or problem line. */
const FIELD_BELOW = 72;

/** A form screen: an optional back button, the Kanit title, a line under it and the content. */
export function Page({
    title,
    line,
    back,
    backLabel,
    testID,
    children,
}: {
    title: string;
    line?: string;
    back?: () => void;
    backLabel?: string;
    testID?: string;
    children: ReactNode;
}) {
    const scroll = useRef<ScrollViewInstance>(null);
    const shown = useRef(0);
    // Keeps the focused field's help or problem line, which sits under it, above the keyboard.
    useEffect(() => {
        const sub = Keyboard.addListener("keyboardDidShow", () => {
            const field = TextInput.State.currentlyFocusedInput();
            const view = scroll.current;
            const content = view?.getInnerViewRef();
            if (!field || !view || !content) return;
            // After the avoiding view has given the keyboard its room.
            setTimeout(() => {
                field.measureLayout(content, (_x, y, _w, height) => {
                    const bottom = y + height + FIELD_BELOW;
                    if (bottom > shown.current) {
                        view.scrollTo({ y: bottom - shown.current, animated: true });
                    }
                });
            }, 120);
        });
        return () => sub.remove();
    }, []);
    return (
        <SafeAreaView style={styles.screen} testID={testID}>
            <KeyboardAvoidingView
                style={styles.screen}
                // Android draws edge to edge, so the window no longer shrinks for the keyboard.
                behavior="padding"
            >
                <ScrollView
                    ref={scroll}
                    contentContainerStyle={styles.pageContent}
                    keyboardShouldPersistTaps="handled"
                    onLayout={(event) => {
                        shown.current = event.nativeEvent.layout.height;
                    }}
                >
                    {back && backLabel ? (
                        <BackButton label={backLabel} onPress={back} style={styles.pageBack} />
                    ) : null}
                    <Text style={TYPE.title} accessibilityRole="header">
                        {title}
                    </Text>
                    {line ? <Text style={styles.pageLine}>{line}</Text> : null}
                    <View style={styles.pageBody}>{children}</View>
                </ScrollView>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

/** The grey card (`.card`): wash, 6-point corners. */
export function Card({
    children,
    style,
    onPress,
    testID,
    accessibilityLabel,
}: {
    children?: ReactNode;
    style?: StyleProp<ViewStyle>;
    onPress?: () => void;
    testID?: string;
    accessibilityLabel?: string;
}) {
    if (!onPress) {
        return (
            <View style={[styles.card, style]} testID={testID}>
                {children}
            </View>
        );
    }
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            onPress={onPress}
            testID={testID}
            style={({ pressed }) => [styles.card, style, pressed && styles.pressedCard]}
        >
            {children}
        </Pressable>
    );
}

export type PanelTone = "you" | "ink" | "hatch" | "wash" | "outline";

/**
 * The large fields in the design: the lobby's rating card and the result's top on your colour
 * (`you`, with light stripes drifting), the daily's target on the hatch, the league head in ink,
 * and the daily row ringed in ink (`outline`).
 */
export function Panel({
    tone,
    stripes = tone === "you",
    bands = LIGHT,
    drift = false,
    children,
    style,
    testID,
}: {
    tone: PanelTone;
    stripes?: boolean;
    bands?: readonly Band[];
    drift?: boolean;
    children?: ReactNode;
    style?: StyleProp<ViewStyle>;
    testID?: string;
}) {
    const you = useYou();
    const background =
        tone === "you"
            ? you.you
            : tone === "ink"
              ? COLOR.ink
              : tone === "wash"
                ? COLOR.wash
                : tone === "outline"
                  ? COLOR.white
                  : COLOR.hatchA;
    return (
        <View
            testID={testID}
            style={[
                styles.panel,
                { backgroundColor: background },
                tone === "outline" && styles.panelOutline,
                style,
            ]}
        >
            {tone === "hatch" ? <Stripes bands={HATCH} /> : null}
            {stripes ? (
                <Stripes bands={bands} {...(drift ? { drift: "sw" as const } : {})} />
            ) : null}
            {children}
        </View>
    );
}

/** A list row: a label, an optional line under it, a value on the right and a chevron. */
export function Row({
    label,
    detail,
    value,
    onPress,
    icon,
    right,
    testID,
    last = false,
}: {
    label: string;
    detail?: string;
    value?: string;
    onPress?: () => void;
    icon?: ReactNode;
    right?: ReactNode;
    testID?: string;
    last?: boolean;
}) {
    const content = (
        <>
            {icon}
            <View style={styles.rowText}>
                <Text style={styles.rowLabel}>{label}</Text>
                {detail ? <Text style={styles.rowDetail}>{detail}</Text> : null}
            </View>
            {value ? <Text style={styles.rowValue}>{value}</Text> : null}
            {right}
            {onPress && !right ? <Icon name="chevron" size={16} color={COLOR.muted} /> : null}
        </>
    );
    if (!onPress) {
        return (
            <View style={[styles.row, last && styles.rowLast]} testID={testID}>
                {content}
            </View>
        );
    }
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={value ? `${label}, ${value}` : label}
            accessibilityHint={detail}
            onPress={onPress}
            testID={testID}
            style={({ pressed }) => [
                styles.row,
                last && styles.rowLast,
                pressed && styles.rowPressed,
            ]}
        >
            {content}
        </Pressable>
    );
}

/** A strip above content: reconnecting, maintenance, a billing problem. */
export function Banner({
    text,
    tone = "ink",
    testID,
}: {
    text: string;
    tone?: "ink" | "you" | "wash";
    testID?: string;
}) {
    const you = useYou();
    const background = tone === "ink" ? COLOR.ink : tone === "you" ? you.youTint : COLOR.wash;
    return (
        <View
            style={[styles.banner, { backgroundColor: background }]}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            testID={testID}
        >
            <Text style={[styles.bannerText, { color: tone === "ink" ? COLOR.white : COLOR.ink }]}>
                {text}
            </Text>
        </View>
    );
}

/** A grey block standing in for content while it loads. */
export function Skeleton({
    width = "100%",
    height = 16,
    radius = RADIUS.card,
    style,
}: {
    width?: DimensionValue;
    height?: DimensionValue;
    radius?: number;
    style?: StyleProp<ViewStyle>;
}) {
    return (
        <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[{ width, height, borderRadius: radius, backgroundColor: COLOR.wash }, style]}
        />
    );
}

/** A small slanted tag (surfaces.html `.tag`). */
export function Tag({
    label,
    tone = "ink",
}: {
    label: string;
    tone?: "you" | "ink" | "outline" | "wash";
}) {
    const you = useYou();
    const background =
        tone === "you"
            ? you.you
            : tone === "ink"
              ? COLOR.ink
              : tone === "wash"
                ? COLOR.wash
                : "transparent";
    const color = tone === "you" || tone === "ink" ? COLOR.white : COLOR.ink2;
    return (
        <View
            style={[
                styles.tag,
                { backgroundColor: background },
                tone === "outline" && styles.tagOutline,
            ]}
        >
            <Text style={[TYPE.label, styles.tagText, { color }]}>{label}</Text>
        </View>
    );
}

// Players and opponents

export type OpponentKind = "live" | "ghost" | "pace";

/** Which kind of opponent a plate is: a pace line has no player, a ghost is a recorded run. */
export function opponentKind(plate: { player: unknown; ghost: boolean }): OpponentKind {
    if (plate.player === null) return "pace";
    return plate.ghost ? "ghost" : "live";
}

/**
 * The inline label every opponent carries: LIVE on the hatch, GHOST in a dashed outline (as in
 * the profile's recent list) and PACE in a solid outline.
 */
export function OpponentTag({ kind }: { kind: OpponentKind }) {
    return (
        <View
            style={[
                styles.opponentTag,
                kind === "live" && styles.opponentTagLive,
                kind === "ghost" && styles.opponentTagGhost,
                kind === "pace" && styles.opponentTagPace,
            ]}
            accessibilityLabel={copy.kit.opponent[kind]}
        >
            {kind === "live" ? <Stripes bands={HATCH} /> : null}
            <Text style={[styles.opponentTagText, kind === "live" && { color: COLOR.white }]}>
                {copy.kit.opponent[kind]}
            </Text>
        </View>
    );
}

/** The 44-point opponent tiles from surfaces.html: hatched live, dashed ghost, striped pace. */
export function OpponentBadge({
    kind,
    name,
    size = 44,
}: {
    kind: OpponentKind;
    name?: string | null;
    size?: number;
}) {
    return (
        <View
            style={[
                styles.badge,
                { width: size, height: size },
                kind === "ghost" && styles.badgeGhost,
                kind === "pace" && styles.badgePace,
            ]}
            accessibilityLabel={copy.kit.opponent[kind]}
        >
            {kind === "live" ? <Stripes bands={HATCH} /> : null}
            {kind === "pace" ? <Stripes bands={PACE} angle={90} /> : null}
            {kind === "live" ? (
                <Text style={[styles.badgeInitial, { fontSize: size * 0.41 }]}>
                    {(name ?? "?").slice(0, 1).toUpperCase()}
                </Text>
            ) : (
                <Icon name={kind === "ghost" ? "person" : "pace"} size={size * 0.5} />
            )}
        </View>
    );
}

/** The avatar tile: a slanted square with the username's first letter (`.av`). */
export function Avatar({
    name,
    size = 58,
    tone = "ink",
}: {
    name: string | null;
    size?: number;
    tone?: "ink" | "you" | "wash";
}) {
    const you = useYou();
    const background = tone === "ink" ? COLOR.ink : tone === "you" ? you.you : COLOR.wash;
    return (
        <View
            style={[styles.avatar, { width: size, height: size, backgroundColor: background }]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
        >
            <Text
                style={[
                    styles.avatarText,
                    { fontSize: size * 0.41, color: tone === "wash" ? COLOR.ink : COLOR.white },
                ]}
            >
                {(name ?? "?").slice(0, 1).toUpperCase()}
            </Text>
        </View>
    );
}

/** A small dot in your colour with the design's pulsing ring, for "online" and "live". */
export function LiveDot({ size = 8 }: { size?: number }) {
    const you = useYou();
    const dot = { width: size, height: size, borderRadius: size / 2, backgroundColor: you.you };
    return (
        <View style={{ width: size, height: size }}>
            <Motion name="lp" style={[StyleSheet.absoluteFill, dot]} />
            <View style={dot} />
        </View>
    );
}

/**
 * Clips its children to the opponent plate's shape (`clip-path: polygon(12% 0, 100% 0, 100% 100%,
 * 0 100%)`) so whatever runs behind the plate shows through the cut corner. A skewed box clips
 * the slanted edge and its child skews back, so the stripes inside keep their angle.
 */
function SlantCut({
    width,
    height,
    children,
}: {
    width: number;
    height: number;
    children: ReactNode;
}) {
    const inset = width * 0.06;
    const angle = `${(Math.atan((width * 0.12) / height) * 180) / Math.PI}deg`;
    return (
        <View style={[StyleSheet.absoluteFill, styles.clip]} pointerEvents="none">
            <View
                style={[
                    styles.slant,
                    { left: inset, width, height, transform: [{ skewX: `-${angle}` }] },
                ]}
            >
                <View
                    style={[
                        styles.slant,
                        { left: -inset, width, height, transform: [{ skewX: angle }] },
                    ]}
                >
                    {children}
                </View>
            </View>
        </View>
    );
}

/**
 * A matchmaking plate (app.html `.plate`). Yours slides in from the left on your colour; theirs
 * slides in from the right, striped and drifting while still searching, then hatched for a live
 * player or outlined for a ghost or pace line.
 */
export function Plate({
    side,
    small,
    name,
    detail,
    kind = "live",
    searching = false,
    style,
    testID,
}: {
    side: Side;
    small: string;
    name: string;
    detail?: string;
    kind?: OpponentKind;
    searching?: boolean;
    style?: StyleProp<ViewStyle>;
    testID?: string;
}) {
    const you = useYou();
    const width = 300;
    const height = 120;
    const mine = side === "you";
    const dark = mine || (!searching && kind === "live");
    const ink = dark ? COLOR.white : COLOR.ink;
    const outline = !mine && !searching && kind !== "live";
    return (
        <Motion
            name={mine ? "pin" : "pin2"}
            style={[
                styles.plate,
                { width, height },
                mine ? styles.plateYou : styles.plateThem,
                style,
            ]}
            testID={testID}
        >
            {mine ? (
                <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
                    <Polygon
                        points={`0,0 ${width},0 ${width * 0.88},${height} 0,${height}`}
                        fill={you.you}
                    />
                </Svg>
            ) : (
                <View style={StyleSheet.absoluteFill}>
                    <SlantCut width={width} height={height}>
                        {searching ? <Stripes bands={SEARCHING} drift="stripemove" /> : null}
                        {!searching && kind === "live" ? <Stripes bands={HATCH} /> : null}
                        {!searching && kind === "pace" ? <Stripes bands={PACE} angle={90} /> : null}
                    </SlantCut>
                    <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
                        {outline ? (
                            <Polygon
                                points={`${width * 0.12 + 1},1 ${width - 1},1 ${width - 1},${height - 1} 1,${height - 1}`}
                                fill="none"
                                stroke={COLOR.ink}
                                strokeWidth={2}
                                {...(kind === "ghost" ? { strokeDasharray: "6 4" } : {})}
                            />
                        ) : null}
                    </Svg>
                </View>
            )}
            <View style={mine ? styles.plateTextYou : styles.plateTextThem}>
                <View style={styles.plateSmallRow}>
                    <Text style={[styles.plateSmall, { color: ink }]}>{small}</Text>
                    {!mine && !searching ? <OpponentTag kind={kind} /> : null}
                </View>
                <Text
                    style={[styles.plateName, { color: searching ? COLOR.muted : ink }]}
                    numberOfLines={1}
                >
                    {name}
                </Text>
                {detail ? <Text style={[styles.plateDetail, { color: ink }]}>{detail}</Text> : null}
            </View>
        </Motion>
    );
}

// The duel

type ScoreSide = {
    name: string;
    rating?: string | null;
    score: number;
};

/**
 * The split scoreboard (`.bug`): you on the left in your colour with the slanted edge, them on the
 * right on the hatch. Scores flip in when they change. `kind` adds the opponent's label.
 */
export function Scoreboard({
    you: mine,
    them,
    kind = "live",
    testID,
}: {
    you: ScoreSide;
    them: ScoreSide;
    kind?: OpponentKind;
    testID?: string;
}) {
    const palette = useYou();
    const youRose = useRise(mine.score);
    const themRose = useRise(them.score);
    const [width, setWidth] = useState(0);
    const height = 92;
    const split = width / 2 + 10;
    return (
        <View
            style={styles.bug}
            onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
            accessible
            accessibilityLabel={copy.kit.scoreboard(
                mine.name,
                mine.score,
                them.name,
                kind,
                them.score,
            )}
            testID={testID}
        >
            <Stripes bands={HATCH} />
            {width > 0 ? (
                <Svg width={split} height={height} style={styles.bugYou}>
                    <Polygon
                        points={`0,0 ${split},0 ${split - 18},${height} 0,${height}`}
                        fill={palette.you}
                    />
                </Svg>
            ) : null}
            <View style={styles.bugHalf}>
                <View style={styles.bugNames}>
                    <Text style={styles.bugName}>{mine.name}</Text>
                    {mine.rating ? <Text style={styles.bugRating}>{mine.rating}</Text> : null}
                </View>
                <Motion name="flip" replay={mine.score} still={!youRose}>
                    <Text style={styles.bugScore} testID="score-you">
                        {mine.score}
                    </Text>
                </Motion>
            </View>
            <View style={[styles.bugHalf, styles.bugThem]}>
                <View style={[styles.bugThemName, styles.bugNames]}>
                    <View style={styles.bugThemTop}>
                        {kind !== "live" ? <OpponentTag kind={kind} /> : null}
                        <Text style={styles.bugName} numberOfLines={1}>
                            {them.name}
                        </Text>
                    </View>
                    {them.rating ? <Text style={styles.bugRating}>{them.rating}</Text> : null}
                </View>
                <Motion name="flip" replay={them.score} still={!themRose}>
                    <Text style={styles.bugScore} testID="score-them">
                        {them.score}
                    </Text>
                </Motion>
            </View>
        </View>
    );
}

/** One lane of slanted bars (`.segs`); a new bar slides in as the count goes up. */
export function Lane({
    count,
    total = 20,
    side,
    testID,
}: {
    count: number;
    total?: number;
    side: Side;
    testID?: string;
}) {
    const you = useYou();
    // The bar that just filled slides in; a lane drawn from a snapshot appears as it is.
    const [last, setLast] = useState(count);
    const [grew, setGrew] = useState(false);
    if (count !== last) {
        setLast(count);
        setGrew(count > last && last > 0);
    }
    const on = side === "you" ? you.you : COLOR.ink;
    return (
        <View
            style={styles.lane}
            accessibilityLabel={copy.kit.lane(side, count, total)}
            testID={testID}
        >
            {Array.from({ length: total }, (_, i) => {
                const filled = i < count;
                const bar = (
                    <View
                        style={[styles.segment20, { backgroundColor: filled ? on : COLOR.wash2 }]}
                    />
                );
                return i === count - 1 && grew ? (
                    <Motion key={`${i}-${count}`} name="segin" style={styles.segmentSlot}>
                        {bar}
                    </Motion>
                ) : (
                    <View key={i} style={styles.segmentSlot}>
                        {bar}
                    </View>
                );
            })}
        </View>
    );
}

/** Both lanes, yours above theirs (`.lanes`). */
export function Lanes({
    you: mine,
    them,
    total = 20,
}: {
    you: number;
    them: number;
    total?: number;
}) {
    return (
        <View style={styles.lanes}>
            <Lane count={mine} total={total} side="you" testID="lane-you" />
            <Lane count={them} total={total} side="them" testID="lane-them" />
        </View>
    );
}

/** The thin time bar under the duel's top row, easing down each second. */
export function TimeBar({ fraction }: { fraction: number }) {
    const you = useYou();
    const ease = useTransition("width", 1000, "linear");
    const width: DimensionValue = `${Math.max(0, Math.min(1, fraction)) * 100}%`;
    return (
        <View style={styles.timeBar}>
            <Animated.View style={[styles.timeFill, { backgroundColor: you.you, width }, ease]} />
        </View>
    );
}

/**
 * A progress bar: yours fills in your colour, theirs with the hatch. Used for the division
 * progress on the profile and for any you-against-them comparison.
 */
export function Progress({
    value,
    side = "you",
    height = 10,
    label,
}: {
    value: number;
    side?: Side;
    height?: number;
    label?: string;
}) {
    const you = useYou();
    const width: DimensionValue = `${Math.max(0, Math.min(1, value)) * 100}%`;
    return (
        <View
            style={[styles.progress, { height, borderRadius: height / 2 }]}
            accessibilityRole="progressbar"
            accessibilityLabel={label}
            accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
        >
            <View
                style={[
                    styles.progressFill,
                    { width, borderRadius: height / 2 },
                    side === "you" ? { backgroundColor: you.you } : null,
                ]}
            >
                {side === "them" ? <Stripes bands={HATCH} /> : null}
            </View>
        </View>
    );
}

/** The combo pill (`.d-combo`): ink, slanted, with a bolt in your colour; it swells as it grows. */
export function ComboPill({ count, label }: { count: number; label: string }) {
    const you = useYou();
    const active = count > 1;
    const rose = useRise(count);
    return (
        <Motion
            name="hot"
            replay={count}
            still={!(active && rose)}
            style={[styles.combo, active ? styles.comboOn : styles.comboOff]}
        >
            <View style={styles.comboInner}>
                <Icon name="bolt" size={12} color={active ? you.you : COLOR.muted} />
                <Text style={[styles.comboText, { color: active ? COLOR.white : COLOR.muted }]}>
                    {label}
                </Text>
            </View>
        </Motion>
    );
}

/**
 * The answer box under the question (`.d-ans`): white ringed in ink while typing, your colour
 * when right, ink when wrong, with a shake. Change `wrongCount` on each wrong answer to replay it.
 */
export function AnswerField({
    value,
    state = "typing",
    wrongCount = 0,
    large = false,
    caret = true,
    testID = "answer",
}: {
    value: string;
    state?: "typing" | "correct" | "wrong";
    wrongCount?: number;
    large?: boolean;
    caret?: boolean;
    testID?: string;
}) {
    const you = useYou();
    const background = state === "correct" ? you.you : state === "wrong" ? COLOR.ink : COLOR.white;
    const color = state === "typing" ? COLOR.ink : COLOR.white;
    const fade = useTransition("backgroundColor", 150);
    return (
        <Motion name="shake" replay={wrongCount} still={state !== "wrong" || wrongCount === 0}>
            <Animated.View
                style={[
                    styles.answer,
                    large && styles.answerLarge,
                    { backgroundColor: background },
                    styles.answerRing,
                    { borderColor: state === "typing" ? COLOR.ink : background },
                    fade,
                ]}
                accessibilityLiveRegion="polite"
                accessibilityLabel={value ? copy.kit.answer(value) : copy.kit.answerEmpty}
                testID={testID}
            >
                <Text style={[styles.answerText, large && styles.answerTextLarge, { color }]}>
                    {value.replace("-", "−")}
                </Text>
                {caret && state === "typing" ? (
                    <Motion name="blink" style={[styles.caret, { backgroundColor: you.you }]} />
                ) : null}
            </Animated.View>
        </Motion>
    );
}

const PHONE_ROWS = [
    ["1", "2", "3"],
    ["4", "5", "6"],
    ["7", "8", "9"],
] as const;
const CALCULATOR_ROWS = [
    ["7", "8", "9"],
    ["4", "5", "6"],
    ["1", "2", "3"],
] as const;

/** The keypad's rows for the player's settings, function keys mirrored for the left hand. */
export function keypadRows(layout: "phone" | "calculator", hand: "right" | "left"): Key[][] {
    const digits = (layout === "phone" ? PHONE_ROWS : CALCULATOR_ROWS).map(
        (row) => [...row] as Key[],
    );
    const bottom: Key[] =
        hand === "right" ? ["minus", "0", "backspace"] : ["backspace", "0", "minus"];
    return [...digits, bottom];
}

/**
 * The duel keypad (`.d-pad`): digits, minus and backspace, no enter key. Keys respond on
 * touch-down with a light haptic and a tick. The layout (1-2-3 or 7-8-9 on top), the hand and the
 * size come from Settings. Minus shows only when `minus` is set, for bands with negative answers.
 * In the web player a hardware keyboard types digits, minus and backspace, and paste is ignored.
 */
export function Keypad({
    onKey,
    locked = false,
    minus = false,
    hardware = Platform.OS === "web",
    testID = "keypad",
}: {
    onKey: (key: Key) => void;
    locked?: boolean;
    minus?: boolean;
    hardware?: boolean;
    testID?: string;
}) {
    const { keypad } = usePrefs();
    const [pressed, setPressed] = useState<Key | null>(null);
    const release = useRef<ReturnType<typeof setTimeout> | null>(null);
    const latest = useRef({ onKey, locked, minus });
    useEffect(() => {
        latest.current = { onKey, locked, minus };
    }, [onKey, locked, minus]);

    const flash = (key: Key) => {
        setPressed(key);
        if (release.current) clearTimeout(release.current);
        release.current = setTimeout(() => setPressed(null), 140);
    };

    const press = (key: Key) => {
        const now = latest.current;
        if (key === "minus" && !now.minus) return;
        if (now.locked && key !== "backspace") return;
        feedback.key();
        flash(key);
        now.onKey(key);
    };

    useEffect(() => {
        if (!hardware || typeof document === "undefined") return;
        const down = (event: KeyboardEvent) => {
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            const key = keyFromHardware(event.key);
            if (!key) return;
            event.preventDefault();
            press(key);
        };
        const paste = (event: ClipboardEvent) => event.preventDefault();
        document.addEventListener("keydown", down);
        document.addEventListener("paste", paste);
        return () => {
            document.removeEventListener("keydown", down);
            document.removeEventListener("paste", paste);
        };
        // press reads the latest props through a ref.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hardware]);

    useEffect(
        () => () => {
            if (release.current) clearTimeout(release.current);
        },
        [],
    );

    const large = keypad.size === "large";
    return (
        <View style={styles.pad} testID={testID}>
            {keypadRows(keypad.layout, keypad.hand).map((row, r) => (
                <View key={r} style={styles.padRow}>
                    {row.map((key) => (
                        <KeypadKey
                            key={key}
                            value={key}
                            large={large}
                            pressed={pressed === key}
                            hidden={key === "minus" && !minus}
                            dim={locked && key !== "backspace" && key !== "minus"}
                            onPressIn={() => press(key)}
                            onPressOut={() => undefined}
                        />
                    ))}
                </View>
            ))}
        </View>
    );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

function KeypadKey({
    value,
    large,
    pressed,
    hidden,
    dim,
    onPressIn,
    onPressOut,
}: {
    value: Key;
    large: boolean;
    pressed: boolean;
    hidden: boolean;
    dim: boolean;
    onPressIn: () => void;
    onPressOut: () => void;
}) {
    const you = useYou();
    const ease = useTransition(["backgroundColor", "borderColor", "transform"], 100);
    const fn = value === "minus" || value === "backspace";
    if (hidden) return <View style={[styles.key, large && styles.keyLarge, styles.keyFn]} />;
    const label =
        value === "minus" ? copy.kit.minus : value === "backspace" ? copy.kit.backspace : value;
    return (
        <AnimatedPressable
            accessibilityRole="keyboardkey"
            accessibilityLabel={label}
            onPressIn={onPressIn}
            onPressOut={onPressOut}
            testID={`key-${value}`}
            style={[
                styles.key,
                large && styles.keyLarge,
                fn ? styles.keyFn : styles.keyDigit,
                pressed && [styles.keyPressed, { backgroundColor: you.you, borderColor: you.you }],
                dim && styles.keyDim,
                ease,
            ]}
        >
            {fn || pressed ? null : <View style={styles.keyEdge} />}
            {value === "backspace" ? (
                <Icon name="backspace" size={22} color={pressed ? COLOR.white : COLOR.muted} />
            ) : (
                <Text
                    style={[
                        styles.keyText,
                        large && styles.keyTextLarge,
                        fn && styles.keyTextFn,
                        pressed && { color: COLOR.white },
                    ]}
                >
                    {value === "minus" ? "−" : value}
                </Text>
            )}
        </AnimatedPressable>
    );
}

const styles = StyleSheet.create({
    clip: { overflow: "hidden" },
    drift: { position: "absolute", top: 0, bottom: 0 },
    num: { fontFamily: FONT.display900, fontVariant: ["tabular-nums"] },
    logo: { flexDirection: "row", alignItems: "center", gap: 10 },
    logoText: { fontFamily: FONT.display900, letterSpacing: 0.25 },

    button: {
        borderRadius: RADIUS.card,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: SPACE.lg,
    },
    button_lg: { minHeight: 60 },
    button_md: { minHeight: 52 },
    button_sm: { minHeight: 36, paddingHorizontal: SPACE.md, borderRadius: RADIUS.key },
    primary: {
        shadowOpacity: 0.5,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 10 },
        elevation: 3,
    },
    ink: { backgroundColor: COLOR.ink },
    outline: { backgroundColor: COLOR.white, borderWidth: 2, borderColor: COLOR.ink },
    quiet: { minHeight: 44 },
    pressed: { transform: [{ translateY: 2 }] },
    off: { opacity: 0.4 },
    buttonRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    buttonLabel: { fontFamily: FONT.sans700, fontSize: 17 },
    buttonLabelSmall: { fontSize: 15 },
    quietLabel: { fontFamily: FONT.sans600, fontSize: 15 },

    fieldWrap: { gap: SPACE.sm },
    fieldLabel: { color: COLOR.muted },
    input: {
        minHeight: 56,
        borderRadius: RADIUS.key,
        borderWidth: 2,
        borderColor: COLOR.ink,
        backgroundColor: COLOR.white,
        paddingHorizontal: SPACE.md,
        fontFamily: FONT.sans600,
        fontSize: 17,
        color: COLOR.ink,
    },
    inputLarge: {
        minHeight: 72,
        fontFamily: FONT.display800,
        fontSize: 40,
        letterSpacing: 10,
        textAlign: "center",
    },
    fieldHelp: { fontFamily: FONT.sans500, fontSize: 13, lineHeight: 19, color: COLOR.muted },
    fieldProblem: {
        fontFamily: FONT.sans700,
        fontSize: 13,
        lineHeight: 19,
    },
    notice: {
        borderRadius: RADIUS.card,
        padding: SPACE.md,
        fontFamily: FONT.sans600,
        fontSize: 14,
        lineHeight: 20,
        color: COLOR.ink,
        overflow: "hidden",
    },
    noticeInfo: { backgroundColor: COLOR.wash },

    segmented: { flexDirection: "row", gap: SPACE.sm },
    segment: {
        flex: 1,
        height: 38,
        borderRadius: RADIUS.tile,
        backgroundColor: COLOR.wash,
        alignItems: "center",
        justifyContent: "center",
    },
    segmentOn: { backgroundColor: COLOR.white, borderWidth: 2, borderColor: COLOR.ink },
    segmentText: { fontFamily: FONT.sans600, fontSize: 13, color: COLOR.ink2 },
    segmentTextOn: { color: COLOR.ink },
    toggle: { width: 50, height: 30, borderRadius: 15, padding: 2 },
    knob: { width: 26, height: 26, borderRadius: 13, backgroundColor: COLOR.white },

    screen: { flex: 1, backgroundColor: COLOR.white },
    scrollContent: { paddingBottom: 110 },
    column: { width: "100%", maxWidth: 440, alignSelf: "center" },
    titleRowWeb: { paddingTop: SPACE.lg },
    screenBody: { gap: 0 },
    padded: { paddingHorizontal: 16, gap: SPACE.md },
    titleRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: SPACE.md,
        paddingHorizontal: 20,
        paddingTop: 2,
        paddingBottom: SPACE.md,
    },
    titleText: {
        flex: 1,
    },
    titleRight: { fontFamily: FONT.sans600, fontSize: 13, color: COLOR.muted },
    backButton: {
        flexDirection: "row",
        alignItems: "center",
        gap: 2,
        alignSelf: "flex-start",
        paddingHorizontal: 14,
        paddingVertical: SPACE.sm,
    },
    backText: { fontFamily: FONT.sans600, fontSize: 15, color: COLOR.ink },
    pageContent: {
        padding: SPACE.xl,
        paddingTop: SPACE.lg,
        gap: SPACE.sm,
        maxWidth: 480,
        width: "100%",
        alignSelf: "center",
    },
    pageBack: { marginLeft: -SPACE.xl, marginBottom: SPACE.xs },
    pageLine: { fontFamily: FONT.sans500, fontSize: 16, lineHeight: 24, color: COLOR.ink2 },
    pageBody: { marginTop: SPACE.lg, gap: SPACE.lg },

    card: { backgroundColor: COLOR.wash, borderRadius: RADIUS.card, padding: SPACE.md },
    pressedCard: { opacity: 0.85 },
    panel: { borderRadius: RADIUS.panel, overflow: "hidden", padding: 18 },
    panelOutline: { borderWidth: 2, borderColor: COLOR.ink },

    row: {
        minHeight: 56,
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.md,
        paddingVertical: SPACE.sm,
        borderBottomWidth: 1,
        borderBottomColor: COLOR.line,
    },
    rowLast: { borderBottomWidth: 0 },
    rowPressed: { opacity: 0.6 },
    rowText: { flex: 1, gap: 2 },
    rowLabel: { fontFamily: FONT.sans600, fontSize: 15, color: COLOR.ink },
    rowDetail: { fontFamily: FONT.sans500, fontSize: 12.5, lineHeight: 17, color: COLOR.muted },
    rowValue: {
        fontFamily: FONT.sans600,
        fontSize: 14,
        color: COLOR.muted,
        flexShrink: 1,
        textAlign: "right",
    },

    banner: {
        minHeight: 36,
        paddingHorizontal: SPACE.md,
        paddingVertical: SPACE.sm,
        alignItems: "center",
        justifyContent: "center",
    },
    bannerText: { fontFamily: FONT.sans600, fontSize: 13, lineHeight: 18, textAlign: "center" },

    tag: {
        height: 22,
        paddingHorizontal: SPACE.sm,
        borderRadius: RADIUS.sharp,
        justifyContent: "center",
        transform: [{ skewX: "-12deg" }],
        alignSelf: "flex-start",
    },
    tagOutline: { borderWidth: 1.5, borderColor: COLOR.ink },
    tagText: { transform: [{ skewX: "12deg" }] },

    opponentTag: {
        borderRadius: RADIUS.tile,
        paddingHorizontal: 5,
        paddingVertical: 1,
        overflow: "hidden",
        alignSelf: "center",
    },
    opponentTagLive: { borderWidth: 1.5, borderColor: COLOR.ink },
    opponentTagGhost: {
        borderWidth: 1.5,
        borderStyle: "dashed",
        borderColor: COLOR.ink,
        backgroundColor: COLOR.white,
    },
    opponentTagPace: { borderWidth: 1.5, borderColor: COLOR.ink, backgroundColor: COLOR.white },
    opponentTagText: {
        fontFamily: FONT.sans700,
        fontSize: 9.5,
        letterSpacing: 0.6,
        textTransform: "uppercase",
        color: COLOR.ink,
    },
    badge: {
        borderRadius: RADIUS.tile,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
    },
    badgeGhost: { borderWidth: 2, borderStyle: "dashed", borderColor: COLOR.ink },
    badgePace: { borderWidth: 2, borderColor: COLOR.ink },
    badgeInitial: { fontFamily: FONT.display900, color: COLOR.white },
    avatar: {
        borderRadius: RADIUS.card,
        alignItems: "center",
        justifyContent: "center",
        transform: [{ skewX: "-8deg" }],
    },
    avatarText: { fontFamily: FONT.display900 },

    plate: { justifyContent: "center" },
    slant: { position: "absolute", top: 0, overflow: "hidden" },
    plateYou: { marginLeft: -14, alignSelf: "flex-start" },
    plateThem: { marginRight: -14, alignSelf: "flex-end" },
    plateTextYou: { paddingLeft: 36, paddingRight: 46 },
    plateTextThem: { paddingLeft: 58, paddingRight: 26 },
    plateSmallRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    plateSmall: { fontFamily: FONT.sans600, fontSize: 12, opacity: 0.85 },
    plateName: {
        fontFamily: FONT.display900,
        fontSize: 34,
        letterSpacing: -1.36,
        lineHeight: 36,
        ...overhang(34),
    },
    plateDetail: {
        fontFamily: FONT.mono500,
        fontSize: 12,
        lineHeight: 15,
        marginTop: 2,
        opacity: 0.8,
        fontVariant: ["tabular-nums"],
    },

    bug: {
        marginTop: 14,
        marginHorizontal: 14,
        height: 92,
        borderRadius: RADIUS.key,
        overflow: "hidden",
        flexDirection: "row",
    },
    bugYou: { position: "absolute", left: 0, top: 0 },
    bugHalf: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 22,
    },
    bugThem: { flexDirection: "row-reverse", paddingLeft: 28 },
    bugThemName: { alignItems: "flex-end", flexShrink: 1 },
    bugThemTop: { flexDirection: "row", alignItems: "center", gap: 5 },
    bugNames: { opacity: 0.92 },
    bugName: { fontFamily: FONT.sans600, fontSize: 12, lineHeight: 16, color: COLOR.white },
    bugRating: {
        fontFamily: FONT.mono400,
        fontSize: 10.5,
        color: COLOR.white,
        opacity: 0.75,
        fontVariant: ["tabular-nums"],
    },
    bugScore: {
        fontFamily: FONT.display900,
        fontSize: 50,
        lineHeight: 54,
        letterSpacing: -1,
        color: COLOR.white,
        ...overhang(50),
        fontVariant: ["tabular-nums"],
    },
    lanes: { gap: 5, marginTop: 12, marginHorizontal: 18 },
    lane: { flexDirection: "row", gap: 3 },
    segmentSlot: { flex: 1 },
    segment20: { height: 7, transform: [{ skewX: "-24deg" }] },
    timeBar: { height: 4, marginHorizontal: 18, backgroundColor: COLOR.wash, overflow: "hidden" },
    timeFill: { height: "100%" },
    progress: { backgroundColor: COLOR.wash, overflow: "hidden" },
    progressFill: { height: "100%", overflow: "hidden" },

    combo: {
        height: 30,
        borderRadius: RADIUS.sharp,
        paddingLeft: 10,
        paddingRight: 12,
        justifyContent: "center",
        transform: [{ skewX: "-12deg" }],
        alignSelf: "flex-start",
    },
    comboOn: { backgroundColor: COLOR.ink },
    comboOff: { backgroundColor: COLOR.wash },
    comboInner: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        transform: [{ skewX: "12deg" }],
    },
    comboText: { fontFamily: FONT.sans700, fontSize: 12.5 },
    answer: {
        marginTop: 16,
        minWidth: 170,
        height: 62,
        paddingHorizontal: 20,
        borderRadius: RADIUS.key,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 3,
    },
    answerLarge: { height: 76, minWidth: 200 },
    answerRing: { borderWidth: 2, borderColor: COLOR.ink },
    answerText: {
        fontFamily: FONT.display800,
        fontSize: 40,
        lineHeight: 48,
        fontVariant: ["tabular-nums"],
        ...overhang(40),
    },
    answerTextLarge: { fontSize: 50, lineHeight: 58 },
    caret: { width: 3, height: 32, transform: [{ skewX: "-12deg" }] },

    pad: { gap: 7, paddingHorizontal: 14, paddingTop: 6 },
    padRow: { flexDirection: "row", gap: 7 },
    key: {
        flex: 1,
        height: 60,
        borderRadius: RADIUS.key,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        transform: [{ translateY: 0 }, { skewX: "0deg" }],
    },
    keyLarge: { height: 76 },
    keyDigit: { backgroundColor: COLOR.white, borderWidth: 1.5, borderColor: COLOR.line },
    keyFn: { backgroundColor: "transparent" },
    keyPressed: { transform: [{ translateY: 2 }, { skewX: "-6deg" }] },
    keyDim: { opacity: 0.35 },
    keyEdge: {
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        height: 4,
        backgroundColor: COLOR.wash2,
    },
    keyText: {
        fontFamily: FONT.display700,
        fontSize: 28,
        lineHeight: 34,
        color: COLOR.ink,
        fontVariant: ["tabular-nums"],
    },
    keyTextLarge: { fontSize: 34, lineHeight: 40 },
    keyTextFn: { fontSize: 24, color: COLOR.muted },
});
