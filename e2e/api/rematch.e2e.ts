import { expect, test } from "@playwright/test";

import { DuelResult } from "@rally/contract/duel";

import { enter, newPlayer, pair, race, tick, tidy, type Player, type Side } from "./rally.ts";

// Rematch (product.md 2.9): both tap Rematch and a new match starts at once; one declining or
// leaving closes it; and after three rated games in 24 hours the pair's rematch is unrated.

test.afterEach(tidy);

/** Plays a Sprint already open on both sides to 20 for `winner`; returns the result. */
async function playOut(winner: Side, loser: Side): Promise<DuelResult> {
    await race(winner, 0, 20, [loser]);
    const result = DuelResult.parse(await loser.socket.next("result"));
    await loser.socket.next("saved", () => true, 15_000);
    return result;
}

async function rematch(a: Player, b: Player, sa: Side, sb: Side): Promise<[Side, Side, string]> {
    sa.socket.send({ type: "rematch", want: true });
    expect(await sb.socket.next("rematch")).toMatchObject({ seat: sa.seat, want: true });
    sb.socket.send({ type: "rematch", want: true });
    const start = await sa.socket.next("rematchStart");
    expect((await sb.socket.next("rematchStart")).matchId).toBe(start.matchId);
    const matchId = String(start.matchId);
    const [na, nb] = (await enter(matchId, a, b)) as [Side, Side];
    return [na, nb, matchId];
}

test("both accepting starts a rematch, and the pair's fourth rated game is unrated @s2.9 @s2.8", async () => {
    const a = await newPlayer({ prefix: "rematcha", ratings: { sprint: 1910 } });
    const b = await newPlayer({ prefix: "rematchb", ratings: { sprint: 1910 } });
    const { matchId } = await pair(a, b, "sprint");
    let [sa, sb] = (await enter(matchId, a, b)) as [Side, Side];
    const first = await playOut(sa, sb);
    expect(first.rematchRated).toBe(true);
    expect(first.rematchUntil).not.toBeNull();

    const [ra, rb, id] = await rematch(a, b, sa, sb);
    sa = ra;
    sb = rb;
    expect(id).not.toBe(matchId);
    const snapshot = sa.socket.all.find((m) => m.type === "snapshot");
    expect(snapshot).toMatchObject({ rated: true });
    const second = await playOut(sb, sa);
    expect(second.rematchRated).toBe(true);

    [sa, sb] = await rematch(a, b, sa, sb);
    const third = await playOut(sa, sb);
    // Three rated games between the pair in 24 hours: the next one would be unrated.
    expect(third.rematchRated).toBe(false);

    [sa, sb] = await rematch(a, b, sa, sb);
    expect(sa.socket.all.find((m) => m.type === "snapshot")).toMatchObject({ rated: false });
    const fourth = await playOut(sa, sb);
    for (const seat of fourth.seats) expect(seat.ratingAfter).toBeNull();
});

test("one player declining and leaving the result closes the rematch for the other @s2.9", async () => {
    const a = await newPlayer({ prefix: "declinea", ratings: { sprint: 1930 } });
    const b = await newPlayer({ prefix: "declineb", ratings: { sprint: 1930 } });
    const { matchId } = await pair(a, b, "sprint");
    const [sa, sb] = (await enter(matchId, a, b)) as [Side, Side];
    await playOut(sa, sb);
    sa.socket.send({ type: "rematch", want: true });
    await sb.socket.next("rematch", (m) => m.want === true);
    // Declining is relayed within the window, and leaving the result screen closes it, so
    // Rematch turns into New opponent on the other side.
    sb.socket.send({ type: "rematch", want: false });
    expect(await sa.socket.next("rematch", (m) => m.seat === sb.seat)).toMatchObject({
        want: false,
    });
    sb.socket.send({ type: "leave" });
    expect(await sa.socket.next("rematchClosed")).toMatchObject({ reason: "left" });
    expect(sa.socket.saw("rematchStart")).toBe(false);
    sa.socket.send({ type: "rematch", want: true });
    expect((await sa.socket.next("error")).code).toBe("match_over");
});

test("the rematch offer runs out after 15 seconds @s2.9", async () => {
    const a = await newPlayer({ prefix: "expirea", ratings: { sprint: 1950 } });
    const b = await newPlayer({ prefix: "expireb", ratings: { sprint: 1950 } });
    const { matchId } = await pair(a, b, "sprint");
    const [sa, sb] = (await enter(matchId, a, b)) as [Side, Side];
    await playOut(sa, sb);
    sa.socket.send({ type: "rematch", want: true });
    await sb.socket.next("rematch", (m) => m.want === true);
    await tick(15_500, sa, sb);
    expect(await sb.socket.next("rematchClosed")).toMatchObject({ reason: "expired" });
});
