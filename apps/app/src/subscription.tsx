import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, View } from "react-native";

import type { ProView } from "@rally/contract/purchases";

import { track } from "./analytics.ts";
import { copy } from "./copy.ts";
import { SITE } from "./deep-link.ts";
import { Motion } from "./motion.tsx";
import { longDate, ProBanner, storeName } from "./pro-card.tsx";
import { fetchPro, purchases, type Offer, type Plan } from "./purchase.ts";
import { useSession } from "./session.ts";
import { Text } from "./text.tsx";
import {
    Button,
    COLOR,
    FONT,
    Label,
    Notice,
    Num,
    Panel,
    RADIUS,
    Screen,
    Skeleton,
    SPACE,
    Tag,
    TYPE,
    useYou,
    overhang,
} from "./ui.tsx";

const t = copy.subscription;
const TRIAL_DAYS = 7;

type Message = { text: string; tone: "info" | "problem" } | null;

function statusTitle(pro: ProView): string | null {
    if (!pro.expiresAt) return null;
    const date = longDate(pro.expiresAt);
    switch (pro.status) {
        case "trial":
            return t.status.trial(date);
        case "active":
            return t.status.active(date);
        case "cancelled":
            return t.status.cancelled(date);
        case "grace":
            return t.status.grace(date);
        case "ended":
            return t.status.ended(date);
        default:
            return null;
    }
}

function statusLine(pro: ProView): string | null {
    switch (pro.status) {
        case "trial":
            return pro.expiresAt ? t.statusLine.trial(longDate(pro.expiresAt), storeName()) : null;
        case "active":
            return t.statusLine.active;
        case "cancelled":
            return t.statusLine.cancelled;
        case "grace":
            return t.statusLine.grace(storeName());
        case "ended":
            return t.statusLine.ended;
        default:
            return null;
    }
}

/** A monthly figure for the yearly plan, from the store's price string, when it parses cleanly. */
function monthlyOf(price: string): string | null {
    const match = /^(\D*)([\d.,]+)(\D*)$/.exec(price.trim());
    if (!match) return null;
    const [, before = "", digits = "", after = ""] = match;
    const value = Number(digits.replace(/,/g, ""));
    if (!Number.isFinite(value) || value <= 0 || /,\d{2}$/.test(digits)) return null;
    return `${before}${(Math.floor((value / 12) * 100) / 100).toFixed(2)}${after}`;
}

function chargeDate(): string {
    return longDate(new Date(Date.now() + TRIAL_DAYS * 86_400_000).toISOString());
}

/**
 * Subscription (product.md 5.5): the player's Pro state from the Worker, the plans at the store's
 * own prices, the trial terms with the charge date before anything is bought, buying and restoring
 * through purchase.ts, managing the plan in the store, and the terms and privacy links.
 */
