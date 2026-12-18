import { PALETTES, type Palette } from "@rally/brand/tokens";

/** "You" colours for the chosen palette; the opponent is always the hatch. */
export function youColours(palette: Palette) {
    return PALETTES[palette];
}

export const SPACE = { xs: 4, sm: 8, md: 14, lg: 18, xl: 28 } as const;

export const RADIUS = { sharp: 3, key: 4, card: 6 } as const;
