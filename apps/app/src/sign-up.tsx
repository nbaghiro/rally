import { Redirect, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { COLOR, FONT } from "@rally/brand/tokens";
import { bornValid } from "@rally/rules/age";
import { usernameProblem } from "@rally/rules/usernames";

import { track } from "./analytics.ts";
import { ApiError } from "./api.ts";
import { copy } from "./copy.ts";
import { goHome } from "./go-home.ts";
import { problemFor } from "./problems.ts";
import {
    ageBlocked,
    checkUsername,
    signOut,
    signUp,
    suggestUsername,
    useSession,
} from "./session.ts";
import { Text } from "./text.tsx";
import { Button, Field, Notice, Page, RADIUS, SPACE } from "./ui.tsx";

type NameState =
    | { kind: "idle" }
    | { kind: "checking" }
    | { kind: "free" }
    | { kind: "problem"; text: string; suggestions: readonly string[] };

function localDay(): string {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${now.getFullYear()}-${month}-${day}`;
}

function nameProblem(name: string): string | null {
    const local = usernameProblem(name);
    if (local === "invalid") return copy.profile.usernameShape;
    if (local === "reserved") return copy.profile.usernameReserved;
    if (local === "blocked") return copy.profile.usernameBlocked;
    return null;
}

/**
 * The step after a new account's first sign-in (product.md 1.4 and 5.2): the month and year of
 * birth with no default, then a username with a free suggestion filled in and checked as it's
 * typed. Under 13 removes the identity and keeps this device from trying again for a day.
 */
export function SignUp() {
    const router = useRouter();
    const session = useSession();
    const [month, setMonth] = useState<number | null>(null);
    const [year, setYear] = useState("");
    const [username, setUsername] = useState("");
    const [server, setServer] = useState<{ name: string; state: NameState } | null>(null);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const [blocked, setBlocked] = useState(false);
    const touched = useRef(false);

    useEffect(() => {
        let live = true;
        ageBlocked()
            .then((on) => {
                if (live && on) setBlocked(true);
            })
            .catch(() => undefined);
        suggestUsername()
            .then((suggested) => {
                if (live && !touched.current) setUsername(suggested);
            })
            .catch(() => undefined);
        return () => {
            live = false;
        };
    }, []);

    const trimmed = username.trim();
    const local = trimmed ? nameProblem(trimmed) : null;
    const name: NameState = !trimmed
        ? { kind: "idle" }
        : local
          ? { kind: "problem", text: local, suggestions: [] }
          : server?.name === trimmed
            ? server.state
            : { kind: "checking" };

    useEffect(() => {
        if (!trimmed || local) return;
        let live = true;
        const timer = setTimeout(() => {
            checkUsername(trimmed)
                .then((check) => {
                    if (!live) return;
                    const state: NameState = check.available
                        ? { kind: "free" }
                        : {
                              kind: "problem",
                              text:
                                  check.reason === "reserved"
                                      ? copy.profile.usernameReserved
                                      : check.reason === "invalid"
                                        ? copy.profile.usernameBlocked
                                        : copy.profile.usernameTaken(check.suggestions),
                              suggestions: check.suggestions,
                          };
                    setServer({ name: trimmed, state });
                })
                .catch(() => {
                    if (live) setServer({ name: trimmed, state: { kind: "idle" } });
                });
        }, 350);
        return () => {
            live = false;
            clearTimeout(timer);
        };
    }, [trimmed, local]);

    if (blocked) {
        return (
            <Page title={copy.profile.blockedTitle} testID="age-blocked-screen">
                <Text style={styles.body}>{copy.profile.blockedBody}</Text>
                <Button label={copy.profile.blockedAction} onPress={() => goHome(router)} />
            </Page>
        );
    }
    if (session.status === "out") return <Redirect href="/" />;
    if (session.status === "in") return <Redirect href="/" />;

    const born =
        month !== null && /^\d{4}$/.test(year) ? `${year}-${String(month).padStart(2, "0")}` : null;
    const bornOk = born !== null && bornValid(born, localDay());

    function submit() {
        if (!born || !bornOk) {
            setProblem(copy.profile.bornInvalid);
            return;
        }
        setBusy(true);
        setProblem(null);
        signUp(born, username.trim())
            .then((done) => {
                track("account_created", {
                    method: done.me.methods[0] ?? null,
                    merged: done.merged,
                });
                goHome(router);
            })
            .catch((error: unknown) => {
                setBusy(false);
                if (error instanceof ApiError && error.code === "age_blocked") {
                    setBlocked(true);
                    return;
                }
                if (error instanceof ApiError && error.code.startsWith("username_")) {
                    setServer({
                        name: trimmed,
                        state: {
                            kind: "problem",
                            text:
                                error.code === "username_taken"
                                    ? copy.profile.usernameTaken(error.suggestions)
                                    : error.code === "username_reserved"
                                      ? copy.profile.usernameReserved
                                      : copy.profile.usernameBlocked,
                            suggestions: error.suggestions,
                        },
                    });
                    return;
                }
                if (error instanceof ApiError && error.field === "born") {
                    setProblem(copy.profile.bornInvalid);
                    return;
                }
                setProblem(problemFor(error));
            });
    }

    return (
        <Page title={copy.profile.title} line={copy.profile.line} testID="sign-up-screen">
            {problem ? <Notice text={problem} /> : null}
            <View style={styles.group}>
                <Text style={styles.label}>{copy.profile.bornLabel.toUpperCase()}</Text>
                <View style={styles.months} accessibilityRole="radiogroup">
                    {copy.profile.months.map((label, index) => {
                        const on = month === index + 1;
                        return (
                            <Pressable
                                key={label}
                                accessibilityRole="radio"
                                accessibilityState={{ selected: on }}
                                accessibilityLabel={copy.profile.monthLabel(label)}
                                onPress={() => setMonth(index + 1)}
                                style={[styles.month, on && styles.monthOn]}
                                testID={`sign-up-month-${index + 1}`}
                            >
                                <Text style={[styles.monthText, on && styles.monthTextOn]}>
                                    {label}
                                </Text>
                            </Pressable>
                        );
                    })}
                </View>
                <Field
                    label={copy.profile.yearLabel}
                    value={year}
                    onChangeText={(text) => setYear(text.replace(/\D/g, "").slice(0, 4))}
                    placeholder={copy.profile.yearPlaceholder}
                    keyboardType="number-pad"
                    maxLength={4}
                    help={copy.profile.bornHelp}
                    testID="sign-up-year"
                />
            </View>
            <View style={styles.group}>
                <Field
                    label={copy.profile.usernameLabel}
                    value={username}
                    onChangeText={(text) => {
                        touched.current = true;
                        setUsername(text.toLowerCase());
                    }}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="username-new"
                    maxLength={20}
                    help={
                        name.kind === "free"
                            ? copy.profile.usernameFree
                            : name.kind === "checking"
                              ? copy.profile.usernameChecking
                              : copy.profile.usernameHelp
                    }
                    problem={name.kind === "problem" ? name.text : null}
                    testID="sign-up-username"
                />
                {name.kind === "problem" && name.suggestions.length > 0 ? (
                    <View style={styles.suggestions}>
                        {name.suggestions.slice(0, 3).map((suggestion) => (
                            <Pressable
                                key={suggestion}
                                accessibilityRole="button"
                                accessibilityLabel={copy.profile.useSuggestion(suggestion)}
                                onPress={() => {
                                    touched.current = true;
                                    setUsername(suggestion);
                                }}
                                style={styles.suggestion}
                            >
                                <Text style={styles.monthText}>{suggestion}</Text>
                            </Pressable>
                        ))}
                    </View>
                ) : null}
            </View>
            <Button
                label={busy ? copy.profile.submitting : copy.profile.submit}
                busy={busy}
                disabled={!bornOk || name.kind !== "free"}
                onPress={submit}
                testID="sign-up-submit"
            />
            <Button
                kind="quiet"
                label={copy.profile.another}
                disabled={busy}
                onPress={() => {
                    signOut()
                        .then(() => goHome(router))
                        .catch(() => undefined);
                }}
                testID="sign-up-sign-out"
            />
        </Page>
    );
}

const styles = StyleSheet.create({
    group: { gap: SPACE.md },
    label: { fontFamily: FONT.sans700, fontSize: 11, letterSpacing: 0.8, color: COLOR.muted },
    body: { fontFamily: FONT.sans500, fontSize: 16, lineHeight: 24, color: COLOR.ink2 },
    months: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm },
    month: {
        width: "22%",
        flexGrow: 1,
        height: 44,
        borderRadius: RADIUS.key,
        backgroundColor: COLOR.wash,
        alignItems: "center",
        justifyContent: "center",
    },
    monthOn: { backgroundColor: COLOR.ink },
    monthText: { fontFamily: FONT.sans700, fontSize: 14, color: COLOR.ink2 },
    monthTextOn: { color: COLOR.white },
    suggestions: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm },
    suggestion: {
        height: 38,
        paddingHorizontal: SPACE.md,
        borderRadius: RADIUS.key,
        borderWidth: 2,
        borderColor: COLOR.ink,
        alignItems: "center",
        justifyContent: "center",
    },
});
