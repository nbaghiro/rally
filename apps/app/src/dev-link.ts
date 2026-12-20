import { DEMO_ACCOUNTS } from "@rally/db/demo";

/**
 * Parses a development link, `rally:///dev?as=amara&open=/daily`, into the steps the dev screen
 * runs in order: who to be, what to set up (preferences, the clock, a cron job, Pro, a bot) and
 * which screen to open last. Maestro flows and the web e2e use these links to reach any state in
 * one step. Development builds only; the route is not there in store builds.
 */

export type DemoName = keyof typeof DEMO_ACCOUNTS;
export type BotAction = "queue" | "accept" | "challenge" | "room" | "idle";
export type Job = "hourly" | "ghosts" | "nightly" | "monthly";
export type ProEvent = "trial" | "buy" | "renew" | "cancel" | "billing" | "expire" | "refund";

export type BotRequest = {
    action: BotAction;
    mode?: "sprint" | "reach" | "recall";
    rated?: boolean;
    rating?: number;
    speedMs?: number;
    accuracy?: number;
    behaviour?: "normal" | "cheater" | "disconnector" | "resigner";
    acceptGhost?: boolean;
    rematch?: boolean;
    games?: number;
    to?: string;
    from?: string;
    code?: string;
};

export type ClockStep = { offsetMs: number } | { advanceMs: number } | { at: string };

export type DevPrefs = {
    reducedMotion?: "system" | "on" | "off";
    palette?: "orange" | "blue";
    hand?: "right" | "left";
    layout?: "phone" | "calculator";
    size?: "standard" | "large";
};

export type DevLink = {
    as: DemoName | "guest" | "out" | null;
    prefs: DevPrefs;
    clock: ClockStep | null;
    job: Job | null;
    pro: ProEvent | null;
    bot: BotRequest | null;
    open: string | null;
    /** Keys that weren't understood, shown on the dev screen so a typo isn't silent. */
    unknown: string[];
};

const DAY = 86_400_000;
const JOBS: readonly Job[] = ["hourly", "ghosts", "nightly", "monthly"];
const PRO: readonly ProEvent[] = ["trial", "buy", "renew", "cancel", "billing", "expire", "refund"];
const BOT_ACTIONS: readonly BotAction[] = ["queue", "accept", "challenge", "room", "idle"];
const MODES = ["sprint", "reach", "recall"] as const;
const BEHAVIOURS = ["normal", "cheater", "disconnector", "resigner"] as const;

function oneOf<T extends string>(value: string | undefined, options: readonly T[]): T | undefined {
    return options.find((option) => option === value);
}

function number(value: string | undefined): number | undefined {
    if (value === undefined || value.trim() === "") return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
}

function flag(value: string | undefined): boolean | undefined {
    if (value === undefined) return undefined;
    return value === "1" || value === "true" || value === "";
}

/** `reset`, `+1d`, `+2h`, `+30m`, or an ISO time. */
export function parseClock(value: string): ClockStep | null {
    if (value === "reset") return { offsetMs: 0 };
    const step = /^\+(\d+)([dhm])$/.exec(value);
    if (step) {
        const unit = step[2] === "d" ? DAY : step[2] === "h" ? 3_600_000 : 60_000;
        return { advanceMs: Number(step[1]) * unit };
    }
    return Number.isNaN(Date.parse(value)) ? null : { at: new Date(value).toISOString() };
}

const KNOWN = new Set([
    "as",
    "open",
    "clock",
    "job",
    "pro",
    "motion",
    "palette",
    "hand",
    "layout",
    "size",
    "bot",
    "mode",
    "rated",
    "rating",
    "speed",
    "accuracy",
    "behaviour",
    "ghost",
    "rematch",
    "games",
    "to",
    "from",
    "code",
]);

export function parseDevLink(params: Record<string, string | string[] | undefined>): DevLink {
    const get = (key: string): string | undefined => {
        const value = params[key];
        return Array.isArray(value) ? value[0] : value;
    };
    // Expo's own `__expo_` parameters ride along on the link for the development build.
    const unknown = Object.keys(params).filter(
        (key) => !KNOWN.has(key) && !key.startsWith("__expo_"),
    );

    const asValue = get("as");
    const as =
        asValue === "guest" || asValue === "out"
            ? asValue
            : asValue && asValue in DEMO_ACCOUNTS
              ? (asValue as DemoName)
              : null;
    if (asValue && as === null) unknown.push(`as=${asValue}`);

    const prefs: DevPrefs = {};
    const motion = oneOf(get("motion"), ["system", "on", "off"] as const);
    if (motion) prefs.reducedMotion = motion;
    const palette = oneOf(get("palette"), ["orange", "blue"] as const);
    if (palette) prefs.palette = palette;
    const hand = oneOf(get("hand"), ["right", "left"] as const);
    if (hand) prefs.hand = hand;
    const layout = oneOf(get("layout"), ["phone", "calculator"] as const);
    if (layout) prefs.layout = layout;
    const size = oneOf(get("size"), ["standard", "large"] as const);
    if (size) prefs.size = size;

    const clockValue = get("clock");
    const clock = clockValue ? parseClock(clockValue) : null;
    if (clockValue && !clock) unknown.push(`clock=${clockValue}`);

    const jobValue = get("job");
    const job = oneOf(jobValue, JOBS) ?? null;
    if (jobValue && !job) unknown.push(`job=${jobValue}`);

    const proValue = get("pro");
    const pro = oneOf(proValue, PRO) ?? null;
    if (proValue && !pro) unknown.push(`pro=${proValue}`);

    const botValue = get("bot");
    const action = oneOf(botValue, BOT_ACTIONS);
    if (botValue && !action) unknown.push(`bot=${botValue}`);
    let bot: BotRequest | null = null;
    if (action) {
        bot = { action };
        const mode = oneOf(get("mode"), MODES);
        if (mode) bot.mode = mode;
        const rated = flag(get("rated"));
        if (rated !== undefined) bot.rated = rated;
        const rating = number(get("rating"));
        if (rating !== undefined) bot.rating = rating;
        const speed = number(get("speed"));
        if (speed !== undefined) bot.speedMs = speed;
        const accuracy = number(get("accuracy"));
        if (accuracy !== undefined) bot.accuracy = accuracy;
        const behaviour = oneOf(get("behaviour"), BEHAVIOURS);
        if (behaviour) bot.behaviour = behaviour;
        const ghost = flag(get("ghost"));
        if (ghost !== undefined) bot.acceptGhost = ghost;
        const rematch = flag(get("rematch"));
        if (rematch !== undefined) bot.rematch = rematch;
        const games = number(get("games"));
        if (games !== undefined) bot.games = games;
        for (const key of ["to", "from", "code"] as const) {
            const value = get(key);
            if (value) bot[key] = value;
        }
    }

    const openValue = get("open");
    const open = openValue && openValue.startsWith("/") ? openValue : null;
    if (openValue && !open) unknown.push(`open=${openValue}`);

    return { as, prefs, clock, job, pro, bot, open, unknown };
}

/** The RevenueCat event the fakes send for each `pro=` value. */
export const PRO_EVENTS: Record<ProEvent, { type: string; trial?: boolean }> = {
    trial: { type: "INITIAL_PURCHASE", trial: true },
    buy: { type: "INITIAL_PURCHASE" },
    renew: { type: "RENEWAL" },
    cancel: { type: "CANCELLATION" },
    billing: { type: "BILLING_ISSUE" },
    expire: { type: "EXPIRATION" },
    refund: { type: "REFUND" },
};
