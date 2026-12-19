import { afterEach, describe, expect, it } from "vitest";

import { CLOSE_CODES } from "@rally/contract/errors";
import { Blocks, Friends } from "@rally/contract/friends";
import { Profile } from "@rally/contract/profile";
import { RoomState } from "@rally/contract/room";
import { matchId, matchWrite } from "@rally/db/matches";
import { savePurchase } from "@rally/db/money";
import { addDay } from "@rally/db/progress";
import { addDays, utcDate } from "@rally/rules/calendar";

import {
    Client,
    call,
    env,
    makePlayer,
    makePlayerWith,
    post,
    pushesTo,
    resetClock,
    serverNow,
    setClock,
    withPushToken,
    type TestPlayer,
} from "./client.workerd.ts";
import { database } from "./database.ts";
import { sendPush, streakPush } from "./push.ts";

async function json<T>(response: Response, schema: { parse(v: unknown): T }): Promise<T> {
    if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
    return schema.parse(await response.json());
}

async function errorCode(response: Response): Promise<string> {
    return ((await response.json()) as { error: { code: string } }).error.code;
}

async function befriend(a: TestPlayer, b: TestPlayer): Promise<void> {
    expect((await post("/v1/friends", { playerId: b.playerId }, a.jwt)).status).toBe(204);
    const accepted = await post(`/v1/friends/${a.playerId}/accept`, {}, b.jwt);
    expect(accepted.status).toBe(200);
}

afterEach(async () => {
    await resetClock();
});

describe("friends", () => {
    it("asks by username, pushes the request, accepts and pushes the acceptance", async () => {
        const [a, b] = [await makePlayer(), await makePlayer()];
        const [tokenA, tokenB] = [await withPushToken(a), await withPushToken(b)];
        expect((await post("/v1/friends", { username: b.username }, a.jwt)).status).toBe(204);
        const request = (await pushesTo(tokenB))[0];
        expect(request?.title).toBe("New friend request");
        expect(request?.data?.url).toBe("rally:///friend-requests");

        const waiting = await json(await call("GET", "/v1/friends", { jwt: b.jwt }), Friends);
        expect(waiting.requests).toEqual([
            expect.objectContaining({
                player: { id: a.playerId, username: a.username },
                direction: "in",
            }),
        ]);
        const accepted = await post(`/v1/friends/${a.playerId}/accept`, {}, b.jwt);
        expect(accepted.status).toBe(200);
        const back = (await pushesTo(tokenA))[0];
        expect(back?.title).toBe("Friend request accepted");
        expect(back?.data?.url).toBe(`rally:///u/${b.username}`);

        const list = await json(await call("GET", "/v1/friends", { jwt: a.jwt }), Friends);
        expect(list.friends.map((f) => f.player.id)).toEqual([b.playerId]);
        expect(list.requests).toEqual([]);
        expect(await errorCode(await post("/v1/friends", { playerId: b.playerId }, a.jwt))).toBe(
            "already_friends",
        );

        expect((await call("DELETE", `/v1/friends/${b.playerId}`, { jwt: a.jwt })).status).toBe(
            204,
        );
        const after = await json(await call("GET", "/v1/friends", { jwt: b.jwt }), Friends);
        expect(after.friends).toEqual([]);
    });

    it("finds by username only players who allow it, but a shared link always works", async () => {
        const [a, shy] = [await makePlayer(), await makePlayer()];
        await call("PATCH", "/v1/me", {
            jwt: shy.jwt,
            body: { settings: { privacy: { findable: false } } },
        });
        expect(await errorCode(await post("/v1/friends", { username: shy.username }, a.jwt))).toBe(
            "not_found",
        );
        expect(
            await errorCode(await call("GET", `/v1/players/${shy.username}`, { jwt: a.jwt })),
        ).toBe("not_found");
        expect((await post("/v1/friends", { playerId: shy.playerId }, a.jwt)).status).toBe(204);
    });

    it("blocks quietly: the friendship ends and neither can find the other", async () => {
        const [a, b] = [await makePlayer(), await makePlayer()];
        await befriend(a, b);
        expect((await post("/v1/blocks", { playerId: b.playerId }, a.jwt)).status).toBe(204);
        const list = await json(await call("GET", "/v1/friends", { jwt: b.jwt }), Friends);
        expect(list.friends).toEqual([]);
        expect(await errorCode(await post("/v1/friends", { username: a.username }, b.jwt))).toBe(
            "not_found",
        );
        expect(
            await errorCode(await call("GET", `/v1/players/${a.username}`, { jwt: b.jwt })),
        ).toBe("not_found");
        const blocks = await json(await call("GET", "/v1/blocks", { jwt: a.jwt }), Blocks);
        expect(blocks.blocks.map((x) => x.player.id)).toEqual([b.playerId]);
        expect((await call("DELETE", `/v1/blocks/${b.playerId}`, { jwt: a.jwt })).status).toBe(204);
        expect((await post("/v1/friends", { username: a.username }, b.jwt)).status).toBe(204);
    });

    it("shows another player's profile with the head-to-head and no streak calendar", async () => {
        const [a, b] = [await makePlayer(), await makePlayer()];
        await befriend(a, b);
        const seen = await json(
            await call("GET", `/v1/players/${b.username}`, { jwt: a.jwt }),
            Profile,
        );
        expect(seen.player.id).toBe(b.playerId);
        expect(seen.relation).toEqual({
            friend: "friends",
            headToHead: { won: 0, lost: 0, drew: 0 },
            canChallenge: true,
        });
        expect(seen.streak).toEqual({ current: 0 });
    });
});

