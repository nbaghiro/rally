import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Your past duels (product.md 2.14). */
export function History() {
    return <Screen title={copy.history.title} back padded testID="history-screen" />;
}
