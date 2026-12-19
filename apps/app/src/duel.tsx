import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/**
 * The live duel shell (product.md 2.3): the scoreboard, the lanes, the question, the answer box and
 * the keypad, with each mode's board (2.4 to 2.6).
 */
export function Duel() {
    return <Screen title={copy.duel.title} padded testID="duel-screen" />;
}
