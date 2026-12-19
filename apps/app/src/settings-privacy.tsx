import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/**
 * Privacy settings (product.md 5.1): who can challenge and find you, leaderboards and analytics.
 */
export function SettingsPrivacy() {
    return (
        <Screen title={copy.settingsPrivacy.title} back padded testID="settings-privacy-screen" />
    );
}
