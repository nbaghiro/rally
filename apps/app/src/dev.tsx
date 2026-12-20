import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { DEMO_ACCOUNTS } from "@rally/db/demo";

import { devCall, forgetGuest } from "./api.ts";
import { KEY, write } from "./device.ts";
import { copy } from "./copy.ts";
import { parseDevLink, PRO_EVENTS, type BotRequest, type DevLink, type Job } from "./dev-link.ts";
import { setPrefs } from "./prefs.ts";
import { playAsGuest, playerId, sendCode, signOut, useSession, verifyCode } from "./session.ts";
import { Text } from "./text.tsx";
import { Button, Card, COLOR, FONT, Label, Screen, SPACE, TYPE } from "./ui.tsx";

/**
 * The development screen behind `rally:///dev` (and `/play/dev` on the web), in development builds
 * only. A link runs its steps in order and then opens a screen: sign in as a seeded account or a
 * new guest, set preferences, move the dev clock, run a cron job, send a Pro event through the
 * fakes, start a bot through the bots control, then open. Without parameters it's a menu of the
 * same. Seeded accounts sign in through the real email flow with the stand-in code.
 */

const STAND_IN_CODE = "000000";

const SCREENS: readonly Href[] = [
    "/lobby",
    "/daily",
    "/league",
    "/friends",
    "/you",
    "/search",
    "/practice",
    "/pace",
    "/history",
    "/ratings",
    "/leaderboards",
    "/streak",
    "/level",
    "/rooms",
    "/settings",
    "/settings/subscription",
];

function botsUrl(): string {
    return (process.env.EXPO_PUBLIC_BOTS_URL?.trim() || "http://localhost:9511").replace(/\/$/, "");
}

function fakesUrl(): string | null {
    return process.env.EXPO_PUBLIC_FAKES_URL?.trim().replace(/\/$/, "") || null;
}

async function post(url: string, body: unknown): Promise<void> {
    const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
    });
    if (!response.ok)
        throw new Error(`${url} answered ${response.status}: ${await response.text()}`);
}

async function becomeDemo(name: keyof typeof DEMO_ACCOUNTS): Promise<void> {
    const { email } = DEMO_ACCOUNTS[name];
    await signOut();
    await sendCode(email);
    await verifyCode(email, STAND_IN_CODE);
}

async function becomeGuest(): Promise<void> {
    await signOut();
    await forgetGuest();
    await playAsGuest();
}

async function startBot(bot: BotRequest): Promise<void> {
    await post(`${botsUrl()}/bots`, bot);
}

async function runJob(job: Job): Promise<void> {
    await devCall(`/jobs/${job}`, {});
}

async function run(link: DevLink, log: (line: string) => void): Promise<void> {
    if (link.as === "out") {
        // A failed age gate is kept in the keychain, which iOS keeps when a test clears the app.
        // It's cleared before signing out, which moves the app to the welcome screen at once.
        await write(KEY.ageBlocked, null);
        await signOut();
    } else if (link.as === "guest") await becomeGuest();
    else if (link.as) await becomeDemo(link.as);
    if (link.as) log(`as ${link.as}`);

    const { hand, layout, size, ...rest } = link.prefs;
    const keypad = {
        ...(hand ? { hand } : {}),
        ...(layout ? { layout } : {}),
        ...(size ? { size } : {}),
    };
    if (Object.keys(rest).length > 0 || Object.keys(keypad).length > 0) {
        await setPrefs({ ...rest, ...(Object.keys(keypad).length > 0 ? { keypad } : {}) });
        log("preferences set");
    }
    if (link.clock) {
        await devCall("/clock", link.clock);
        log(`clock ${JSON.stringify(link.clock)}`);
    }
    if (link.job) {
        await runJob(link.job);
        log(`job ${link.job}`);
    }
    if (link.pro) {
        const fakes = fakesUrl();
        const id = playerId();
        if (!fakes || !id) throw new Error("Pro events need EXPO_PUBLIC_FAKES_URL and a player.");
        await post(`${fakes}/revenuecat/send`, { ...PRO_EVENTS[link.pro], app_user_id: id });
        log(`pro ${link.pro}`);
    }
    if (link.bot) {
        await startBot(link.bot);
        log(`bot ${link.bot.action}`);
    }
}

