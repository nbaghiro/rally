import { SELF, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";

import type { QueueTicket } from "@rally/contract/queue";

import { Client, advance, makePlayer, resetClock, serverNow, env } from "./client.workerd.ts";

afterEach(resetClock);

async function ticket(
    rating: number,
    mode: QueueTicket["mode"],
    rated: boolean,
    extra: Partial<QueueTicket> = {},
): Promise<QueueTicket> {
    const player = await makePlayer({ [mode]: rating });
    return {
        playerId: player.playerId,
        mode,
        rated,
        rating,
        deviation: 60,
        provisional: false,
        region: "EU",
        joinedAt: await serverNow(),
        blocked: [],
        held: false,
        guest: false,
        pairs: {},
        ...extra,
    };
}

async function tick(key: string, ms = 0): Promise<string[]> {
    if (ms) await advance(ms);
    const queue = env.QUEUE.getByName(key);
    await runDurableObjectAlarm(queue);
    return (await queue.tickets()).map((t) => t.playerId);
}

async function activeMatch(playerId: string): Promise<string | null> {
    return (await env.PLAYER.getByName(playerId).inspect())?.activeMatch ?? null;
}

describe("Queue", () => {
    it("pairs two close tickets into one match", async () => {
        const a = await ticket(1400, "sprint", true);
        const b = await ticket(1420, "sprint", true);
        const queue = env.QUEUE.getByName("sprint:rated");
        await queue.call({ type: "join", ticket: a });
        await queue.call({ type: "join", ticket: b });
        expect(await tick("sprint:rated")).toEqual([]);
        const match = await activeMatch(a.playerId);
        expect(match).not.toBeNull();
        expect(await activeMatch(b.playerId)).toBe(match);
        expect(await env.DUEL.getByName(match as string).live()).toBe(true);
    });

    it("widens the window with time until a farther rating is in range", async () => {
        const a = await ticket(1300, "reach", true);
        const b = await ticket(1400, "reach", true);
        const queue = env.QUEUE.getByName("reach:rated");
        await queue.call({ type: "join", ticket: a });
        await queue.call({ type: "join", ticket: b });
        expect(await tick("reach:rated")).toHaveLength(2);
        expect(await tick("reach:rated", 5_000)).toHaveLength(2);
        expect(await tick("reach:rated", 9_000)).toEqual([]);
        expect(await activeMatch(a.playerId)).not.toBeNull();
    });

    it("never pairs players who blocked each other", async () => {
        const a = await ticket(1500, "recall", true);
        const b = await ticket(1500, "recall", true, { blocked: [a.playerId] });
        const queue = env.QUEUE.getByName("recall:rated");
        await queue.call({ type: "join", ticket: a });
        await queue.call({ type: "join", ticket: b });
        expect(await tick("recall:rated")).toHaveLength(2);
        expect(await tick("recall:rated", 20_000)).toHaveLength(2);
        await queue.call({ type: "leave", playerId: a.playerId });
        await queue.call({ type: "leave", playerId: b.playerId });
    });

    it("pairs a held player only with another held player", async () => {
        const held = await ticket(1500, "sprint", false, { held: true });
        const free = await ticket(1500, "sprint", false);
        const queue = env.QUEUE.getByName("sprint:casual");
        await queue.call({ type: "join", ticket: held });
        await queue.call({ type: "join", ticket: free });
        expect(await tick("sprint:casual")).toHaveLength(2);
        const other = await ticket(1500, "sprint", false, { held: true });
        await queue.call({ type: "join", ticket: other });
        expect(await tick("sprint:casual")).toEqual([free.playerId]);
        expect(await activeMatch(held.playerId)).toBe(await activeMatch(other.playerId));
        await queue.call({ type: "leave", playerId: free.playerId });
    });

    it("offers a ghost after 8 seconds alone, and accepting starts a ghost duel", async () => {
        const player = await makePlayer({ sprint: 1400 });
        const live = await Client.open("/v1/live", player.jwt);
        await live.next("hello");
        live.send({ type: "search", mode: "sprint", rated: true });
        await live.next("searching");
        expect(await tick("sprint:rated", 4_000)).toEqual([player.playerId]);
        expect(live.received.some((m) => m.type === "ghostOffer")).toBe(false);
        await tick("sprint:rated", 4_100);
        const offer = await live.next("ghostOffer");
        expect((offer.ghost as { ghost: boolean }).ghost).toBe(true);
        live.send({ type: "acceptGhost", offer: String(offer.offer) });
        const matched = await live.next("matched");
        const match = String(matched.matchId);
        expect(await activeMatch(player.playerId)).toBe(match);
        live.close();
    });

    it("drops a search when the player's only socket closes", async () => {
        const player = await makePlayer({ reach: 2700 });
        const live = await Client.open("/v1/live", player.jwt);
        await live.next("hello");
        live.send({ type: "search", mode: "reach", rated: true });
        await live.next("searching");
        const queue = env.QUEUE.getByName("reach:rated");
        expect((await queue.tickets()).map((t) => t.playerId)).toContain(player.playerId);
        live.close();
        const until = Date.now() + 2_000;
        let searching = true;
        while (searching && Date.now() < until) {
            await new Promise((resolve) => setTimeout(resolve, 20));
            searching = (await env.PLAYER.getByName(player.playerId).inspect())?.searching != null;
        }
        expect(searching).toBe(false);
        expect((await queue.tickets()).map((t) => t.playerId)).not.toContain(player.playerId);
    });

    it("offers a guest a ghost on the first tick and never pairs a guest with a live player", async () => {
        const guest = (await (
            await SELF.fetch("http://localhost:9501/v1/auth/guest", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: "{}",
            })
        ).json()) as { jwt: string; playerId: string };
        const other = await ticket(1200, "sprint", false);
        const queue = env.QUEUE.getByName("sprint:unrated");
        await queue.call({ type: "join", ticket: other });
        const live = await Client.open("/v1/live", guest.jwt);
        await live.next("hello");
        live.send({ type: "search", mode: "sprint", rated: true });
        expect((await live.next("error")).code).toBe("account_required");
        live.send({ type: "search", mode: "sprint", rated: false });
        await live.next("searching");
        expect((await tick("sprint:unrated")).sort()).toEqual(
            [other.playerId, guest.playerId].sort(),
        );
        const offer = await live.next("ghostOffer");
        expect((offer.ghost as { ghost: boolean }).ghost).toBe(true);
        live.send({ type: "acceptGhost", offer: String(offer.offer) });
        await live.next("matched");
        expect(await activeMatch(other.playerId)).toBeNull();
        await queue.call({ type: "leave", playerId: other.playerId });
        live.close();
    });
});
