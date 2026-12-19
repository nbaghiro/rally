// The load test: pairs of Sprint bots ramped to a number of concurrent duels against one Worker,
// through the real queue, duel objects and match writes. Every bot runs in this process, so the
// relay time (one bot's answer leaving to the other bot seeing its progress) uses one clock.
// It prints a row per step and a table against product.md's realtime budgets.
//
//   node scripts/load.ts                              local wrangler dev on 9501, 25 duels
//   node scripts/load.ts --steps 25,50,100,200        ramps step by step, stops at the first
//                                                     step that misses a budget or has errors
//
// Against staging (needs env: a staging Worker, Neon's direct string and accounts with fresh
// JWTs, one JSON object per line with playerId, username and jwt, which
// `scripts/load-accounts.ts refresh` writes just before the run):
//
//   CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… node scripts/load.ts \
//       --url "$STAGING_API_URL" --accounts .tmp/load/accounts.jsonl \
//       --database-url "$STAGING_DIRECT_URL" --steps 250,500,1000 --ramp 10 --hold 300 \
//       --script rally
//
// Options: --duels N (one step), --steps a,b,c, --ramp pairs per second, --hold seconds at the
// target, --speed ms per answer, --accuracy 0 to 1, --unrated, --keep-going, --out file,
// --no-analytics. Results go to .tmp/load/ as JSON.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";

import { databaseUrl } from "@rally/db/connection";
import { pgDriver } from "@rally/db/driver";

import { namespaces, usage, type Analytics, type Usage } from "./cloudflare-analytics.ts";
import { flag, percentile, round } from "./spike-bots.ts";

const LOCAL_API = "http://localhost:9501";
const PROTOCOL = "rally.v1";
const PING_MS = 1000;
const SYNC_SAMPLES = 7;
/** A duel with no result by then counts as an error. */
const DUEL_LIMIT_MS = 150_000;
const DRAIN_LIMIT_MS = 180_000;

/** product.md's realtime table, for the parts a bot can see. */
export const BUDGETS = [
    { key: "relayP50", label: "Opponent progress relayed, median", ms: 150 },
    { key: "relayP95", label: "Opponent progress relayed, p95", ms: 300 },
    { key: "ackP95", label: "Answer acknowledged, p95", ms: 250 },
    { key: "matchedSkewP95", label: "Match found reaches both players, p95 gap", ms: 500 },
    { key: "writeP95", label: "Result saved after the end, p95 (rating within 1 s)", ms: 1000 },
] as const;

type BudgetKey = (typeof BUDGETS)[number]["key"];

export type Account = { playerId: string; username: string; jwt: string };

type Json = Record<string, unknown> & { type: string };

type Question = { idx: number; answer: number };

export type StepResult = {
    target: number;
    players: number;
    seconds: number;
    peakDuels: number;
    meanDuels: number;
    duelsStarted: number;
    duelsSaved: number;
    relayP50: number;
    relayP95: number;
    ackP50: number;
    ackP95: number;
    matchedSkewP95: number;
    writeP50: number;
    writeP95: number;
    queueWaitP50: number;
    queueWaitP95: number;
    samples: { relay: number; ack: number; write: number };
    postgresMax: number | null;
    postgresMean: number | null;
    /** The local Worker's CPU, percent of one core, from 1-second samples. */
    workerCpuMax: number | null;
    workerCpuMean: number | null;
    clientCpu: number;
    clientLoopP99: number;
    errors: Record<string, number>;
};

/** Everything measured in one step, shared by all players. */
class Recorder {
    readonly answers = new Map<string, number>();
    readonly matchedAt = new Map<string, number>();
    readonly relay: number[] = [];
    readonly ack: number[] = [];
    readonly write: number[] = [];
    readonly matchedSkew: number[] = [];
    readonly queueWait: number[] = [];
    readonly errors = new Map<string, number>();
    readonly live = new Set<string>();
    started = 0;
    saved = 0;

    error(kind: string): void {
        this.errors.set(kind, (this.errors.get(kind) ?? 0) + 1);
    }

