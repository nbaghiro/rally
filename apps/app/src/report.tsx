import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Report a player or a duel (product.md 5.3). */
export function Report() {
    return <Screen title={copy.report.title} back padded testID="report-screen" />;
}