describe("presence and challenges", () => {
    it("tells an online player when a new friend comes online through an accept", async () => {
        const [a, b] = [await makePlayer(), await makePlayer()];
        const live = await Client.open("/v1/live", a.jwt);
        await live.next("hello");
        const other = await Client.open("/v1/live", b.jwt);
        await other.next("hello");
        await post("/v1/friends", { playerId: b.playerId }, a.jwt);
        await post(`/v1/friends/${a.playerId}/accept`, {}, b.jwt);
        const seen = await live.next("presence", (m) => m.playerId === b.playerId);
        expect(seen.online).toBe(true);
        other.close();
        const gone = await live.next("presence", (m) => m.playerId === b.playerId && !m.online);
        expect(gone.online).toBe(false);
        live.close();
    });

    it("pushes a challenge to a friend who isn't in the app, with a link to it", async () => {
        const [a, b] = [await makePlayer(), await makePlayer()];
        await befriend(a, b);
        const token = await withPushToken(b);
        const live = await Client.open("/v1/live", a.jwt);
        await live.next("hello");
        const sentAt = Date.now();
        live.send({ type: "challenge", to: b.playerId, mode: "sprint", rated: false });
        const sent = await live.next("challengeSent");
        const push = (await pushesTo(token))[0];
        expect(Date.now() - sentAt).toBeLessThan(5_000);
        expect(push?.title).toBe(`${a.username} challenged you`);
        expect(push?.data?.url).toBe(`rally:///challenge?id=${String(sent.id)}`);
        live.close();
    });
});

describe("scheduled pushes and the cap", () => {
    it("sends the streak and daily reminders at the chosen hour once, then caps the day", async () => {
        const at = Date.parse(`${utcDate(await serverNow())}T19:30:00Z`);
        await setClock(at);
        const me = await makePlayerWith({ timezone: "UTC" });
        const token = await withPushToken(me);
        await call("PATCH", "/v1/me", {
            jwt: me.jwt,
            body: {
                settings: {
                    notifications: {
                        streak: true,
                        streakAt: "19:00",
                        daily: true,
                        dailyAt: "19:15",
                    },
                },
            },
        });
        await database(env).query(addDay(me.playerId, addDays(utcDate(at), -1)));
        const run = await post("/v1/dev/jobs/hourly", {});
        expect(run.status).toBe(200);
        const sent = await pushesTo(token, 2);
        expect(sent.map((p) => p.data?.url).sort()).toEqual(["rally:///daily", "rally:///streak"]);
        expect(sent.find((p) => p.data?.url === "rally:///streak")?.title).toBe(
            "Your 1-day streak is at risk",
        );

        await post("/v1/dev/jobs/hourly", {});
        expect(await pushesTo(token, 3, 500)).toHaveLength(2);

        const db = database(env);
        expect(await sendPush(env, db, streakPush(me.playerId, 1), at)).toBe("capped");
        expect(
            await sendPush(
                env,
                db,
                {
                    playerId: me.playerId,
                    category: "challenge",
                    title: "A challenge",
                    body: "Transactional pushes skip the cap.",
                    path: "/challenge?id=x",
                },
                at,
            ),
        ).toBe("sent");
    });

    it("respects a category turned off", async () => {
        const me = await makePlayer();
        await withPushToken(me);
        await call("PATCH", "/v1/me", {
            jwt: me.jwt,
            body: { settings: { notifications: { friend: false } } },
        });
        const outcome = await sendPush(
            env,
            database(env),
            { playerId: me.playerId, category: "friend", title: "x", body: "y", path: "/friends" },
            Date.now(),
        );
        expect(outcome).toBe("off");
    });

    it("reminds a trial two days before it ends", async () => {
        const at = await serverNow();
        const me = await makePlayer();
        const token = await withPushToken(me);
        await database(env).query(
            savePurchase({
                id: `test-${crypto.randomUUID()}`,
                playerId: me.playerId,
                type: "trial",
                product: "rally_pro_yearly",
                store: "app_store",
                expiresAt: new Date(at + 48 * 3_600_000 + 20 * 60_000).toISOString(),
                at: new Date(at - 5 * 86_400_000).toISOString(),
            }),
        );
        await post("/v1/dev/jobs/hourly", {});
        const push = (await pushesTo(token))[0];
        expect(push?.title).toBe("Your Pro trial ends in 2 days");
        expect(push?.data?.url).toBe("rally:///settings/subscription");
    });
});

