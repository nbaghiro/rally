import { getLocales } from "expo-localization";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { usernameProblem } from "@rally/rules/usernames";

import { ApiError, api } from "./api.ts";
import { copy } from "./copy.ts";
import { useGoHome } from "./go-home.ts";
import { problemFor } from "./problems.ts";
import { checkUsername, setMe, signOut, useSession } from "./session.ts";
import { Text } from "./text.tsx";
import { Button, COLOR, Field, Label, Notice, Panel, Row, Screen, SPACE, TYPE } from "./ui.tsx";

const t = copy.settingsAccount;

function day(iso: string): string {
    return new Intl.DateTimeFormat(undefined, {
        day: "numeric",
        month: "long",
        year: "numeric",
    }).format(new Date(iso));
}

function countryName(code: string): string {
    try {
        return new Intl.DisplayNames(undefined, { type: "region" }).of(code) ?? code;
    } catch {
        return code;
    }
}

function nameProblem(name: string): string | null {
    const local = usernameProblem(name);
    if (local === "invalid") return copy.profile.usernameShape;
    if (local === "reserved") return copy.profile.usernameReserved;
    if (local === "blocked") return copy.profile.usernameBlocked;
    return null;
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <View style={styles.group}>
            <Label style={styles.groupTitle}>{title}</Label>
            {children}
        </View>
    );
}

/**
 * Account settings (product.md 5.1): the username with its 30-day change rule, the email, the
 * sign-in methods, the country for the country board, exporting the data, deleting the account,
 * and signing out here or on every device. A guest sees what an account adds instead.
 */
