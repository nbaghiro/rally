import { useMemo, useState, type ReactNode } from "react";
import { Platform, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
    css,
    cubicBezier,
    useReducedMotion as useSystemReducedMotion,
    type CSSAnimationKeyframes,
    type CSSAnimationProperties,
    type CSSTransitionProperties,
} from "react-native-reanimated";

import { usePrefs } from "./prefs.ts";

/**
 * Every animation in the Rally design, rebuilt with Reanimated's CSS animations from the
 * keyframes in .scratchpad/rally: shared.css (blink, flip, hot, segin, shake, zoomin), app.html
 * (pin, rush, stripemove, sw, widen) and index.html (bob, dash, fl, inl, inr, lp, marker, pop, qs,
 * run, sweep, vsin). Durations, delays and easing curves are the design's.
 *
 * Reduced motion follows the system setting unless the player overrides it in Settings
 * (product.md 5.1). It removes slides, blurs, rushing lines and score flips; duels keep their
 * timing. Recall's flashes are the game, so `fl` keeps a plain on and off under reduced motion.
 * Blur from `zoomin` is drawn only in the web player; the phones have no cheap blur for text.
 */

const ease = {
    flip: cubicBezier(0.2, 1.4, 0.4, 1),
    hot: cubicBezier(0.2, 1.6, 0.4, 1),
    zoom: cubicBezier(0.2, 1, 0.3, 1),
    pin: cubicBezier(0.2, 1.2, 0.3, 1),
    dash: cubicBezier(0.3, 0.7, 0.2, 1),
    marker: cubicBezier(0.3, 0.8, 0.2, 1),
} as const;

/** CSS's named curves as Bézier curves, so every preset's timing function has one type. */
const NAMED = {
    linear: cubicBezier(0, 0, 1, 1),
    ease: cubicBezier(0.25, 0.1, 0.25, 1),
    "ease-in": cubicBezier(0.42, 0, 1, 1),
    "ease-out": cubicBezier(0, 0, 0.58, 1),
    "ease-in-out": cubicBezier(0.42, 0, 0.58, 1),
} as const;

type Curve = keyof typeof NAMED | ReturnType<typeof cubicBezier>;

/** One value of an animation property, not the per-animation arrays CSS also allows. */
type One<K extends keyof CSSAnimationProperties> = Exclude<
    NonNullable<CSSAnimationProperties[K]>,
    readonly unknown[]
>;

type Preset = {
    frames: (distance: number) => CSSAnimationKeyframes;
    /** Milliseconds. */
    duration: number;
    easing?: Curve;
    delay?: number;
    iterations?: number | "infinite";
    direction?: One<"animationDirection">;
    fill?: One<"animationFillMode">;
    /** The distance in points a moving preset travels, when the caller doesn't give one. */
    distance?: number;
    /** What plays under reduced motion; nothing when absent. */
    reduced?: () => CSSAnimationKeyframes;
};

const skew = (deg: number) => `${deg}deg`;

/** The `zoomin` blur, in browsers only. */
const blur = (px: number) =>
    Platform.OS === "web" ? { filter: px > 0 ? `blur(${px}px)` : "none" } : {};