export function Dev() {
    const params = useLocalSearchParams<Record<string, string>>();
    const router = useRouter();
    const session = useSession();
    const [lines, setLines] = useState<string[]>([]);
    const [state, setState] = useState<"working" | "ready" | "failed">("ready");
    const ran = useRef<string | null>(null);

    const log = (line: string) => setLines((current) => [...current, line]);

    const perform = (link: DevLink) => {
        setState("working");
        setLines(link.unknown.length > 0 ? [copy.dev.notUnderstood(link.unknown.join(", "))] : []);
        run(link, log)
            .then(() => {
                setState("ready");
                if (link.open) router.replace(link.open as Href);
            })
            .catch((error: unknown) => {
                setState("failed");
                log(error instanceof Error ? error.message : String(error));
            });
    };

    const key = JSON.stringify(params);
    useEffect(() => {
        if (Object.keys(params).length === 0 || ran.current === key) return;
        ran.current = key;
        perform(parseDevLink(params));
        // Runs once per distinct link.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);

    const who =
        session.status === "in"
            ? `@${session.me.username ?? ""}`
            : session.status === "guest"
              ? "guest"
              : session.status;

    return (
        <Screen title={copy.dev.title} right={who} back padded testID="dev-screen">
            <Card>
                <Text style={styles.status} testID="dev-status">
                    {state === "working"
                        ? copy.dev.working
                        : state === "ready"
                          ? copy.dev.ready
                          : lines.at(-1)}
                </Text>
                {lines.map((line, i) => (
                    <Text key={i} style={styles.line}>
                        {line}
                    </Text>
                ))}
            </Card>

            <Label>{copy.dev.accounts}</Label>
            <View style={styles.grid}>
                {Object.entries(DEMO_ACCOUNTS).map(([name, account]) => (
                    <Button
                        key={name}
                        size="sm"
                        kind="outline"
                        label={account.username}
                        onPress={() => perform(parseDevLink({ as: name }))}
                        testID={`dev-as-${name}`}
                    />
                ))}
                <Button
                    size="sm"
                    kind="outline"
                    label={copy.dev.guest}
                    onPress={() => perform(parseDevLink({ as: "guest" }))}
                    testID="dev-as-guest"
                />
                <Button
                    size="sm"
                    kind="outline"
                    label={copy.dev.signOut}
                    onPress={() => perform(parseDevLink({ as: "out" }))}
                    testID="dev-as-out"
                />
            </View>

            <Label>{copy.dev.screens}</Label>
            <View style={styles.grid}>
                {SCREENS.map((href) => (
                    <Button
                        key={String(href)}
                        size="sm"
                        kind="ink"
                        label={String(href)}
                        onPress={() => router.push(href)}
                    />
                ))}
            </View>

            <Label>{copy.dev.bots}</Label>
            <View style={styles.grid}>
                {(["sprint", "reach", "recall"] as const).map((mode) => (
                    <Button
                        key={mode}
                        size="sm"
                        kind="outline"
                        label={copy.dev.botQueue(mode)}
                        onPress={() => perform(parseDevLink({ bot: "queue", mode }))}
                        testID={`dev-bot-${mode}`}
                    />
                ))}
                <Button
                    size="sm"
                    kind="outline"
                    label={copy.dev.botChallenge}
                    onPress={() =>
                        perform(
                            parseDevLink({
                                bot: "challenge",
                                to: session.status === "in" ? (session.me.username ?? "") : "",
                            }),
                        )
                    }
                />
                <Button
                    size="sm"
                    kind="outline"
                    label={copy.dev.botAccept}
                    onPress={() => perform(parseDevLink({ bot: "accept", from: "*" }))}
                />
            </View>

            <Label>{copy.dev.clock}</Label>
            <View style={styles.grid}>
                <Button
                    size="sm"
                    kind="outline"
                    label={copy.dev.clockReset}
                    onPress={() => perform(parseDevLink({ clock: "reset" }))}
                />
                <Button
                    size="sm"
                    kind="outline"
                    label={copy.dev.clockDay}
                    onPress={() => perform(parseDevLink({ clock: "+1d" }))}
                />
                <Button
                    size="sm"
                    kind="outline"
                    label={copy.dev.clockWeek}
                    onPress={() => perform(parseDevLink({ clock: "+7d" }))}
                />
            </View>

            <Label>{copy.dev.jobs}</Label>
            <View style={styles.grid}>
                {(["hourly", "ghosts", "nightly", "monthly"] as const).map((job) => (
                    <Button
                        key={job}
                        size="sm"
                        kind="outline"
                        label={job}
                        onPress={() => perform(parseDevLink({ job }))}
                    />
                ))}
            </View>

            <Label>{copy.dev.pro}</Label>
            <View style={styles.grid}>
                {(Object.keys(PRO_EVENTS) as (keyof typeof PRO_EVENTS)[]).map((pro) => (
                    <Button
                        key={pro}
                        size="sm"
                        kind="outline"
                        label={pro}
                        onPress={() => perform(parseDevLink({ pro }))}
                    />
                ))}
            </View>

            <Label>{copy.dev.palette}</Label>
            <View style={styles.grid}>
                {(["orange", "blue"] as const).map((palette) => (
                    <Button
                        key={palette}
                        size="sm"
                        kind="outline"
                        label={palette}
                        onPress={() => perform(parseDevLink({ palette }))}
                    />
                ))}
            </View>
            <Label>{copy.dev.motion}</Label>
            <View style={styles.grid}>
                {(["system", "on", "off"] as const).map((motion) => (
                    <Button
                        key={motion}
                        size="sm"
                        kind="outline"
                        label={motion}
                        onPress={() => perform(parseDevLink({ motion }))}
                    />
                ))}
            </View>
            <Label>{copy.dev.keypad}</Label>
            <View style={styles.grid}>
                <Button
                    size="sm"
                    kind="outline"
                    label={copy.dev.keypadPhone}
                    onPress={() =>
                        perform(parseDevLink({ layout: "phone", hand: "right", size: "standard" }))
                    }
                />
                <Button
                    size="sm"
                    kind="outline"
                    label={copy.dev.keypadCalculator}
                    onPress={() =>
                        perform(parseDevLink({ layout: "calculator", hand: "left", size: "large" }))
                    }
                />
            </View>
        </Screen>
    );
}

const styles = StyleSheet.create({
    grid: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm },
    status: { ...TYPE.bodyStrong, color: COLOR.ink },
    line: { fontFamily: FONT.sans500, fontSize: 12, lineHeight: 17, color: COLOR.ink2 },
});
