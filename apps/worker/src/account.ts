// The player's own account: sign-up with the age gate and username (product.md 1.4 and 5.2), the
// guest merge, `/v1/me`, usernames, and deletion (product.md 5.1): deactivated at once, and the
// nightly job deletes it 30 days later, our rows first, then Apple's tokens, then Neon's user.
import { Hono, type Context } from "hono";

import {
    Settings,
    type DeleteAccount,
    type DeleteAccountReply,
    type ExportReply,
    type Me,
    type MePatch,
    type SettingsPatch,
    type SignedUp,
    type SignUp,
    type UsernameCheck,
} from "@rally/contract/account";
import {
    DELETION_DAYS,
    deleteNeonUser,
    deletePlayers,
    dueDeletions,
    exportData,
    guestFirstDuel,
    mergeGuest,
    neonAppleTokens,
    neonMethods,
    requestDeletion,
    type FirstDuel,
} from "@rally/db/accounts";
import type { Driver, Statement } from "@rally/db/driver";
import type { z } from "zod";
import {
    expectNameFree,
    freeUsernames,
    isGuest,
    nextUsernameChange,
    playerById,
    rename,
    setCountry,
    setSettings,
    setTimezone,
    signUp,
    usernameState,
    type Player,
} from "@rally/db/players";
import { ageBand, bornDate, bornValid, teenPrivacyOpen } from "@rally/rules/age";
import { localDate } from "@rally/rules/calendar";
import { START, rateDuel } from "@rally/rules/glicko";
import { usernameCandidates, usernameProblem, usernameStem } from "@rally/rules/usernames";

import { ApiError, identify, parsed, type App } from "./api.ts";
import { revokeApple, webClientId, type AppleGrant } from "./apple.ts";
import type { Identity } from "./auth.ts";
import { iso, now } from "./clock.ts";
import { readConfig } from "./config.ts";
import { database } from "./database.ts";
import { deletionEmail, exportEmail, sendEmail, welcomeEmail } from "./email.ts";
import type { Env } from "./env.ts";
import { standInAppleTokens, standInMethods, standInSessionFor } from "./fakes.ts";
import { guestFrom, neonFor } from "./signin.ts";

const SUGGESTIONS = 3;

/** Who may challenge and find a 13 to 17-year-old until they're 16 (product.md 5.2). */
export const TEEN_PRIVACY = { challenges: "friends", findable: false } as const;

function deletesAt(player: Player): string | null {
    if (!player.deletedAt) return null;
    return new Date(Date.parse(player.deletedAt) + DELETION_DAYS * 86_400_000).toISOString();
}

async function methodsFor(env: Env, db: Driver, identity: Identity): Promise<Me["methods"]> {
    const providers = readConfig(env).standIns
        ? standInMethods(identity.playerId)
        : await neonMethods(db, identity.playerId);
    const methods = new Set<Me["methods"][number]>();
    if (identity.email) methods.add("email");
    for (const provider of providers) {
        if (provider === "google" || provider === "apple") methods.add(provider);
    }
    return [...methods];
}

export async function meFor(env: Env, db: Driver, identity: Identity, player: Player): Promise<Me> {
    const guest = isGuest(player);
    return {
        id: player.id,
        guest,
        username: player.username,
        email: guest ? null : (identity.email ?? null),
        methods: guest ? [] : await methodsFor(env, db, identity),
        born: player.born,
        country: player.country,
        timezone: player.timezone,
        settings: Settings.parse(player.settings),
        createdAt: player.createdAt,
        signedUpAt: player.signedUpAt,
        usernameChangeAt: guest ? null : await nextUsernameChange(db, player.id, iso()),
        countryChangeAt: null,
        deletesAt: deletesAt(player),
    };
}

/** Free names to offer, starting from a stem. */
export async function suggestUsernames(
    db: Driver,
    stem: string,
    playerId: string,
    count = SUGGESTIONS,
): Promise<string[]> {
    const candidates = usernameCandidates(usernameStem(stem), Math.random, 16);
    const free = await freeUsernames(db, candidates, playerId, iso());
    if (free.length >= count) return free.slice(0, count);
    const more = await freeUsernames(
        db,
        usernameCandidates("racer", Math.random, 16),
        playerId,
        iso(),
    );
    return [...free, ...more].slice(0, count);
}

