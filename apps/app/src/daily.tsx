import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/**
 * The daily puzzle (product.md 2.11): today's target, your attempt and the friends' board. Also
 * opened from a shared `/d/:number` link.
 */
export function Daily() {
    return <Screen title={copy.daily.title} padded testID="daily-screen" />;
}
