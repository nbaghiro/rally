import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";

import type { FairPlay as FairPlayData, FairPlayNotice } from "@rally/contract/reports";

import { api } from "./api.ts";
import { copy } from "./copy.ts";
import { SITE } from "./deep-link.ts";
import { Motion } from "./motion.tsx";
import { longDate } from "./pro-card.tsx";
import { useSession } from "./session.ts";
import { Text } from "./text.tsx";
import {
    Button,
    COLOR,
    Field,
    Label,
    Notice,
    Panel,
    RADIUS,
    Row,
    Screen,
    Skeleton,
    SPACE,
    Tag,
    TYPE,
} from "./ui.tsx";

const t = copy.fairPlay;
const MIN_NOTE = 10;

function noticeBody(notice: FairPlayNotice): string {
    const until = notice.endsAt ? longDate(notice.endsAt) : null;
    const mode = notice.mode ? copy.game.modes[notice.mode] : "";
    switch (notice.kind) {
        case "warning":
            return t.body.warning;
        case "rename":
            return t.body.rename;
        case "restricted":
            return t.body.restricted(until);
        case "suspended":
            return t.body.suspended(until);
        case "banned":
            return t.body.banned;
        case "reset":
            return t.body.reset(mode);
        case "refund":
            return t.body.refund(Math.round(notice.points ?? 0), mode);
    }
}

/**
 * Fair play (product.md 5.3 and 5.4): the decisions a person on our team made about the account,
 * with an appeal for 30 days, and the reports the player sent, without their outcome. A
 * fair-play hold itself is never shown; only a decision that follows it.
 */
export function FairPlay() {
    const router = useRouter();
    const session = useSession();
    const signedIn = session.status === "in";
    const [data, setData] = useState<FairPlayData | null>(null);
    const [failed, setFailed] = useState(false);

    const load = useCallback(() => {
        api("GET /v1/fair-play")
            .then(setData)
            .catch(() => setFailed(true));
    }, []);

    useEffect(() => {
        if (signedIn) load();
    }, [signedIn, load]);

    if (!signedIn) {
        return (
            <Screen title={t.title} back padded testID="fair-play-screen">
                <Text style={styles.line}>{t.guest}</Text>
                <View style={styles.top}>
                    <Button
                        size="md"
                        label={copy.subscription.save}
                        onPress={() => router.push("/save")}
                    />
                </View>
            </Screen>
        );
    }

    return (
        <Screen title={t.title} back padded testID="fair-play-screen">
            <Text style={styles.line}>{t.line}</Text>
            {failed ? (
                <View style={styles.top}>
                    <Notice tone="info" text={t.loadFailed} />
                    <Button
                        kind="outline"
                        size="md"
                        label={t.retry}
                        onPress={() => {
                            setFailed(false);
                            load();
                        }}
                    />
                </View>
            ) : !data ? (
                <View style={styles.top}>
                    <Skeleton height={140} radius={RADIUS.panel} />
                    <Skeleton height={56} />
                </View>
            ) : (
                <>
                    <Label style={styles.section}>{t.decisions}</Label>
                    {data.notices.length === 0 ? (
                        <Text style={styles.muted} testID="fair-play-none">
                            {t.none}
                        </Text>
                    ) : (
                        <View style={styles.notices}>
                            {data.notices.map((notice, index) => (
                                <NoticeCard
                                    key={notice.id}
                                    notice={notice}
                                    index={index}
                                    onAppealed={load}
                                />
                            ))}
                        </View>
                    )}
                    <Label style={styles.section}>{t.reports}</Label>
                    {data.reports.length === 0 ? (
                        <Text style={styles.muted}>{t.reportsNone}</Text>
                    ) : (
                        data.reports.map((report, index) => (
                            <Row
                                key={report.id}
                                label={report.subject ?? copy.daily.deleted}
                                detail={t.reportLine(
                                    copy.report.reasons[report.reason],
                                    longDate(report.at),
                                )}
                                right={
                                    <Tag
                                        label={report.closed ? t.reportClosed : t.reportOpen}
                                        tone={report.closed ? "wash" : "outline"}
                                    />
                                }
                                last={index === data.reports.length - 1}
                                testID={`fair-play-report-${index}`}
                            />
                        ))
                    )}
                </>
            )}
            <View style={styles.rules}>
                <Button
                    kind="quiet"
                    size="sm"
                    label={t.rules}
                    onPress={() => {
                        Linking.openURL(`${SITE}/fair-play`).catch(() => undefined);
                    }}
                    testID="fair-play-rules"
                />
            </View>
        </Screen>
    );
}

