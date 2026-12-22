import { useState } from "react";
import { StyleSheet, View } from "react-native";

import type { Me } from "@rally/contract/account";
import { COLOR, FONT } from "@rally/brand/tokens";

import { copy } from "./copy.ts";
import { signOut } from "./session.ts";
import { Text } from "./text.tsx";
import { Button, Page, RADIUS, SPACE, useYou, overhang } from "./ui.tsx";

/** The signed-in account: the username on the orange plate, the email, and Sign out. */
export function Account({ me }: { me: Me }) {
    const [busy, setBusy] = useState(false);
    const you = useYou();
    return (
        <Page title={copy.account.title} testID="account-screen">
            <View style={[styles.plate, { backgroundColor: you.you }]}>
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
        borderRadius: RADIUS.card,
        padding: SPACE.lg,
        gap: SPACE.xs,
    },
    handle: {
        fontFamily: FONT.display900,
        fontSize: 32,
        color: COLOR.white,
        letterSpacing: -0.5,
        ...overhang(32),
    },
    email: { fontFamily: FONT.sans600, fontSize: 14, color: COLOR.white },
});
