import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";

import { pickGhost } from "@rally/db/ghosts";
import { matchWrite } from "@rally/db/matches";

import {
    Client,
    advance,
    fireDuel,
    makePlayer,
    resetClock,
    type Message,
    type TestPlayer,
    env,
} from "./client.workerd.ts";
import { database } from "./database.ts";
import { ABORT_MS, COUNTDOWN_MS, FORFEIT_MS } from "./duel.ts";
import { startMatch } from "./matches.ts";

type Question = { idx: number; answer: number };

const open: Client[] = [];

afterEach(async () => {
    for (const client of open.splice(0)) client.close();
    await resetClock();
});

async function connect(matchId: string, player: TestPlayer): Promise<Client> {
    const client = await Client.open(`/v1/duels/${matchId}`, player.jwt);
    open.push(client);
    return client;
}

let pingId = 0;

/** Pings as a real client does every second, and waits for the pongs. */
async function sync(...clients: Client[]): Promise<void> {
    const last = clients.map((client) => {
        for (let i = 0; i < 3; i++) {
            pingId++;
            client.send({ type: "ping", id: pingId, t: Date.now(), rtt: 20 });
        }
        return pingId;
    });
    await Promise.all(clients.map((client, i) => client.next("pong", (m) => m.id === last[i])));
}

/** Moves the clock forward with the connected clients still pinging, then runs the alarm. */
async function tick(matchId: string, ms: number, ...clients: Client[]): Promise<void> {
    await advance(ms);
    await sync(...clients);
    await fireDuel(matchId);
}

/** A rated duel with both players connected, past the countdown. */
async function playing(mode: "sprint" | "reach" | "recall", rated = true) {
    const [a, b] = [await makePlayer({ [mode]: 1500 }), await makePlayer({ [mode]: 1500 })];
    const started = await startMatch(env, {
        mode,
        kind: "friend",
        rated,
        settings: null,
        room: null,
        players: [
            { playerId: a.playerId, username: a.username },
            { playerId: b.playerId, username: b.username },
        ],
    });
    if (!started.ok) throw new Error("The match didn't start.");
    const matchId = started.started.matchId;
    const ca = await connect(matchId, a);
    const cb = await connect(matchId, b);
    await sync(ca, cb);
    await ca.next("start");
    await cb.next("start");
    await tick(matchId, COUNTDOWN_MS + 10, ca, cb);
    return { matchId, a, b, ca, cb };
}

function question(client: Client, idx: number): Question {
    for (const m of client.all) {
        const items =
            m.type === "questions"
                ? (m.items as Question[])
                : m.type === "snapshot"
                  ? ((m.sprint as { questions: Question[] } | null)?.questions ?? [])
                  : [];
        const found = items.find((q) => q.idx === idx);
        if (found) return found;
    }
    throw new Error(`Question ${idx} not sent`);
}

/** Answers with 100 ms on the dev clock, so a quick test stays under the message rate limit. */
async function answer(client: Client, idx: number, right = true): Promise<Message> {
    const q = question(client, idx);
    await advance(100);
    client.send({
        type: "answer",
        idx,
        value: right ? q.answer : q.answer + 1,
        elapsed: 5,
        firstKey: 3,
        keys: [],
    });
    return client.next("ack", (m) => m.idx === idx);
}

async function rows(matchId: string) {
    const db = database(env);
    const match = await db.query({
        text: "select * from matches where id = $1",
        values: [matchId],
    });
    const seats = await db.query({
        text: "select * from seats where match_id = $1 order by seat",
        values: [matchId],
    });
    const answers = await db.query({
        text: "select seat, count(*)::int as n from answers where match_id = $1 group by seat order by seat",
        values: [matchId],
    });
    return { match: match.rows, seats: seats.rows, answers: answers.rows };
}

