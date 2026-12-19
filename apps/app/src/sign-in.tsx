import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text } from "react-native";

import { COLOR, FONT } from "@rally/brand/tokens";

import { AppleLogo, GoogleLogo } from "./brand-logos.tsx";
import { Button } from "./button.tsx";
import { copy } from "./copy.ts";
import { goHome } from "./go-home.ts";
import { Notice } from "./notice.tsx";
import { Page } from "./page.tsx";
import { problemFor } from "./problems.ts";
import { offered, signInWith, type Provider } from "./social.ts";

/** Product.md 1.4: Apple (iPhone and the web), Google, and email with a code and a link. */
export function SignIn() {
    const router = useRouter();
    const [busy, setBusy] = useState<Provider | null>(null);
    const [problem, setProblem] = useState<string | null>(null);

    function start(provider: Provider) {
        setBusy(provider);
        setProblem(null);
        signInWith(provider)
            .then((result) => {
                if (result === "redirected") return;
                setBusy(null);
                if (result === "signed_in") goHome(router);
                else if (result === "failed") setProblem(copy.signIn.failed);
            })
            .catch((error: unknown) => {
                setBusy(null);
                setProblem(problemFor(error));
            });
    }

    return (
        <Page
            title={copy.signIn.title}
            line={copy.signIn.line}
            back={() => (router.canGoBack() ? router.back() : router.replace("/"))}
            backLabel={copy.signIn.back}
            testID="sign-in-screen"
        >
            {problem ? <Notice text={problem} /> : null}
            {offered("apple") ? (
                <Button
                    kind="ink"
                    label={copy.signIn.apple}
                    icon={<AppleLogo />}
                    busy={busy === "apple"}
                    disabled={busy !== null}
                    onPress={() => start("apple")}
                    testID="sign-in-apple"
                />
            ) : null}
            <Button
                kind="outline"
                label={copy.signIn.google}
                icon={<GoogleLogo />}
                busy={busy === "google"}
                disabled={busy !== null}
                onPress={() => start("google")}
                testID="sign-in-google"
            />
            <Button
                kind="outline"
                label={copy.signIn.email}
                disabled={busy !== null}
                onPress={() => router.push("/sign-in-email")}
                testID="sign-in-email"
            />
            <Text style={styles.terms}>{copy.signIn.terms}</Text>
        </Page>
    );
}

const styles = StyleSheet.create({
    terms: { fontFamily: FONT.sans500, fontSize: 13, lineHeight: 19, color: COLOR.muted },
});