export function Subscription() {
    const router = useRouter();
    const session = useSession();
    const signedIn = session.status === "in";
    const [pro, setPro] = useState<ProView | null>(null);
    const [loaded, setLoaded] = useState(false);
    const [offers, setOffers] = useState<Offer[] | null>(null);
    const [offersFailed, setOffersFailed] = useState(false);
    const [plan, setPlan] = useState<Plan>("yearly");
    const [busy, setBusy] = useState<"buy" | "restore" | null>(null);
    const [message, setMessage] = useState<Message>(null);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (!signedIn) return;
        let live = true;
        fetchPro()
            .then((next) => {
                if (!live) return;
                setPro(next);
                setLoaded(true);
            })
            .catch(() => {
                if (live) setLoaded(true);
            });
        return () => {
            live = false;
        };
    }, [signedIn, attempt]);

    useEffect(() => {
        if (!signedIn || purchases.kind === "unavailable") return;
        let live = true;
        purchases
            .offers()
            .then((next) => {
                if (!live) return;
                setOffers(next);
                setOffersFailed(next.length === 0);
            })
            .catch(() => {
                if (live) setOffersFailed(true);
            });
        return () => {
            live = false;
        };
    }, [signedIn, attempt]);

    const refresh = async (expectPro: boolean) => {
        for (let tries = 0; tries < (expectPro ? 8 : 1); tries++) {
            const next = await fetchPro();
            if (next) setPro(next);
            if (!expectPro || next?.pro) return next?.pro ?? false;
            await new Promise((resolve) => setTimeout(resolve, 800));
        }
        return false;
    };

    if (!signedIn) {
        return (
            <Screen title={t.title} back padded testID="subscription-screen">
                <Text style={styles.body}>{t.guest}</Text>
                <View style={styles.gapTop}>
                    <Button
                        label={t.save}
                        size="md"
                        onPress={() => router.push("/save")}
                        testID="subscription-save"
                    />
                </View>
            </Screen>
        );
    }

    const hasPro = pro?.pro ?? false;
    const showPlans = !hasPro && purchases.kind !== "unavailable";
    const trial = pro?.trialAvailable ?? true;
    const chosen = offers?.find((offer) => offer.plan === plan) ?? offers?.[0] ?? null;
    const withTrial = !!chosen && chosen.trial && trial;
    const manage = purchases.manageUrl();

    const buy = async () => {
        if (!chosen) return;
        setBusy("buy");
        setMessage(null);
        try {
            const result = await purchases.buy(chosen.plan, withTrial);
            if (result === "cancelled") return;
            if (result === "failed") {
                setMessage({ text: t.failed, tone: "problem" });
                return;
            }
            track(withTrial ? "trial_started" : "subscribed", { plan: chosen.plan });
            const on = await refresh(true);
            setMessage({ text: on ? t.bought : t.waiting, tone: "info" });
        } catch {
            setMessage({ text: t.failed, tone: "problem" });
        } finally {
            setBusy(null);
        }
    };

    const restore = async () => {
        setBusy("restore");
        setMessage(null);
        try {
            const found = await purchases.restore();
            const on = found ? await refresh(true) : await refresh(false);
            setMessage(
                on || found
                    ? { text: on ? t.restored : t.waiting, tone: "info" }
                    : { text: t.restoreNone, tone: "info" },
            );
        } catch {
            setMessage({ text: t.restoreFailed, tone: "problem" });
        } finally {
            setBusy(null);
        }
    };

    return (
        <Screen title={t.title} back testID="subscription-screen">
            <ProBanner />
            <View style={styles.pad}>
                {!loaded ? (
                    <Skeleton height={150} radius={RADIUS.panel} />
                ) : pro === null ? (
                    <View style={styles.gap}>
                        <Notice tone="info" text={t.loadFailed} />
                        <Button
                            kind="outline"
                            size="md"
                            label={t.retry}
                            onPress={() => setAttempt((n) => n + 1)}
                            testID="subscription-retry"
                        />
                    </View>
                ) : (
                    <Status pro={pro} />
                )}

                <View style={styles.section}>
                    <Label>{t.adds}</Label>
                    <View style={styles.features}>
                        {t.features.map((feature) => (
                            <Feature key={feature} text={feature} />
                        ))}
                    </View>
                    <Text style={styles.note}>{t.fair}</Text>
                </View>

                {Platform.OS === "web" && !hasPro ? (
                    <Notice tone="info" text={t.web} />
                ) : purchases.kind === "unavailable" && !hasPro ? (
                    <Notice tone="info" text={t.unavailable} />
                ) : null}

                {showPlans && loaded ? (
                    <View style={styles.section} testID="subscription-plans">
                        <Label>{t.plans}</Label>
                        {offers === null && !offersFailed ? (
                            <View style={styles.plans}>
                                <Skeleton height={112} radius={RADIUS.panel} style={styles.flex} />
                                <Skeleton height={112} radius={RADIUS.panel} style={styles.flex} />
                            </View>
                        ) : offersFailed || !offers ? (
                            <View style={styles.gap}>
                                <Notice tone="problem" text={t.pricesFailed} />
                                <Button
                                    kind="outline"
                                    size="md"
                                    label={t.retry}
                                    onPress={() => {
                                        setOffersFailed(false);
                                        setOffers(null);
                                        setAttempt((n) => n + 1);
                                    }}
                                />
                            </View>
                        ) : (
                            <>
                                <View style={styles.plans} accessibilityRole="radiogroup">
                                    {(["yearly", "monthly"] as const).map((key) => {
                                        const offer = offers.find((o) => o.plan === key);
                                        return offer ? (
                                            <PlanTile
                                                key={key}
                                                offer={offer}
                                                selected={chosen?.plan === key}
                                                trial={offer.trial && trial}
                                                onPress={() => setPlan(key)}
                                            />
                                        ) : null;
                                    })}
                                </View>
                                {chosen ? (
                                    <Text style={styles.terms} testID="subscription-terms">
                                        {withTrial
                                            ? t.trialTerms(
                                                  chosen.price,
                                                  t.per[chosen.plan],
                                                  chargeDate(),
                                                  storeName(),
                                              )
                                            : t.terms(
                                                  chosen.price,
                                                  t.per[chosen.plan],
                                                  storeName(),
                                              )}
                                    </Text>
                                ) : null}
                                <Button
                                    label={withTrial ? t.startTrial : t.subscribe}
                                    busy={busy === "buy"}
                                    disabled={busy !== null || !chosen}
                                    onPress={() => {
                                        buy().catch(() => undefined);
                                    }}
                                    testID="subscription-buy"
                                />
                                {purchases.kind === "stub" ? (
                                    <Text style={styles.note}>{t.stub}</Text>
                                ) : null}
                            </>
                        )}
                    </View>
                ) : null}

                {message ? (
                    <View style={styles.gapTop}>
                        <Notice tone={message.tone} text={message.text} />
                    </View>
                ) : null}

                <View style={styles.section}>
                    {purchases.kind !== "unavailable" ? (
                        <Button
                            kind="outline"
                            size="md"
                            label={busy === "restore" ? t.restoring : t.restore}
                            busy={busy === "restore"}
                            disabled={busy !== null}
                            onPress={() => {
                                restore().catch(() => undefined);
                            }}
                            testID="subscription-restore"
                        />
                    ) : null}
                    {hasPro && manage ? (
                        <Button
                            kind="outline"
                            size="md"
                            label={Platform.OS === "android" ? t.manage.android : t.manage.ios}
                            onPress={() => {
                                Linking.openURL(manage).catch(() => undefined);
                            }}
                            testID="subscription-manage"
                        />
                    ) : null}
                    <Text style={styles.note}>{t.account}</Text>
                </View>

                <View style={styles.links}>
                    <LinkText label={t.termsLink} path="/terms" />
                    <Text style={styles.dot}>·</Text>
                    <LinkText label={t.privacyLink} path="/privacy" />
                </View>
            </View>
        </Screen>
    );
}

