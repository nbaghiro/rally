import { z } from "zod";

import { IsoTime } from "./protocol.ts";
import { Country, Mode, PlayerId, TimeZone, Username } from "./primitives.ts";

/** The signed-in player's own account: `/v1/me` and the routes that change it. */

const Clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const Keypad = {
    hand: z.enum(["right", "left"]),
    layout: z.enum(["phone", "calculator"]),
    size: z.enum(["standard", "large"]),
};
const Privacy = {
    challenges: z.enum(["everyone", "friends", "nobody"]),
    findable: z.boolean(),
    leaderboards: z.boolean(),
    analytics: z.boolean(),
};
const Notifications = {
    challenge: z.boolean(),
    friend: z.boolean(),
    streak: z.boolean(),
    streakAt: Clock,
    daily: z.boolean(),
    dailyAt: Clock,
    leagueEnding: z.boolean(),
    leagueResult: z.boolean(),
    report: z.boolean(),
};
const Choices = {
    reducedMotion: z.enum(["system", "on", "off"]),
    palette: z.enum(["orange", "blue"]),
    haptics: z.boolean(),
    sounds: z.boolean(),
    lastMode: Mode,
};

/**
 * `players.settings`. Every field has a default, so a row written by an older app version, or an
 * empty object for a new guest, still parses to complete settings.
 */
export const Settings = z.object({
    keypad: z
        .object({
            hand: Keypad.hand.default("right"),
            layout: Keypad.layout.default("phone"),
            size: Keypad.size.default("standard"),
        })
        .prefault({}),
    reducedMotion: Choices.reducedMotion.default("system"),
    palette: Choices.palette.default("orange"),
    haptics: Choices.haptics.default(true),
    sounds: Choices.sounds.default(true),
    privacy: z
        .object({
            challenges: Privacy.challenges.default("everyone"),
            findable: Privacy.findable.default(true),
            leaderboards: Privacy.leaderboards.default(true),
            analytics: Privacy.analytics.default(true),
        })
        .prefault({}),
    notifications: z
        .object({
            challenge: Notifications.challenge.default(true),
            friend: Notifications.friend.default(true),
            streak: Notifications.streak.default(false),
            streakAt: Notifications.streakAt.default("20:00"),
            daily: Notifications.daily.default(false),
            dailyAt: Notifications.dailyAt.default("09:00"),
            leagueEnding: Notifications.leagueEnding.default(true),
            leagueResult: Notifications.leagueResult.default(true),
            report: Notifications.report.default(true),
        })
        .prefault({}),
    lastMode: Choices.lastMode.default("sprint"),
});
export type Settings = z.infer<typeof Settings>;

/** A partial change to settings; nested groups merge field by field, and nothing is defaulted. */
export const SettingsPatch = z
    .object({
        keypad: z.object(Keypad).partial().strict(),
        privacy: z.object(Privacy).partial().strict(),
        notifications: z.object(Notifications).partial().strict(),
        ...Choices,
    })
    .partial()
    .strict();
export type SettingsPatch = z.infer<typeof SettingsPatch>;

export const SignInMethod = z.enum(["email", "google", "apple"]);

/** `GET /v1/me`. */
export const Me = z.object({
    id: PlayerId,
    guest: z.boolean(),
    username: Username.nullable(),
    /** From the Neon session; null for guests. */
    email: z.string().nullable(),
    methods: z.array(SignInMethod),
    /** First day of the birth month. */
    born: z.iso.date().nullable(),
    country: Country.nullable(),
    timezone: TimeZone,
    settings: Settings,
    createdAt: IsoTime,
    signedUpAt: IsoTime.nullable(),
    /** When the username or country may next change, if not now. */
    usernameChangeAt: IsoTime.nullable(),
    countryChangeAt: IsoTime.nullable(),
    /** Set while a deletion is pending; signing in again within 30 days cancels it. */
    deletesAt: IsoTime.nullable(),
});
export type Me = z.infer<typeof Me>;

/** `PATCH /v1/me`. The birth month is set once, at sign-up. */
export const MePatch = z
    .object({
        username: Username.optional(),
        country: Country.optional(),
        timezone: TimeZone.optional(),
        settings: SettingsPatch.optional(),
    })
    .refine((patch) => Object.values(patch).some((value) => value !== undefined), {
        message: "Nothing to change",
    });
export type MePatch = z.infer<typeof MePatch>;

/** `GET /v1/usernames/:username`: whether a name is free, with suggestions when it isn't. */
export const UsernameCheck = z.object({
    username: z.string(),
    available: z.boolean(),
    reason: z.enum(["taken", "reserved", "invalid", "held"]).nullable(),
    suggestions: z.array(Username).max(5),
});
export type UsernameCheck = z.infer<typeof UsernameCheck>;

/** `GET /v1/usernames/suggest`: a free name to prefill at sign-up. */
export const UsernameSuggestion = z.object({ username: Username });

/**
 * `POST /v1/auth/sign-up`: the age gate and the username after a new account's first sign-in. The
 * session token lets the Worker remove the identity again when the age gate refuses it, and the
 * guest JWT, when the device holds one, moves the guest's rows into the account.
 */
export const SignUp = z.object({
    session: z.string().min(16),
    /** Year and month only, `YYYY-MM`. */
    born: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    username: Username,
    timezone: TimeZone,
    country: Country.nullable().default(null),
    guest: z.string().min(20).optional(),
});
export type SignUp = z.infer<typeof SignUp>;

export const SignedUp = z.object({ me: Me, merged: z.boolean() });
export type SignedUp = z.infer<typeof SignedUp>;

/**
 * `DELETE /v1/me`: deactivates at once and deletes after 30 days. The session token signs the
 * account out on every device.
 */
export const DeleteAccount = z.object({
    confirm: z.literal(true),
    session: z.string().min(16),
});
export const DeleteAccountReply = z.object({ deletesAt: IsoTime });

/** `POST /v1/me/export`: the JSON export is emailed within 72 hours. */
export const ExportReply = z.object({ requestedAt: IsoTime });
