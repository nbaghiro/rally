import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Join a room by its code or by scanning its QR code (product.md 2.10). */
export function JoinRoom() {
    return <Screen title={copy.joinRoom.title} back padded testID="join-room-screen" />;
}
