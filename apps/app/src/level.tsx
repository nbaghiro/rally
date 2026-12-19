import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** XP and level (product.md 3.6). */
export function Level() {
    return <Screen title={copy.level.title} back padded testID="level-screen" />;
}
