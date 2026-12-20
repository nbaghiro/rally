/**
 * Rally's colour and type tokens, from .scratchpad/rally/shared.css. The app, the site and the
 * admin console all read these, so the palette has one source.
 */

export const COLOR = {
    white: "#FFFFFF",
    wash: "#F2F2F2",
    wash2: "#E2E2E2",
    ink: "#111111",
    ink2: "#3A3A3A",
    /** Secondary text; at least 4.5:1 on white and on wash. */
    muted: "#6B6B6B",
    line: "#E3E3E3",
    /** The brand colour, and "you" in the default palette. */
    signal: "#FF4A1A",
    signalDeep: "#E0360A",
    signalTint: "#FFE3D9",
    /**
     * The brand colour where small text needs WCAG AA: orange text under 18.66 px bold on white or
     * wash, and the fill behind small white text such as button labels.
     */
    signalText: "#C42F08",
    signalStrong: "#D6330A",
    /** The opponent's hatch is these two inks in diagonal stripes, never a colour. */
    hatchA: "#111111",
    hatchB: "#2A2A2A",
} as const;

/** The hatch as shared.css draws it: 7 px of ink, 3 px of lighter ink, at -62 degrees. */
export const HATCH = { angle: -62, stripe: 7, gap: 3 } as const;

/**
 * "You" colours. Orange is the default; blue is the alternative in Settings for players who find
 * orange hard to read (product.md 5.1). The opponent keeps the hatch in both.
 */
export const PALETTES = {
    orange: { you: COLOR.signal, youDeep: COLOR.signalDeep, youTint: COLOR.signalTint },
    blue: { you: "#1F5BFF", youDeep: "#1546D6", youTint: "#DDE6FF" },
} as const;

export type Palette = keyof typeof PALETTES;

/**
 * Font families by PostScript name, which is how iOS and Android find embedded fonts and how the
 * site's @font-face rules name them. Kanit is only ever italic, as in the design.
 */
export const FONT = {
    display500: "Kanit-MediumItalic",
    display600: "Kanit-SemiBoldItalic",
    display700: "Kanit-BoldItalic",
    display800: "Kanit-ExtraBoldItalic",
    display900: "Kanit-BlackItalic",
    sans400: "Manrope-Regular",
    sans500: "Manrope-Medium",
    sans600: "Manrope-SemiBold",
    sans700: "Manrope-Bold",
    sans800: "Manrope-ExtraBold",
    mono400: "JetBrainsMono-Regular",
    mono500: "JetBrainsMono-Medium",
} as const;

export type FontName = (typeof FONT)[keyof typeof FONT];

export const FONT_FILES: readonly FontName[] = Object.values(FONT);
