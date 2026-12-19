import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Fair play (product.md 5.4): a hold on the account, what it means and what happens next. */
export function FairPlay() {
    return <Screen title={copy.fairPlay.title} back padded testID="fair-play-screen" />;
}
