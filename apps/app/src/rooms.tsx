import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Rooms (product.md 2.10): make one or join one. */
export function Rooms() {
    return <Screen title={copy.rooms.title} back padded testID="rooms-screen" />;
}
