import { CameraView, useCameraPermissions } from "expo-camera";
import { useRouter, type Href } from "expo-router";
import { useRef, useState } from "react";
import { Platform, Share, StyleSheet, View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { Username } from "@rally/contract/primitives";

import { api, errorCode } from "./api.ts";
import { copy } from "./copy.ts";
import { readLink, SITE } from "./deep-link.ts";
import { useSession } from "./session.ts";
import { Text } from "./text.tsx";
import { Button, COLOR, Field, Notice, Panel, RADIUS, Screen, SPACE, TYPE } from "./ui.tsx";

const t = copy.addFriend;

type Outcome = { tone: "info" | "problem"; text: string } | null;

/**
 * Add a friend (product.md 4.1): by exact username, by sharing your profile link or showing its
 * QR code, or by scanning someone else's code. There's no contact upload. A request by username
 * only finds players who let themselves be found; a link or a code was shared on purpose.
 */
export function AddFriend() {
    const router = useRouter();
    const session = useSession();
    const [name, setName] = useState("");
    const [busy, setBusy] = useState(false);
    const [outcome, setOutcome] = useState<Outcome>(null);
    const [scanning, setScanning] = useState(false);
    const me = session.status === "in" ? session.me.username : null;
    const link = me ? `${SITE}/u/${me}` : null;

    const send = async () => {
        const username = name.trim().toLowerCase().replace(/^@/, "");
        if (!Username.safeParse(username).success) {
            setOutcome({ tone: "problem", text: t.invalid });
            return;
        }
        if (username === me) {
            setOutcome({ tone: "problem", text: t.self });
            return;
        }
        setBusy(true);
        setOutcome(null);
        try {
            await api("POST /v1/friends", { body: { username } });
            setOutcome({ tone: "info", text: t.sent(username) });
            setName("");
        } catch (error) {
            const code = errorCode(error);
            setOutcome({
                tone: "problem",
                text:
                    code === "not_found"
                        ? t.notFound
                        : code === "already_friends"
                          ? t.already(username)
                          : code === "friend_limit"
                            ? t.limit
                            : code === "offline"
                              ? t.offline
                              : t.failed,
            });
        } finally {
            setBusy(false);
        }
    };

    return (
        <Screen title={t.title} back padded testID="add-friend-screen">
            <Text style={[TYPE.body, styles.ink2]}>{t.line}</Text>

            <View style={styles.section}>
                <Field
                    label={t.username}
                    value={name}
                    onChangeText={(text) => {
                        setName(text);
                        setOutcome(null);
                    }}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="off"
                    returnKeyType="send"
                    onSubmitEditing={() => {
                        send().catch(() => undefined);
                    }}
                    help={t.usernameHelp}
                    testID="add-friend-username"
                />
                {outcome ? <Notice tone={outcome.tone} text={outcome.text} /> : null}
                <Button
                    label={t.send}
                    size="md"
                    busy={busy}
                    disabled={name.trim().length < 3}
                    onPress={() => {
                        send().catch(() => undefined);
                    }}
                    testID="add-friend-send"
                />
            </View>

            {link ? (
                <View style={styles.section}>
                    <Text style={TYPE.heading}>{t.yours}</Text>
                    <Panel tone="outline" testID="add-friend-code">
                        <View style={styles.codeRow}>
                            <View
                                style={styles.qr}
                                accessible
                                accessibilityRole="image"
                                accessibilityLabel={t.qrLabel(me ?? "")}
                            >
                                <QRCode value={link} size={120} color={COLOR.ink} />
                            </View>
                            <View style={styles.codeText}>
                                <Text style={TYPE.bodyStrong}>@{me}</Text>
                                <Text style={[TYPE.small, styles.ink2]}>{t.qrLine}</Text>
                            </View>
                        </View>
                    </Panel>
                    <Button
                        kind="outline"
                        size="md"
                        label={t.share}
                        onPress={() => {
                            Share.share({ message: t.shareText(link) }).catch(() => undefined);
                        }}
                        testID="add-friend-share"
                    />
                </View>
            ) : null}

            {Platform.OS === "web" ? null : (
                <View style={styles.section}>
                    <Text style={TYPE.heading}>{t.scan}</Text>
                    {scanning ? (
                        <Scanner
                            onFound={(path) => {
                                setScanning(false);
                                router.push(path as Href);
                            }}
                            onClose={() => setScanning(false)}
                        />
                    ) : (
                        <Button
                            kind="outline"
                            size="md"
                            label={t.scanOpen}
                            onPress={() => setScanning(true)}
                            testID="add-friend-scan"
                        />
                    )}
                </View>
            )}
        </Screen>
    );
}

/** The camera, reading one Rally profile code and handing back its app path. */
function Scanner({ onFound, onClose }: { onFound: (path: string) => void; onClose: () => void }) {
    const [permission, request] = useCameraPermissions();
    const [problem, setProblem] = useState<string | null>(null);
    const done = useRef(false);

    if (!permission) return null;
    if (!permission.granted) {
        return (
            <View style={styles.gap}>
                <Notice tone="info" text={permission.canAskAgain ? t.cameraAsk : t.cameraDenied} />
                {permission.canAskAgain ? (
                    <Button
                        size="md"
                        label={t.cameraAllow}
                        onPress={() => {
                            request().catch(() => undefined);
                        }}
                    />
                ) : null}
                <Button kind="quiet" size="md" label={t.scanClose} onPress={onClose} />
            </View>
        );
    }
    return (
        <View style={styles.gap}>
            <View style={styles.camera}>
                <CameraView
                    style={StyleSheet.absoluteFill}
                    facing="back"
                    barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                    onBarcodeScanned={({ data }) => {
                        if (done.current) return;
                        const path = readLink(data, SITE);
                        if (path?.startsWith("/u/")) {
                            done.current = true;
                            onFound(path);
                        } else {
                            setProblem(t.notRally);
                        }
                    }}
                />
            </View>
            {problem ? <Notice text={problem} /> : null}
            <Button kind="quiet" size="md" label={t.scanClose} onPress={onClose} />
        </View>
    );
}

const styles = StyleSheet.create({
    ink2: { color: COLOR.ink2 },
    section: { gap: SPACE.sm, marginTop: SPACE.xl },
    gap: { gap: SPACE.sm },
    codeRow: { flexDirection: "row", alignItems: "center", gap: SPACE.lg },
    qr: { backgroundColor: COLOR.white, padding: SPACE.sm, borderRadius: RADIUS.card },
    codeText: { flex: 1, gap: SPACE.xs },
    camera: {
        height: 280,
        borderRadius: RADIUS.panel,
        overflow: "hidden",
        backgroundColor: COLOR.ink,
    },
});
