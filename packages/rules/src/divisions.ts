export const DIVISIONS = ["copper", "bronze", "silver", "gold", "platinum", "diamond"] as const;

export type Division = (typeof DIVISIONS)[number];

/** The rating each division starts at, in the order of `DIVISIONS`. */
export const DIVISION_FLOORS: Readonly<Record<Division, number>> = {
    copper: Number.NEGATIVE_INFINITY,
    bronze: 1000,
    silver: 1200,
    gold: 1400,
    platinum: 1600,
    diamond: 1800,
};

/** How far below a division's floor a rating must fall before the division is lost. */
export const DEMOTION_MARGIN = 25;

/** The division a rating falls in, with no memory of where the player came from. */
export function divisionFor(rating: number): Division {
    let found: Division = "copper";
    for (const division of DIVISIONS) {
        if (rating >= DIVISION_FLOORS[division]) {
            found = division;
        }
    }
    return found;
}

/**
 * The division after a run of ratings in time order (the after-ratings of the player's rated
 * games in a mode since placement). Promotion happens on crossing a floor; demotion needs a drop
 * of 25 below it, so a player near a line doesn't flip back and forth.
 */
export function division(ratings: readonly number[]): Division | null {
    let current: Division | null = null;
    for (const rating of ratings) {
        const plain = divisionFor(rating);
        if (current === null) {
            current = plain;
            continue;
        }
        const held = DIVISIONS.indexOf(current);
        if (DIVISIONS.indexOf(plain) > held) {
            current = plain;
        } else if (rating < DIVISION_FLOORS[current] - DEMOTION_MARGIN) {
            current = divisionFor(rating + DEMOTION_MARGIN);
        }
    }
    return current;
}

/** The division shown on a profile: none while the mode is provisional. */
export function shownDivision(ratings: readonly number[], provisional: boolean): Division | null {
    return provisional ? null : division(ratings);
}

export interface NextDivision {
    division: Division;
    /** Rating points still needed to reach it. */
    needed: number;
}

/** Progress to the next division up, or null at Diamond. */
export function nextDivision(rating: number, current: Division): NextDivision | null {
    const next = DIVISIONS[DIVISIONS.indexOf(current) + 1];
    if (next === undefined) {
        return null;
    }
    return { division: next, needed: Math.max(0, DIVISION_FLOORS[next] - rating) };
}