function Status({ pro }: { pro: ProView }) {
    const title = statusTitle(pro);
    const line = statusLine(pro);
    const on = pro.pro;
    return (
        <Motion name="flip" distance={12}>
            <Panel
                tone={on ? "you" : "outline"}
                drift={on}
                style={styles.status}
                testID="subscription-status"
            >
                <Text style={[styles.statusName, { color: on ? COLOR.white : COLOR.ink }]}>
                    {on || pro.status === "ended" ? t.pro : t.free}
                </Text>
                {title ? (
                    <Text
                        style={[styles.statusTitle, { color: on ? COLOR.white : COLOR.ink }]}
                        testID="subscription-status-title"
                    >
                        {title}
                    </Text>
                ) : null}
                <Text style={[styles.statusLine, { color: on ? COLOR.white : COLOR.ink2 }]}>
                    {line ?? t.freeLine}
                </Text>
            </Panel>
        </Motion>
    );
}

function Feature({ text }: { text: string }) {
    const you = useYou();
    return (
        <View style={styles.feature}>
            <View style={[styles.bullet, { backgroundColor: you.you }]} />
            <Text style={styles.featureText}>{text}</Text>
        </View>
    );
}

function PlanTile({
    offer,
    selected,
    trial,
    onPress,
}: {
    offer: Offer;
    selected: boolean;
    trial: boolean;
    onPress: () => void;
}) {
    const you = useYou();
    const monthly = offer.plan === "yearly" ? monthlyOf(offer.price) : null;
    const ink = selected ? COLOR.white : COLOR.ink;
    return (
        <Pressable
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={`${t.plan[offer.plan]}, ${offer.price} ${t.per[offer.plan]}`}
            onPress={onPress}
            style={({ pressed }) => [
                styles.plan,
                selected ? { backgroundColor: you.you, borderColor: you.you } : null,
                pressed && styles.pressed,
            ]}
            testID={`subscription-plan-${offer.plan}`}
        >
            <View style={styles.planHead}>
                <Text style={[styles.planName, { color: ink }]}>{t.plan[offer.plan]}</Text>
                {trial ? <Tag label={t.trialTag} tone={selected ? "ink" : "wash"} /> : null}
            </View>
            <Num size={30} color={ink} style={styles.planPrice}>
                {offer.price}
            </Num>
            <Text style={[styles.planPer, { color: ink }]}>
                {monthly ? t.perMonth(monthly) : t.per[offer.plan]}
            </Text>
        </Pressable>
    );
}

