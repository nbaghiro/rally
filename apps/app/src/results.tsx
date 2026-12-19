import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/**
 * The result (product.md 2.8): who won, the rating change and the maths, the timing, and rematch
 * (2.9).
 */
export function Results() {
    return <Screen title={copy.results.title} padded testID="results-screen" />;
}