    matched(matchId: string, at: number): void {
        const first = this.matchedAt.get(matchId);
        if (first === undefined) {
            this.matchedAt.set(matchId, at);
            this.live.add(matchId);
            this.started++;
        } else {
            this.matchedSkew.push(at - first);
            this.matchedAt.delete(matchId);
        }
    }
}

function wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

function median(values: readonly number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function jitter(ms: number): number {
    return Math.round(ms * (0.7 + Math.random() * 0.6));
}

function socketUrl(api: string, path: string): string {
    const url = new URL(path, api);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    return url.toString();
}

type Settings = { api: string; speedMs: number; accuracy: number; rated: boolean };

/** One account playing Sprint over and over through the queue while the step runs. */
class LoadPlayer {
    private live: WebSocket | null = null;
    private duel: WebSocket | null = null;
    private recorder: Recorder | null = null;
    private searchedAt = 0;
    private offset = 0;
    private rtt = 40;
    private offsets: number[] = [];
    private rtts: number[] = [];
    active = false;
    playing = false;
    private closing = false;

    get connected(): boolean {
        return this.live !== null;
    }

    readonly account: Account;
    private readonly settings: Settings;

    constructor(account: Account, settings: Settings) {
        this.account = account;
        this.settings = settings;
    }

    private open(path: string): Promise<WebSocket> {
        return new Promise((resolve, reject) => {
            const ws = new WebSocket(socketUrl(this.settings.api, path), [
                PROTOCOL,
                `bearer.${this.account.jwt}`,
            ]);
            ws.addEventListener("open", () => resolve(ws), { once: true });
            ws.addEventListener("error", () => reject(new Error(`socket ${path}`)), {
                once: true,
            });
        });
    }

    private send(ws: WebSocket | null, message: Json): void {
        if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
    }

    /** Opens the live socket and pings on it once a second, as the app does. */
    async connect(): Promise<void> {
        const ws = await this.open("/v1/live");
        this.live = ws;
        let pingId = 0;
        const pinger = setInterval(() => {
            this.send(ws, { type: "ping", id: pingId++, t: Date.now() });
        }, PING_MS);
        ws.addEventListener("message", (event) => {
            this.onLive(JSON.parse(String(event.data)) as Json);
        });
        ws.addEventListener("close", (event) => {
            clearInterval(pinger);
            if (this.live !== ws || this.closing) return;
            this.live = null;
            this.recorder?.error(`live socket closed by the server (${event.code})`);
            // The app reconnects with a short backoff; so does the bot.
            wait(500)
                .then(() => this.connect())
                .then(() => {
                    if (this.active && !this.playing) this.search();
                })
                .catch(() => this.recorder?.error("live socket didn't reopen"));
        });
    }

    /** Joins a step: searches now and again after every saved duel until `leave`. */
    join(recorder: Recorder): void {
        this.recorder = recorder;
        this.active = true;
        this.search();
    }

    leave(): void {
        this.active = false;
    }

    close(): void {
        this.active = false;
        this.closing = true;
        for (const ws of [this.live, this.duel]) if (ws?.readyState === WebSocket.OPEN) ws.close();
    }

    private search(): void {
        if (!this.active || this.playing) return;
        if (!this.live) {
            this.recorder?.error("no live socket to search on");
            return;
        }
        this.searchedAt = performance.now();
        this.send(this.live, { type: "search", mode: "sprint", rated: this.settings.rated });
    }

    private onLive(message: Json): void {
        const recorder = this.recorder;
        if (message.type === "matched") {
            const at = performance.now();
            recorder?.queueWait.push(at - this.searchedAt);
            recorder?.matched(String(message.matchId), at);
            const reveal = Number(message.revealUntil) - (Date.now() + this.offset);
            this.playing = true;
            wait(reveal)
                .then(() => this.play(String(message.matchId)))
                .catch(() => recorder?.error("duel crashed in the load script"));
        } else if (message.type === "hello" && message.activeMatch && this.active) {
            this.playing = true;
            this.play(String(message.activeMatch)).catch(() =>
                recorder?.error("duel crashed in the load script"),
            );
        } else if (message.type === "searchStopped") {
            recorder?.error(`search stopped: ${String(message.reason)}`);
            if (this.active) setTimeout(() => this.search(), 2000);
        } else if (message.type === "error") {
            recorder?.error(`live: ${String(message.code)}`);
        }
    }

    private sync(sentAt: number, receivedAt: number, serverAt: number): void {
        const rtt = Math.max(0, receivedAt - sentAt);
        this.rtts = [...this.rtts, rtt].slice(-SYNC_SAMPLES);
        this.offsets = [...this.offsets, serverAt - (sentAt + rtt / 2)].slice(-SYNC_SAMPLES);
        this.rtt = median(this.rtts);
        this.offset = median(this.offsets);
    }

    private serverNow(): number {
        return Date.now() + this.offset;
    }

    private async play(matchId: string): Promise<void> {
        const recorder = this.recorder as Recorder;
        let ws: WebSocket;
        try {
            ws = await this.open(`/v1/duels/${matchId}`);
        } catch {
            recorder.error("duel socket refused");
            recorder.live.delete(matchId);
            this.playing = false;
            this.search();
            return;
        }
        this.duel = ws;
        const pings = new Map<number, number>();
        let pingId = 0;
        const ping = () => {
            pingId++;
            pings.set(pingId, Date.now());
            this.send(ws, { type: "ping", id: pingId, t: Date.now(), rtt: this.rtt });
        };
        for (let i = 0; i < 3; i++) ping();
        const pinger = setInterval(ping, PING_MS);

        let you = -1;
        let startAt = 0;
        let idx = 0;
        let busy = false;
        let resultAt = 0;
        let done = false;
        const questions = new Map<number, Question>();

        const next = async (): Promise<void> => {
            if (busy || done || !startAt || you < 0) return;
            const q = questions.get(idx);
            if (!q) return;
            busy = true;
            await wait(startAt - this.serverNow());
            const elapsed = jitter(this.settings.speedMs);
            await wait(elapsed);
            if (done) return;
            const right = Math.random() < this.settings.accuracy;
            const value = right ? q.answer : q.answer + (q.answer > 5 ? -1 : 1);
            const firstKey = Math.round(elapsed * 0.45);
            const digits = String(Math.abs(value)).length;
            const gap = Math.max(40, Math.round((elapsed - firstKey) / Math.max(1, digits)));
            const keys = Array.from({ length: Math.max(0, digits - 1) }, () => jitter(gap));
            recorder.answers.set(`${matchId}:${you}:${q.idx}`, performance.now());
            this.send(ws, { type: "answer", idx: q.idx, value, elapsed, firstKey, keys });
        };
        const step = (promise: Promise<void>) =>
            promise.catch(() => recorder.error("answer loop crashed in the load script"));

        await new Promise<void>((resolve) => {
            const finish = () => {
                if (done) return;
                done = true;
                resolve();
            };
            const limit = setTimeout(() => {
                recorder.error("no result within 150 s");
                finish();
            }, DUEL_LIMIT_MS);
            ws.addEventListener("close", () => {
                if (!done) recorder.error("duel socket closed before the result was saved");
                clearTimeout(limit);
                finish();
            });
            ws.addEventListener("message", (event) => {
                const at = performance.now();
                const message = JSON.parse(String(event.data)) as Json;
                switch (message.type) {
                    case "pong": {
                        const sent = pings.get(Number(message.id));
                        if (sent !== undefined) this.sync(sent, Date.now(), Number(message.at));
                        return;
                    }
                    case "snapshot":
                        you = Number(message.you);
                        if (message.startAt) startAt = Number(message.startAt);
                        return step(next());
                    case "start":
                        startAt = Number(message.at);
                        return step(next());
                    case "questions":
                        for (const q of message.items as Question[]) questions.set(q.idx, q);
                        return step(next());
                    case "progress": {
                        const seat = Number(message.seat);
                        const key = `${matchId}:${seat}:${Number(message.idx) - 1}`;
                        const sent = recorder.answers.get(key);
                        if (seat !== you && sent !== undefined) {
                            recorder.relay.push(at - sent);
                            recorder.answers.delete(key);
                        }
                        return;
                    }
                    case "ack": {
                        const sent = recorder.answers.get(
                            `${matchId}:${you}:${Number(message.idx)}`,
                        );
                        if (sent !== undefined) recorder.ack.push(at - sent);
                        const outcome = String(message.outcome);
                        if (outcome === "correct" || outcome === "missed") {
                            idx = Number(message.idx) + 1;
                        }
                        const lockedUntil = Number(message.lockedUntil ?? 0);
                        return step(
                            wait(lockedUntil ? lockedUntil - this.serverNow() : 0).then(() => {
                                busy = false;
                                return next();
                            }),
                        );
                    }
                    case "result":
                        if (message.saving === false) {
                            recorder.saved++;
                            this.send(ws, { type: "leave" });
                            clearTimeout(limit);
                            return finish();
                        }
                        resultAt = at;
                        return;
                    case "saved":
                        if (resultAt) recorder.write.push(at - resultAt);
                        recorder.saved++;
                        this.send(ws, { type: "leave" });
                        clearTimeout(limit);
                        return finish();
                    case "error":
                        recorder.error(`duel: ${String(message.code)}`);
                        return;
                }
            });
        });
        clearInterval(pinger);
        recorder.live.delete(matchId);
        if (this.duel === ws) this.duel = null;
        if (ws.readyState === WebSocket.OPEN) ws.close(1000);
        this.playing = false;
        this.search();
    }
}

// Accounts

async function makeAccount(api: string, index: number, stamp: string): Promise<Account> {
    const response = await fetch(new URL("/v1/dev/players", api), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: `load_${stamp}_${index}`, ratings: { sprint: 1200 } }),
    });
    const json = (await response.json()) as Record<string, unknown>;
    if (!response.ok) {
        throw new Error(`The Worker refused a load account: ${JSON.stringify(json)}`);
    }
    return {
        playerId: String(json.playerId),
        username: String(json.username),
        jwt: String(json.jwt),
    };
}

