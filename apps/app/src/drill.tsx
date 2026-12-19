import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** One drill from a template (product.md 2.13), unrated and offline-capable. */
export function Drill() {
    return <Screen title={copy.drill.title} back padded testID="drill-screen" />;
}