/** Throws the error the app shows when a name can't be taken, with names to try instead. */
async function checkUsername(db: Driver, username: string, playerId: string): Promise<void> {
    const problem = usernameProblem(username);
    if (problem === "reserved")
        throw new ApiError("username_reserved", undefined, { field: "username" });
    if (problem) throw new ApiError("username_invalid", problem, { field: "username" });
    if ((await usernameState(db, username, playerId, iso())) !== "free") {
        throw new ApiError("username_taken", undefined, {
            field: "username",
            suggestions: await suggestUsernames(db, username, playerId),
        });
    }
}

async function takenAfterAll(db: Driver, error: unknown, username: string, playerId: string) {
    const text = String(error instanceof Error ? error.message : error);
    const code = (error as { code?: string } | null)?.code;
    if (text.includes("username held") || code === "23505") {
        throw new ApiError("username_taken", undefined, {
            field: "username",
            suggestions: await suggestUsernames(db, username, playerId),
        });
    }
    throw error;
}

/**
 * The guest's first Sprint ghost duel as a rated game for a new account: rated from the starting
 * rating against the recorded player's rating at the time, at ghost weight (half the change).
 */
async function firstDuelFor(db: Driver, guestId: string): Promise<FirstDuel | undefined> {
    const duel = await guestFirstDuel(db, guestId);
    if (!duel) return undefined;
    const endedAt = Date.parse(duel.endedAt);
    const rated = rateDuel({
        player: { rating: START, playedAt: endedAt },
        opponent: {
            rating: {
                rating: duel.ghostRating,
                deviation: duel.ghostDeviation,
                volatility: START.volatility,
            },
            playedAt: endedAt,
        },
        score: duel.result,
        ghost: true,
        now: endedAt,
    });
    return {
        matchId: duel.matchId,
        seat: duel.seat,
        rating: rated.before.rating,
        deviation: rated.before.deviation,
        ratingAfter: rated.after.rating,
        deviationAfter: rated.after.deviation,
        volatilityAfter: rated.after.volatility,
        endedAt: duel.endedAt,
    };
}

/** Removes an identity the age gate refused: Neon's delete-user, or the table when it refuses. */
async function removeIdentity(env: Env, db: Driver, session: string, playerId: string) {
    const deleted = await neonFor(env)
        .deleteUser(session)
        .catch(() => false);
    if (!deleted) await deleteNeonUser(db, playerId);
}

/**
 * Removes the Neon user once our rows are gone. Neon's delete-user needs a fresh session, which a
 * job doesn't have, so production deletes the row from `neon_auth."user"`; the stand-in has no
 * such table and hands the job a session for its own delete-user instead.
 */
async function removeNeonUser(env: Env, db: Driver, id: string, standIns: boolean) {
    if (!standIns) return deleteNeonUser(db, id).catch(() => false);
    const session = await standInSessionFor(id);
    if (!session) return false;
    return neonFor(env)
        .deleteUser(session)
        .catch(() => false);
}

function cfCountry(c: Context<App>): string | null {
    const country = (c.req.raw.cf as { country?: string } | undefined)?.country;
    return country && /^[A-Z]{2}$/.test(country) && country !== "XX" && country !== "T1"
        ? country
        : null;
}

function today(at: number, timezone: string): string {
    try {
        return localDate(at, timezone);
    } catch {
        throw new ApiError("bad_request", "Unknown timezone.", { field: "timezone" });
    }
}

/** Applies a settings change to stored settings, group by group. */
export function applySettings(current: Settings, patch: SettingsPatch): Settings {
    return Settings.parse({
        ...current,
        ...patch,
        keypad: { ...current.keypad, ...patch.keypad },
        privacy: { ...current.privacy, ...patch.privacy },
        notifications: { ...current.notifications, ...patch.notifications },
    });
}

export const account = new Hono<App>();

