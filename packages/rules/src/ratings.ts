import type { Mode } from "./modes.ts";

/** Fewer rated games than this in a mode shows the rating as "?". */
export const PLACEMENT_GAMES = 10;
/** A displayed deviation above this, after a long break, shows the rating as "?" again. */
export const PROVISIONAL_DEVIATION = 110;

export const OVERALL_WEIGHTS: Readonly<Record<Mode, number>> = {
    sprint: 0.5,
    reach: 0.3,
    recall: 0.2,
};

/** Whether a mode's rating is provisional, from its rated game count and displayed deviation. */
export function isProvisional(games: number, displayedDeviation: number): boolean {
    return games < PLACEMENT_GAMES || displayedDeviation > PROVISIONAL_DEVIATION;
}

export interface ModeStanding {
    rating: number;
    provisional: boolean;
}

export interface Overall {
    rating: number;
    /** The weights actually used, rescaled to add to 1 over the modes that count. */
    weights: Partial<Record<Mode, number>>;
}

/**
 * The overall rating: 50% Sprint, 30% Reach and 20% Recall, leaving out provisional modes and
 * rescaling the rest. Null when every mode is provisional. Never used for matchmaking.
 */
export function overallRating(modes: Partial<Record<Mode, ModeStanding>>): Overall | null {
    const counted = (Object.keys(OVERALL_WEIGHTS) as Mode[]).filter((mode) => {
        const standing = modes[mode];
        return standing !== undefined && !standing.provisional;
    });
    const total = counted.reduce((sum, mode) => sum + OVERALL_WEIGHTS[mode], 0);
    if (counted.length === 0 || total === 0) {
        return null;
    }
    const weights: Partial<Record<Mode, number>> = {};
    let rating = 0;
    for (const mode of counted) {
        const weight = OVERALL_WEIGHTS[mode] / total;
        weights[mode] = weight;
        rating += weight * (modes[mode]?.rating ?? 0);
    }
    return { rating, weights };
}
