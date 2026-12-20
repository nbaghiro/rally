import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, View } from "react-native";

import { copy } from "./copy.ts";
import { SITE } from "./deep-link.ts";
import { appVersion } from "./device.ts";
import { useSession } from "./session.ts";
import { Text } from "./text.tsx";
import { Button, COLOR, Field, Icon, Notice, Segmented, Screen, SPACE, TYPE } from "./ui.tsx";

const t = copy.help;

type Topic = keyof typeof t.topics;

/** The support address on the site's domain, as the site's support page shows it. */
export const SUPPORT_EMAIL = `support@${new URL(SITE).hostname.replace(/^www\./, "")}`;

/** The email a message from Help opens with: the topic, the words, then what support needs. */
export function helpEmail(input: {
    topic: Topic;
    message: string;
    username: string | null;
    version: string;
    platform: string;
}): string {
    const subject = t.subject(t.topics[input.topic]);
    const body = [
        input.message.trim(),
        "",
        "--",
        t.footer(input.username, input.version, input.platform),
    ].join("\n");
    return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/**
 * Help (product.md 5.1): answers to the common questions, then a message to support. The message
 * opens in the phone's email app with the topic, your username and the app version filled in, so
 * the reply comes back to your own inbox. Without an email app, the address can be copied.
 */
export function Help() {
    const router = useRouter();
    const session = useSession();
    const [open, setOpen] = useState<number | null>(null);
    const [topic, setTopic] = useState<Topic>("account");
    const [message, setMessage] = useState("");
    const [problem, setProblem] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const username = session.status === "in" ? session.me.username : null;

    const write = async () => {
        setProblem(null);
        const url = helpEmail({
            topic,
            message,
            username,
            version: appVersion(),
            platform: Platform.OS,
        });
        try {
            await Linking.openURL(url);
        } catch {
            setProblem(t.noMail(SUPPORT_EMAIL));
        }
    };

    return (
        <Screen title={t.title} back padded testID="help-screen">
            <Text style={[TYPE.body, styles.ink2]}>{t.line}</Text>

            <View style={styles.section}>
                <Text style={TYPE.heading}>{t.questions}</Text>
                <View>
                    {t.faq.map(([question, answer], index) => {
                        const shown = open === index;
                        return (
                            <View
                                key={question}
                                style={[styles.item, index === t.faq.length - 1 && styles.last]}
                            >
                                <Pressable
                                    accessibilityRole="button"
                                    accessibilityState={{ expanded: shown }}
                                    onPress={() => setOpen(shown ? null : index)}
                                    style={styles.question}
                                    testID={`help-question-${index}`}
                                >
                                    <Text style={[TYPE.bodyStrong, styles.flex]}>{question}</Text>
                                    <View style={shown ? styles.turned : styles.down}>
                                        <Icon name="chevron" size={16} color={COLOR.ink2} />
                                    </View>
                                </Pressable>
                                {shown ? (
                                    <Text style={[TYPE.body, styles.answer]}>{answer}</Text>
                                ) : null}
                            </View>
                        );
                    })}
                </View>
                <Button
                    kind="outline"
                    size="md"
                    label={t.fairPlay}
                    onPress={() => router.push("/fair-play")}
                />
            </View>

            <View style={styles.section}>
                <Text style={TYPE.heading}>{t.contact}</Text>
                <Text style={[TYPE.body, styles.ink2]}>{t.contactLine}</Text>
                <Segmented
                    options={(Object.keys(t.topics) as Topic[]).map((value) => ({
                        value,
                        label: t.topics[value],
                    }))}
                    value={topic}
                    onChange={setTopic}
                    testID="help-topic"
                />
                <Field
                    label={t.message}
                    value={message}
                    onChangeText={setMessage}
                    multiline
                    maxLength={2000}
                    help={t.messageHelp}
                    testID="help-message"
                />
                {problem ? <Notice tone="info" text={problem} /> : null}
                <Button
                    label={t.send}
                    size="md"
                    disabled={message.trim().length < 10}
                    onPress={() => {
                        write().catch(() => undefined);
                    }}
                    testID="help-send"
                />
                <Button
                    kind="quiet"
                    size="md"
                    label={copied ? t.copied : t.copy(SUPPORT_EMAIL)}
                    onPress={() => {
                        Clipboard.setStringAsync(SUPPORT_EMAIL)
                            .then(() => setCopied(true))
                            .catch(() => undefined);
                    }}
                    testID="help-copy"
                />
            </View>
        </Screen>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    ink2: { color: COLOR.ink2 },
    section: { gap: SPACE.sm, marginTop: SPACE.xl },
    item: { borderBottomWidth: 1, borderBottomColor: COLOR.line },
    last: { borderBottomWidth: 0 },
    question: { flexDirection: "row", alignItems: "center", gap: SPACE.md, minHeight: 52 },
    down: { transform: [{ rotate: "90deg" }] },
    turned: { transform: [{ rotate: "-90deg" }] },
    answer: { color: COLOR.ink2, paddingBottom: SPACE.md },
});
