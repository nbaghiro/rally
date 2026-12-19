import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Practice (product.md 2.13): drills by topic and the pace line. */
export function Practice() {
    return <Screen title={copy.practice.title} back padded testID="practice-screen" />;
}