/** Accounts from a file, one JSON object per line, for Workers without the stand-ins. */
export function readAccounts(text: string): Account[] {
    return text
        .split("\n")
        .filter((line) => line.trim())
        .map((line) => {
            const parsed = JSON.parse(line) as Partial<Account>;
            if (!parsed.playerId || !parsed.username || !parsed.jwt) {
                throw new Error("Each account line needs playerId, username and jwt.");
            }
            return { playerId: parsed.playerId, username: parsed.username, jwt: parsed.jwt };
        });
}

async function inBatches<T>(count: number, size: number, make: (i: number) => Promise<T>) {
    const made: T[] = [];
    for (let start = 0; start < count; start += size) {
        const batch = Array.from({ length: Math.min(size, count - start) }, (_, i) =>
            make(start + i),
        );
        made.push(...(await Promise.all(batch)));
    }
    return made;
}

// Samplers

function postgresSampler(url: string | null): () => Promise<number | null> {
    if (!url) return async () => null;
    const driver = pgDriver(url);
    return async () => {
        try {
            const result = await driver.query({
                text: "select count(*)::int as n from pg_stat_activity where datname = current_database()",
            });
            // The sampler's own connection is one of them.
            return Number(result.rows[0]?.n ?? 1) - 1;
        } catch {
            return null;
        }
    };
}

