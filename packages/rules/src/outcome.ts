/**
 * Turns a mode's ranking into the stored `seats.result` values, and handles the endings every
 * mode shares: resign and forfeit lose, abort and void count for nobody.
 */

export type Ending = "finished" | "resign" | "forfeit" | "abort" | "void";

/** 1 for a win, 0.5 for a draw, 0 for a loss; null when the match doesn't count. */
export type SeatResult = 1 | 0.5 | 0 | null;

/**
 * `places[i]` is seat i's place, 0 for first, with equal places for ties. Two-seat matches get
 * 1, 0.5 or 0; rooms of three or more are ranked by place and store no result.
 */
export function resultsFromPlaces(places: readonly number[]): SeatResult[] {
    if (places.length !== 2) return places.map(() => null);
    const [a, b] = places as [number, number];
    if (a === b) return [0.5, 0.5];
    return a < b ? [1, 0] : [0, 1];
}

/** Results for a match that ended without being played out. */
export function endingResults(ending: Ending, seats: number, loser?: number): SeatResult[] {
    if (ending === "abort" || ending === "void") return Array.from({ length: seats }, () => null);
    if (ending === "resign" || ending === "forfeit") {
        if (loser === undefined || loser < 0 || loser >= seats) {
            throw new Error(`A ${ending} needs the losing seat`);
        }
        if (seats !== 2) return Array.from({ length: seats }, () => null);
        return loser === 0 ? [0, 1] : [1, 0];
    }
    throw new Error("A finished match takes its results from the mode's ranking");
}

/** Places from a list of seat indexes in finishing order, with ties grouped by `same`. */
export function placesFromOrder(
    order: readonly number[],
    same: (a: number, b: number) => boolean,
): number[] {
    const places: number[] = Array.from({ length: order.length }, () => 0);
    order.forEach((seat, i) => {
        const prev = order[i - 1];
        places[seat] =
            i > 0 && prev !== undefined && same(prev, seat) ? (places[prev] as number) : i;
    });
    return places;
}
