import { afterEach, describe, expect, it } from "vitest";

import { pickGhost } from "@rally/db/ghosts";
import { matchId, matchWrite } from "@rally/db/matches";
import { playerById } from "@rally/db/players";

import { FAKES, advance, call, env, freshEmail, resetClock } from "./client.workerd.ts";
import { database } from "./database.ts";

type Session = { jwt: string; session: string; playerId: string; needsProfile: boolean };
type Me = {
    id: string;
    guest: boolean;
    username: string | null;
    email: string | null;
    methods: string[];
    born: string | null;
    settings: { privacy: { challenges: string; findable: boolean } };
    usernameChangeAt: string | null;
    deletesAt: string | null;
};
type ErrorReply = { error: { code: string; suggestions?: string[]; retryAt?: string } };

afterEach(() => resetClock());

async function signIn(email: string, guest?: string): Promise<Session> {
    await call("POST", "/v1/auth/email/start", { body: { email } });
    const reply = await call("POST", "/v1/auth/email/verify", {
        body: { email, code: "000000", ...(guest ? { guest } : {}) },
    });
    return (await reply.json()) as Session;
}

function name(prefix: string): string {
    return `${prefix}_${crypto.randomUUID().slice(0, 6)}`;
}

async function signUp(
    session: Session,
    input: { born?: string; username?: string; guest?: string; timezone?: string } = {},
): Promise<Response> {
    return call("POST", "/v1/auth/sign-up", {
        jwt: session.jwt,
        body: {
            session: session.session,
            born: input.born ?? "1994-03",
            username: input.username ?? name("racer"),
            timezone: input.timezone ?? "Europe/London",
            ...(input.guest ? { guest: input.guest } : {}),
        },
    });
}

async function newAccount(label: string, born = "1994-03") {
    const session = await signIn(freshEmail(label));
    const username = name(label.slice(0, 8));
    const reply = await signUp(session, { born, username });
    expect(reply.status).toBe(200);
    return { session, username };
}

/** A guest with one unrated Sprint ghost duel against the test pool's recorded player. */
async function guestWithGhostDuel(): Promise<{ jwt: string; playerId: string; match: string }> {
    const guest = (await (await call("POST", "/v1/auth/guest", { body: {} })).json()) as {
        jwt: string;
        playerId: string;
    };
    const db = database(env);
    const ghost = await pickGhost(db, {
        mode: "sprint",
        rating: 1400,
        seekerId: guest.playerId,
        range: 1000,
    });
    if (!ghost) throw new Error("The test database has no ghost.");
    const id = matchId();
    const at = Date.now() - 60_000;
    const answers = (times: number[]) =>
        times.map((ms, idx) => ({ idx, template: 1, ms, wrong: 0, value: null }));
    await db.transaction(
        matchWrite({
            id,
            mode: "sprint",
            kind: "ghost",
            rated: false,
            seed: 7,
            generator: 1,
            settings: { band: 1000 },
            room: null,
            colo: "local",
            startedAt: new Date(at - 90_000).toISOString(),
            endedAt: new Date(at).toISOString(),
            ending: "finished",
            seats: [
                {
                    seat: 0,
                    playerId: guest.playerId,
                    ghost: null,
                    result: 1,
                    rating: null,
                    deviation: null,
                    ratingAfter: null,
                    deviationAfter: null,
                    volatilityAfter: null,
                    suspicion: null,
                    answers: answers([900, 950, 1000]),
                },
                {
                    seat: 1,
                    playerId: null,
                    ghost: { matchId: ghost.matchId, seat: ghost.seat },
                    result: 0,
                    rating: null,
                    deviation: null,
                    ratingAfter: null,
                    deviationAfter: null,
                    volatilityAfter: null,
                    suspicion: null,
                    answers: answers([1200, 1300]),
                },
            ],
            ratings: [],
            days: [],
        }),
    );
    return { ...guest, match: id };
}