/** The process listening on a local port, so its CPU can be read. */
function localListener(api: string): number | null {
    const url = new URL(api);
    if (!["localhost", "127.0.0.1"].includes(url.hostname)) return null;
    try {
        const out = execFileSync("lsof", ["-nP", `-iTCP:${url.port}`, "-sTCP:LISTEN", "-t"], {
            encoding: "utf8",
        });
        const pid = Number(out.split("\n")[0]);
        return Number.isFinite(pid) && pid > 0 ? pid : null;
    } catch {
        return null;
    }
}

/** CPU seconds a process has used so far, from `ps -o time`. */
export function cpuSeconds(time: string): number | null {
    const match = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(time.trim());
    if (!match) return null;
    const [, days, hours, minutes, seconds] = match;
    return (
        Number(days ?? 0) * 86_400 +
        Number(hours ?? 0) * 3600 +
        Number(minutes) * 60 +
        Number(seconds)
    );
}

function cpuOf(pid: number | null): number | null {
    if (pid === null) return null;
    try {
        return cpuSeconds(
            execFileSync("ps", ["-o", "time=", "-p", String(pid)], { encoding: "utf8" }),
        );
    } catch {
        return null;
    }
}

// One step

type StepOptions = {
    target: number;
    rampPerSecond: number;
    holdSeconds: number;
    players: LoadPlayer[];
    postgres: () => Promise<number | null>;
    workerPid: number | null;
};