export const PRESETS = {
    /** The answer caret: on for half a second, off for half a second. */
    blink: {
        frames: () => ({
            "0%": { opacity: 1 },
            "49.9%": { opacity: 1 },
            "50%": { opacity: 0 },
            "100%": { opacity: 0 },
        }),
        duration: 1000,
        easing: "linear",
        iterations: "infinite",
    },
    /** A score that changes flips in from above. */
    flip: {
        frames: (d) => ({
            from: {
                opacity: 0,
                transform: [{ perspective: 400 }, { translateY: -d }, { rotateX: "80deg" }],
            },
            to: {
                opacity: 1,
                transform: [{ perspective: 400 }, { translateY: 0 }, { rotateX: "0deg" }],
            },
        }),
        duration: 400,
        easing: ease.flip,
        distance: 20,
    },
    /** The combo pill swells when the run grows. */
    hot: {
        frames: () => ({
            "0%": { transform: [{ skewX: skew(-12) }, { scale: 1 }] },
            "40%": { transform: [{ skewX: skew(-12) }, { scale: 1.12 }] },
            "100%": { transform: [{ skewX: skew(-12) }, { scale: 1 }] },
        }),
        duration: 500,
        easing: ease.hot,
    },
    /** A new lane segment slides into place. */
    segin: {
        frames: (d) => ({
            from: { opacity: 0, transform: [{ skewX: skew(-24) }, { translateX: -d }] },
            to: { opacity: 1, transform: [{ skewX: skew(-24) }, { translateX: 0 }] },
        }),
        duration: 450,
        easing: ease.flip,
        distance: 14,
    },
    /** A wrong answer shakes the answer box. */
    shake: {
        frames: () => ({
            "0%": { transform: [{ translateX: 0 }] },
            "20%": { transform: [{ translateX: -6 }] },
            "40%": { transform: [{ translateX: 6 }] },
            "60%": { transform: [{ translateX: -4 }] },
            "80%": { transform: [{ translateX: 3 }] },
            "100%": { transform: [{ translateX: 0 }] },
        }),
        duration: 320,
        easing: "ease",
    },
    /** The next question slides in from the right, leaning forward. */
    zoomin: {
        frames: (d) => ({
            from: { opacity: 0, transform: [{ translateX: d }, { skewX: skew(-14) }], ...blur(4) },
            to: { opacity: 1, transform: [{ translateX: 0 }, { skewX: skew(0) }], ...blur(0) },
        }),
        duration: 320,
        easing: ease.zoom,
        distance: 60,
    },
    /** Your matchmaking plate slides in from the left. */
    pin: {
        frames: (d) => ({
            from: { transform: [{ translateX: -d }] },
            to: { transform: [{ translateX: 0 }] },
        }),
        duration: 600,
        easing: ease.pin,
        fill: "both",
        distance: 320,
    },
    /** The other plate slides in from the right, a moment later. */
    pin2: {
        frames: (d) => ({
            from: { transform: [{ translateX: d }] },
            to: { transform: [{ translateX: 0 }] },
        }),
        duration: 600,
        delay: 200,
        easing: ease.pin,
        fill: "both",
        distance: 320,
    },
    /** The rushing lines behind matchmaking, right to left across the screen. */
    rush: {
        frames: () => ({ from: { left: "110%" }, to: { left: "-60%" } }),
        duration: 1400,
        easing: "linear",
        iterations: "infinite",
    },
    /** The searching plate's stripes drift; `distance` is a whole number of stripe periods. */
    stripemove: {
        frames: (d) => ({
            from: { transform: [{ translateX: 0 }] },
            to: { transform: [{ translateX: -d }] },
        }),
        duration: 1000,
        easing: "linear",
        iterations: "infinite",
        distance: 55,
    },
    /** The lobby card's light stripes drift right. */
    sw: {
        frames: (d) => ({
            from: { transform: [{ translateX: 0 }] },
            to: { transform: [{ translateX: d }] },
        }),
        duration: 8000,
        easing: "linear",
        iterations: "infinite",
        distance: 120,
    },
    /** The matchmaking range bar breathes wider and back. */
    widen: {
        frames: () => ({
            from: { left: "38%", right: "38%" },
            to: { left: "30%", right: "30%" },
        }),
        duration: 3000,
        easing: "ease-in-out",
        iterations: "infinite",
        direction: "alternate",
    },
    /** The site hero's light stripes drift right. */
    sweep: {
        frames: (d) => ({
            from: { transform: [{ translateX: 0 }] },
            to: { transform: [{ translateX: d }] },
        }),
        duration: 6000,
        easing: "linear",
        iterations: "infinite",
        distance: 240,
    },
    /** Speed dashes that draw out and leave to the right. Needs `transformOrigin: "left"`. */
    dash: {
        frames: (d) => ({
            "0%": { opacity: 0, transform: [{ scaleX: 0 }, { translateX: 0 }] },
            "30%": { opacity: 1, transform: [{ scaleX: 1 }, { translateX: 0 }] },
            "70%": { opacity: 1, transform: [{ scaleX: 1 }, { translateX: 0 }] },
            "100%": { opacity: 0, transform: [{ scaleX: 0.2 }, { translateX: d }] },
        }),
        duration: 2400,
        easing: ease.dash,
        iterations: "infinite",
        distance: 200,
    },
    /** Recall's flashed number: in from the right, held, out to the left. */
    fl: {
        frames: (d) => ({
            "0%": { opacity: 0, transform: [{ translateX: d }, { skewX: skew(-14) }] },
            "6%": { opacity: 1, transform: [{ translateX: 0 }, { skewX: skew(0) }] },
            "18%": { opacity: 1, transform: [{ translateX: 0 }, { skewX: skew(0) }] },
            "25%": { opacity: 0, transform: [{ translateX: -d }, { skewX: skew(0) }] },
            "100%": { opacity: 0, transform: [{ translateX: -d }, { skewX: skew(0) }] },
        }),
        duration: 4800,
        easing: "ease",
        iterations: "infinite",
        distance: 40,
        reduced: () => ({
            "0%": { opacity: 0 },
            "5.9%": { opacity: 0 },
            "6%": { opacity: 1 },
            "24.9%": { opacity: 1 },
            "25%": { opacity: 0 },
            "100%": { opacity: 0 },
        }),
    },
    /** Your plate swings in from the left on the site's "how it works". */
    inl: {
        frames: (d) => ({
            "0%": { opacity: 0, transform: [{ skewX: skew(-12) }, { translateX: -d }] },
            "10%": { opacity: 0, transform: [{ skewX: skew(-12) }, { translateX: -d }] },
            "35%": { opacity: 1, transform: [{ skewX: skew(-12) }, { translateX: 0 }] },
            "85%": { opacity: 1, transform: [{ skewX: skew(-12) }, { translateX: 0 }] },
            "100%": { opacity: 0, transform: [{ skewX: skew(-12) }, { translateX: 0 }] },
        }),
        duration: 3000,
        easing: ease.pin,
        iterations: "infinite",
        distance: 140,
    },
    /** Their plate swings in from the right. */
    inr: {
        frames: (d) => ({
            "0%": { opacity: 0, transform: [{ skewX: skew(-12) }, { translateX: d }] },
            "10%": { opacity: 0, transform: [{ skewX: skew(-12) }, { translateX: d }] },
            "35%": { opacity: 1, transform: [{ skewX: skew(-12) }, { translateX: 0 }] },
            "85%": { opacity: 1, transform: [{ skewX: skew(-12) }, { translateX: 0 }] },
            "100%": { opacity: 0, transform: [{ skewX: skew(-12) }, { translateX: 0 }] },
        }),
        duration: 3000,
        easing: ease.pin,
        iterations: "infinite",
        distance: 140,
    },
    /** A live dot's pulse ring. */
    lp: {
        frames: () => ({
            "0%": { opacity: 0.6, transform: [{ scale: 1 }] },
            "70%": { opacity: 0, transform: [{ scale: 2.1 }] },
            "100%": { opacity: 0, transform: [{ scale: 2.1 }] },
        }),
        duration: 1400,
        easing: "ease",
        iterations: "infinite",
    },
    /** A highlighter stroke drawn under words. Needs `transformOrigin: "left"`. */
    marker: {
        frames: () => ({
            from: { transform: [{ skewX: skew(-14) }, { scaleX: 0 }] },
            to: { transform: [{ skewX: skew(-14) }, { scaleX: 1 }] },
        }),
        duration: 900,
        delay: 300,
        easing: ease.marker,
        fill: "both",
    },
    /** A floating card bobs up and down. */
    bob: {
        frames: () => ({
            "0%": { transform: [{ translateY: 0 }] },
            "50%": { transform: [{ translateY: -10 }] },
            "100%": { transform: [{ translateY: 0 }] },
        }),
        duration: 5000,
        easing: "ease-in-out",
        iterations: "infinite",
    },
    /** A marquee band; `distance` is half the band's width. */
    run: {
        frames: (d) => ({
            from: { transform: [{ translateX: 0 }] },
            to: { transform: [{ translateX: -d }] },
        }),
        duration: 40_000,
        easing: "linear",
        iterations: "infinite",
        distance: 600,
    },
    /** "VS" lands between two plates. */
    vsin: {
        frames: () => ({
            "0%": { opacity: 0, transform: [{ scale: 2 }] },
            "30%": { opacity: 0, transform: [{ scale: 2 }] },
            "40%": { opacity: 1, transform: [{ scale: 1 }] },
            "85%": { opacity: 1, transform: [{ scale: 1 }] },
            "100%": { opacity: 0, transform: [{ scale: 1 }] },
        }),
        duration: 3000,
        easing: "ease",
        iterations: "infinite",
    },
    /** A number pops up into place. */
    pop: {
        frames: () => ({
            "0%": { opacity: 0, transform: [{ translateY: 30 }, { scale: 0.6 }] },
            "15%": { opacity: 0, transform: [{ translateY: 30 }, { scale: 0.6 }] },
            "35%": { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
            "85%": { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
            "100%": { opacity: 0, transform: [{ translateY: 0 }, { scale: 1 }] },
        }),
        duration: 3000,
        easing: ease.hot,
        iterations: "infinite",
    },
    /** A stream of questions scrolling left; `distance` is half the row's width. */
    qs: {
        frames: (d) => ({
            from: { transform: [{ translateX: 0 }] },
            to: { transform: [{ translateX: -d }] },
        }),
        duration: 9000,
        easing: "linear",
        iterations: "infinite",
        distance: 600,
    },
} as const satisfies Record<string, Preset>;

export type MotionName = keyof typeof PRESETS;

function curve(easing: Curve): ReturnType<typeof cubicBezier> {
    return typeof easing === "string" ? NAMED[easing] : easing;
}

/** Reduced motion: the player's override in Settings, otherwise the system setting. */
export function useReducedMotion(): boolean {
    const system = useSystemReducedMotion();
    const { reducedMotion } = usePrefs();
    if (reducedMotion === "on") return true;
    if (reducedMotion === "off") return false;
    return system;
}

type Timing = {
    delay?: number | undefined;
    duration?: number | undefined;
    distance?: number | undefined;
    iterations?: number | "infinite" | undefined;
};

/** The CSS animation style for a preset, or null when reduced motion turns it off. */
export function useAnimation(name: MotionName, timing: Timing = {}) {
    const reduced = useReducedMotion();
    const preset: Preset = PRESETS[name];
    const distance = timing.distance ?? preset.distance ?? 0;
    const frames = useMemo(() => {
        if (reduced) return preset.reduced ? css.keyframes(preset.reduced()) : null;
        return css.keyframes(preset.frames(distance));
    }, [preset, reduced, distance]);
    if (!frames) return null;
    return {
        animationName: frames,
        animationDuration: timing.duration ?? preset.duration,
        animationDelay: timing.delay ?? preset.delay ?? 0,
        animationTimingFunction: curve(preset.easing ?? "ease"),
        animationIterationCount: timing.iterations ?? preset.iterations ?? 1,
        animationDirection: preset.direction ?? "normal",
        animationFillMode: preset.fill ?? "none",
    };
}

/**
 * A view that plays one of the design's animations. Change `replay` to play a one-shot
 * animation again (a score flip on each new point, a shake on each wrong answer). `still` keeps
 * it from playing, for a remount that shouldn't animate, such as the first render.
 */
export function Motion({
    name,
    replay,
    style,
    children,
    pointerEvents,
    testID,
    still = false,
    ...timing
}: Timing & {
    name: MotionName;
    replay?: string | number | undefined;
    still?: boolean;
    style?: StyleProp<ViewStyle>;
    children?: ReactNode;
    pointerEvents?: "auto" | "none" | "box-none" | "box-only" | undefined;
    testID?: string | undefined;
}) {
    const animation = useAnimation(name, timing);
    return (
        <Animated.View
            key={replay === undefined ? undefined : String(replay)}
            style={[style, still ? null : animation]}
            pointerEvents={pointerEvents}
            testID={testID}
        >
            {children}
        </Animated.View>
    );
}

/**
 * Whether a number just went up: false on the first render and when it falls or holds, so a
 * score flip or combo swell plays only on a gain.
 */
export function useRise(value: number): boolean {
    const [seen, setSeen] = useState({ value, rose: false });
    if (seen.value !== value) {
        const rose = value > seen.value;
        setSeen({ value, rose });
        return rose;
    }
    return seen.rose;
}

/**
 * A CSS transition for a changing value, such as the duel's time bar easing down each second, or
 * nothing under reduced motion, where the value jumps.
 */
export function useTransition(
    property: NonNullable<CSSTransitionProperties["transitionProperty"]>,
    duration: number,
    easing: NonNullable<CSSTransitionProperties["transitionTimingFunction"]> = "linear",
) {
    const reduced = useReducedMotion();
    if (reduced) return null;
    return {
        transitionProperty: property,
        transitionDuration: duration,
        transitionTimingFunction: easing,
    } satisfies CSSTransitionProperties;
}
