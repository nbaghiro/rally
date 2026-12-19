import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Five a day (product.md 2.13): five short drills built from your weak spots. */
export function Five() {
    return <Screen title={copy.five.title} back padded testID="five-screen" />;
}
