import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Challenge a friend: pick the mode and whether it's rated (product.md 2.10). */
export function Challenge() {
    return <Screen title={copy.challenge.title} back padded testID="challenge-screen" />;
}
