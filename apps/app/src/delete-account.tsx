import { useRouter } from "expo-router";
import { useState } from "react";
import { Linking, Platform, StyleSheet, View } from "react-native";

import { api, currentSessionToken } from "./api.ts";
import { copy } from "./copy.ts";
import { goHome } from "./go-home.ts";
import { problemFor } from "./problems.ts";
import { purchases, usePro } from "./purchase.ts";
import { signOut, useSession } from "./session.ts";
import { Text } from "./text.tsx";
import { Button, COLOR, Field, Label, Notice, Panel, Screen, SPACE, TYPE } from "./ui.tsx";

const t = copy.deleteAccount;

/**
 * Delete the account (product.md 5.1), started in the app as Apple requires. The account is
 * switched off at once, signed out everywhere, and deleted after 30 days unless the player signs
 * back in. A store subscription isn't cancelled by this, so the screen says so and links to the
 * store's own page. Typing the username confirms.
 */
export function DeleteAccount() {
    const router = useRouter();
    const session = useSession();
    const { pro } = usePro();
    const [typed, setTyped] = useState("");
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const username = session.status === "in" ? (session.me.username ?? "") : "";
    const subscribed = pro !== null && pro.renews && Platform.OS !== "web";
    const manage = purchases.manageUrl();

    function remove() {
        const token = currentSessionToken();
        if (!token) return;
        setBusy(true);
        setProblem(null);
        api("DELETE /v1/me", { body: { confirm: true, session: token } })
            .then(() => signOut())
            .then(() => goHome(router))
            .catch((error: unknown) => {
                setBusy(false);
                setProblem(error instanceof Error ? problemFor(error) : t.failed);
            });
    }

    return (
        <Screen title={t.title} back padded testID="delete-account-screen">
            <View style={styles.body}>
                <Text style={[TYPE.body, styles.text]}>{t.line}</Text>
                <View style={styles.list}>
                    <Label>{t.whatTitle}</Label>
                    {t.what.map((item) => (
                        <View key={item} style={styles.item}>
                            <View style={styles.bullet} />
                            <Text style={[TYPE.body, styles.itemText]}>{item}</Text>
                        </View>
                    ))}
                </View>
                {subscribed ? (
                    <Panel tone="outline" style={styles.sub}>
                        <Text style={[TYPE.bodyStrong, styles.itemText]}>
                            {Platform.OS === "ios" ? t.subscriptionIos : t.subscriptionAndroid}
                        </Text>
                        {manage ? (
                            <View style={styles.manage}>
                                <Button
                                    kind="outline"
                                    size="sm"
                                    label={t.manage}
                                    onPress={() => {
                                        Linking.openURL(manage).catch(() => undefined);
                                    }}
                                    testID="delete-manage"
                                />
                            </View>
                        ) : null}
                    </Panel>
                ) : null}
                {problem ? <Notice text={problem} /> : null}
                <Field
                    label={t.confirmLabel(username)}
                    value={typed}
                    onChangeText={setTyped}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="off"
                    testID="delete-confirm"
                />
                <Button
                    kind="ink"
                    label={busy ? t.deleting : t.action}
                    busy={busy}
                    disabled={username.length === 0 || typed.trim().toLowerCase() !== username}
                    onPress={remove}
                    testID="delete-submit"
                />
            </View>
        </Screen>
    );
}

const styles = StyleSheet.create({
    body: { gap: SPACE.lg, marginTop: SPACE.md, marginBottom: SPACE.xl },
    text: { color: COLOR.ink2 },
    list: { gap: SPACE.md },
    item: { flexDirection: "row", gap: SPACE.md, alignItems: "flex-start" },
    bullet: {
        width: 9,
        height: 9,
        marginTop: 7,
        backgroundColor: COLOR.ink,
        transform: [{ skewX: "-18deg" }],
    },
    itemText: { color: COLOR.ink, flex: 1 },
    sub: { padding: SPACE.lg, gap: SPACE.md },
    manage: { alignItems: "flex-start" },
});
