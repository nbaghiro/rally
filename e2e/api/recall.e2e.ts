import { expect, test } from "@playwright/test";

import { DuelResult } from "@rally/contract/duel";
import { recallSchedule } from "@rally/rules/recall";

import { advance, enter, newPlayer, pair, tick, tidy, type Side } from "./rally.ts";

// Recall (product.md 2.6) between two scripted players: the same flashed sequence on both sides
// from a server start time, one try each inside the answer window, and sudden death.

test.afterEach(tidy);

type Sequence = { round: number; numbers: number[]; flashMs: number; startsAt: number };

async function sequence(side: Side, index: number): Promise<Sequence> {
    const m = await side.socket.next("sequence", (s) => s.round === index, 15_000);
    return m as unknown as Sequence;
}

function sum(side: Side, s: Sequence, value: number, elapsed: number): void {
    side.socket.send({
        type: "sum",
        round: s.round,
        value,
        elapsed,
        firstKey: Math.round(elapsed * 0.4),
        keys: [180, 240],
    });
}

/** Moves the clock to just after the answer field opens. */
async function toAnswer(s: Sequence, sides: Side[], after: number): Promise<void> {
    const opens = s.startsAt + recallSchedule(s).answerOpensAt;
    const now = await advance(0);
    await tick(Math.max(0, opens - now) + after, ...sides);
}

test("a Recall duel ends when one player is right and the other wrong @s2.6 @s2.3", async () => {
    const a = await newPlayer({ prefix: "recalla", ratings: { recall: 2180 } });
    const b = await newPlayer({ prefix: "recallb", ratings: { recall: 2180 } });
    const { matchId } = await pair(a, b, "recall");
    const [sa, sb] = (await enter(matchId, a, b)) as [Side, Side];

    // Round 0: both right, so both go on and the level rises.
    const s0 = await sequence(sa, 0);
    expect((await sequence(sb, 0)).numbers).toEqual(s0.numbers);
    const total0 = s0.numbers.reduce((x, y) => x + y, 0);
    await toAnswer(s0, [sa, sb], 1_200);
    sum(sa, s0, total0, 1_150);
    sum(sb, s0, total0, 1_100);
    const end0 = await sa.socket.next("recallEnd", (m) => m.round === 0);
    expect(end0.sum).toBe(total0);
    expect(end0.alive).toEqual([0, 1]);
    expect(end0.replay).toBe(false);

    // Round 1 is a longer or faster sequence; A is right and B is wrong, which ends it.
    await tick(2_600, sa, sb);
    const s1 = await sequence(sa, 1);
    expect(s1.numbers.length >= s0.numbers.length || s1.flashMs < s0.flashMs).toBe(true);
    const total1 = s1.numbers.reduce((x, y) => x + y, 0);
    await toAnswer(s1, [sa, sb], 2_000);
    sum(sa, s1, total1, 1_900);
    sum(sb, s1, total1 + 3, 1_950);
    const end1 = await sb.socket.next("recallEnd", (m) => m.round === 1);
    expect(end1.alive).toEqual([sa.seat]);
    const result = DuelResult.parse(await sb.socket.next("result", () => true, 10_000));
    expect(result.ending).toBe("finished");
    expect(result.seats.find((s) => s.seat === sa.seat)?.result).toBe(1);
    expect(result.seats.find((s) => s.seat === sb.seat)?.result).toBe(0);
});

test("replays a round with a new sequence when nobody is right @s2.6", async () => {
    const a = await newPlayer({ prefix: "recallc", ratings: { recall: 2190 } });
    const b = await newPlayer({ prefix: "recalld", ratings: { recall: 2190 } });
    const { matchId } = await pair(a, b, "recall");
    const [sa, sb] = (await enter(matchId, a, b)) as [Side, Side];
    const s0 = await sequence(sa, 0);
    const total0 = s0.numbers.reduce((x, y) => x + y, 0);
    await toAnswer(s0, [sa, sb], 1_000);
    sum(sa, s0, total0 - 1, 950);
    // B never answers: the window closes 8 seconds after it opens.
    await tick(8_600, sa, sb);
    const end0 = await sa.socket.next("recallEnd", (m) => m.round === 0);
    expect(end0.replay).toBe(true);
    expect(end0.alive).toEqual([0, 1]);
    await tick(2_600, sa, sb);
    const again = await sequence(sb, 1);
    expect(again.numbers).not.toEqual(s0.numbers);
});