describe("Duel", () => {
    it("plays a Sprint to 20 correct and writes the result, seats, answers and ratings", async () => {
        const { matchId, a, ca, cb } = await playing("sprint");
        for (let idx = 0; idx < 20; idx++) {
            const ack = await answer(ca, idx);
            expect(ack.outcome).toBe("correct");
        }
        const result = await ca.next("result");
        expect(result.ending).toBe("finished");
        const seats = result.seats as { seat: number; result: number; ratingAfter: number }[];
        expect(seats[0]?.result).toBe(1);
        expect(seats[1]?.result).toBe(0);
        await ca.next("saved");
        expect((await cb.next("progress")).seat).toBe(0);
        const saved = await rows(matchId);
        expect(saved.match).toHaveLength(1);
        expect(saved.seats.map((s) => Number(s.result))).toEqual([1, 0]);
        expect(saved.answers).toEqual([{ seat: 0, n: 20 }]);
        const rating = await database(env).query({
            text: "select rating from ratings where player_id = $1 and mode = 'sprint'",
            values: [a.playerId],
        });
        expect(Number(rating.rows[0]?.rating)).toBeGreaterThan(1500);
        expect(await env.LOGS.head(`logs/${matchId}.json.gz`)).not.toBeNull();
    });

    it("locks a player after a wrong answer and counts a miss after three", async () => {
        const { ca } = await playing("sprint", false);
        const wrong = await answer(ca, 0, false);
        expect(wrong.outcome).toBe("wrong");
        expect(Number(wrong.lockedUntil)).toBeGreaterThan(0);
        const locked = await answer(ca, 0, true);
        expect(locked.outcome).toBe("locked");
        await advance(1_000);
        await sync(ca);
        expect((await answer(ca, 0, false)).outcome).toBe("wrong");
        await advance(1_000);
        await sync(ca);
        expect((await answer(ca, 0, false)).outcome).toBe("missed");
    });

    it("ends at 90 seconds by alarm with the higher score winning", async () => {
        const { matchId, ca, cb } = await playing("sprint");
        await answer(ca, 0);
        await answer(ca, 1);
        await tick(matchId, 90_000, ca, cb);
        const result = await ca.next("result");
        expect(result.ending).toBe("finished");
        expect((result.seats as { result: number }[]).map((s) => s.result)).toEqual([1, 0]);
    });

    it("sends a snapshot on reconnect and replaces the older socket", async () => {
        const { matchId, a, ca } = await playing("sprint");
        await answer(ca, 0);
        await answer(ca, 1);
        const again = await connect(matchId, a);
        const snapshot = await again.next("snapshot");
        expect(snapshot.phase).toBe("playing");
        expect((snapshot.sprint as { idx: number }).idx).toBe(2);
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(ca.closed?.code).toBe(4005);
    });

    it("forfeits a player away for 20 seconds after their first answer", async () => {
        const { matchId, ca, cb } = await playing("sprint");
        await answer(ca, 0);
        await answer(cb, 0);
        cb.close();
        await ca.next("presence", (m) => m.seat === 1 && m.connected === false);
        await tick(matchId, FORFEIT_MS + 10, ca);
        const result = await ca.next("result");
        expect(result.ending).toBe("forfeit");
        expect((result.seats as { result: number }[]).map((s) => s.result)).toEqual([1, 0]);
    });

    it("aborts when a player leaves before answering, storing only the aborting seat", async () => {
        const { matchId, ca, cb } = await playing("sprint");
        cb.close();
        await ca.next("presence", (m) => m.seat === 1 && m.connected === false);
        await tick(matchId, ABORT_MS + 10, ca);
        const result = await ca.next("result");
        expect(result.ending).toBe("abort");
        await ca.next("saved");
        const saved = await rows(matchId);
        expect(saved.seats).toHaveLength(1);
        expect(Number(saved.seats[0]?.seat)).toBe(1);
    });

    it("ends on resign", async () => {
        const { ca, cb } = await playing("sprint");
        await answer(ca, 0);
        cb.send({ type: "resign" });
        const result = await ca.next("result");
        expect(result.ending).toBe("resign");
        expect((result.seats as { result: number }[]).map((s) => s.result)).toEqual([1, 0]);
    });

    it("resumes from the checkpoint after a restart", async () => {
        const { matchId, a, ca } = await playing("sprint");
        for (let idx = 0; idx < 5; idx++) await answer(ca, idx);
        await evictDurableObject(env.DUEL.getByName(matchId));
        const again = await connect(matchId, a);
        const snapshot = await again.next("snapshot");
        expect(snapshot.phase).toBe("playing");
        expect((snapshot.sprint as { idx: number }).idx).toBe(5);
        expect((await answer(again, 5)).outcome).toBe("correct");
    });

    it("leaves one row when the same result is written twice", async () => {
        const { matchId, ca } = await playing("sprint");
        for (let idx = 0; idx < 20; idx++) await answer(ca, idx);
        await ca.next("saved");
        const write = await runInDurableObject(env.DUEL.getByName(matchId), async (_, state) => {
            const stored = state.storage.kv.get<{ outbox: { write: unknown } }>("state");
            return stored?.outbox.write ?? null;
        });
        if (write) {
            await database(env).transaction(matchWrite(write as Parameters<typeof matchWrite>[0]));
        }
        const saved = await rows(matchId);
        expect(saved.match).toHaveLength(1);
        expect(saved.seats).toHaveLength(2);
        expect(saved.answers).toEqual([{ seat: 0, n: 20 }]);
    });

    it("plays a ghost from recorded answers at half weight, leaving its player's rating", async () => {
        const db = database(env);
        const me = await makePlayer({ sprint: 1400 });
        const ghost = await pickGhost(db, { mode: "sprint", rating: 1400, seekerId: me.playerId });
        if (!ghost) throw new Error("The test database has no ghost in range.");
        const before = await db.query({
            text: "select rating from ratings where player_id = $1 and mode = 'sprint'",
            values: [ghost.playerId],
        });
        const started = await startMatch(env, {
            mode: "sprint",
            kind: "ghost",
            rated: true,
            settings: null,
            room: null,
            players: [{ playerId: me.playerId, username: me.username }],
            ghost,
        });
        if (!started.ok) throw new Error("The match didn't start.");
        const matchId = started.started.matchId;
        const client = await connect(matchId, me);
        await sync(client);
        await client.next("start");
        await tick(matchId, COUNTDOWN_MS + 10, client);
        for (let idx = 0; idx < 20; idx++) await answer(client, idx);
        const result = await client.next("result");
        expect(result.ghost).toBe(true);
        await client.next("saved");
        const saved = await rows(matchId);
        expect(saved.seats[1]?.player_id).toBeNull();
        expect(saved.seats[1]?.ghost_match).toBe(ghost.matchId);
        expect(saved.seats[1]?.rating_after).toBeNull();
        const after = await db.query({
            text: "select rating from ratings where player_id = $1 and mode = 'sprint'",
            values: [ghost.playerId],
        });
        expect(after.rows).toEqual(before.rows);
    });

    it("voids the match after repeated protocol violations", async () => {
        const { ca } = await playing("sprint", false);
        for (let i = 0; i < 5; i++)
            ca.send({ type: "answer", idx: 99, value: 1, elapsed: 5, firstKey: 3, keys: [] });
        const result = await ca.next("result");
        expect(result.ending).toBe("void");
    });
});
