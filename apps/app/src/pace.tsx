import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Race a pace line at a chosen rating (product.md 2.2 and 2.13). */
export function Pace() {
    return <Screen title={copy.pace.title} back padded testID="pace-screen" />;
}
