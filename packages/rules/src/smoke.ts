/**
 * One run over the rules with fixed seeds and inputs, small enough to compare whole. The same
 * function runs under Node, in workerd beside the Worker and under the app's Jest preset, and
 * each compares the result with the committed `smoke.json`, so an engine that disagrees on
 * integer maths, sorting, floating point or Intl shows up as a failing test in that runtime.
 */

import { addDays, localDate, startOfDate, zoneOffset } from "./calendar.ts";
import { dailyNumber, dailyOutcome, dailyPuzzle, fiveADay, fiveScore } from "./daily.ts";
import { division, nextDivision } from "./divisions.ts";
import { expectedScore, glicko2, rateDuel, START } from "./glicko.ts";
import { checkTyped, EMPTY_KEYPAD, pressKey } from "./keypad.ts";
import { compareFinishes } from "./latency.ts";
import { table, tierName, weekOf } from "./leagues.ts";
import { pickOpponent, searchWindow, type Ticket } from "./matchmaking.ts";
import { proState } from "./pro.ts";
import { overallRating } from "./ratings.ts";
import { createRandom, deriveSeed, seedFromText } from "./random.ts";
import { reachPuzzle, reachRound, solve } from "./reach.ts";
import { flashTime, recallRound, recallSchedule, recallStanding } from "./recall.ts";
import { NEW_SPRINT_SEAT, sprintAnswer, sprintResult, sprintStream } from "./sprint.ts";
import { streak } from "./streaks.ts";
import { scoreSuspicion } from "./suspicion.ts";
import { type Activity, earned, level, totalXp } from "./xp.ts";

const SEEDS = [1, 20261218, 4_503_599_627_370_495];
const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);
const DAY = 86_400_000;

function round6(value: number): number {
    return Math.round(value * 1e6) / 1e6;
}

function random() {
    const r = createRandom(20261218);
    return {
        next: Array.from({ length: 4 }, () => r.next()),
        int: Array.from({ length: 4 }, () => r.int(1, 99)),
        seedFromText: seedFromText("five:2026-12-18"),
        deriveSeed: deriveSeed(20261218, "reach", 2, 1),
    };
}

function sprint() {
    const streams = SEEDS.map((seed) =>
        ([0, 1, 2, 3] as const).map((band) =>
            sprintStream(1, seed, band)
                .slice(0, 6)
                .map((q) => [q.template, q.a, q.op, q.b, q.answer]),
        ),
    );
    const stream = sprintStream(1, SEEDS[1] as number, 2);
    let seat = NEW_SPRINT_SEAT;
    const outcomes: string[] = [];
    const plays: [number, number][] = [
        [0, stream[0]?.answer ?? 0],
        [1, -1],
        [1, -1],
        [1, -2],
        [1, -3],
        [1, stream[1]?.answer ?? 0],
    ];
    let now = 1_000;
    for (const [index, value] of plays) {
        const answered = sprintAnswer(seat, stream, index === seat.index ? index : -1, value, now);
        seat = answered.seat;
        outcomes.push(answered.outcome);
        now += 600;
    }
    const result = sprintResult([
        { score: 20, scoredAt: 41_000, finish: { serverMs: 41_000, clientMs: 40_950, rttMs: 60 } },
        { score: 20, scoredAt: 41_100, finish: { serverMs: 41_100, clientMs: 40_900, rttMs: 300 } },
    ]);
    return { streams, outcomes, seat, result };
}

function keypad() {
    let state = EMPTY_KEYPAD;
    const presses: (string | null)[] = [];
    const keys = ["4", "7", "4", "2", "backspace", "minus", "4", "2"] as const;
    for (const [i, key] of keys.entries()) {
        const press = pressKey(state, key, 42, 500 + i * 400, false);
        state = press.state;
        presses.push(press.result);
    }
    return { presses, checks: [checkTyped("4", 42), checkTyped("42", 42), checkTyped("43", 42)] };
}

