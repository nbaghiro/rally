import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/**
 * Matchmaking (product.md 2.2): the two plates, the search, ghost and pace offers, and the match-
 * found countdown.
 */
export function Matchmaking() {
    return <Screen title={copy.matchmaking.title} padded testID="matchmaking-screen" />;
}
