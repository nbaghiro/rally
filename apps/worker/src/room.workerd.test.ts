import { runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";

import { CLOSE_CODES } from "@rally/contract/errors";
import { ROOM_ALPHABET } from "@rally/contract/primitives";

import {
    Client,
    advance,
    makePlayer,
    post,
    resetClock,
    type TestPlayer,
    env,
} from "./client.workerd.ts";
import { REUSE_MS } from "./room.ts";

afterEach(resetClock);

const SETTINGS = { mode: "sprint", rated: false } as const;

async function create(host: TestPlayer): Promise<string> {
    const response = await post("/v1/rooms", { settings: SETTINGS }, host.jwt);
    expect(response.status).toBe(200);
    return ((await response.json()) as { code: string }).code;
}

async function join(code: string, player: TestPlayer): Promise<Client> {
    const client = await Client.open(`/v1/rooms/${code}`, player.jwt);
    await client.next("room");
    return client;
}

describe("Room", () => {
    it("opens under a fresh six-letter code from the room alphabet", async () => {
        const host = await makePlayer();
        const codes = [await create(host), await create(host)];
        for (const code of codes) {
            expect(code).toMatch(new RegExp(`^[${ROOM_ALPHABET}]{6}$`));
        }
        expect(codes[0]).not.toBe(codes[1]);
    });

    it("passes the host to the longest-present member when the host leaves", async () => {
        const [host, second, third] = [await makePlayer(), await makePlayer(), await makePlayer()];
        const code = await create(host);
        const h = await join(code, host);
        const s = await join(code, second);
        const t = await join(code, third);
        h.send({ type: "leave" });
        const state = await s.next("room", (m) => m.host !== host.playerId);
        expect(state.host).toBe(second.playerId);
        t.send({ type: "settings", settings: { ...SETTINGS, mode: "reach" } });
        expect((await t.next("error")).code).toBe("not_host");
        for (const c of [s, t]) c.close();
    });

    it("starts a match for three ready members, unrated", async () => {
        const players = [await makePlayer(), await makePlayer(), await makePlayer()];
        const code = await create(players[0] as TestPlayer);
        const clients = [];
        for (const p of players) clients.push(await join(code, p));
        for (const c of clients.slice(1)) c.send({ type: "ready", ready: true });
        await clients[0]?.next(
            "room",
            (m) => (m.members as { ready: boolean }[]).filter((x) => x.ready).length === 2,
        );
        clients[0]?.send({ type: "start" });
        const started = await clients[1]?.next("started");
        const room = await env.ROOM.getByName(code).inspect();
        expect(room?.state).toBe("playing");
        expect(room?.matchId).toBe(started?.matchId);
        for (const c of clients) c.close();
    });

    it("refuses a code for 7 days after its room closes", async () => {
        const host = await makePlayer();
        const code = await create(host);
        const h = await join(code, host);
        h.send({ type: "close" });
        await h.next("closed");
        const late = await makePlayer();
        expect(await Client.refused(`/v1/rooms/${code}`, late.jwt)).toEqual({
            message: { type: "refused", reason: "closed", capacity: 4 },
            code: CLOSE_CODES.refused,
        });
        const room = env.ROOM.getByName(code);
        const open = {
            code,
            host: host.playerId,
            hostUsername: host.username,
            settings: {
                mode: "sprint",
                length: { kind: "target", value: 20 },
                band: "auto",
                templates: null,
                rated: false,
            },
            capacity: 4,
        } as const;
        expect(await room.open(open)).toBe(false);
        await advance(REUSE_MS - 60_000);
        expect(await room.open(open)).toBe(false);
        await advance(120_000);
        await runDurableObjectAlarm(room);
        expect(await room.inspect()).toBeNull();
        expect(await room.open(open)).toBe(true);
    });
});
