import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Your streak and freezes (product.md 3.5). */
export function Streak() {
    return <Screen title={copy.streak.title} back padded testID="streak-screen" />;
}