describe("sign-up", () => {
    it("asks for a profile once, then signs straight in", async () => {
        const email = freshEmail("profile");
        const first = await signIn(email);
        expect(first.needsProfile).toBe(true);
        const missing = await call("GET", "/v1/me", { jwt: first.jwt });
        expect(missing.status).toBe(404);
        const username = name("amara");
        const reply = await signUp(first, { username });
        const { me, merged } = (await reply.json()) as { me: Me; merged: boolean };
        expect(merged).toBe(false);
        expect(me).toMatchObject({
            id: first.playerId,
            guest: false,
            username,
            email,
            methods: ["email"],
            born: "1994-03-01",
        });
        expect(me.settings.privacy).toMatchObject({ challenges: "everyone", findable: true });
        const again = await signIn(email);
        expect(again).toMatchObject({ playerId: first.playerId, needsProfile: false });
        const twice = await signUp(again);
        expect(twice.status).toBe(409);
    });

    it("makes a guest's ghost duel the new account's first rated Sprint game", async () => {
        const guest = await guestWithGhostDuel();
        const session = await signIn(freshEmail("saver"), guest.jwt);
        expect(session.needsProfile).toBe(true);
        const reply = await signUp(session, { guest: guest.jwt });
        expect(reply.status).toBe(200);
        expect(((await reply.json()) as { merged: boolean }).merged).toBe(true);
        const db = database(env);
        expect(await playerById(db, guest.playerId)).toBeNull();
        const { rows } = await db.query({
            text: `select s.player_id, s.rating, s.rating_after, m.rated, r.rating as current
                from seats s join matches m on m.id = s.match_id
                left join ratings r on r.player_id = s.player_id and r.mode = 'sprint'
                where s.match_id = $1 and s.seat = 0`,
            values: [guest.match],
        });
        const row = rows[0] as Record<string, unknown>;
        expect(row.player_id).toBe(session.playerId);
        expect(row.rated).toBe(true);
        expect(row.rating).toBe(1200);
        expect(Number(row.rating_after)).toBeGreaterThan(1200);
        expect(row.current).toBe(row.rating_after);
    });

    it("merges a guest into an existing account without touching its rating", async () => {
        const { session } = await newAccount("existing");
        const guest = await guestWithGhostDuel();
        const email = (await (await call("GET", "/v1/me", { jwt: session.jwt })).json()) as Me;
        const again = await signIn(email.email ?? "", guest.jwt);
        expect(again).toMatchObject({ needsProfile: false, merged: true });
        const { rows } = await database(env).query({
            text: `select s.player_id, m.rated,
                    (select count(*) from ratings where player_id = $2)::integer as ratings
                from seats s join matches m on m.id = s.match_id
                where s.match_id = $1 and s.seat = 0`,
            values: [guest.match, session.playerId],
        });
        expect(rows[0]).toEqual({ player_id: session.playerId, rated: false, ratings: 0 });
    });

    it("blocks under-13s and removes the identity they made", async () => {
        const email = freshEmail("young");
        const session = await signIn(email);
        const reply = await signUp(session, { born: "2015-06" });
        expect(reply.status).toBe(403);
        expect(((await reply.json()) as ErrorReply).error.code).toBe("age_blocked");
        const refresh = await call("POST", "/v1/auth/refresh", {
            body: { session: session.session },
        });
        expect(refresh.status).toBe(401);
        expect(await playerById(database(env), session.playerId)).toBeNull();
        const later = await signIn(email);
        expect(later.playerId).not.toBe(session.playerId);
    });

    it("gives 13 to 17-year-olds the teen defaults and opens them at 16", async () => {
        const fourteen = `${new Date().getUTCFullYear() - 15}-01`;
        const { session } = await newAccount("teen", fourteen);
        const me = (await (await call("GET", "/v1/me", { jwt: session.jwt })).json()) as Me;
        expect(me.settings.privacy).toMatchObject({ challenges: "friends", findable: false });
        const opened = await call("PATCH", "/v1/me", {
            jwt: session.jwt,
            body: { settings: { privacy: { findable: true } } },
        });
        expect(opened.status).toBe(403);
        const other = await call("PATCH", "/v1/me", {
            jwt: session.jwt,
            body: { settings: { palette: "blue" } },
        });
        expect(other.status).toBe(200);
        const sixteen = `${new Date().getUTCFullYear() - 17}-01`;
        const older = await newAccount("older", sixteen);
        const allowed = await call("PATCH", "/v1/me", {
            jwt: older.session.jwt,
            body: { settings: { privacy: { findable: true } } },
        });
        expect(allowed.status).toBe(200);
    });

    it("refuses an impossible birth month", async () => {
        const session = await signIn(freshEmail("future"));
        const reply = await signUp(session, { born: `${new Date().getUTCFullYear() + 1}-01` });
        expect(reply.status).toBe(400);
    });
});

