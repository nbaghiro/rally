import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/**
 * Gameplay and accessibility settings (product.md 5.1): keypad, motion, colours, haptics and
 * sounds.
 */
export function SettingsGameplay() {
    return (
        <Screen title={copy.settingsGameplay.title} back padded testID="settings-gameplay-screen" />
    );
}
