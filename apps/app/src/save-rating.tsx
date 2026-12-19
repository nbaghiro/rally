import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/**
 * Save your rating (product.md 1.3 and 1.4): what a guest keeps by making an account, and the way
 * in.
 */
export function SaveRating() {
    return <Screen title={copy.saveRating.title} back padded testID="save-rating-screen" />;
}