describe("usernames", () => {
    it("refuses reserved, blocked and taken names, with suggestions for taken ones", async () => {
        const { username } = await newAccount("taker");
        const session = await signIn(freshEmail("second"));
        const reserved = await signUp(session, { username: "admin" });
        expect(((await reserved.json()) as ErrorReply).error.code).toBe("username_reserved");
        const blocked = await signUp(session, { username: "sh1t_head" });
        expect(((await blocked.json()) as ErrorReply).error.code).toBe("username_invalid");
        const taken = await signUp(session, { username });
        const body = (await taken.json()) as ErrorReply;
        expect(body.error.code).toBe("username_taken");
        expect(body.error.suggestions?.length).toBe(3);
    });

    it("checks a name and suggests one from the email", async () => {
        const { session, username } = await newAccount("checker");
        const check = await call("GET", `/v1/usernames/${username}`, { jwt: session.jwt });
        expect(await check.json()).toMatchObject({ available: true, reason: null });
        const other = await signIn(freshEmail("looker"));
        const taken = (await (
            await call("GET", `/v1/usernames/${username}`, { jwt: other.jwt })
        ).json()) as { available: boolean; reason: string; suggestions: string[] };
        expect(taken).toMatchObject({ available: false, reason: "taken" });
        expect(taken.suggestions.length).toBeGreaterThan(0);
        const reserved = await call("GET", "/v1/usernames/support", { jwt: other.jwt });
        expect(await reserved.json()).toMatchObject({ reason: "reserved" });
        const suggest = (await (
            await call("GET", "/v1/usernames/suggest", { jwt: other.jwt })
        ).json()) as { username: string };
        expect(suggest.username).toMatch(/^looker/);
    });

    it("allows one change in 30 days and holds the old name for 30 days", async () => {
        const { session, username } = await newAccount("renamer");
        const next = name("renamed");
        const changed = await call("PATCH", "/v1/me", {
            jwt: session.jwt,
            body: { username: next },
        });
        const me = (await changed.json()) as Me;
        expect(me.username).toBe(next);
        expect(me.usernameChangeAt).not.toBeNull();
        const soon = await call("PATCH", "/v1/me", {
            jwt: session.jwt,
            body: { username: name("third") },
        });
        const error = (await soon.json()) as ErrorReply;
        expect(error.error.code).toBe("username_change_too_soon");
        expect(error.error.retryAt).toBe(me.usernameChangeAt);
        const other = await signIn(freshEmail("grabber"));
        const held = await signUp(other, { username });
        expect(((await held.json()) as ErrorReply).error.code).toBe("username_taken");
    });
});

