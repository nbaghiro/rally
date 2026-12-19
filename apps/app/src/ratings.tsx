import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Ratings and divisions per mode (product.md 3.1). */
export function Ratings() {
    return <Screen title={copy.ratings.title} back padded testID="ratings-screen" />;
}
