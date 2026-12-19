import { useRouter, type Href } from "expo-router";

import { appVersion } from "./device.ts";
import { copy } from "./copy.ts";
import { Row, Screen } from "./ui.tsx";

/** Settings (product.md 5.1): one row for each group, each opening its own screen. */
export function Settings() {
    const router = useRouter();
    const rows: { label: string; href: Href; id: string }[] = [
        { label: copy.settings.gameplay, href: "/settings/gameplay", id: "gameplay" },
        { label: copy.settings.privacy, href: "/settings/privacy", id: "privacy" },
        {
            label: copy.settings.notifications,
            href: "/settings/notifications",
            id: "notifications",
        },
        { label: copy.settings.account, href: "/settings/account", id: "account" },
        { label: copy.settings.subscription, href: "/settings/subscription", id: "subscription" },
        { label: copy.settings.help, href: "/settings/help", id: "help" },
    ];
    return (
        <Screen title={copy.settings.title} back padded testID="settings-screen">
            {rows.map((row) => (
                <Row
                    key={row.id}
                    label={row.label}
                    onPress={() => router.push(row.href)}
                    testID={`settings-${row.id}`}
                />
            ))}
            {__DEV__ ? (
                <Row
                    label={copy.settings.development}
                    onPress={() => router.push("/dev")}
                    testID="settings-dev"
                />
            ) : null}
            <Row label={copy.settings.version} value={appVersion()} last />
        </Screen>
    );
}