describe("deleting an account", () => {
    it("deactivates at once, and signing back in within 30 days cancels it", async () => {
        const email = freshEmail("undo");
        const first = await signIn(email);
        await signUp(first);
        const reply = await call("DELETE", "/v1/me", {
            jwt: first.jwt,
            body: { confirm: true, session: first.session },
        });
        const { deletesAt } = (await reply.json()) as { deletesAt: string };
        expect(Date.parse(deletesAt) - Date.now()).toBeGreaterThan(29 * 86_400_000);
        const me = await call("GET", "/v1/me", { jwt: first.jwt });
        expect(me.status).toBe(410);
        const refresh = await call("POST", "/v1/auth/refresh", {
            body: { session: first.session },
        });
        expect(refresh.status).toBe(401);
        const back = await signIn(email);
        const restored = (await (await call("GET", "/v1/me", { jwt: back.jwt })).json()) as Me;
        expect(restored).toMatchObject({ id: first.playerId, deletesAt: null });
    });

    it("deletes our rows after 30 days, revokes Apple's token and removes the identity", async () => {
        const email = freshEmail("leaving");
        const issued = (await (
            await fetch(`${FAKES}/apple/test/token`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ email }),
            })
        ).json()) as { id_token: string; code: string };
        const session = (await (
            await call("POST", "/v1/auth/apple/native", {
                body: { idToken: issued.id_token, authorizationCode: issued.code },
            })
        ).json()) as Session;
        await signUp(session);
        const [grant] = await env.PLAYER.getByName(session.playerId).appleGrants();
        await call("DELETE", "/v1/me", {
            jwt: session.jwt,
            body: { confirm: true, session: session.session },
        });
        await advance(31 * 86_400_000);
        const job = await call("POST", "/v1/dev/jobs/nightly");
        const { steps } = (await job.json()) as { steps: string[] };
        expect(steps.some((step) => /^deleted [1-9]\d* accounts$/.test(step))).toBe(true);
        expect(await playerById(database(env), session.playerId)).toBeNull();
        const revoked = (await (await fetch(`${FAKES}/apple/test/revocations`)).json()) as {
            token: string;
            clientId: string;
        }[];
        expect(revoked).toContainEqual({
            token: grant?.refreshToken,
            clientId: "app.rally.duels",
            hint: "refresh_token",
        });
        expect(await env.PLAYER.getByName(session.playerId).appleGrants()).toEqual([]);
        await resetClock();
        const refresh = await call("POST", "/v1/auth/refresh", {
            body: { session: session.session },
        });
        expect(refresh.status).toBe(401);
        const fresh = await signIn(email);
        expect(fresh.jwt).toBeTruthy();
        expect(fresh.playerId).not.toBe(session.playerId);
        expect(fresh.needsProfile).toBe(true);
    });
});

describe("devices", () => {
    it("registers an install with the stand-in's integrity verdict", async () => {
        const guest = (await (await call("POST", "/v1/auth/guest", { body: {} })).json()) as {
            jwt: string;
            playerId: string;
        };
        const { challenge } = (await (
            await call("POST", "/v1/devices/challenge", { jwt: guest.jwt, body: {} })
        ).json()) as { challenge: string };
        expect(challenge.length).toBeGreaterThanOrEqual(32);
        const id = crypto.randomUUID();
        const register = (body: unknown) =>
            call("PUT", `/v1/devices/${id}`, { jwt: guest.jwt, body });
        const reply = await register({
            platform: "ios",
            version: "1.0.0",
            pushToken: null,
            integrity: { kind: "app-attest", keyId: "a2V5", attestation: "AA==", challenge },
        });
        expect(await reply.json()).toEqual({ integrity: "passed" });
        const { rows } = await database(env).query({
            text: "select player_id, platform, integrity from devices where id = $1",
            values: [id],
        });
        expect(rows[0]).toEqual({
            player_id: guest.playerId,
            platform: "ios",
            integrity: "passed",
        });
        const refreshed = await register({
            platform: "ios",
            version: "1.0.1",
            pushToken: "ExponentPushToken[x]",
            integrity: null,
        });
        expect(await refreshed.json()).toEqual({ integrity: null });
        const kept = await database(env).query({
            text: "select integrity, version from devices where id = $1",
            values: [id],
        });
        expect(kept.rows[0]).toEqual({ integrity: "passed", version: "1.0.1" });
        const mismatch = await register({
            platform: "android",
            version: "1.0.0",
            pushToken: null,
            integrity: { kind: "app-attest", keyId: "a2V5", attestation: "AA==", challenge },
        });
        expect(mismatch.status).toBe(400);
        const badId = await call("PUT", "/v1/devices/not-a-uuid", {
            jwt: guest.jwt,
            body: { platform: "web", version: "1", pushToken: null, integrity: null },
        });
        expect(badId.status).toBe(400);
    });
});
