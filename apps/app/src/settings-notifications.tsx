import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Notification settings (product.md 4.2). */
export function SettingsNotifications() {
    return (
        <Screen
            title={copy.settingsNotifications.title}
            back
            padded
            testID="settings-notifications-screen"
        />
    );
}