function reach() {
    const puzzles = SEEDS.map((seed) =>
        ([0, 1, 2] as const).map((band) => {
            const puzzle = reachPuzzle(1, seed, band, 0);
            return [puzzle.tiles, puzzle.target, puzzle.steps, puzzle.solutions];
        }),
    );
    const solved = solve([75, 6, 25, 8, 3]);
    const sample = [467, 100, 999, 31].map((value) => {
        const found = solved.get(value);
        return found ? [value, found.steps, found.solutions] : [value, null];
    });
    const round = reachRound(
        [
            {
                exact: { serverMs: 9_000, clientMs: 8_900, rttMs: 80 },
                distance: 0,
                distanceAtMs: 0,
            },
            { distance: 3, distanceAtMs: 5_000 },
        ],
        0,
    );
    return { puzzles, reachable: solved.size, sample, round };
}

function recall() {
    const rounds = SEEDS.map((seed) =>
        ([0, 1, 2, 3] as const).map((band) => {
            const r = recallRound(1, seed, band, 2);
            return [r.numbers, r.flashMs, r.sum];
        }),
    );
    const first = recallRound(1, SEEDS[0] as number, 1, 0);
    const schedule = recallSchedule(first);
    const standing = recallStanding(2, [
        [
            { correct: true, ms: 2_100 },
            { correct: true, ms: 2_400 },
        ],
        [{ correct: false }, { correct: false }],
        [{ correct: true, ms: 1_900 }, { correct: false }],
    ]);
    return { rounds, flash: [flashTime(0, 0), flashTime(3, 12)], schedule, standing };
}

function daily() {
    const days = ["2026-12-18", "2027-02-28", "2028-02-29"];
    const puzzles = days.map((day) => {
        const puzzle = dailyPuzzle(1, day);
        return [day, puzzle.tiles, puzzle.target];
    });
    const five = fiveADay(1, "2026-12-18").map((q) => [q.template, q.a, q.op, q.b, q.answer]);
    const puzzle = dailyPuzzle(1, "2026-12-18");
    const outcome = dailyOutcome(puzzle, [{ a: puzzle.tiles[0] ?? 1, op: "+", b: 1 }], 0, 31_000);
    return {
        puzzles,
        five,
        outcome,
        number: dailyNumber("2027-07-20", "2026-12-18"),
        fiveScore: fiveScore([1200, null, 900, 1500, 800]),
    };
}

function ratings() {
    const after = glicko2({ rating: 1500, deviation: 200, volatility: 0.06 }, [
        { rating: 1400, deviation: 30, score: 1 },
        { rating: 1550, deviation: 100, score: 0 },
        { rating: 1700, deviation: 300, score: 0 },
    ]);
    const duel = rateDuel({
        player: { rating: { rating: 1412, deviation: 62, volatility: 0.06 }, playedAt: NOW - DAY },
        opponent: { rating: { rating: 1409, deviation: 70, volatility: 0.06 }, playedAt: NOW },
        score: 1,
        ghost: true,
        now: NOW,
    });
    return {
        glicko: [round6(after.rating), round6(after.deviation), round6(after.volatility)],
        duel: [round6(duel.after.rating), round6(duel.after.deviation), round6(duel.change)],
        expected: round6(expectedScore(START, { rating: 1400, deviation: 80, score: 0 })),
        division: [division([1390, 1410, 1380, 1370]), division([1180, 1220])],
        next: nextDivision(1450, "gold"),
        overall: overallRating({
            sprint: { rating: 1500, provisional: false },
            reach: { rating: 1300, provisional: false },
            recall: { rating: 1800, provisional: true },
        }),
    };
}

