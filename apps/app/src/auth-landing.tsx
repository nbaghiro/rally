import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { COLOR } from "@rally/brand/tokens";

import { copy } from "./copy.ts";
import { useGoHome } from "./go-home.ts";
import { problemFor } from "./problems.ts";
import { verifyCode } from "./session.ts";
import { finishRedirect } from "./social.ts";
import { Button, Notice, Page, useYou } from "./ui.tsx";

/**
 * `/auth`: where a redirect sign-in lands (`rally://auth?handoff=…`, or `/play/auth` on the web)
 * and where the link in the sign-in email opens (`?code=…&email=…`).
 */
export function AuthLanding() {
    const router = useRouter();
    const goHome = useGoHome();
    const you = useYou();
    const params = useLocalSearchParams<{
        handoff?: string;
        error?: string;
        code?: string;
        email?: string;
    }>();
    const { handoff, error, code, email } = params;
    const [problem, setProblem] = useState<string | null>(null);

    useEffect(() => {
        let live = true;
        const run = async () => {
            if (code && email) {
                await verifyCode(email, code);
                return "signed_in";
            }
            const query = new URLSearchParams();
            if (handoff) query.set("handoff", handoff);
            if (error) query.set("error", error);
            return finishRedirect(query);
        };
        run()
            .then((result) => {
                if (!live) return;
                if (result === "signed_in") goHome();
                else if (result === "cancelled") router.replace("/sign-in");
                else setProblem(copy.signIn.failed);
            })
            .catch((failure: unknown) => {
                if (live) setProblem(problemFor(failure));
            });
        return () => {
            live = false;
        };
    }, [code, email, handoff, error, router, goHome]);

    if (!problem) {
        return (
            <View style={styles.wait} testID="auth-working" accessibilityLabel={copy.auth.working}>
                <ActivityIndicator color={you.you} size="large" />
            </View>
        );
    }
    return (
        <Page title={copy.signIn.title} testID="auth-failed">
            <Notice text={problem} />
            <Button label={copy.auth.again} onPress={() => router.replace("/sign-in")} />
        </Page>
    );
}

const styles = StyleSheet.create({
    wait: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: COLOR.white },
});
