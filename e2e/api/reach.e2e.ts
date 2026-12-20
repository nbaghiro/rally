import { expect, test } from "@playwright/test";

import { DuelResult } from "@rally/contract/duel";
import type { DailyPath } from "@rally/rules/daily";

import {
    advance,
    enter,
    newPlayer,
    pair,
    solution,
    tick,
    tidy,
    type Message,
    type Side,
} from "./rally.ts";

// Reach (product.md 2.5) between two scripted players: the same tiles and target on both sides,
// steps checked on the server, live distances, the first exact answer winning the round with the
// latency rule for finishes within 250 ms, and best of five.

test.afterEach(tidy);

type Round = { round: number; tiles: number[]; target: number; startsAt: number };

async function round(side: Side, index: number): Promise<Round> {
    const m = await side.socket.next("round", (r) => r.round === index, 15_000);
    return m as unknown as Round;
}

function step(side: Side, r: Round, s: DailyPath[number], elapsed: number): void {
    side.socket.send({ type: "step", round: r.round, a: s.a, op: s.op, b: s.b, elapsed });
}

/** Every step but the last, so the finish can be timed. */
function prepare(side: Side, r: Round, path: DailyPath): void {
    for (const s of path.slice(0, -1)) step(side, r, s, 1_000);
}

async function roundEnd(side: Side, index: number): Promise<Message> {
    return side.socket.next("roundEnd", (m) => m.round === index, 10_000);
}

/** `winner` solves the round alone; the round closes 250 ms later. */
async function solveAlone(winner: Side, loser: Side, r: Round): Promise<Message> {
    const path = solution(r.tiles, r.target);
    const at = await advance(6_000);
    prepare(winner, r, path);
    step(winner, r, path.at(-1) as DailyPath[number], at - r.startsAt - 40);
    await tick(400, winner, loser);
    return roundEnd(loser, r.round);
}

test("a Reach best of five, with the latency rule deciding a close finish @s2.5 @s2.3", async () => {
    const a = await newPlayer({ prefix: "reacha", ratings: { reach: 2120 } });
    const b = await newPlayer({ prefix: "reachb", ratings: { reach: 2120 } });
    const { matchId } = await pair(a, b, "reach");
    const [sa, sb] = (await enter(matchId, a, b)) as [Side, Side];

    // Round 0: both reach the target 100 ms apart on the server. B's measured round trip is
    // long, and B's own time is earlier and inside what that round trip allows, so B wins.
    const r0 = await round(sa, 0);
    expect(await round(sb, 0)).toMatchObject({ tiles: r0.tiles, target: r0.target });
    const path = solution(r0.tiles, r0.target);
    prepare(sa, r0, path);
    prepare(sb, r0, path);
    sb.socket.stopPinging();
    await sb.socket.ping(300);
    const t0 = await advance(5_000);
    step(sa, r0, path.at(-1) as DailyPath[number], t0 - r0.startsAt - 40);
    const t1 = await advance(100);
    step(sb, r0, path.at(-1) as DailyPath[number], t1 - r0.startsAt - 200);
    const end0 = await roundEnd(sa, 0);
    sb.socket.startPinging();
    expect(end0.winner).toBe(sb.seat);
    expect(end0.replay).toBe(false);
    const solved = (end0.seats as { seat: number; solvedMs: number | null }[]).map(
        (s) => s.solvedMs,
    );
    expect(solved.every((ms) => ms !== null)).toBe(true);
    expect(sa.socket.saw("distance", (m) => m.seat === sb.seat && m.distance === 0)).toBe(true);

    // Round 1: a finish more than 250 ms later loses on the server's clock, whatever it claims.
    await tick(3_100, sa, sb);
    const r1 = await round(sa, 1);
    const path1 = solution(r1.tiles, r1.target);
    prepare(sa, r1, path1);
    prepare(sb, r1, path1);
    const t2 = await advance(5_000);
    step(sa, r1, path1.at(-1) as DailyPath[number], t2 - r1.startsAt - 40);
    await advance(260);
    step(sb, r1, path1.at(-1) as DailyPath[number], 100);
    await tick(100, sa, sb);
    expect((await roundEnd(sb, 1)).winner).toBe(sa.seat);

    // Rounds 2 and 3 go to A, who wins the match 3 to 1.
    for (const index of [2, 3]) {
        await tick(3_100, sa, sb);
        const r = await round(sa, index);
        const end = await solveAlone(sa, sb, r);
        expect(end.winner).toBe(sa.seat);
    }
    const result = DuelResult.parse(await sa.socket.next("result", () => true, 10_000));
    expect(result.ending).toBe("finished");
    expect(result.seats.find((s) => s.seat === sa.seat)).toMatchObject({ result: 1, score: 3 });
    expect(result.seats.find((s) => s.seat === sb.seat)).toMatchObject({ result: 0, score: 1 });
});

test("refuses a step with a tile that isn't on the board @s2.5", async () => {
    const a = await newPlayer({ prefix: "reachc", ratings: { reach: 2140 } });
    const b = await newPlayer({ prefix: "reachd", ratings: { reach: 2140 } });
    const { matchId } = await pair(a, b, "reach");
    const [sa, sb] = (await enter(matchId, a, b)) as [Side, Side];
    const r0 = await round(sa, 0);
    const missing = Math.max(...r0.tiles) * 7 + 1;
    step(sa, r0, { a: missing, op: "+", b: r0.tiles[0] as number }, 900);
    expect((await sa.socket.next("error")).code).toBe("bad_request");
    // Nobody reaching the target: the closest tile wins the round when the time runs out.
    const path = solution(r0.tiles, r0.target);
    prepare(sb, r0, path);
    await tick(41_000, sa, sb);
    const end = await roundEnd(sa, 0);
    expect(end.replay === true || end.winner === sb.seat).toBe(true);
});