function NoticeCard({
    notice,
    index,
    onAppealed,
}: {
    notice: FairPlayNotice;
    index: number;
    onAppealed: () => void;
}) {
    const [open, setOpen] = useState(false);
    const [note, setNote] = useState("");
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const [sent, setSent] = useState(false);
    const good = notice.kind === "refund";
    const tone = good ? "wash" : notice.active ? "ink" : "outline";
    const ink = tone === "ink" ? COLOR.white : COLOR.ink;

    const appeal = async () => {
        if (note.trim().length < MIN_NOTE) {
            setProblem(t.appealShort);
            return;
        }
        setBusy(true);
        setProblem(null);
        try {
            await api("POST /v1/fair-play/appeals", {
                body: { notice: notice.id, note: note.trim() },
            });
            setSent(true);
            setOpen(false);
            onAppealed();
        } catch {
            setProblem(t.appealFailed);
        } finally {
            setBusy(false);
        }
    };

    return (
        <Motion name="flip" delay={index * 60} distance={12}>
            <Panel tone={tone} style={styles.notice} testID={`fair-play-notice-${notice.kind}`}>
                <View style={styles.noticeHead}>
                    <Text style={[styles.noticeTitle, { color: ink }]}>{t.kinds[notice.kind]}</Text>
                    {good ? null : (
                        <Tag
                            label={notice.active ? t.active : t.ended}
                            tone={notice.active ? "you" : "wash"}
                        />
                    )}
                </View>
                <Text style={[styles.noticeDate, { color: ink }]}>{longDate(notice.at)}</Text>
                <Text style={[styles.noticeBody, { color: ink }]}>{noticeBody(notice)}</Text>
                {notice.appeal ? (
                    <Text style={[styles.appealState, { color: ink }]} testID="fair-play-appeal">
                        {t.appeal[notice.appeal]}
                    </Text>
                ) : sent ? (
                    <Text style={[styles.appealState, { color: ink }]}>{t.appealSent}</Text>
                ) : notice.appealUntil ? (
                    open ? (
                        <View style={styles.appealForm}>
                            <Text style={[styles.small, { color: ink }]}>
                                {t.appealHelp(longDate(notice.appealUntil))}
                            </Text>
                            <View style={styles.field}>
                                <Field
                                    label={t.appealNote}
                                    placeholder={t.appealPlaceholder}
                                    value={note}
                                    onChangeText={(text) => {
                                        setNote(text);
                                        setProblem(null);
                                    }}
                                    multiline
                                    maxLength={1000}
                                    problem={problem}
                                    testID="fair-play-appeal-note"
                                />
                            </View>
                            <Button
                                label={t.appealSend}
                                kind={tone === "ink" ? "outline" : "ink"}
                                size="md"
                                busy={busy}
                                onPress={() => {
                                    appeal().catch(() => undefined);
                                }}
                                testID="fair-play-appeal-send"
                            />
                        </View>
                    ) : (
                        <View style={styles.appealOpen}>
                            <Button
                                label={t.appealTitle}
                                kind={tone === "ink" ? "outline" : "ink"}
                                size="sm"
                                onPress={() => setOpen(true)}
                                testID="fair-play-appeal-open"
                            />
                        </View>
                    )
                ) : good ? null : (
                    <Text style={[styles.small, { color: ink }]}>{t.appealClosed}</Text>
                )}
            </Panel>
        </Motion>
    );
}

const styles = StyleSheet.create({
    line: { ...TYPE.body, color: COLOR.ink2 },
    muted: { ...TYPE.body, color: COLOR.muted },
    small: { ...TYPE.small, opacity: 0.9 },
    top: { gap: SPACE.sm, marginTop: SPACE.lg },
    section: { marginTop: SPACE.xl, marginBottom: SPACE.sm },
    notices: { gap: SPACE.md },
    notice: { padding: SPACE.lg, gap: SPACE.xs },
    noticeHead: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        gap: SPACE.sm,
    },
    noticeTitle: { ...TYPE.subheading, flex: 1 },
    noticeDate: { ...TYPE.caption, opacity: 0.75 },
    noticeBody: { ...TYPE.body, marginTop: SPACE.xs },
    appealState: { ...TYPE.bodyStrong, marginTop: SPACE.sm },
    appealOpen: { marginTop: SPACE.md, alignSelf: "flex-start" },
    appealForm: { gap: SPACE.md, marginTop: SPACE.md },
    field: { backgroundColor: COLOR.white, borderRadius: RADIUS.card, padding: SPACE.sm },
    rules: { marginTop: SPACE.xl, marginBottom: SPACE.xl, alignSelf: "flex-start" },
});