function LinkText({ label, path }: { label: string; path: string }) {
    return (
        <Pressable
            accessibilityRole="link"
            onPress={() => {
                Linking.openURL(`${SITE}${path}`).catch(() => undefined);
            }}
            hitSlop={8}
            testID={`subscription-link-${path.slice(1)}`}
        >
            <Text style={styles.link}>{label}</Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    pad: { paddingHorizontal: 16, paddingBottom: SPACE.xxl, gap: SPACE.lg },
    gap: { gap: SPACE.sm },
    gapTop: { marginTop: SPACE.sm },
    flex: { flex: 1 },
    body: { ...TYPE.body, color: COLOR.ink2 },
    note: { ...TYPE.small, color: COLOR.muted },
    section: { gap: SPACE.md },
    status: { padding: SPACE.lg, gap: SPACE.xs, minHeight: 130 },
    statusName: {
        fontFamily: FONT.display900,
        fontSize: 30,
        letterSpacing: -1.2,
        lineHeight: 34,
        ...overhang(30),
    },
    statusTitle: { ...TYPE.bodyStrong, marginTop: SPACE.xs },
    statusLine: { ...TYPE.body },
    features: { gap: SPACE.sm },
    feature: { flexDirection: "row", gap: SPACE.md, alignItems: "flex-start" },
    bullet: {
        width: 14,
        height: 8,
        marginTop: 7,
        borderRadius: 1,
        transform: [{ skewX: "-24deg" }],
    },
    featureText: { ...TYPE.body, color: COLOR.ink, flex: 1 },
    plans: { flexDirection: "row", gap: SPACE.sm },
    plan: {
        flex: 1,
        minHeight: 112,
        borderRadius: RADIUS.panel,
        borderWidth: 2,
        borderColor: COLOR.ink,
        padding: SPACE.md,
        backgroundColor: COLOR.white,
    },
    planHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    planName: { ...TYPE.bodyStrong },
    planPrice: { marginTop: SPACE.sm },
    planPer: { ...TYPE.small, opacity: 0.85 },
    pressed: { transform: [{ translateY: 2 }] },
    terms: { ...TYPE.small, color: COLOR.ink2 },
    links: { flexDirection: "row", gap: SPACE.sm, alignItems: "center", justifyContent: "center" },
    link: { ...TYPE.small, color: COLOR.ink, textDecorationLine: "underline" },
    dot: { ...TYPE.small, color: COLOR.muted },
});