account.post("/v1/auth/sign-up", async (c) => {
    const me = await identify(c, "POST /v1/auth/sign-up");
    const input = await parsed<SignUp>(c, "POST /v1/auth/sign-up");
    const db = database(c.env);
    const at = now();
    const existing = await playerById(db, me.playerId);
    if (existing && !isGuest(existing)) {
        throw new ApiError("conflict", "This account already has a profile.");
    }
    const day = today(at, input.timezone);
    if (!bornValid(input.born, day)) {
        throw new ApiError("bad_request", "That birth month isn't possible.", { field: "born" });
    }
    const band = ageBand(input.born, day);
    if (band === "under13") {
        await removeIdentity(c.env, db, input.session, me.playerId);
        throw new ApiError("age_blocked");
    }
    await checkUsername(db, input.username, me.playerId);
    const guest = await guestFrom(c.env, input.guest, me.playerId);
    const guestRow = guest ? await playerById(db, guest) : null;
    const settings = Settings.parse(guestRow?.settings ?? existing?.settings ?? {});
    if (band === "teen") settings.privacy = { ...settings.privacy, ...TEEN_PRIVACY };
    const statements: Statement[] = [
        ...(guest ? mergeGuest(guest, me.playerId, await firstDuelFor(db, guest)) : []),
        expectNameFree(me.playerId, input.username, iso(at)),
        signUp({
            id: me.playerId,
            username: input.username,
            born: bornDate(input.born),
            country: input.country ?? cfCountry(c),
            timezone: input.timezone,
            at: iso(at),
        }),
        setSettings(me.playerId, settings),
        setTimezone(me.playerId, input.timezone),
    ];
    try {
        await db.transaction(statements);
    } catch (error) {
        await takenAfterAll(db, error, input.username, me.playerId);
    }
    const player = await playerById(db, me.playerId);
    if (!player) throw new ApiError("server_error", "The new player wasn't saved.");
    if (me.email) {
        const email = welcomeEmail({ to: me.email, username: input.username, playerId: player.id });
        c.executionCtx.waitUntil(sendEmail(c.env, email).catch(() => undefined));
    }
    return c.json<SignedUp>({ me: await meFor(c.env, db, me, player), merged: guest !== null });
});

account.get("/v1/me", async (c) => {
    const me = await identify(c, "GET /v1/me");
    const db = database(c.env);
    const player = await playerById(db, me.playerId);
    if (!player) throw new ApiError("not_found", "Finish signing up first.");
    if (player.deletedAt && !me.guest) throw new ApiError("account_deleted");
    return c.json<Me>(await meFor(c.env, db, me, player));
});

account.patch("/v1/me", async (c) => {
    const me = await identify(c, "PATCH /v1/me");
    const patch = await parsed<MePatch>(c, "PATCH /v1/me");
    const db = database(c.env);
    const player = await playerById(db, me.playerId);
    if (!player || isGuest(player)) throw new ApiError("not_found", "Finish signing up first.");
    if (player.deletedAt) throw new ApiError("account_deleted");
    const at = iso();
    const statements: Statement[] = [];
    if (patch.username && patch.username !== player.username) {
        const next = await nextUsernameChange(db, player.id, at);
        if (next) throw new ApiError("username_change_too_soon", undefined, { retryAt: next });
        await checkUsername(db, patch.username, player.id);
        statements.push(...rename(player.id, patch.username, at));
    }
    if (patch.timezone) {
        today(now(), patch.timezone);
        statements.push(setTimezone(player.id, patch.timezone));
    }
    if (patch.country) statements.push(setCountry(player.id, patch.country));
    if (patch.settings) {
        const privacy = patch.settings.privacy;
        const locked =
            player.born !== null &&
            ageBand(player.born, today(now(), player.timezone)) === "teen" &&
            !teenPrivacyOpen(player.born, today(now(), player.timezone));
        if (locked && (privacy?.challenges !== undefined || privacy?.findable !== undefined)) {
            throw new ApiError("forbidden", "These settings open at 16.", {
                field: "settings.privacy",
            });
        }
        const next = applySettings(Settings.parse(player.settings), patch.settings);
        statements.push(setSettings(player.id, next));
    }
    if (statements.length > 0) {
        try {
            await db.transaction(statements);
        } catch (error) {
            await takenAfterAll(db, error, patch.username ?? "", player.id);
        }
    }
    const updated = (await playerById(db, player.id)) ?? player;
    return c.json<Me>(await meFor(c.env, db, me, updated));
});

