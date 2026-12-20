import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { ApiError, api } from "./api.ts";
import { copy } from "./copy.ts";
import { problemFor } from "./problems.ts";
import { useSession } from "./session.ts";
import { Text } from "./text.tsx";
import { Button, COLOR, Notice, Screen, SPACE, TYPE } from "./ui.tsx";

const t = copy.exportData;

function day(iso: string): string {
    return new Intl.DateTimeFormat(undefined, {
        day: "numeric",
        month: "long",
        year: "numeric",
    }).format(new Date(iso));
}

/**
 * Export my data (product.md 5.1): the Worker builds a JSON file of everything Rally keeps about
 * the account and emails it within 72 hours.
 */
export function ExportData() {
    const session = useSession();
    const [busy, setBusy] = useState(false);
    const [sent, setSent] = useState<string | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    const email = session.status === "in" ? session.me.email : null;

    function request() {
        setBusy(true);
        setProblem(null);
        api("POST /v1/me/export", { body: {} })
            .then((reply) => {
                setBusy(false);
                setSent(reply.requestedAt);
            })
            .catch((error: unknown) => {
                setBusy(false);
                const missing =
                    error instanceof ApiError &&
                    (error.code === "not_found" || error.code === "server_error");
                setProblem(missing ? t.unavailable : problemFor(error));
            });
    }

    return (
        <Screen title={t.title} back padded testID="export-data-screen">
            <View style={styles.body}>
                <Text style={[TYPE.body, styles.text]}>{t.line}</Text>
                {email ? (
                    <Text style={[TYPE.bodyStrong, styles.text]}>{t.to(email)}</Text>
                ) : (
                    <Notice text={t.noEmail} tone="info" />
                )}
                {problem ? <Notice text={problem} /> : null}
                {sent ? (
                    <Notice text={t.sent(day(sent))} tone="info" />
                ) : (
                    <Button
                        label={busy ? t.sending : t.action}
                        busy={busy}
                        disabled={!email}
                        onPress={request}
                        testID="export-request"
                    />
                )}
            </View>
        </Screen>
    );
}

const styles = StyleSheet.create({
    body: { gap: SPACE.lg, marginTop: SPACE.md },
    text: { color: COLOR.ink2 },
});
