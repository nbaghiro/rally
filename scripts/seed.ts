// `pnpm db:seed`: fills a local database with demo data. Players across every division in each
// mode with 60 days of rated duels played out with the rules package (so ratings, ghosts, floors
// and leaderboards come from real Glicko-2 updates), a ghost pool for every mode and band, the
// daily schedule for the next 60 days, leagues in several timezone bands, friends, a held player,
// a Pro player, a trialling player, staff in each role and the demo accounts in
// packages/db/src/demo.ts. Refuses to touch anything but a local database unless told to.
import { parseArgs } from "node:util";

import { databaseUrl } from "@rally/db/connection";
import { DEMO_ACCOUNTS, DEMO_GUEST_ID, DEMO_STAFF } from "@rally/db/demo";
import { pgDriver, type Driver, type Statement } from "@rally/db/driver";
import { schedulePuzzles } from "@rally/db/daily";
import { saveEvents } from "@rally/db/events";
import { askFriend, acceptFriend, block } from "@rally/db/friends";
import { refreshFloors, refreshGhosts } from "@rally/db/ghosts";
import { settle } from "@rally/db/leagues";
import {
    matchId,
    matchWrite,
    type AnswerFact,
    type MatchWrite,
    type Mode,
    type Result,
} from "@rally/db/matches";
import { savePurchase, recordPush } from "@rally/db/money";
import { createGuest, saveDevice } from "@rally/db/players";
import { addDay, addOutage, saveDrill } from "@rally/db/progress";
import { setRating } from "@rally/db/ratings";
import { addSanction, audit, fileReport, saveStaff } from "@rally/db/safety";
import { addDays, localDate, zoneOffset } from "@rally/rules/calendar";
import { buildDailyPool, dailyPuzzle, fiveADay } from "@rally/rules/daily";
import { divisionFor } from "@rally/rules/divisions";
import { rateDuel, type Rating } from "@rally/rules/glicko";
import { bandFor, firstTier, weekEnds, weekOf } from "@rally/rules/leagues";
import { createRandom, type Random } from "@rally/rules/random";
import { reachBandFor, reachPuzzle, treeToPath } from "@rally/rules/reach";
import { recallBandFor, recallRound } from "@rally/rules/recall";
import { sprintBandFor, sprintStream } from "@rally/rules/sprint";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const MODES: Mode[] = ["sprint", "reach", "recall"];
const SEED_STAFF = "admin@rally.test";

type Person = {
    id: string;
    username: string;
    country: string;
    timezone: string;
    born: string;
    /** Rating each mode settles towards. */
    skill: Record<Mode, number>;
    /** Relative chance of being picked for a duel. */
    activity: number;
    settings?: Record<string, unknown>;
};

type State = Rating & { playedAt: number };

const PLACES: [string, string][] = [
    ["IN", "Asia/Kolkata"],
    ["GB", "Europe/London"],
    ["US", "America/New_York"],
    ["US", "America/Los_Angeles"],
    ["JP", "Asia/Tokyo"],
    ["BR", "America/Sao_Paulo"],
    ["NG", "Africa/Lagos"],
    ["PL", "Europe/Warsaw"],
    ["DE", "Europe/Berlin"],
    ["AU", "Australia/Sydney"],
    ["CA", "America/Toronto"],
    ["ID", "Asia/Jakarta"],
];

const FIRST = [
    "aarav",
    "ishaan",
    "diya",
    "kavya",
    "rohan",
    "meera",
    "arjun",
    "ananya",
    "vikram",
    "nisha",
    "oliver",
    "isla",
    "freya",
    "jack",
    "maya",
    "leo",
    "chloe",
    "ethan",
    "zara",
    "noah",
    "yuki",
    "kenji",
    "sora",
    "hana",
    "mateus",
    "beatriz",
    "chidi",
    "ada",
    "emeka",
    "zofia",
    "kuba",
    "anna",
    "felix",
    "mia",
    "jonas",
    "ella",
    "liam",
    "ava",
    "omar",
    "sara",
    "dewi",
    "budi",
    "lucas",
    "nina",
    "theo",
    "ruby",
    "kofi",
    "amina",
    "pablo",
    "elif",
];

// The design's names, so the seeded app looks like the approved screens.
const DESIGN = ["haruto", "noor.r", "devon_ok", "ines.c"];

function pickPlace(r: Random): [string, string] {
    return r.pick(PLACES);
}

