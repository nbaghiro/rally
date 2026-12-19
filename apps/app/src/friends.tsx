import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Friends (product.md 4.1): who's online, challenges in and out, requests and adding a friend. */
export function Friends() {
    return <Screen title={copy.friends.title} padded testID="friends-screen" />;
}
