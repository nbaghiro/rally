import { expect, test } from "@playwright/test";

import { DuelResult, DuelSnapshot } from "@rally/contract/duel";
import { MatchRecord } from "@rally/contract/history";

import {
    answer,
    call,
    enter,
    json,
    newPlayer,
    pair,
    race,
    rows,
    tick,
    tidy,
    type Side,
} from "./rally.ts";

// Sprint between two scripted players paired by the queue (product.md 2.4): the same seeded
// questions on both sides, first to 20 correct, or the higher score when the 90 seconds run out.

test.afterEach(tidy);

test("a rated Sprint to 20 between two queued players @s2.4 @s2.3", async () => {
    const a = await newPlayer({ prefix: "sprinta", ratings: { sprint: 2210 } });
    const b = await newPlayer({ prefix: "sprintb", ratings: { sprint: 2210 } });
    const { matchId } = await pair(a, b, "sprint");
    const [sa, sb] = (await enter(matchId, a, b)) as [Side, Side];

    const first = DuelSnapshot.parse(sa.socket.all.find((m) => m.type === "snapshot"));
    expect(first).toMatchObject({ matchId, mode: "sprint", kind: "queue", rated: true });
    expect(first.seats.map((s) => s.player?.id).sort()).toEqual([a.playerId, b.playerId].sort());
    // Both sides race the same seeded questions.
    expect(sb.question(0)).toEqual(sa.question(0));
    expect(sb.question(2)).toEqual(sa.question(2));

    await race(sa, 0, 3, [sb]);
    const seen = await sb.socket.next("progress", (m) => m.seat === sa.seat && m.score === 3);
    expect(seen.idx).toBe(3);
    await answer(sb, 0, { others: [sa] });
    await race(sa, 3, 20, [sb]);

    const result = DuelResult.parse(await sb.socket.next("result"));
    expect(result.ending).toBe("finished");
    const winner = result.seats.find((s) => s.seat === sa.seat);
    const loser = result.seats.find((s) => s.seat === sb.seat);
    expect(winner).toMatchObject({ result: 1, score: 20 });
    expect(loser).toMatchObject({ result: 0, score: 1 });
    await sb.socket.next("saved", () => true, 15_000);

    const record = await json(
        await call("GET", `/v1/matches/${matchId}`, { jwt: a.jwt }),
        MatchRecord,
    );
    expect(record).toMatchObject({
        mode: "sprint",
        kind: "queue",
        rated: true,
        ending: "finished",
    });
    expect(record.seats.find((s) => s.seat === sa.seat)?.answers).toHaveLength(20);
    const stored = await rows("select seat, result from seats where match_id = $1 order by seat", [
        matchId,
    ]);
    expect(stored).toHaveLength(2);
});

test("a Sprint ends at 90 seconds with the higher score winning @s2.4", async () => {
    const a = await newPlayer({ prefix: "clocka", ratings: { sprint: 2240 } });
    const b = await newPlayer({ prefix: "clockb", ratings: { sprint: 2240 } });
    const { matchId } = await pair(a, b, "sprint");
    const [sa, sb] = (await enter(matchId, a, b)) as [Side, Side];
    await race(sa, 0, 4, [sb]);
    await race(sb, 0, 2, [sa]);
    const start = DuelSnapshot.parse(sa.socket.all.find((m) => m.type === "snapshot"));
    expect(start.endsAt === null || start.endsAt > 0).toBe(true);
    await tick(90_000, sa, sb);
    const result = DuelResult.parse(await sa.socket.next("result"));
    expect(result.ending).toBe("finished");
    expect(result.seats.find((s) => s.seat === sa.seat)).toMatchObject({ result: 1, score: 4 });
    expect(result.seats.find((s) => s.seat === sb.seat)).toMatchObject({ result: 0, score: 2 });
});