function people(r: Random, count: number): Person[] {
    const list: Person[] = [];
    const taken = new Set<string>(Object.values(DEMO_ACCOUNTS).map((a) => a.username));
    const name = () => {
        for (;;) {
            const first = r.pick(FIRST);
            const style = r.int(0, 3);
            const tail = r.int(1, 99);
            const username =
                style === 0
                    ? first
                    : style === 1
                      ? `${first}.${String.fromCharCode(97 + r.int(0, 25))}`
                      : style === 2
                        ? `${first}_${tail}`
                        : `${first}${tail}`;
            if (!taken.has(username)) {
                taken.add(username);
                return username;
            }
        }
    };
    // Spread from 750 to 2050 so every division and every question band has players.
    for (let i = 0; i < count; i++) {
        const base = 750 + ((i + 0.5) / count) * 1300;
        const [country, timezone] = pickPlace(r);
        list.push({
            id: crypto.randomUUID(),
            username: i < DESIGN.length ? (DESIGN[i] as string) : name(),
            country,
            timezone,
            born: `${r.int(1975, 2008)}-${String(r.int(1, 12)).padStart(2, "0")}-01`,
            skill: {
                sprint: base + r.int(-60, 60),
                reach: base + r.int(-120, 120),
                recall: base + r.int(-120, 120),
            },
            activity: 0.5 + r.float() * 2,
        });
    }
    return list;
}

function demoPeople(): Person[] {
    const d = DEMO_ACCOUNTS;
    const make = (
        account: { id: string; username: string },
        skill: [number, number, number],
        place: [string, string],
        extra: Partial<Person> = {},
    ): Person => ({
        id: account.id,
        username: account.username,
        country: place[0],
        timezone: place[1],
        born: "1996-05-01",
        skill: { sprint: skill[0], reach: skill[1], recall: skill[2] },
        activity: 3,
        ...extra,
    });
    return [
        make(d.amara, [1430, 1380, 1290], ["GB", "Europe/London"]),
        make(d.priya, [1415, 1460, 1350], ["GB", "Europe/London"]),
        make(d.pro, [1440, 1300, 1500], ["DE", "Europe/Berlin"]),
        make(d.trial, [1450, 1250, 1210], ["PL", "Europe/Warsaw"]),
        make(d.held, [1950, 1500, 1600], ["US", "America/New_York"]),
        make(d.teen, [1440, 1180, 1150], ["NG", "Africa/Lagos"], {
            born: "2011-03-01",
            settings: { privacy: { challenges: "friends", findable: false } },
        }),
        make(d.leaving, [1405, 1100, 1050], ["PL", "Europe/Warsaw"], { activity: 1 }),
        make(d.review, [1250, 1200, 1150], ["US", "America/Los_Angeles"], { activity: 2 }),
    ];
}

/** A log-normal factor around 1, so answer times have a realistic long tail. */
function jitter(r: Random, spread: number): number {
    const u = Math.max(1e-9, r.float());
    const v = r.float();
    return Math.exp(spread * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v));
}

type Played = { answers: AnswerFact[][]; results: [Result, Result]; seed: number };

function playSprint(r: Random, ratings: [number, number], seed: number, cheat: boolean[]): Played {
    const stream = sprintStream(1, seed, sprintBandFor(ratings));
    const runs = ratings.map((rating, seat) => {
        const mean = Math.min(4500, Math.max(950, 4300 - (rating - 800) * 2.6));
        const wrongRate = Math.max(0.02, 0.12 - (rating - 800) / 15000);
        const rows: AnswerFact[] = [];
        let clock = 0;
        let correct = 0;
        let finishedAt = Infinity;
        for (const q of stream) {
            if (clock >= 90_000 || correct >= 20) break;
            let wrong = 0;
            while (wrong < 3 && r.chance(wrongRate)) wrong++;
            const base = cheat[seat] ? 300 + r.int(0, 60) : mean * (1 + (q.template % 6) * 0.12);
            const ms = Math.max(
                cheat[seat] ? 280 : 420,
                Math.round(base * (cheat[seat] ? 1 : jitter(r, 0.35))),
            );
            const spent = ms + wrong * 900;
            if (clock + spent > 90_000) break;
            clock += spent;
            const missed = wrong >= 3;
            if (!missed) correct++;
            if (correct === 20 && finishedAt === Infinity) finishedAt = clock;
            rows.push({
                idx: q.index,
                template: q.template,
                ms: missed ? null : spent,
                wrong,
                value: null,
            });
        }
        return { rows, correct, finishedAt, clock };
    });
    const [a, b] = runs as [(typeof runs)[0], (typeof runs)[0]];
    let results: [Result, Result];
    if (a.finishedAt !== b.finishedAt) results = a.finishedAt < b.finishedAt ? [1, 0] : [0, 1];
    else if (a.correct !== b.correct) results = a.correct > b.correct ? [1, 0] : [0, 1];
    else results = [0.5, 0.5];
    return { answers: [a.rows, b.rows], results, seed };
}