account.delete("/v1/me", async (c) => {
    const me = await identify(c, "DELETE /v1/me");
    const { session } = await parsed<z.infer<typeof DeleteAccount>>(c, "DELETE /v1/me");
    const db = database(c.env);
    const player = await playerById(db, me.playerId);
    if (!player) throw new ApiError("not_found");
    const at = iso();
    await db.query(requestDeletion(player.id, at));
    await neonFor(c.env)
        .signOutEverywhere(session)
        .catch(() => undefined);
    await c.env.PLAYER.getByName(player.id).deactivate();
    const reply: z.infer<typeof DeleteAccountReply> = {
        deletesAt: deletesAt({ ...player, deletedAt: player.deletedAt ?? at }) ?? at,
    };
    if (me.email) {
        const email = deletionEmail({
            to: me.email,
            deletesAt: reply.deletesAt,
            playerId: player.id,
        });
        c.executionCtx.waitUntil(sendEmail(c.env, email).catch(() => undefined));
    }
    return c.json(reply);
});

// The export is put together and emailed straight after the request; the app promises it within
// 72 hours, which leaves room for a retry by hand if the email fails.
account.post("/v1/me/export", async (c) => {
    const me = await identify(c, "POST /v1/me/export");
    await parsed(c, "POST /v1/me/export");
    const db = database(c.env);
    const player = await playerById(db, me.playerId);
    if (!player || isGuest(player)) throw new ApiError("not_found", "Finish signing up first.");
    if (player.deletedAt) throw new ApiError("account_deleted");
    if (!me.email) throw new ApiError("not_found", "This account has no email to send to.");
    const requestedAt = iso();
    const to = me.email;
    c.executionCtx.waitUntil(
        exportData(db, player.id)
            .then((data) =>
                sendEmail(
                    c.env,
                    exportEmail({
                        to,
                        username: player.username ?? "",
                        json: JSON.stringify(data, null, 2),
                        requestedAt,
                        playerId: player.id,
                    }),
                ),
            )
            .catch(() => undefined),
    );
    return c.json<z.infer<typeof ExportReply>>({ requestedAt });
});

account.get("/v1/usernames/suggest", async (c) => {
    const me = await identify(c, "GET /v1/usernames/suggest");
    const db = database(c.env);
    const [username] = await suggestUsernames(db, me.email ?? "racer", me.playerId, 1);
    if (!username) throw new ApiError("server_error", "No free username to suggest.");
    return c.json({ username });
});

account.get("/v1/usernames/:username", async (c) => {
    const me = await identify(c, "GET /v1/usernames/:username");
    const username = c.req.param("username");
    const db = database(c.env);
    const problem = usernameProblem(username);
    let reason: UsernameCheck["reason"] = null;
    if (problem === "reserved") reason = "reserved";
    else if (problem) reason = "invalid";
    else {
        const state = await usernameState(db, username, me.playerId, iso());
        if (state !== "free") reason = state;
    }
    const suggestions =
        reason === "taken" || reason === "held"
            ? await suggestUsernames(db, username, me.playerId)
            : [];
    return c.json<UsernameCheck>({ username, available: reason === null, reason, suggestions });
});

/**
 * The nightly part of deletion for accounts whose 30 days have passed: our rows go first, then
 * Apple's refresh tokens are revoked, then the Neon Auth user is removed and the Player object
 * forgets the player. Returns how many were deleted and how many vendor calls failed.
 */
export async function finishDeletions(
    env: Env,
    db: Driver,
    at: string,
): Promise<{ deleted: number; failed: number }> {
    const standIns = readConfig(env).standIns;
    let failed = 0;
    const ids = await dueDeletions(db, at);
    for (const id of ids) {
        const stub = env.PLAYER.getByName(id);
        const fromNeon = standIns ? standInAppleTokens(id) : await neonAppleTokens(db, id);
        const grants: AppleGrant[] = [
            ...(await stub.appleGrants()),
            ...fromNeon.map((refreshToken) => ({ refreshToken, clientId: webClientId(env) })),
        ];
        await db.transaction(deletePlayers([id]));
        for (const grant of grants) {
            await revokeApple(env, grant).catch(() => {
                failed += 1;
            });
        }
        if (!(await removeNeonUser(env, db, id, standIns))) failed += 1;
        await stub.forget();
    }
    return { deleted: ids.length, failed };
}
