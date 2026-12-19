import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Subscription (product.md 5.5): Pro's state, the plans, restore and managing it in the store. */
export function Subscription() {
    return <Screen title={copy.subscription.title} back padded testID="subscription-screen" />;
}