export function SettingsAccount() {
    const router = useRouter();
    const goHome = useGoHome();
    const session = useSession();
    const [busy, setBusy] = useState<"here" | "everywhere" | "name" | "country" | null>(null);
    const [editing, setEditing] = useState(false);
    const [name, setName] = useState("");
    const [checked, setChecked] = useState<{ name: string; text: string; ok: boolean } | null>(
        null,
    );
    const [problem, setProblem] = useState<string | null>(null);
    const [info, setInfo] = useState<string | null>(null);
    const me = session.status === "in" ? session.me : null;

    const trimmed = name.trim();
    const unchanged = !editing || !trimmed || trimmed === me?.username;
    const local = unchanged ? null : nameProblem(trimmed);
    const nameNote: { text: string; ok: boolean } | null = unchanged
        ? null
        : local
          ? { text: local, ok: false }
          : checked?.name === trimmed
            ? checked
            : null;

    useEffect(() => {
        if (unchanged || local) return;
        let live = true;
        const timer = setTimeout(() => {
            checkUsername(trimmed)
                .then((check) => {
                    if (!live) return;
                    setChecked({
                        name: trimmed,
                        ok: check.available,
                        text: check.available
                            ? copy.profile.usernameFree
                            : check.reason === "reserved"
                              ? copy.profile.usernameReserved
                              : check.reason === "invalid"
                                ? copy.profile.usernameBlocked
                                : copy.profile.usernameTaken(check.suggestions),
                    });
                })
                .catch(() => undefined);
        }, 350);
        return () => {
            live = false;
            clearTimeout(timer);
        };
    }, [unchanged, local, trimmed]);

    if (!me) {
        return (
            <Screen title={t.title} back padded testID="settings-account-screen">
                <Panel tone="you" style={styles.guest}>
                    <Text style={styles.guestTitle} accessibilityRole="header">
                        {t.guestTitle}
                    </Text>
                    <Text style={styles.guestBody}>{t.guestBody}</Text>
                </Panel>
                <View style={styles.actions}>
                    <Button
                        label={t.guestAction}
                        onPress={() => router.push("/save")}
                        testID="account-save"
                    />
                    <Button
                        kind="outline"
                        label={t.signInAction}
                        onPress={() => router.push("/sign-in")}
                        testID="account-sign-in"
                    />
                </View>
            </Screen>
        );
    }

    const region = getLocales()[0]?.regionCode?.toUpperCase() ?? null;
    const canChangeName = me.usernameChangeAt === null;
    const canChangeCountry = me.countryChangeAt === null;

    const leave = (everywhere: boolean) => {
        setBusy(everywhere ? "everywhere" : "here");
        signOut(everywhere)
            .then(() => goHome())
            .catch(() => setBusy(null));
    };

    function saveName() {
        setBusy("name");
        setProblem(null);
        setInfo(null);
        api("PATCH /v1/me", { body: { username: trimmed } })
            .then((next) => {
                setMe(next);
                setBusy(null);
                setEditing(false);
                setInfo(t.usernameSaved);
            })
            .catch((error: unknown) => {
                setBusy(null);
                if (error instanceof ApiError && error.code === "username_change_too_soon") {
                    setProblem(error.retryAt ? t.usernameNext(day(error.retryAt)) : t.usernameHelp);
                } else if (error instanceof ApiError && error.code === "username_taken") {
                    setChecked({
                        name: trimmed,
                        text: copy.profile.usernameTaken(error.suggestions),
                        ok: false,
                    });
                } else if (error instanceof ApiError && error.code.startsWith("username_")) {
                    setChecked({ name: trimmed, text: copy.profile.usernameBlocked, ok: false });
                } else {
                    setProblem(problemFor(error));
                }
            });
    }

    function chooseRegion(code: string) {
        setBusy("country");
        setProblem(null);
        api("PATCH /v1/me", { body: { country: code } })
            .then((next) => {
                setMe(next);
                setBusy(null);
            })
            .catch((error: unknown) => {
                setBusy(null);
                setProblem(problemFor(error));
            });
    }

    return (
        <Screen title={t.title} back padded testID="settings-account-screen">
            {problem ? <Notice text={problem} /> : null}
            {info ? <Notice text={info} tone="info" /> : null}

            <Group title={t.username}>
                {editing ? (
                    <View style={styles.edit}>
                        <Field
                            label={t.newUsername}
                            value={name}
                            onChangeText={(text) => setName(text.toLowerCase())}
                            autoCapitalize="none"
                            autoCorrect={false}
                            autoComplete="username-new"
                            maxLength={20}
                            autoFocus
                            help={nameNote?.ok ? nameNote.text : t.usernameHelp}
                            problem={nameNote && !nameNote.ok ? nameNote.text : null}
                            testID="account-username-field"
                        />
                        <View style={styles.editActions}>
                            <Button
                                size="md"
                                label={busy === "name" ? t.saving : t.save}
                                busy={busy === "name"}
                                disabled={!nameNote?.ok}
                                onPress={saveName}
                                testID="account-username-save"
                            />
                            <Button
                                kind="quiet"
                                size="md"
                                label={t.cancel}
                                onPress={() => setEditing(false)}
                            />
                        </View>
                    </View>
                ) : (
                    <Row
                        label={me.username ? copy.account.handle(me.username) : ""}
                        detail={
                            canChangeName || !me.usernameChangeAt
                                ? t.usernameHelp
                                : t.usernameNext(day(me.usernameChangeAt))
                        }
                        {...(canChangeName
                            ? {
                                  onPress: () => {
                                      setName(me.username ?? "");
                                      setEditing(true);
                                      setInfo(null);
                                  },
                                  value: t.change,
                              }
                            : {})}
                        testID="account-username"
                        last
                    />
                )}
            </Group>

            <Group title={t.methods}>
                {me.email ? <Row label={t.email} value={me.email} /> : null}
                {me.methods.map((method, index) => (
                    <Row
                        key={method}
                        label={t.method[method]}
                        last={index === me.methods.length - 1}
                    />
                ))}
                <Text style={[TYPE.small, styles.help]}>{t.methodsHelp}</Text>
            </Group>

            <Group title={t.country}>
                <Row
                    label={me.country ? countryName(me.country) : t.countryNone}
                    detail={
                        canChangeCountry || !me.countryChangeAt
                            ? t.countryHelp
                            : t.countryNext(day(me.countryChangeAt))
                    }
                    testID="account-country"
                    last
                />
                {canChangeCountry &&
                region &&
                /^[A-Z]{2}$/.test(region) &&
                region !== me.country ? (
                    <View style={styles.inline}>
                        <Button
                            kind="outline"
                            size="sm"
                            label={t.countryUse(countryName(region))}
                            busy={busy === "country"}
                            onPress={() => chooseRegion(region)}
                            testID="account-country-use"
                        />
                    </View>
                ) : null}
            </Group>

            <Group title={t.data}>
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
            </Group>

            <View style={styles.actions}>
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
                    label={t.signOutEverywhere}
                    busy={busy === "everywhere"}
                    disabled={busy !== null}
                    onPress={() => leave(true)}
                    testID="account-sign-out-everywhere"
                />
            </View>
        </Screen>
    );
}

const styles = StyleSheet.create({
    group: { marginTop: SPACE.xl },
    groupTitle: { marginBottom: SPACE.xs },
    help: { color: COLOR.muted, marginTop: SPACE.sm },
    edit: { gap: SPACE.sm },
    editActions: { flexDirection: "row", gap: SPACE.sm, alignItems: "center" },
    inline: { marginTop: SPACE.sm, alignItems: "flex-start" },
    actions: { gap: SPACE.sm, marginTop: SPACE.xl, marginBottom: SPACE.xl },
    guest: { padding: SPACE.lg, gap: SPACE.xs },
    guestTitle: { ...TYPE.heading, color: COLOR.white },
    guestBody: { ...TYPE.body, color: COLOR.white },
});
