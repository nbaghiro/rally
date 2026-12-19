import { describe, expect, it } from "vitest";

import { ServerConfig } from "@rally/contract/config";
import { HistoryPage, MatchRecord } from "@rally/contract/history";
import { Lobby, Profile } from "@rally/contract/profile";
import { ProView } from "@rally/contract/purchases";
import { matchId, matchWrite, type SeatFact } from "@rally/db/matches";
import { addDay } from "@rally/db/progress";

import { call, env, makePlayer } from "./client.workerd.ts";
import { database } from "./database.ts";

const answers = (times: (number | null)[]) =>
    times.map((ms, idx) => ({ idx, template: 1, ms, wrong: ms === null ? 3 : 0, value: null }));

function seat(input: Partial<SeatFact> & Pick<SeatFact, "seat" | "playerId">): SeatFact {
    return {
        ghost: null,
        result: null,
        rating: null,
        deviation: null,
        ratingAfter: null,
        deviationAfter: null,
        volatilityAfter: null,
        suspicion: null,
        answers: [],
        ...input,
    };
}

/** A finished rated Sprint duel between two players, `a` winning 3 to 1. */
async function ratedDuel(a: string, b: string, minutesAgo: number): Promise<string> {
    const id = matchId(Date.now() - minutesAgo * 60_000);
    const ended = new Date(Date.now() - minutesAgo * 60_000).toISOString();
    await database(env).transaction(
        matchWrite({
            id,
            mode: "sprint",
            kind: "queue",
            rated: true,
            seed: 11,
            generator: 1,
            settings: {},
            room: null,
            colo: "local",
            startedAt: new Date(Date.parse(ended) - 90_000).toISOString(),
            endedAt: ended,
            ending: "finished",
            seats: [
                seat({
                    seat: 0,
                    playerId: a,
                    result: 1,
                    rating: 1400,
                    deviation: 60,
                    ratingAfter: 1408,
                    deviationAfter: 59,
                    volatilityAfter: 0.06,
                    answers: answers([900, 1000, 1100]),
                }),
                seat({
                    seat: 1,
                    playerId: b,
                    result: 0,
                    rating: 1400,
                    deviation: 60,
                    ratingAfter: 1392,
                    deviationAfter: 59,
                    volatilityAfter: 0.06,
                    answers: answers([1500, null]),
                }),
            ],
            ratings: [],
            days: [],
        }),
    );
    return id;
}

async function json<T>(response: Response, schema: { parse(v: unknown): T }): Promise<T> {
    expect(response.status).toBe(200);
    return schema.parse(await response.json());
}

describe("config", () => {
    it("answers without a token, with the protocol and a launch day", async () => {
        const config = await json(await call("GET", "/v1/config"), ServerConfig);
        expect(config.minProtocol).toBe(1);
        expect(config.maintenance).toBeNull();
        expect(config.launchDay).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
});

describe("lobby and profile", () => {
    it("starts a guest at 1200 provisional in every mode", async () => {
        const guest = (await (await call("POST", "/v1/auth/guest", { body: {} })).json()) as {
            jwt: string;
            playerId: string;
        };
        const lobby = await json(await call("GET", "/v1/lobby", { jwt: guest.jwt }), Lobby);
        expect(lobby.playerId).toBe(guest.playerId);
        expect(lobby.modes.map((m) => [m.mode, m.rating, m.provisional])).toEqual([
            ["sprint", 1200, true],
            ["reach", 1200, true],
            ["recall", 1200, true],
        ]);
        expect(lobby.league).toBeNull();
        expect(lobby.streak.current).toBe(0);
        expect(lobby.streak.days).toHaveLength(30);
        expect(lobby.daily.state).toBe("open");
    });

    it("shows stored ratings, the last change, the streak and recent duels", async () => {
        const a = await makePlayer({ sprint: 1400 });
        const b = await makePlayer({ sprint: 1400 });
        await ratedDuel(a.playerId, b.playerId, 5);
        await database(env).query(addDay(a.playerId, new Date().toISOString().slice(0, 10)));
        const lobby = await json(await call("GET", "/v1/lobby", { jwt: a.jwt }), Lobby);
        const sprint = lobby.modes.find((m) => m.mode === "sprint");
        expect(sprint).toMatchObject({ rating: 1400, games: 1, provisional: true, lastChange: 8 });
        expect(lobby.streak).toMatchObject({ current: 1, playedToday: true });

        const me = await json(await call("GET", "/v1/players/me", { jwt: a.jwt }), Profile);
        expect(me.player.username).toBe(a.username);
        expect(me.duels).toBe(1);
        expect(me.recent[0]).toMatchObject({
            result: "won",
            score: [3, 1],
            change: 8,
            opponent: { id: b.playerId, username: b.username },
        });
        expect(me.level.xp).toBe(20);
    });
});

describe("history and matches", () => {
    it("pages newest first and opens a match with the viewer's seat", async () => {
        const a = await makePlayer({ sprint: 1400 });
        const b = await makePlayer({ sprint: 1400 });
        const older = await ratedDuel(a.playerId, b.playerId, 30);
        const newer = await ratedDuel(a.playerId, b.playerId, 10);
        const first = await json(
            await call("GET", "/v1/history?limit=1&rated=true", { jwt: a.jwt }),
            HistoryPage,
        );
        expect(first.items.map((i) => i.matchId)).toEqual([newer]);
        expect(first.items[0]?.openable).toBe(true);
        const second = await json(
            await call("GET", `/v1/history?limit=1&cursor=${first.next}`, { jwt: a.jwt }),
            HistoryPage,
        );
        expect(second.items.map((i) => i.matchId)).toEqual([older]);

        const record = await json(
            await call("GET", `/v1/matches/${older}`, { jwt: b.jwt }),
            MatchRecord,
        );
        expect(record.you).toBe(1);
        expect(record.seats[1]?.answers.map((x) => x.ms)).toEqual([1500, null]);
        expect(
            (await call("GET", `/v1/matches/${crypto.randomUUID()}`, { jwt: a.jwt })).status,
        ).toBe(404);
    });
});

describe("events and Pro", () => {
    it("stores a batch and reads a player without purchases as free with a trial", async () => {
        const a = await makePlayer();
        const sent = await call("POST", "/v1/events", {
            jwt: a.jwt,
            body: { events: [{ name: "app_open", props: {}, at: new Date().toISOString() }] },
        });
        expect(sent.status).toBe(204);
        const { rows } = await database(env).query({
            text: "select name from events where player_id = $1",
            values: [a.playerId],
        });
        expect(rows.map((r) => r.name)).toEqual(["app_open"]);
        const pro = await json(await call("GET", "/v1/pro", { jwt: a.jwt }), ProView);
        expect(pro).toMatchObject({ pro: false, status: "none", trialAvailable: true });
    });
});