async function runStep(options: StepOptions): Promise<StepResult> {
    const recorder = new Recorder();
    const players = options.players.slice(0, options.target * 2);
    // Only this step's players hold live sockets, so idle ones don't add to the load.
    const fresh = players.filter((p) => !p.connected);
    await inBatches(fresh.length, 50, (i) => (fresh[i] as LoadPlayer).connect());
    const loop = monitorEventLoopDelay({ resolution: 10 });
    loop.enable();
    const cpuStart = process.cpuUsage();
    const began = performance.now();
    const duelSamples: number[] = [];
    const postgres: number[] = [];
    const workerCpu: number[] = [];
    let holding = false;
    let sampling = true;
    let lastCpu: { at: number; used: number } | null = null;
    const sampler = (async () => {
        while (sampling) {
            if (holding) duelSamples.push(recorder.live.size);
            const connections = await options.postgres();
            if (connections !== null) postgres.push(connections);
            const used = cpuOf(options.workerPid);
            const at = performance.now();
            if (used !== null) {
                if (lastCpu && at > lastCpu.at) {
                    workerCpu.push(((used - lastCpu.used) / ((at - lastCpu.at) / 1000)) * 100);
                }
                lastCpu = { at, used };
            }
            await wait(1000);
        }
    })();
    let peak = 0;
    const peakTimer = setInterval(() => (peak = Math.max(peak, recorder.live.size)), 100);

    for (let pair = 0; pair < options.target; pair++) {
        players[pair * 2]?.join(recorder);
        players[pair * 2 + 1]?.join(recorder);
        await wait(1000 / options.rampPerSecond);
    }
    holding = true;
    await wait(options.holdSeconds * 1000);
    holding = false;
    for (const player of players) player.leave();
    const drainBy = performance.now() + DRAIN_LIMIT_MS;
    while (players.some((p) => p.playing) && performance.now() < drainBy) await wait(500);
    if (players.some((p) => p.playing)) recorder.error("duels still running after the drain");
    sampling = false;
    await sampler;
    clearInterval(peakTimer);
    loop.disable();
    const seconds = (performance.now() - began) / 1000;
    const cpu = process.cpuUsage(cpuStart);
    const mean = (values: number[]) =>
        values.length ? round(values.reduce((a, b) => a + b, 0) / values.length) : null;
    return {
        target: options.target,
        players: players.length,
        seconds: round(seconds),
        peakDuels: peak,
        meanDuels: mean(duelSamples) ?? 0,
        duelsStarted: recorder.started,
        duelsSaved: recorder.saved / 2,
        relayP50: round(percentile(recorder.relay, 50)),
        relayP95: round(percentile(recorder.relay, 95)),
        ackP50: round(percentile(recorder.ack, 50)),
        ackP95: round(percentile(recorder.ack, 95)),
        matchedSkewP95: round(percentile(recorder.matchedSkew, 95)),
        writeP50: round(percentile(recorder.write, 50)),
        writeP95: round(percentile(recorder.write, 95)),
        queueWaitP50: round(percentile(recorder.queueWait, 50)),
        queueWaitP95: round(percentile(recorder.queueWait, 95)),
        samples: {
            relay: recorder.relay.length,
            ack: recorder.ack.length,
            write: recorder.write.length,
        },
        postgresMax: postgres.length ? Math.max(...postgres) : null,
        postgresMean: mean(postgres),
        workerCpuMax: workerCpu.length ? round(Math.max(...workerCpu)) : null,
        workerCpuMean: mean(workerCpu),
        clientCpu: round(((cpu.user + cpu.system) / 1000 / (seconds * 1000)) * 100),
        clientLoopP99: round(loop.percentile(99) / 1e6),
        errors: Object.fromEntries(recorder.errors),
    };
}

