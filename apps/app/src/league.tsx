import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/**
 * This week's league (product.md 3.2): your group of 30, the promotion and relegation lines and the
 * time left.
 */
export function League() {
    return <Screen title={copy.league.title} padded testID="league-screen" />;
}
