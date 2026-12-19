import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Friend requests in and out (product.md 4.1). */
export function FriendRequests() {
    return <Screen title={copy.friendRequests.title} back padded testID="friend-requests-screen" />;
}