// Reporting

export function misses(step: StepResult): string[] {
    return BUDGETS.filter((budget) => step[budget.key as BudgetKey] > budget.ms).map(
        (budget) => budget.label,
    );
}

export function clean(step: StepResult): boolean {
    return (
        misses(step).length === 0 &&
        Object.keys(step.errors).length === 0 &&
        step.duelsSaved === step.duelsStarted
    );
}

function pad(value: string | number | null, width: number): string {
    return String(value ?? "-").padStart(width);
}

export function stepTable(steps: StepResult[]): string {
    const head =
        "target  peak  mean  saved   relay p50/p95   ack p95  write p95  skew p95  " +
        "wait p95  pg max  worker cpu avg/max  client cpu  loop p99  errors";
    const rows = steps.map((s) =>
        [
            pad(s.target, 6),
            pad(s.peakDuels, 5),
            pad(s.meanDuels, 5),
            pad(`${s.duelsSaved}/${s.duelsStarted}`, 7),
            pad(`${s.relayP50}/${s.relayP95} ms`, 15),
            pad(`${s.ackP95} ms`, 9),
            pad(`${s.writeP95} ms`, 9),
            pad(`${s.matchedSkewP95} ms`, 9),
            pad(`${s.queueWaitP95} ms`, 9),
            pad(s.postgresMax, 6),
            pad(s.workerCpuMax === null ? null : `${s.workerCpuMean}/${s.workerCpuMax}%`, 18),
            pad(`${s.clientCpu}%`, 10),
            pad(`${s.clientLoopP99} ms`, 8),
            `  ${Object.values(s.errors).reduce((a, b) => a + b, 0)}`,
        ].join(" "),
    );
    return [head, ...rows].join("\n");
}

export function budgetTable(step: StepResult): string {
    const lines = BUDGETS.map((budget) => {
        const value = step[budget.key as BudgetKey];
        const verdict = value <= budget.ms ? "meets" : "misses";
        return `${budget.label.padEnd(54)} ${pad(`${budget.ms} ms`, 8)} ${pad(`${value} ms`, 10)}  ${verdict}`;
    });
    const errors = Object.entries(step.errors);
    const errorLine = errors.length
        ? `Errors: ${errors.map(([kind, n]) => `${kind} ×${n}`).join(", ")}`
        : "Errors: none";
    return [
        `${`Budget at ${step.target} duels`.padEnd(54)}   budget    measured`,
        ...lines,
        errorLine,
    ].join("\n");
}

async function analyticsFor(script: string, window: { start: Date; end: Date }, duels: number) {
    const account = process.env.CLOUDFLARE_ACCOUNT_ID;
    const token = process.env.CLOUDFLARE_API_TOKEN;
    if (!account || !token) return null;
    process.stdout.write("Waiting 5 minutes for Cloudflare's analytics to catch up.\n");
    await wait(5 * 60_000);
    const analytics: Analytics = { account, token, fetch };
    const ids = await namespaces(analytics, script);
    const found: (Usage & { perDuelGbS: number })[] = [];
    for (const className of ["Duel", "Queue", "Player"]) {
        const id = ids.get(className);
        if (!id) continue;
        const used = await usage(analytics, id, className, window);
        found.push({ ...used, perDuelGbS: used.gbSeconds / Math.max(1, duels) });
    }
    return found;
}

// Main