function playReach(r: Random, ratings: [number, number], seed: number): Played {
    const band = reachBandFor(ratings);
    const rows: [AnswerFact[], AnswerFact[]] = [[], []];
    const points = [0, 0];
    let round = 0;
    for (let idx = 0; idx < 7 && points[0] !== 3 && points[1] !== 3 && round < 5; idx++) {
        const puzzle = reachPuzzle(1, seed, band, round);
        const tries = ratings.map((rating) => {
            const exact = r.chance(Math.min(0.9, Math.max(0.15, 0.4 + (rating - 1200) / 1600)));
            const ms = Math.round(
                Math.min(39_000, Math.max(5000, (26_000 - (rating - 1000) * 9) * jitter(r, 0.3))),
            );
            const distance = exact ? 0 : r.int(1, 12);
            return { exact, ms, distance };
        });
        const [x, y] = tries as [(typeof tries)[0], (typeof tries)[0]];
        let winner: number | null;
        if (x.exact || y.exact) {
            winner = x.exact && y.exact ? (x.ms <= y.ms ? 0 : 1) : x.exact ? 0 : 1;
        } else if (x.distance !== y.distance) {
            winner = x.distance < y.distance ? 0 : 1;
        } else {
            winner = null;
        }
        tries.forEach((t, seat) => {
            rows[seat as 0 | 1].push({
                idx,
                template: band,
                ms: winner === seat ? t.ms : null,
                wrong: 0,
                value: puzzle.target + (seat % 2 === 0 ? t.distance : -t.distance),
            });
        });
        if (winner !== null) {
            points[winner] = (points[winner] ?? 0) + 1;
            round++;
        }
    }
    const [pa, pb] = points as [number, number];
    const results: [Result, Result] = pa === pb ? [0.5, 0.5] : pa > pb ? [1, 0] : [0, 1];
    return { answers: rows, results, seed };
}

function playRecall(r: Random, ratings: [number, number], seed: number): Played {
    const band = recallBandFor(ratings);
    const rows: [AnswerFact[], AnswerFact[]] = [[], []];
    const totals = [0, 0];
    let level = 0;
    let attempt = 0;
    let misses = 0;
    for (let idx = 0; idx < 20; idx++) {
        const sequence = recallRound(1, seed, band, level, attempt);
        const right = ratings.map((rating) =>
            r.chance(Math.min(0.99, Math.max(0.05, 0.97 - level * 0.07 + (rating - 1200) / 2500))),
        );
        right.forEach((ok, seat) => {
            const ms = Math.round(1500 + 2500 * jitter(r, 0.3));
            if (ok) totals[seat] = (totals[seat] ?? 0) + ms;
            rows[seat as 0 | 1].push({
                idx,
                template: level,
                ms: ok ? ms : null,
                wrong: ok ? 0 : 1,
                value: ok ? sequence.sum : sequence.sum + r.int(1, 9),
            });
        });
        if (right[0] !== right[1]) {
            return { answers: rows, results: right[0] ? [1, 0] : [0, 1], seed };
        }
        if (right[0]) {
            level++;
            attempt = 0;
            misses = 0;
        } else {
            attempt++;
            misses++;
            if (misses >= 2) break;
        }
    }
    const [ta, tb] = totals as [number, number];
    return { answers: rows, results: ta === tb ? [0.5, 0.5] : ta < tb ? [1, 0] : [0, 1], seed };
}

export type SeedOptions = {
    now: number;
    /** Generated players besides the demo accounts. */
    players: number;
    /** Rated duels per mode over the 60 days. */
    duels: number;
    random?: number;
};

type Counts = Record<string, number>;

