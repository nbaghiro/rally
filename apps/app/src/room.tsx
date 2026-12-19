import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/**
 * A room's lobby and its games (product.md 2.10), from `/room/:code` or a shared `/r/:code` link.
 */
export function Room() {
    return <Screen title={copy.room.title} back padded testID="room-screen" />;
}
