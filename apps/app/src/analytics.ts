import { AppState } from "react-native";

import type { AppEvent, EventName } from "@rally/contract/events";
import type { StreakView } from "@rally/contract/profile";

import { api, credentials } from "./api.ts";
import { KEY, read, write } from "./device.ts";
import { currentPrefs } from "./prefs.ts";
import { ageBlocked } from "./session.ts";
import { streakChange, type StreakSeen } from "./streak-change.ts";

/**
 * First-party analytics (product.md 6.3): the app batches the events the contract names and posts
 * them to `/v1/events`. Nothing is queued or sent while the player has analytics off in Settings,
 * and a device that failed the age gate sends none. Gameplay facts are never events; they are
 * queries over matches and seats on the server. Events wait on the device while there's no
 * connection or no guest or account yet, up to a cap, and are sent in the order they happened.
 */

type Props = AppEvent["props"];

const BATCH = 20;
const FLUSH_MS = 10_000;
const CAP = 200;

let queue: AppEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let sending: Promise<void> | null = null;
let blocked = false;

function enabled(): boolean {
    return currentPrefs().privacy.analytics && !blocked;
}

/** Reads events left from the last run and starts sending when the app goes to the background. */
export async function startAnalytics(): Promise<void> {
    blocked = await ageBlocked();
    const saved = await read(KEY.events);
    if (saved && enabled()) {
        try {
            const parsed = JSON.parse(saved) as AppEvent[];
            queue = [...parsed, ...queue].slice(-CAP);
        } catch {
            queue = [];
        }
    }
    await write(KEY.events, null);
    AppState.addEventListener("change", (next) => {
        if (next !== "active") flush().catch(() => undefined);
    });
}

function schedule() {
    if (timer) return;
    timer = setTimeout(() => {
        timer = null;
        flush().catch(() => undefined);
    }, FLUSH_MS);
}

/** Records one event. Properties are flat: strings, numbers, booleans or null. */
export function track(name: EventName, props: Props = {}): void {
    if (!enabled()) return;
    queue = [...queue, { name, props, at: new Date().toISOString() }].slice(-CAP);
    if (queue.length >= BATCH) flush().catch(() => undefined);
    else schedule();
}

/** Sends what's queued. Without a guest or account yet, or offline, the events wait. */
export function flush(): Promise<void> {
    sending ??= (async () => {
        try {
            blocked = await ageBlocked();
            if (!enabled()) {
                queue = [];
                await write(KEY.events, null);
                return;
            }
            while (queue.length > 0 && credentials() !== null) {
                const batch = queue.slice(0, 100);
                await api("POST /v1/events", { body: { events: batch } });
                queue = queue.slice(batch.length);
            }
            await write(KEY.events, queue.length > 0 ? JSON.stringify(queue) : null);
        } catch {
            await write(KEY.events, JSON.stringify(queue)).catch(() => undefined);
        } finally {
            sending = null;
        }
    })();
    return sending;
}

/** Turning analytics off drops anything not yet sent. */
export async function analyticsTurnedOff(): Promise<void> {
    queue = [];
    if (timer) clearTimeout(timer);
    timer = null;
    await write(KEY.events, null);
}

/**
 * The first duel this install starts and then finishes. The device remembers how far it got, so
 * each is sent once.
 */
export async function trackFirstDuel(stage: "started" | "finished", props: Props): Promise<void> {
    const reached = await read(KEY.firstDuel);
    if (stage === "started" ? reached !== null : reached !== "started") return;
    await write(KEY.firstDuel, stage);
    track(stage === "started" ? "first_duel_started" : "first_duel_finished", props);
}

/** Compares the streak the server sent with the last one seen here: freezes used, streaks lost. */
export async function trackStreak(streak: StreakView): Promise<void> {
    let seen: StreakSeen | null;
    try {
        seen = JSON.parse((await read(KEY.streakSeen)) ?? "null") as StreakSeen | null;
    } catch {
        seen = null;
    }
    const change = streakChange(seen, streak);
    for (const day of change.used) track("freeze_used", { day, streak: streak.current });
    if (change.lost !== null) track("streak_lost", { length: change.lost });
    await write(KEY.streakSeen, JSON.stringify(change.seen));
}
