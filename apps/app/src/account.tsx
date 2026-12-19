import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import type { Me } from "@rally/contract/account";
import { COLOR, FONT } from "@rally/brand/tokens";

import { Button } from "./button.tsx";
import { copy } from "./copy.ts";
import { Page } from "./page.tsx";
import { signOut } from "./session.ts";
import { RADIUS, SPACE } from "./ui.ts";

/** The signed-in account: the username on the orange plate, the email, and Sign out. */
export function Account({ me }: { me: Me }) {
    const [busy, setBusy] = useState(false);
    return (
        <Page title={copy.account.title} testID="account-screen">
            <View style={styles.plate}>
                <Text style={styles.handle} testID="account-username">
                    {copy.account.handle(me.username ?? "")}
                </Text>
                {me.email ? <Text style={styles.email}>{copy.account.email(me.email)}</Text> : null}
            </View>
            <Button
                kind="outline"
                label={busy ? copy.account.signingOut : copy.account.signOut}
                busy={busy}
                onPress={() => {
                    setBusy(true);
                    signOut().catch(() => setBusy(false));
                }}
                testID="account-sign-out"
            />
        </Page>
    );
}

const styles = StyleSheet.create({
    plate: {
        backgroundColor: COLOR.signal,
        borderRadius: RADIUS.card,
        padding: SPACE.lg,
        gap: SPACE.xs,
    },
    handle: { fontFamily: FONT.display900, fontSize: 32, color: COLOR.white, letterSpacing: -0.5 },
    email: { fontFamily: FONT.sans600, fontSize: 14, color: COLOR.white },
});
