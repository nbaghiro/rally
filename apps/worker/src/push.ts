// Push notifications through Expo's push service (product.md 4.2), and the scheduled ones the
// hourly job sends: streak at risk and daily ready at each player's chosen local hour, and the
// trial reminder two days before a trial ends. With the stand-ins on, messages go to the fakes'
// push sink on 9509 instead of Expo. Every push checks the player's setting for its category and,
// unless it is transactional, the two-a-day cap, and is logged in `pushes`.
import { PRODUCT } from "@rally/brand/product";
import { Settings } from "@rally/contract/account";
import {
    DAILY_PUSH_CAP,
    TRANSACTIONAL,
    type PushCategory,
    type PushData,
} from "@rally/contract/push";
import type { Driver } from "@rally/db/driver";
import { pushLog, recordPush, trialsEnding } from "@rally/db/money";
import { clearPushToken, devicesFor, playerById } from "@rally/db/players";
import { remindersAt } from "@rally/db/reminders";
import { localDate, startOfDate } from "@rally/rules/calendar";

import { iso } from "./clock.ts";
import { readConfig } from "./config.ts";
import type { Env } from "./env.ts";
import { streakFor } from "./progress.ts";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

/** A scheduled reminder isn't sent twice inside this window, so a repeated job run is harmless. */
const REPEAT_MS = 20 * 3_600_000;

const TRIAL_NOTICE_MS = 2 * 86_400_000;

export type Push = {
    playerId: string;
    category: PushCategory;
    title: string;
    body: string;
    /** The app path it opens, such as `/league` or `/challenge?id=…`. */
    path: string;
    /** Seconds Expo keeps trying; a challenge is useless after its minute. */
    ttl?: number;
};

export type PushOutcome = "sent" | "off" | "capped" | "repeat" | "no_device" | "failed";

/** The link a push opens: the app's scheme with the screen's path. */
export function pushLink(path: string): string {
    return `${PRODUCT.scheme}://${path.startsWith("/") ? path : `/${path}`}`;
}

function wanted(settings: Settings, category: PushCategory): boolean {
    const n = settings.notifications;
    switch (category) {
        case "challenge":
            return n.challenge;
        case "friend":
            return n.friend;
        case "streak":
            return n.streak;
        case "daily":
            return n.daily;
        case "leagueEnding":
            return n.leagueEnding;
        case "leagueResult":
            return n.leagueResult;
        case "report":
            return n.report;
        case "trial":
            return true;
    }
}

/** Challenges and friend requests are transactional, and the trial notice is a billing notice. */
function countsTowardCap(category: string): boolean {
    return category !== "trial" && !TRANSACTIONAL.some((c) => c === category);
}

type ExpoTicket = { status: "ok" | "error"; details?: { error?: string } };