async function main(args: string[]): Promise<number> {
    const api = (flag(args, "url") ?? LOCAL_API).replace(/\/$/, "");
    const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(api);
    const steps = (flag(args, "steps") ?? flag(args, "duels") ?? "25")
        .split(",")
        .map(Number)
        .filter((n) => Number.isInteger(n) && n > 0);
    if (steps.length === 0) {
        process.stderr.write("--duels and --steps take whole numbers above zero.\n");
        return 2;
    }
    const settings: Settings = {
        api,
        speedMs: Number(flag(args, "speed") ?? "1600"),
        accuracy: Number(flag(args, "accuracy") ?? "0.92"),
        rated: !args.includes("--unrated"),
    };
    const rampPerSecond = Number(flag(args, "ramp") ?? "10");
    const holdSeconds = Number(flag(args, "hold") ?? "60");
    const accountsFile = flag(args, "accounts");
    const dbFlag = flag(args, "database-url");
    const database = dbFlag ? databaseUrl(dbFlag) : local ? databaseUrl(undefined) : null;
    const needed = Math.max(...steps) * 2;

    const health = await fetch(new URL("/v1/health", api)).catch(() => null);
    if (!health?.ok) {
        process.stderr.write(
            `Nothing healthy answers at ${api}/v1/health. Start the Worker with \`pnpm worker\`.\n`,
        );
        return 2;
    }

    const stamp = Date.now().toString(36);
    process.stdout.write(`Making ${needed} accounts.\n`);
    let accounts: Account[];
    try {
        accounts = accountsFile
            ? readAccounts(readFileSync(accountsFile, "utf8")).slice(0, needed)
            : await inBatches(needed, 20, (i) => makeAccount(api, i, stamp));
    } catch (error) {
        process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
        return 2;
    }
    if (accounts.length < needed) {
        process.stderr.write(`The largest step needs ${needed} accounts; the file has fewer.\n`);
        return 2;
    }
    const players = accounts.map((account) => new LoadPlayer(account, settings));

    const window = { start: new Date(), end: new Date() };
    const results: StepResult[] = [];
    const postgres = postgresSampler(database);
    const workerPid = localListener(api);
    try {
        for (const target of steps) {
            process.stdout.write(
                `\nStep: ${target} duels, ramping ${rampPerSecond} pairs a second, ` +
                    `holding ${holdSeconds} s.\n`,
            );
            const result = await runStep({
                target,
                rampPerSecond,
                holdSeconds,
                players,
                postgres,
                workerPid,
            });
            results.push(result);
            process.stdout.write(`${stepTable([result])}\n`);
            if (!clean(result) && !args.includes("--keep-going")) {
                process.stdout.write(
                    "This step missed a budget or had errors, so the ramp stops.\n",
                );
                break;
            }
            await wait(5000);
        }
    } finally {
        for (const player of players) player.close();
    }
    window.end = new Date(Date.now() + 60_000);

    process.stdout.write(`\nAgainst ${api}${local ? " (local)" : ""}:\n${stepTable(results)}\n`);
    const cleanSteps = results.filter(clean);
    const largest = cleanSteps[cleanSteps.length - 1];
    const last = results[results.length - 1] as StepResult;
    process.stdout.write(`\n${budgetTable(largest ?? last)}\n`);
    process.stdout.write(
        largest
            ? `\nLargest clean step: ${largest.target} concurrent duels.\n`
            : "\nNo step ran clean.\n",
    );
    if (!local) {
        process.stdout.write(
            "Neon's CPU isn't readable over SQL: read it from the Neon console for this window.\n",
        );
    }
    const totalDuels = results.reduce((sum, s) => sum + s.duelsStarted, 0);
    const billed =
        local || args.includes("--no-analytics")
            ? null
            : await analyticsFor(flag(args, "script") ?? "rally", window, totalDuels);
    if (billed) {
        for (const row of billed) {
            process.stdout.write(
                `${row.className.padEnd(8)} ${round(row.gbSeconds)} GB-s, ` +
                    `${row.perDuelGbS.toFixed(4)} per duel, ${round(row.cpuSeconds)} CPU s\n`,
            );
        }
    }

    const out =
        flag(args, "out") ?? join(import.meta.dirname, "..", ".tmp", "load", `load-${stamp}.json`);
    mkdirSync(join(out, ".."), { recursive: true });
    writeFileSync(
        out,
        JSON.stringify(
            {
                api,
                local,
                at: new Date().toISOString(),
                settings: { ...settings, rampPerSecond, holdSeconds },
                steps: results,
                billed,
            },
            null,
            4,
        ),
    );
    process.stdout.write(`Results in ${out}\n`);
    return largest === last ? 0 : 1;
}

if (import.meta.main) {
    process.exit(await main(process.argv.slice(2)));
}
