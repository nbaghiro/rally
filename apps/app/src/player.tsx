import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/**
 * Another player's profile (product.md 3.4), from `/u/:username`, with Add friend and Challenge.
 */
export function Player() {
    return <Screen title={copy.player.title} back padded testID="player-screen" />;
}
