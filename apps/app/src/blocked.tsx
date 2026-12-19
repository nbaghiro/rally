import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Blocked players (product.md 5.3). */
export function Blocked() {
    return <Screen title={copy.blocked.title} back padded testID="blocked-screen" />;
}
