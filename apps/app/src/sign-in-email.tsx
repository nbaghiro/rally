import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";

import { Email } from "@rally/contract/auth";

import { Button } from "./button.tsx";
import { copy } from "./copy.ts";
import { goHome } from "./go-home.ts";
import { Field } from "./field.tsx";
import { Notice } from "./notice.tsx";
import { Page } from "./page.tsx";
import { needsNewCode, problemFor } from "./problems.ts";
import { sendCode, verifyCode } from "./session.ts";

/**
 * Email sign-in in two steps on one screen: the address, then the six-digit code with "Change
 * email" (product.md 1.4). The link in the email opens /auth, which signs in with the same code.
 */
export function SignInEmail() {
    const router = useRouter();
    const params = useLocalSearchParams<{ email?: string }>();
    const [email, setEmail] = useState(params.email ?? "");
    const [step, setStep] = useState<"email" | "code">("email");
    const [code, setCode] = useState("");
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const [info, setInfo] = useState<string | null>(null);
    const tried = useRef<string | null>(null);

    function send() {
        const address = email.trim();
        if (!Email.safeParse(address).success) {
            setProblem(copy.email.invalid);
            return;
        }
        setBusy(true);
        setProblem(null);
        setInfo(null);
        sendCode(address)
            .then(() => {
                setBusy(false);
                setCode("");
                tried.current = null;
                setStep("code");
            })
            .catch((error: unknown) => {
                setBusy(false);
                setProblem(problemFor(error));
            });
    }

    function resend() {
        setInfo(null);
        setProblem(null);
        sendCode(email.trim())
            .then(() => setInfo(copy.email.resent))
            .catch((error: unknown) => setProblem(problemFor(error)));
    }

    function verify(value: string) {
        if (!/^\d{6}$/.test(value) || tried.current === value) return;
        tried.current = value;
        setBusy(true);
        setProblem(null);
        setInfo(null);
        verifyCode(email, value)
            .then(() => goHome(router))
            .catch((error: unknown) => {
                setBusy(false);
                setProblem(problemFor(error));
                if (needsNewCode(error)) {
                    setCode("");
                    sendCode(email.trim()).catch(() => undefined);
                }
            });
    }

    if (step === "code") {
        return (
            <Page
                title={copy.email.codeTitle}
                line={copy.email.codeLine(email.trim())}
                back={() => setStep("email")}
                backLabel={copy.email.change}
                testID="sign-in-code-screen"
            >
                {problem ? <Notice text={problem} /> : null}
                {info ? <Notice text={info} tone="info" /> : null}
                <Field
                    label={copy.email.codeLabel}
                    value={code}
                    onChangeText={(text) => {
                        const next = text.replace(/\D/g, "").slice(0, 6);
                        setCode(next);
                        if (next.length === 6) verify(next);
                    }}
                    keyboardType="number-pad"
                    textContentType="oneTimeCode"
                    autoComplete="one-time-code"
                    maxLength={6}
                    autoFocus
                    large
                    testID="sign-in-code"
                />
                <Button
                    label={busy ? copy.email.verifying : copy.email.verify}
                    busy={busy}
                    disabled={code.length !== 6}
                    onPress={() => {
                        tried.current = null;
                        verify(code);
                    }}
                    testID="sign-in-verify"
                />
                <Button
                    kind="quiet"
                    label={copy.email.resend}
                    onPress={resend}
                    testID="sign-in-resend"
                />
            </Page>
        );
    }

    return (
        <Page
            title={copy.email.title}
            line={copy.email.line}
            back={() => (router.canGoBack() ? router.back() : router.replace("/sign-in"))}
            backLabel={copy.signIn.back}
            testID="sign-in-email-screen"
        >
            {problem ? <Notice text={problem} /> : null}
            <Field
                label={copy.email.label}
                value={email}
                onChangeText={setEmail}
                placeholder={copy.email.placeholder}
                keyboardType="email-address"
                textContentType="emailAddress"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="send"
                onSubmitEditing={send}
                autoFocus
                testID="sign-in-email-field"
            />
            <Button
                label={busy ? copy.email.sending : copy.email.send}
                busy={busy}
                disabled={email.trim().length === 0}
                onPress={send}
                testID="sign-in-send"
            />
        </Page>
    );
}
