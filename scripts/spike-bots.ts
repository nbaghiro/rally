// Bot duels against the spike Worker, shared by the hibernation and latency spikes. Two sockets
// join one duel; each answers on a timer and records the round trip of every answer (sent to
// acknowledged, through the object) and of every ping (answered at the edge without waking it).
import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";

export const LOCAL_SPIKE_URL = "http://127.0.0.1:9512";

export type Variant = "plain" | "alarm";

export type DuelPlan = {
    url: string;
    variant: Variant;
    id: string;
    questions: number;
    answerMs: number;
    /** Both bots stop after this many answers for `gapMs`, so the object can go idle. */
    gapAfter?: number;
    gapMs?: number;
    pings?: number;
    /** The alarm's limit for `alarm` duels, 90 s unless shorter. */
    limitMs?: number;
};

export type DuelRun = {
    id: string;
    variant: Variant;
    ok: boolean;
    error: string | null;
    reason: string | null;
    constructionsAtStart: number;
    constructionsAtEnd: number;
    colo: string;
    objectColo: string;
    durationMs: number;
    answerRtts: number[];
    /** Round trips of the first answer after the gap, when the object may have to wake. */
    wakeRtts: number[];
    pingRtts: number[];
};

type Incoming = {
    t: string;
    q?: number;
    reason?: string;
    constructions?: number;
    colo?: string;
    objectColo?: string;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function socketUrl(plan: DuelPlan, seat: number): string {
    const url = new URL(`/duel/${plan.variant}/${plan.id}`, plan.url);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("seat", String(seat));
    url.searchParams.set("questions", String(plan.questions));
    if (plan.limitMs) url.searchParams.set("limit", String(plan.limitMs));
    return url.toString();
}

type Seat = {
    answerRtts: number[];
    wakeRtts: number[];
    pingRtts: number[];
    start: Incoming | null;
    end: Incoming | null;
};

async function play(plan: DuelPlan, seat: number, jitter: number): Promise<Seat> {
    const socket = new WebSocket(socketUrl(plan, seat));
    const result: Seat = { answerRtts: [], wakeRtts: [], pingRtts: [], start: null, end: null };
    const sent = new Map<number, number>();
    let pingSent = 0;
    let started: () => void = () => undefined;
    let closed: () => void = () => undefined;
    const startedPromise = new Promise<void>((resolve) => (started = resolve));
    const closedPromise = new Promise<void>((resolve) => (closed = resolve));
    socket.addEventListener("message", (event) => {
        const text = String(event.data);
        if (text === "pong") {
            result.pingRtts.push(performance.now() - pingSent);
            return;
        }
        const message = JSON.parse(text) as Incoming;
        if (message.t === "start") {
            result.start = message;
            started();
        } else if (message.t === "ack" && typeof message.q === "number") {
            const at = sent.get(message.q);
            if (at === undefined) return;
            const rtt = performance.now() - at;
            if (plan.gapAfter !== undefined && message.q === plan.gapAfter + 1) {
                result.wakeRtts.push(rtt);
            } else {
                result.answerRtts.push(rtt);
            }
        } else if (message.t === "end") {
            result.end = message;
        }
    });
    socket.addEventListener("close", () => closed());
    socket.addEventListener("error", () => closed());
    await Promise.race([startedPromise, closedPromise]);
    if (!result.start) throw new Error("The duel never started.");
    for (let ping = 0; ping < (plan.pings ?? 0); ping += 1) {
        pingSent = performance.now();
        socket.send("ping");
        await wait(50);
    }
    for (let q = 1; q <= plan.questions && !result.end; q += 1) {
        await wait(plan.answerMs + jitter * q);
        if (result.end || socket.readyState !== WebSocket.OPEN) break;
        sent.set(q, performance.now());
        socket.send(JSON.stringify({ t: "answer", q }));
        if (plan.gapAfter === q && plan.gapMs) await wait(plan.gapMs);
    }
    await Promise.race([closedPromise, wait(10_000)]);
    if (socket.readyState === WebSocket.OPEN) socket.close();
    return result;
}

/** One duel between two bots. Seat 0 answers slightly faster, so it usually finishes first. */
export async function runDuel(plan: DuelPlan): Promise<DuelRun> {
    const started = performance.now();
    const base = {
        id: plan.id,
        variant: plan.variant,
        constructionsAtStart: 0,
        constructionsAtEnd: 0,
        colo: "unknown",
        objectColo: "unknown",
        answerRtts: [] as number[],
        wakeRtts: [] as number[],
        pingRtts: [] as number[],
    };
    try {
        const [fast, slow] = await Promise.all([play(plan, 0, 0), play(plan, 1, 2)]);
        const end = fast.end ?? slow.end;
        return {
            ...base,
            ok: end !== null,
            error: end ? null : "The duel never ended.",
            reason: end?.reason ?? null,
            constructionsAtStart: fast.start?.constructions ?? 0,
            constructionsAtEnd: end?.constructions ?? 0,
            colo: fast.start?.colo ?? "unknown",
            objectColo: fast.start?.objectColo ?? "unknown",
            durationMs: performance.now() - started,
            answerRtts: [...fast.answerRtts, ...slow.answerRtts],
            wakeRtts: [...fast.wakeRtts, ...slow.wakeRtts],
            pingRtts: [...fast.pingRtts, ...slow.pingRtts],
        };
    } catch (error) {
        return {
            ...base,
            ok: false,
            error: error instanceof Error ? error.message : String(error),
            reason: null,
            durationMs: performance.now() - started,
        };
    }
}

/** Runs plans with at most `parallel` duels at a time. */
export async function runMany(plans: DuelPlan[], parallel: number): Promise<DuelRun[]> {
    const runs: DuelRun[] = [];
    let next = 0;
    const lane = async () => {
        while (next < plans.length) {
            const plan = plans[next];
            next += 1;
            if (plan) runs.push(await runDuel(plan));
        }
    };
    await Promise.all(Array.from({ length: Math.max(1, parallel) }, lane));
    return runs;
}

export function percentile(values: number[], p: number): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0;
}

export function round(value: number): number {
    return Math.round(value * 10) / 10;
}

async function healthy(url: string): Promise<boolean> {
    try {
        const response = await fetch(new URL("/health", url));
        return response.ok;
    } catch {
        return false;
    }
}

/**
 * Makes sure the local spike Worker answers on 9512, starting it with `pnpm spike` if nothing
 * does. Returns a stop function that stops only a Worker this call started.
 */
export async function localSpike(): Promise<() => void> {
    if (await healthy(LOCAL_SPIKE_URL)) return () => undefined;
    const child: ChildProcess = spawn("pnpm", ["spike"], {
        cwd: join(import.meta.dirname, ".."),
        stdio: "ignore",
        detached: true,
    });
    for (let attempt = 0; attempt < 90; attempt += 1) {
        if (await healthy(LOCAL_SPIKE_URL)) {
            return () => {
                if (child.pid) process.kill(-child.pid, "SIGTERM");
            };
        }
        await wait(1000);
    }
    if (child.pid) process.kill(-child.pid, "SIGTERM");
    throw new Error("The spike Worker didn't start on 9512. Run `pnpm spike` to see why.");
}

/** The value after `--name`, or undefined. */
export function flag(args: string[], name: string): string | undefined {
    const index = args.indexOf(`--${name}`);
    return index >= 0 ? args[index + 1] : undefined;
}
