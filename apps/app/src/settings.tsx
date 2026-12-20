import { useRouter, type Href } from "expo-router";
import { Linking, StyleSheet, View } from "react-native";

import { copy } from "./copy.ts";
import { SITE } from "./deep-link.ts";
import { appVersion } from "./device.ts";
import { useSession } from "./session.ts";
import { Text } from "./text.tsx";
import { Button, COLOR, Label, Panel, Row, Screen, SPACE, TYPE } from "./ui.tsx";

type Item = { label: string; href: Href; id: string; detail?: string };

function Group({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <View style={styles.group}>
            <Label style={styles.groupTitle}>{title}</Label>
            {children}
        </View>
    );
}

/**
 * Settings (product.md 5.1): gameplay and accessibility, privacy, notifications, the account,
 * subscription and help, then the policies and the version. A guest sees what an account adds and
 * the way to make one, in place of the account rows.
 */
export function Settings() {
    const router = useRouter();
    const session = useSession();
    const signedIn = session.status === "in";

    const playing: Item[] = [
        { label: copy.settings.gameplay, href: "/settings/gameplay", id: "gameplay" },
        { label: copy.settings.privacy, href: "/settings/privacy", id: "privacy" },
        ...(signedIn
            ? [
                  {
                      label: copy.settings.notifications,
                      href: "/settings/notifications" as const,
                      id: "notifications",
                  },
              ]
            : []),
    ];
    const account: Item[] = [
        {
            label: copy.settings.account,
            href: "/settings/account",
            id: "account",
            ...(signedIn && session.me.username
                ? { detail: copy.account.handle(session.me.username) }
                : {}),
        },
        ...(signedIn
            ? [
                  {
                      label: copy.settings.subscription,
                      href: "/settings/subscription" as const,
                      id: "subscription",
                  },
                  {
                      label: copy.settings.blocked,
                      href: "/settings/blocked" as const,
                      id: "blocked",
                  },
                  {
                      label: copy.settings.fairPlayAccount,
                      href: "/fair-play" as const,
                      id: "fair-play-account",
                  },
              ]
            : []),
    ];
    const site = [
        { label: copy.settings.terms, path: "/terms", id: "terms" },
        { label: copy.settings.privacyPolicy, path: "/privacy", id: "privacy-policy" },
        { label: copy.settings.community, path: "/community", id: "community" },
        { label: copy.settings.fairPlay, path: "/fair-play", id: "fair-play" },
    ];

    return (
        <Screen title={copy.settings.title} back padded testID="settings-screen">
            {!signedIn ? (
                <Panel tone="you" style={styles.guest}>
                    <Text style={styles.guestTitle} accessibilityRole="header">
                        {copy.settings.guest}
                    </Text>
                    <Text style={styles.guestBody}>{copy.settings.guestDetail}</Text>
                    <View style={styles.guestAction}>
                        <Button
                            kind="outline"
                            size="md"
                            label={copy.settingsAccount.guestAction}
                            onPress={() => router.push("/save")}
                            testID="settings-save"
                        />
                    </View>
                </Panel>
            ) : null}
            <Group title={copy.settings.playing}>
                {playing.map((row, index) => (
                    <Row
                        key={row.id}
                        label={row.label}
                        onPress={() => router.push(row.href)}
                        testID={`settings-${row.id}`}
                        last={index === playing.length - 1}
                    />
                ))}
            </Group>
            <Group title={copy.settings.yourAccount}>
                {account.map((row, index) => (
                    <Row
                        key={row.id}
                        label={row.label}
                        {...(row.detail ? { value: row.detail } : {})}
                        onPress={() => router.push(row.href)}
                        testID={`settings-${row.id}`}
                        last={index === account.length - 1}
                    />
                ))}
            </Group>
            <Group title={copy.settings.about}>
                <Row
                    label={copy.settings.help}
                    onPress={() => router.push("/settings/help")}
                    testID="settings-help"
                />
                {site.map((row) => (
                    <Row
                        key={row.id}
                        label={row.label}
                        detail={copy.settings.opensSite}
                        onPress={() => {
                            Linking.openURL(`${SITE}${row.path}`).catch(() => undefined);
                        }}
                        testID={`settings-${row.id}`}
                    />
                ))}
                {__DEV__ ? (
                    <Row
                        label={copy.settings.development}
                        onPress={() => router.push("/dev")}
                        testID="settings-dev"
                    />
                ) : null}
                <Row label={copy.settings.version} value={appVersion()} last />
            </Group>
            <Text style={[TYPE.caption, styles.publisher]}>{copy.settings.publisher}</Text>
        </Screen>
    );
}

const styles = StyleSheet.create({
    group: { marginTop: SPACE.xl },
    groupTitle: { marginBottom: SPACE.xs },
    guest: { padding: SPACE.lg, gap: SPACE.xs },
    guestTitle: { ...TYPE.heading, color: COLOR.white },
    guestBody: { ...TYPE.body, color: COLOR.white },
    guestAction: { marginTop: SPACE.sm },
    publisher: { color: COLOR.muted, marginTop: SPACE.xl, marginBottom: SPACE.xl },
});