export async function seed(db: Driver, options: SeedOptions): Promise<Counts> {
    const r = createRandom(options.random ?? 2026);
    const now = Math.floor(options.now / HOUR) * HOUR;
    const start = now - 61 * DAY;
    const today = localDate(now, "UTC");
    const queue: Statement[] = [];
    const counts: Counts = {};
    const flush = async () => {
        if (queue.length > 0) await db.transaction(queue.splice(0));
    };
    const push = async (...statements: Statement[]) => {
        queue.push(...statements);
        if (queue.length >= 400) await flush();
    };

    await db.query({
        text: `select make_partitions(($1::date - make_interval(months => m))::date)
            from generate_series(0, 3) as m`,
        values: [today],
    });
    await db.query({
        text: "select make_partitions(($1::date + interval '1 month')::date)",
        values: [today],
    });

    const everyone = [...demoPeople(), ...people(r, options.players)];
    const byId = new Map(everyone.map((p) => [p.id, p]));
    const newcomer = DEMO_ACCOUNTS.newcomer;
    for (const p of [
        ...everyone,
        {
            id: newcomer.id,
            username: newcomer.username,
            country: "IN",
            timezone: "Asia/Kolkata",
            born: "2003-09-01",
            settings: undefined,
        },
    ]) {
        const joined = start - r.int(1, 300) * DAY;
        await push({
            text: `insert into players (id, username, born, country, timezone, settings, created_at,
                    signed_up_at, deleted_at)
                values ($1, $2, $3, $4, $5, $6, $7, $7, $8)`,
            values: [
                p.id,
                p.username,
                p.born,
                p.country,
                p.timezone,
                JSON.stringify(p.settings ?? {}),
                new Date(p.id === newcomer.id ? now - 2 * HOUR : joined).toISOString(),
                p.id === DEMO_ACCOUNTS.leaving.id ? new Date(now - 10 * DAY).toISOString() : null,
            ],
        });
    }
    counts.players = everyone.length + 1;

    // Starting ratings near each player's skill, recorded as resets so `rebuild-ratings` agrees.
    const states = new Map<string, State>();
    const key = (id: string, mode: Mode) => `${id}:${mode}`;
    for (const p of everyone) {
        for (const mode of MODES) {
            const state: State = {
                rating: Math.round(p.skill[mode] + r.int(-80, 80)),
                deviation: 160,
                volatility: 0.06,
                playedAt: start,
            };
            states.set(key(p.id, mode), state);
            await push(
                ...setRating({
                    staff: SEED_STAFF,
                    action: "rating.reset",
                    playerId: p.id,
                    mode,
                    rating: state.rating,
                    deviation: state.deviation,
                    volatility: state.volatility,
                    reason: "Demo data: starting rating",
                    at: new Date(start).toISOString(),
                }),
            );
        }
    }

    const cheater = DEMO_ACCOUNTS.held.id;
    const recorded: {
        matchId: string;
        seat: number;
        playerId: string;
        mode: Mode;
        at: number;
        rating: number;
        answers: AnswerFact[];
        seed: number;
    }[] = [];
    const weights = everyone.map((p) => p.activity);
    let matches = 0;

    const writeDuel = async (
        mode: Mode,
        at: number,
        sides: [Person, Person],
        kind: MatchWrite["kind"],
    ) => {
        const before = sides.map((p) => states.get(key(p.id, mode)) as State);
        const seedValue = r.int(1, 2 ** 31);
        const played =
            mode === "sprint"
                ? playSprint(
                      r,
                      sides.map((p) => p.skill.sprint) as [number, number],
                      seedValue,
                      sides.map((p) => p.id === cheater),
                  )
                : mode === "reach"
                  ? playReach(r, sides.map((p) => p.skill.reach) as [number, number], seedValue)
                  : playRecall(r, sides.map((p) => p.skill.recall) as [number, number], seedValue);
        const id = matchId(at - 95_000);
        const rated = sides.map((_side, i) => {
            const other = 1 - i;
            return rateDuel({
                player: { rating: before[i] as State, playedAt: (before[i] as State).playedAt },
                opponent: {
                    rating: before[other] as State,
                    playedAt: (before[other] as State).playedAt,
                },
                score: played.results[i] as number,
                ghost: false,
                now: at,
            });
        });
        const write: MatchWrite = {
            id,
            mode,
            kind,
            rated: true,
            seed: seedValue,
            generator: 1,
            settings: {},
            room: null,
            colo: r.pick(["LHR", "BOM", "IAD", "NRT", "GRU", "FRA", "SYD"]),
            startedAt: new Date(at - 95_000).toISOString(),
            endedAt: new Date(at).toISOString(),
            ending: "finished",
            seats: sides.map((p, i) => {
                const rating = rated[i]!;
                return {
                    seat: i,
                    playerId: p.id,
                    ghost: null,
                    result: played.results[i] ?? null,
                    rating: rating.before.rating,
                    deviation: rating.before.deviation,
                    ratingAfter: rating.after.rating,
                    deviationAfter: rating.after.deviation,
                    volatilityAfter: rating.after.volatility,
                    suspicion:
                        p.id === cheater ? 1.4 + r.float() * 0.4 : Math.round(r.float() * 20) / 100,
                    answers: played.answers[i] ?? [],
                };
            }),
            ratings: sides.map((p, i) => ({
                playerId: p.id,
                rating: rated[i]!.after.rating,
                deviation: rated[i]!.after.deviation,
                volatility: rated[i]!.after.volatility,
            })),
            days: sides.map((p) => ({ playerId: p.id, day: localDate(at, p.timezone) })),
        };
        sides.forEach((p, i) => {
            states.set(key(p.id, mode), { ...rated[i]!.after, playedAt: at });
            recorded.push({
                matchId: id,
                seat: i,
                playerId: p.id,
                mode,
                at,
                rating: rated[i]!.before.rating,
                answers: played.answers[i] ?? [],
                seed: seedValue,
            });
        });
        await push(...matchWrite(write));
        matches++;
    };

    for (const mode of MODES) {
        for (let i = 0; i < options.duels; i++) {
            const at = start + DAY + Math.floor(((i + r.float()) / options.duels) * 59 * DAY);
            const a = everyone[r.weighted(weights)] as Person;
            const ra = (states.get(key(a.id, mode)) as State).rating;
            const near = everyone.filter((p) => {
                if (p.id === a.id || p.id === newcomer.id) return false;
                const rb = (states.get(key(p.id, mode)) as State).rating;
                return Math.abs(rb - ra) <= 180;
            });
            if (near.length === 0) continue;
            const b = r.pick(near);
            await writeDuel(mode, at, [a, b], "queue");
        }
    }
    // The demo accounts play friends often enough for head-to-head and the rated pair limit.
    const amara = byId.get(DEMO_ACCOUNTS.amara.id) as Person;
    const priya = byId.get(DEMO_ACCOUNTS.priya.id) as Person;
    for (let i = 0; i < 6; i++) {
        await writeDuel(
            MODES[i % 3] as Mode,
            now - (12 - i) * DAY - 5 * HOUR,
            [amara, priya],
            "friend",
        );
    }
    counts.matches = matches;

    // Ghost duels: a few players race recorded runs from the last 20 days, at half weight.
    let ghosts = 0;
    const recent = recorded.filter((run) => run.at > now - 20 * DAY && run.playerId !== cheater);
    for (let i = 0; i < Math.min(60, recent.length); i++) {
        const run = r.pick(recent);
        const player = everyone[r.weighted(weights)] as Person;
        if (player.id === run.playerId) continue;
        const at = now - r.int(1, 20) * HOUR;
        const before = states.get(key(player.id, run.mode)) as State;
        if (at <= before.playedAt) continue;
        const ghostWon = r.chance(0.5);
        const rated = rateDuel({
            player: { rating: before, playedAt: before.playedAt },
            opponent: {
                rating: { rating: run.rating, deviation: 80, volatility: 0.06 },
                playedAt: run.at,
            },
            score: ghostWon ? 0 : 1,
            ghost: true,
            now: at,
        });
        const id = matchId(at - 95_000);
        const mine = run.answers.map((a) => ({
            ...a,
            ms: a.ms === null ? null : Math.round(a.ms * (0.9 + r.float() * 0.3)),
        }));
        await push(
            ...matchWrite({
                id,
                mode: run.mode,
                kind: "ghost",
                rated: true,
                seed: run.seed,
                generator: 1,
                settings: {},
                room: null,
                colo: "LHR",
                startedAt: new Date(at - 95_000).toISOString(),
                endedAt: new Date(at).toISOString(),
                ending: "finished",
                seats: [
                    {
                        seat: 0,
                        playerId: player.id,
                        ghost: null,
                        result: ghostWon ? 0 : 1,
                        rating: rated.before.rating,
                        deviation: rated.before.deviation,
                        ratingAfter: rated.after.rating,
                        deviationAfter: rated.after.deviation,
                        volatilityAfter: rated.after.volatility,
                        suspicion: 0.05,
                        answers: mine,
                    },
                    {
                        seat: 1,
                        playerId: null,
                        ghost: { matchId: run.matchId, seat: run.seat },
                        result: ghostWon ? 1 : 0,
                        rating: run.rating,
                        deviation: null,
                        ratingAfter: null,
                        deviationAfter: null,
                        volatilityAfter: null,
                        suspicion: null,
                        answers: run.answers,
                    },
                ],
                ratings: [
                    {
                        playerId: player.id,
                        rating: rated.after.rating,
                        deviation: rated.after.deviation,
                        volatility: rated.after.volatility,
                    },
                ],
                days: [{ playerId: player.id, day: localDate(at, player.timezone) }],
            }),
        );
        states.set(key(player.id, run.mode), { ...rated.after, playedAt: at });
        ghosts++;
    }
    counts.ghostDuels = ghosts;

    // A guest with one unrated ghost duel, ready to save their rating.
    const guestRun =
        recent.find((run) => run.mode === "sprint" && run.rating >= 1000 && run.rating <= 1150) ??
        recent[0];
    await push(createGuest({ id: DEMO_GUEST_ID, timezone: "Asia/Kolkata" }));
    if (guestRun) {
        const at = now - 2 * HOUR;
        await push(
            ...matchWrite({
                id: matchId(at - 95_000),
                mode: "sprint",
                kind: "ghost",
                rated: false,
                seed: guestRun.seed,
                generator: 1,
                settings: {},
                room: null,
                colo: "BOM",
                startedAt: new Date(at - 95_000).toISOString(),
                endedAt: new Date(at).toISOString(),
                ending: "finished",
                seats: [
                    {
                        seat: 0,
                        playerId: DEMO_GUEST_ID,
                        ghost: null,
                        result: 1,
                        rating: null,
                        deviation: null,
                        ratingAfter: null,
                        deviationAfter: null,
                        volatilityAfter: null,
                        suspicion: null,
                        answers: guestRun.answers.map((a) => ({
                            ...a,
                            ms: a.ms === null ? null : a.ms - 50,
                        })),
                    },
                    {
                        seat: 1,
                        playerId: null,
                        ghost: { matchId: guestRun.matchId, seat: guestRun.seat },
                        result: 0,
                        rating: guestRun.rating,
                        deviation: null,
                        ratingAfter: null,
                        deviationAfter: null,
                        volatilityAfter: null,
                        suspicion: null,
                        answers: guestRun.answers,
                    },
                ],
                ratings: [],
                days: [],
            }),
        );
    }

    // Aborts: the trialling player left two matches during the countdown today.
    for (const hours of [5, 2]) {
        const at = now - hours * HOUR;
        await push(
            ...matchWrite({
                id: matchId(at - 5000),
                mode: "sprint",
                kind: "queue",
                rated: true,
                seed: r.int(1, 2 ** 31),
                generator: 1,
                settings: {},
                room: null,
                colo: "FRA",
                startedAt: new Date(at - 5000).toISOString(),
                endedAt: new Date(at).toISOString(),
                ending: "abort",
                seats: [
                    {
                        seat: 0,
                        playerId: DEMO_ACCOUNTS.trial.id,
                        ghost: null,
                        result: null,
                        rating: null,
                        deviation: null,
                        ratingAfter: null,
                        deviationAfter: null,
                        volatilityAfter: null,
                        suspicion: null,
                        answers: [],
                    },
                ],
                ratings: [],
                days: [],
            }),
        );
    }

    // The daily: last week and the next 60 days, and attempts for recent days.
    const pool = buildDailyPool(1, addDays(today, -7), 68);
    await push(schedulePuzzles(pool));
    counts.puzzles = pool.length;
    let plays = 0;
    for (let back = 7; back >= 1; back--) {
        const day = addDays(today, -back);
        const puzzle = dailyPuzzle(1, day);
        const path = treeToPath(puzzle.tiles, puzzle.example);
        const five = fiveADay(1, day);
        for (const p of everyone) {
            const regular = p.id === amara.id || p.id === DEMO_ACCOUNTS.review.id;
            if (!regular && !r.chance(0.35)) continue;
            const opened =
                Date.parse(`${day}T00:00:00Z`) - zoneOffset(now, p.timezone) + r.int(7, 21) * HOUR;
            const solved = regular || r.chance(0.8);
            const taken = solved ? path : path.slice(0, Math.max(1, path.length - 1));
            await push(
                {
                    text: `insert into plays (player_id, day, opened_at, closed_at, path, five)
                        values ($1, $2, $3, $4, $5, $6)`,
                    values: [
                        p.id,
                        day,
                        new Date(opened).toISOString(),
                        new Date(opened + r.int(40, 600) * 1000).toISOString(),
                        JSON.stringify(taken),
                        five.map(() => (r.chance(0.9) ? r.int(900, 4000) : null)),
                    ],
                },
                addDay(p.id, localDate(opened, p.timezone)),
            );
            plays++;
        }
    }
    counts.plays = plays;

    // Amara's streak: every day for the last 45, apart from one covered by a freeze.
    for (let back = 45; back >= 0; back--) {
        if (back === 17) continue;
        await push(addDay(amara.id, localDate(now - back * DAY, amara.timezone)));
    }
    await push(
        addOutage(
            new Date(now - 26 * DAY - 3 * HOUR).toISOString(),
            new Date(now - 26 * DAY).toISOString(),
        ),
    );

    // Drills.
    for (const p of [amara, priya, byId.get(DEMO_ACCOUNTS.review.id) as Person]) {
        for (let i = 0; i < 4; i++) {
            await push(
                saveDrill({
                    id: crypto.randomUUID(),
                    playerId: p.id,
                    mode: "sprint",
                    template: i === 3 ? null : r.int(0, 12),
                    startedAt: new Date(now - r.int(1, 6) * DAY).toISOString(),
                    ms: Array.from({ length: 30 }, () =>
                        r.chance(0.92) ? r.int(800, 3500) : null,
                    ),
                }),
            );
        }
    }

    // Leagues: last week settled and this week in progress, per timezone band and tier.
    const sprintNow = (id: string) => states.get(key(id, "sprint"))?.rating ?? 1200;
    const weekGroups = new Map<
        string,
        {
            week: string;
            tier: number;
            band: number;
            members: { id: string; points: number; joined: number }[];
        }
    >();
    for (const offset of [7, 0]) {
        const at = now - offset * DAY;
        for (const p of everyone) {
            const band = bandFor(zoneOffset(at, p.timezone));
            const week = weekOf(at, band);
            const weekStart = Date.parse(`${week}T00:00:00Z`);
            const played = recorded.filter(
                (run) =>
                    run.playerId === p.id && run.at >= weekStart && run.at < weekStart + 7 * DAY,
            );
            if (played.length === 0 && p.id !== amara.id) continue;
            const tier = firstTier(divisionFor(sprintNow(p.id)));
            const groupKey = `${week}:${tier}:${band}`;
            const group = weekGroups.get(groupKey) ?? { week, tier, band, members: [] };
            group.members.push({
                id: p.id,
                points: played.length * 15 + r.int(0, 10),
                joined: played[0]?.at ?? at,
            });
            weekGroups.set(groupKey, group);
        }
    }
    let leagues = 0;
    for (const group of weekGroups.values()) {
        for (let from = 0; from < group.members.length; from += 30) {
            const members = group.members.slice(from, from + 30);
            const id = crypto.randomUUID();
            await push({
                text: "insert into leagues (id, week, tier, band) values ($1, $2, $3, $4)",
                values: [id, group.week, group.tier, group.band],
            });
            for (const m of members) {
                await push({
                    text: "insert into members (league_id, player_id, joined_at) values ($1, $2, $3)",
                    values: [id, m.id, new Date(Math.min(now, m.joined)).toISOString()],
                });
            }
            if (weekEnds(group.week, group.band) <= now) {
                const ranked = [...members].sort((x, y) => y.points - x.points);
                await push(
                    settle(
                        id,
                        ranked.map((m, i) => ({
                            playerId: m.id,
                            move:
                                i < 7 ? 1 : ranked.length >= 12 && i >= ranked.length - 5 ? -1 : 0,
                        })),
                    ),
                );
            }
            leagues++;
        }
    }
    counts.leagues = leagues;

    // Friends, a pending request, and a block.
    const named = (username: string) => everyone.find((p) => p.username === username) as Person;
    const friendships: [string, string][] = [
        [amara.id, priya.id],
        [amara.id, DEMO_ACCOUNTS.pro.id],
        [amara.id, DEMO_ACCOUNTS.trial.id],
        [amara.id, named("haruto").id],
        [DEMO_ACCOUNTS.teen.id, amara.id],
        [DEMO_ACCOUNTS.review.id, priya.id],
        [DEMO_ACCOUNTS.review.id, named("devon_ok").id],
    ];
    const at = new Date(now - 30 * DAY).toISOString();
    for (const [x, y] of friendships) {
        await push(...askFriend(x, y, at), acceptFriend(y, x, at));
    }
    for (let i = 0; i < 40; i++) {
        const x = everyone[r.int(8, everyone.length - 1)] as Person;
        const y = everyone[r.int(8, everyone.length - 1)] as Person;
        if (x.id !== y.id) await push(...askFriend(x.id, y.id, at), acceptFriend(y.id, x.id, at));
    }
    await push(...askFriend(named("noor.r").id, amara.id, new Date(now - DAY).toISOString()));
    await push(...block(amara.id, named("ines.c").id, at));

    // A held player in the review queue, with the report that started it.
    await push(
        addSanction({
            playerId: cheater,
            type: "hold",
            startsAt: new Date(now - 30 * HOUR).toISOString(),
            endsAt: null,
            reason: "Recent suspicion over the hold threshold",
            staff: null,
        }),
        fileReport({
            reporterId: named("haruto").id,
            subjectId: cheater,
            matchId: recorded.find((run) => run.playerId === cheater)?.matchId ?? null,
            reason: "cheating",
            note: "Every answer in under half a second, even the long divisions.",
            at: new Date(now - 2 * DAY).toISOString(),
        }),
        addSanction({
            playerId: DEMO_ACCOUNTS.leaving.id,
            type: "warn",
            startsAt: new Date(now - 40 * DAY).toISOString(),
            endsAt: new Date(now - 40 * DAY).toISOString(),
            reason: "Username warning, resolved",
            staff: "moderator@rally.test",
        }),
        audit({
            staff: "moderator@rally.test",
            action: "player.warn",
            target: DEMO_ACCOUNTS.leaving.id,
            reason: "Username warning, resolved",
            at: new Date(now - 40 * DAY).toISOString(),
        }),
    );

    // Pro, a trial, and a lapsed subscription.
    const buy = (
        id: string,
        playerId: string,
        type: string,
        product: string,
        atMs: number,
        expires: number | null,
    ) =>
        savePurchase({
            id,
            playerId,
            type,
            product,
            store: "app_store",
            expiresAt: expires === null ? null : new Date(expires).toISOString(),
            at: new Date(atMs).toISOString(),
        });
    await push(
        buy(
            "seed-pro-1",
            DEMO_ACCOUNTS.pro.id,
            "initial_purchase",
            "rally_pro_yearly",
            now - 60 * DAY,
            now + 305 * DAY,
        ),
        buy(
            "seed-trial-1",
            DEMO_ACCOUNTS.trial.id,
            "trial",
            "rally_pro_yearly",
            now - 3 * DAY,
            now + 4 * DAY,
        ),
        buy(
            "seed-lapsed-1",
            priya.id,
            "initial_purchase",
            "rally_pro_monthly",
            now - 70 * DAY,
            now - 40 * DAY,
        ),
        buy("seed-lapsed-2", priya.id, "expiration", "rally_pro_monthly", now - 40 * DAY, null),
    );

    // Staff, devices, pushes and a few analytics events.
    for (const s of DEMO_STAFF) await push(saveStaff(s.email, s.role));
    for (const p of everyone.slice(0, 8)) {
        await push(
            saveDevice({
                id: crypto.randomUUID(),
                playerId: p.id,
                platform: p.id === DEMO_ACCOUNTS.review.id ? "android" : "ios",
                pushToken: `ExponentPushToken[seed-${p.username}]`,
                version: "1.0.0",
                integrity: "passed",
                seenAt: new Date(now - HOUR).toISOString(),
            }),
            recordPush(p.id, "daily_ready", new Date(now - 5 * HOUR).toISOString()),
        );
    }
    await push(
        saveEvents(
            everyone.slice(0, 8).map((p) => ({
                playerId: p.id,
                name: "app_opened",
                props: { cold: true },
                at: new Date(now - HOUR).toISOString(),
            })),
        ),
    );
    counts.staff = DEMO_STAFF.length;

    await flush();
    await db.query(refreshGhosts);
    await db.query(refreshFloors);
    return counts;
}

const LOCAL = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

if (import.meta.main) {
    const { values } = parseArgs({
        options: {
            reset: { type: "boolean", default: false },
            "allow-remote": { type: "boolean", default: false },
        },
    });
    const url = databaseUrl(process.env.DATABASE_URL);
    if (!LOCAL.has(new URL(url).hostname) && !values["allow-remote"]) {
        process.stderr.write(
            "Seed only runs against a local database. Pass --allow-remote for a dev branch.\n",
        );
        process.exit(1);
    }
    const db = pgDriver(url);
    const { rows } = await db.query({ text: "select count(*)::integer as n from players" });
    if ((rows[0]?.n as number) > 0) {
        if (!values.reset) {
            process.stderr.write(
                "The database already has players. Run with --reset to replace them.\n",
            );
            process.exit(1);
        }
        await db.query({
            text: `truncate players, matches, puzzles, outages, leagues, staff, audits, events cascade;
                refresh materialized view ghosts; refresh materialized view floors`,
        });
    }
    const counts = await seed(db, { now: Date.now(), players: 160, duels: 1400 });
    const summary = Object.entries(counts)
        .map(([name, n]) => `${n} ${name}`)
        .join(", ");
    process.stdout.write(`Seeded: ${summary}.\n`);
}