describe("rooms", () => {
    it("holds 4 players for a free host", async () => {
        const players = await Promise.all([1, 2, 3, 4, 5].map(() => makePlayer()));
        const host = players[0] as TestPlayer;
        const created = await post("/v1/rooms", { settings: { mode: "sprint" } }, host.jwt);
        const { code } = (await created.json()) as { code: string };
        const clients = [];
        for (const p of players.slice(0, 4))
            clients.push(await Client.open(`/v1/rooms/${code}`, p.jwt));
        expect(await Client.refused(`/v1/rooms/${code}`, (players[4] as TestPlayer).jwt)).toEqual({
            message: { type: "refused", reason: "full", capacity: 4 },
            code: CLOSE_CODES.refused,
        });
        const again = await Client.open(`/v1/rooms/${code}`, (players[1] as TestPlayer).jwt);
        expect(await again.next("room")).toMatchObject({ capacity: 4 });
        again.close();
        for (const c of clients) c.close();
    });

    it("keeps a leaderboard of the room's matches since it opened", async () => {
        const [host, guest] = [await makePlayer(), await makePlayer()];
        const created = await post("/v1/rooms", { settings: { mode: "sprint" } }, host.jwt);
        const { code } = (await created.json()) as { code: string };
        const ended = Date.now();
        await database(env).transaction(
            matchWrite({
                id: matchId(ended),
                mode: "sprint",
                kind: "room",
                rated: false,
                seed: 7,
                generator: 1,
                settings: { mode: "sprint" },
                room: code,
                colo: "local",
                startedAt: new Date(ended - 60_000).toISOString(),
                endedAt: new Date(ended).toISOString(),
                ending: "finished",
                seats: [host, guest].map((p, seat) => ({
                    seat,
                    playerId: p.playerId,
                    ghost: null,
                    result: seat === 0 ? 1 : 0,
                    rating: null,
                    deviation: null,
                    ratingAfter: null,
                    deviationAfter: null,
                    volatilityAfter: null,
                    suspicion: null,
                    answers: Array.from({ length: seat === 0 ? 3 : 2 }, (_, idx) => ({
                        idx,
                        template: 1,
                        ms: 1000,
                        wrong: 0,
                        value: null,
                    })),
                })),
                ratings: [],
                days: [],
            }),
        );
        const client = await Client.open(`/v1/rooms/${code}`, host.jwt);
        await client.next("room");
        await env.ROOM.getByName(code).refreshBoard();
        const state = RoomState.parse(
            await client.next("room", (m) => (m.board as unknown[]).length > 0),
        );
        expect(state.board).toEqual([
            {
                player: { id: host.playerId, username: host.username },
                played: 1,
                wins: 1,
                points: 3,
            },
            {
                player: { id: guest.playerId, username: guest.username },
                played: 1,
                wins: 0,
                points: 2,
            },
        ]);
        client.close();
    });
});
