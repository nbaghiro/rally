import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Add a friend by username, link or QR code (product.md 4.1). */
export function AddFriend() {
    return <Screen title={copy.addFriend.title} back padded testID="add-friend-screen" />;
}
