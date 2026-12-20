import { createContext, useContext, type ComponentProps } from "react";
import { Text as NativeText } from "react-native";

/**
 * Text that follows Dynamic Type and Android's font scale, up to 1.6 times the design's size so
 * fixed rows still fit. Timed surfaces (the duel, drills, the daily puzzle) sit inside
 * `FixedType` and keep the design's sizes, as product.md 5.1 says.
 */
export const MAX_FONT_SCALE = 1.6;

const Fixed = createContext(false);

export const FixedType = Fixed.Provider;

export function Text(props: ComponentProps<typeof NativeText>) {
    const fixed = useContext(Fixed);
    return (
        <NativeText maxFontSizeMultiplier={MAX_FONT_SCALE} allowFontScaling={!fixed} {...props} />
    );
}