function matchmaking() {
    const ticket = (id: string, rating: number, joinedAt: number): Ticket => ({
        playerId: id,
        rating,
        provisional: false,
        joinedAt,
        region: id === "c" ? "eu" : "us",
        blocked: id === "d" ? ["a"] : [],
        held: false,
        pairCounts: {},
    });
    const me = ticket("a", 1400, NOW - 10_000);
    const others = [
        ticket("b", 1460, NOW - 3_000),
        ticket("c", 1440, NOW - 9_000),
        ticket("d", 1405, NOW - 20_000),
    ];
    return {
        windows: [0, 4, 8, 12.5, 26, 40].map((s) => [
            searchWindow(s, false),
            searchWindow(s, true),
        ]),
        picked: pickOpponent(me, others, true, NOW)?.playerId ?? null,
        close: compareFinishes(
            { serverMs: 1_000, clientMs: 990, rttMs: 40 },
            { serverMs: 1_200, clientMs: 1_050, rttMs: 200 },
        ),
    };
}

function calendar() {
    // Zones whose rules weren't changing when this was written. Runtimes ship different tz
    // databases (decisions.md, 18 December 2026), so a zone with a recent rule change would
    // make this test about tzdata versions instead of the rules.
    const zones = ["UTC", "Asia/Kolkata", "Europe/London", "Australia/Lord_Howe", "Etc/GMT+12"];
    return {
        local: zones.map((zone) => [localDate(NOW, zone), zoneOffset(NOW, zone)]),
        starts: zones.map((zone) => startOfDate("2026-03-08", zone)),
        addDays: addDays("2028-02-28", 1),
    };
}

function progress() {
    const today = localDate(NOW, "Asia/Kolkata");
    const days = Array.from({ length: 16 }, (_, i) => ({ day: addDays(today, -i) }))
        .filter((_, i) => i !== 4 && i !== 9)
        .map((d) => ({ ...d, zone: "Asia/Kolkata" }));
    const activities: Activity[] = [
        { kind: "rated", at: NOW - 3_000, day: today, win: true, opponentId: "b" },
        { kind: "rated", at: NOW - 2_000, day: today, win: false, opponentId: null },
        { kind: "daily", at: NOW - 1_000, day: today, solved: true },
        { kind: "five", at: NOW - 900, day: today, correct: 4 },
        ...Array.from({ length: 8 }, (_, i): Activity => ({
            kind: "drill",
            at: NOW - 800 + i,
            day: today,
        })),
    ];
    const xp = earned(activities);
    const week = weekOf(NOW, 4);
    const standings = Array.from({ length: 12 }, (_, i) => ({
        playerId: `p${i}`,
        points: (i * 37) % 90,
        reachedAt: NOW - i * 1_000,
    }));
    return {
        streak: streak({ days, outages: [], today, zone: "Asia/Kolkata" }),
        xp: xp.map((e) => e.xp),
        total: totalXp(activities),
        level: level(1_234),
        week,
        table: table(standings, 2).map((row) => [row.playerId, row.place, row.move]),
        tier: tierName(5),
    };
}

function safety() {
    const answers = Array.from({ length: 20 }, (_, i) => ({
        template: i % 4,
        ms: 400 + ((i * 97) % 900),
        clientMs: 380 + ((i * 97) % 900),
        firstKeyMs: 120 + ((i * 53) % 400),
        keyIntervals: [90, 95, 92],
    }));
    const suspicion = scoreSuspicion({
        answers,
        floors: new Map([
            [0, 450],
            [1, 500],
            [2, 700],
            [3, 900],
        ]),
        history: new Map([[0, { median: 1_400, spread: 300, count: 40 }]]),
        rttMs: 80,
        attested: false,
    });
    const pro = proState(
        [
            { type: "trial", product: "rally_pro_yearly", expiresAt: NOW + 7 * DAY, at: NOW - DAY },
            { type: "cancellation", product: "rally_pro_yearly", expiresAt: null, at: NOW },
        ],
        NOW + DAY,
    );
    return { suspicion: round6(suspicion.score), pro };
}

export function smoke() {
    return {
        random: random(),
        sprint: sprint(),
        keypad: keypad(),
        reach: reach(),
        recall: recall(),
        daily: daily(),
        ratings: ratings(),
        matchmaking: matchmaking(),
        calendar: calendar(),
        progress: progress(),
        safety: safety(),
    };
}