async function deliver(
    env: Env,
    messages: { to: string; title: string; body: string; data: PushData; ttl?: number }[],
): Promise<ExpoTicket[]> {
    const standIns = readConfig(env).standIns;
    const url = standIns
        ? `${(env.FAKES_URL?.trim() || "http://localhost:9509").replace(/\/$/, "")}/push/--/api/v2/push/send`
        : EXPO_PUSH_URL;
    const token = env.EXPO_ACCESS_TOKEN?.trim();
    const response = await fetch(url, {
        method: "POST",
        headers: {
            accept: "application/json",
            "content-type": "application/json",
            ...(token && !standIns ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(
            messages.map((m) => ({
                to: m.to,
                title: m.title,
                body: m.body,
                data: m.data,
                sound: "default",
                priority: "high",
                ...(m.ttl ? { ttl: m.ttl } : {}),
            })),
        ),
    });
    if (!response.ok) throw new Error(`Expo push answered ${response.status}.`);
    const reply = (await response.json()) as { data?: ExpoTicket[] };
    return reply.data ?? [];
}

/**
 * Sends one push to every device of the player that has a token. Transactional categories
 * (challenges and friend requests) and the trial reminder skip the cap; the rest stop at two a
 * day in the player's local day.
 */
export async function sendPush(
    env: Env,
    db: Driver,
    push: Push,
    at: number,
    options: { once?: boolean } = {},
): Promise<PushOutcome> {
    const player = await playerById(db, push.playerId);
    if (!player || player.deletedAt || player.signedUpAt === null) return "off";
    const settings = Settings.parse(player.settings);
    if (!wanted(settings, push.category)) return "off";
    const devices = (await devicesFor(db, push.playerId)).filter((d) => d.pushToken !== null);
    if (devices.length === 0) return "no_device";
    const capped = countsTowardCap(push.category);
    if (capped || options.once) {
        const dayStart = startOfDate(localDate(at, player.timezone), player.timezone);
        const log = await pushLog(db, push.playerId, iso(Math.min(dayStart, at - REPEAT_MS)));
        const recent = (p: { category: string; sentAt: string }) =>
            p.category === push.category && Date.parse(p.sentAt) > at - REPEAT_MS;
        if (options.once && log.some(recent)) return "repeat";
        const counted = log.filter(
            (p) => Date.parse(p.sentAt) >= dayStart && countsTowardCap(p.category),
        );
        if (capped && counted.length >= DAILY_PUSH_CAP) return "capped";
    }
    const data: PushData = { category: push.category, url: pushLink(push.path) };
    let tickets: ExpoTicket[];
    try {
        tickets = await deliver(
            env,
            devices.map((d) => ({
                to: d.pushToken as string,
                title: push.title,
                body: push.body,
                data,
                ...(push.ttl ? { ttl: push.ttl } : {}),
            })),
        );
    } catch {
        return "failed";
    }
    const gone = devices.filter(
        (_, i) =>
            tickets[i]?.status === "error" && tickets[i]?.details?.error === "DeviceNotRegistered",
    );
    if (gone.length > 0) {
        await db.transaction(gone.map((d) => clearPushToken(d.id))).catch(() => undefined);
    }
    if (!tickets.some((t) => t.status === "ok")) return "failed";
    await db.query(recordPush(push.playerId, push.category, iso(at)));
    return "sent";
}

// The messages. Each one says what happened and opens the screen it is about.

export function challengePush(input: {
    to: string;
    from: string | null;
    mode: string;
    id: string;
    rated: boolean;
}): Push {
    const who = input.from ?? "A friend";
    return {
        playerId: input.to,
        category: "challenge",
        title: `${who} challenged you`,
        body: `${input.rated ? "A rated" : "An unrated"} ${MODE_NAMES[input.mode] ?? input.mode} duel. It expires in a minute.`,
        path: `/challenge?id=${encodeURIComponent(input.id)}`,
        ttl: 60,
    };
}

const MODE_NAMES: Record<string, string> = { sprint: "Sprint", reach: "Reach", recall: "Recall" };

export function friendRequestPush(to: string, from: string | null): Push {
    return {
        playerId: to,
        category: "friend",
        title: "New friend request",
        body: `${from ?? "Someone"} wants to be friends on ${PRODUCT.name}.`,
        path: "/friend-requests",
    };
}

export function friendAcceptedPush(to: string, by: string | null): Push {
    return {
        playerId: to,
        category: "friend",
        title: "Friend request accepted",
        body: `You and ${by ?? "your friend"} are now friends. Send a challenge when you're both free.`,
        path: by ? `/u/${encodeURIComponent(by)}` : "/friends",
    };
}

export function streakPush(playerId: string, days: number): Push {
    return {
        playerId,
        category: "streak",
        title: `Your ${days}-day streak is at risk`,
        body: "One rated duel or today's daily keeps it going.",
        path: "/streak",
    };
}

export function dailyPush(playerId: string, number: number): Push {
    return {
        playerId,
        category: "daily",
        title: `Daily ${number} is ready`,
        body: "One puzzle and five quick questions, the same for everyone today.",
        path: "/daily",
    };
}

export function reportPush(playerId: string): Push {
    return {
        playerId,
        category: "report",
        title: "Your report was reviewed",
        body: "Thanks for letting us know. Someone on our team has reviewed it.",
        path: "/fair-play",
    };
}

export function trialPush(playerId: string): Push {
    return {
        playerId,
        category: "trial",
        title: "Your Pro trial ends in 2 days",
        body: "Keep Pro or cancel in Settings, Subscription. Nothing changes until then.",
        path: "/settings/subscription",
    };
}

/**
 * The hourly reminders: streak at risk and daily ready for players whose chosen hour is now,
 * and the trial notice for trials ending in 48 to 49 hours. Returns a line for the job's steps.
 */
export async function scheduledPushes(
    env: Env,
    db: Driver,
    at: number,
    dailyNumberFor: (day: string) => number,
): Promise<string> {
    const counts = { streak: 0, daily: 0, trial: 0 };
    for (const reminder of await remindersAt(db, iso(at))) {
        if (reminder.streak && !reminder.playedToday) {
            const streak = await streakFor(db, reminder.playerId, reminder.timezone, at);
            if (streak.current > 0 && !streak.playedToday) {
                const sent = await sendPush(
                    env,
                    db,
                    streakPush(reminder.playerId, streak.current),
                    at,
                    { once: true },
                );
                if (sent === "sent") counts.streak += 1;
            }
        }
        if (reminder.daily && !reminder.dailyOpened) {
            const number = dailyNumberFor(reminder.today);
            const sent = await sendPush(env, db, dailyPush(reminder.playerId, number), at, {
                once: true,
            });
            if (sent === "sent") counts.daily += 1;
        }
    }
    const hour = 3_600_000;
    for (const trial of await trialsEnding(
        db,
        iso(at + TRIAL_NOTICE_MS),
        iso(at + TRIAL_NOTICE_MS + hour),
    )) {
        const sent = await sendPush(env, db, trialPush(trial.playerId), at, { once: true });
        if (sent === "sent") counts.trial += 1;
    }
    return `reminded ${counts.streak} streaks, ${counts.daily} dailies, ${counts.trial} trials`;
}
