import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { copy } from "./copy.ts";
import { goHome } from "./go-home.ts";
import { signOut, useSession } from "./session.ts";
import { Button, Row, Screen, SPACE } from "./ui.tsx";

/**
 * Account settings (product.md 5.1): the username and email, signing out, exporting the data and
 * deleting the account.
 */
export function SettingsAccount() {
    const router = useRouter();
    const session = useSession();
    const [busy, setBusy] = useState<"here" | "everywhere" | null>(null);
    const me = session.status === "in" ? session.me : null;

    const leave = (everywhere: boolean) => {
        setBusy(everywhere ? "everywhere" : "here");
        signOut(everywhere)
            .then(() => goHome(router))
            .catch(() => setBusy(null));
    };

    return (
        <Screen title={copy.settingsAccount.title} back padded testID="settings-account-screen">
            <Row
                label={copy.settingsAccount.username}
                value={me?.username ? copy.account.handle(me.username) : ""}
                testID="account-username"
            />
            {me?.email ? (
                <Row label={copy.settingsAccount.email} detail={copy.account.email(me.email)} />
            ) : null}
            <Row
                label={copy.exportData.title}
                onPress={() => router.push("/settings/export")}
                testID="settings-export"
            />
            <Row
                label={copy.deleteAccount.title}
                onPress={() => router.push("/settings/delete")}
                testID="settings-delete"
                last
            />
            <View style={{ gap: SPACE.sm, marginTop: SPACE.lg }}>
                <Button
                    kind="outline"
                    label={busy === "here" ? copy.account.signingOut : copy.account.signOut}
                    busy={busy === "here"}
                    disabled={busy !== null}
                    onPress={() => leave(false)}
                    testID="account-sign-out"
                />
                <Button
                    kind="quiet"
                    label={copy.settingsAccount.signOutEverywhere}
                    disabled={busy !== null}
                    onPress={() => leave(true)}
                    testID="account-sign-out-everywhere"
                />
            </View>
        </Screen>
    );
}
