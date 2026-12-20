// One scripted player over the real sockets: it signs in through the Worker's development route,
// opens the Player socket, searches, accepts challenges or joins a room, and plays Sprint, Reach
// and Recall at a chosen speed and accuracy. Behaviours cover the fair-play and disconnect cases:
// a cheater answers under the human floor, a disconnector drops mid-match, a resigner resigns.
import { replayPath, solve, treeToPath } from "@rally/rules/reach";

export type Behaviour = "normal" | "cheater" | "disconnector" | "resigner";
export type Mode = "sprint" | "reach" | "recall";

export type BotOptions = {
    api: string;
    mode: Mode;
    rated: boolean;
    rating: number;
    /** Typical time per answer or step, in ms. */
    speedMs: number;
    /** Chance an answer or round is right first time. */
    accuracy: number;
    behaviour: Behaviour;
    username?: string;
    /** Take a ghost offer when one comes. */
    acceptGhost: boolean;
    /** Ask for a rematch after each match. */
    rematch: boolean;
    /** Matches to play before stopping. */
    games: number;
    /** Accept challenges from this username only (or anyone, with "*"). */
    acceptFrom?: string;
    /** Leave challenges unanswered, so they run out. */
    ignoreChallenges?: boolean;
};

export type BotResult = {
    matchId: string;
    ending: string;
    result: number | null;
    score: number;
    rating: number | null;
    ratingAfter: number | null;
    saved: boolean;
};

type Json = Record<string, unknown> & { type: string };

const PROTOCOL = "rally.v1";

function socketUrl(api: string, path: string): string {
    const url = new URL(path, api);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    return url.toString();
}

/** Pongs kept for the clock estimate, as in the app's socket. */
const SYNC_SAMPLES = 7;

function median(values: readonly number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2
        ? (sorted[mid] as number)
        : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

function wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

function jitter(ms: number): number {
    return Math.round(ms * (0.7 + Math.random() * 0.6));
}

export class Bot {
    readonly id: string;
    readonly options: BotOptions;
    playerId = "";
    username = "";
    jwt = "";
    state = "starting";
    readonly results: BotResult[] = [];
    readonly log: string[] = [];
    private live: WebSocket | null = null;
    private room: WebSocket | null = null;
    private duel: WebSocket | null = null;
    private stopped = false;
    /** Server clock minus local clock, from pongs. */
    private offset = 0;
    private rtt = 40;
    private offsets: number[] = [];
    private rtts: number[] = [];

    constructor(id: string, options: BotOptions) {
        this.id = id;
        this.options = options;
    }

    private note(line: string): void {
        this.log.push(`${new Date().toISOString()} ${line}`);
        if (this.log.length > 200) this.log.shift();
    }

    private local(serverAt: number): number {
        return serverAt - this.offset;
    }

    private async request(path: string, body: unknown): Promise<Json> {
        const response = await fetch(new URL(path, this.options.api), {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
        });
        const json = (await response.json()) as Json;
        if (!response.ok) throw new Error(`${path}: ${JSON.stringify(json)}`);
        return json;
    }

    /** Makes the bot's account and opens its Player socket. */
    async start(): Promise<void> {
        const made = await this.request("/v1/dev/players", {
            ...(this.options.username ? { username: this.options.username } : {}),
            ratings: { [this.options.mode]: this.options.rating },
        });
        this.playerId = String(made.playerId);
        this.username = String(made.username);
        this.jwt = String(made.jwt);
        await this.openLive();
        this.state = "idle";
    }

    /** The player id behind a username, through the development sign-in. */
    async lookup(username: string): Promise<string> {
        const found = await this.request("/v1/dev/sign-in", { username });
        return String(found.playerId);
    }

    private open(path: string): Promise<WebSocket> {
        return new Promise((resolve, reject) => {
            const ws = new WebSocket(socketUrl(this.options.api, path), [
                PROTOCOL,
                `bearer.${this.jwt}`,
            ]);
            ws.addEventListener("open", () => resolve(ws), { once: true });
            ws.addEventListener("error", () => reject(new Error(`Couldn't open ${path}`)), {
                once: true,
            });
        });
    }

    private send(ws: WebSocket | null, message: Json): void {
        if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
    }

    private async openLive(): Promise<void> {
        const ws = await this.open("/v1/live");
        this.live = ws;
        ws.addEventListener("message", (event) => {
            const message = JSON.parse(String(event.data)) as Json;
            this.onLive(message).catch((error: unknown) => this.note(`live: ${String(error)}`));
        });
        ws.addEventListener("close", () => {
            if (this.live === ws) this.live = null;
        });
    }

    private async onLive(message: Json): Promise<void> {
        if (message.type === "hello" && message.activeMatch) {
            await this.play(String(message.activeMatch));
        } else if (message.type === "searching") {
            this.state = "searching";
        } else if (message.type === "ghostOffer" && this.options.acceptGhost) {
            this.note("accepting a ghost");
            this.send(this.live, { type: "acceptGhost", offer: String(message.offer) });
        } else if (message.type === "searchStopped") {
            this.note(`search stopped: ${String(message.reason)}`);
            this.state = "idle";
        } else if (message.type === "matched") {
            this.note(`matched ${String(message.matchId)}`);
            await wait(Number(message.revealUntil) - (Date.now() + this.offset));
            await this.play(String(message.matchId));
        } else if (message.type === "challenge" && !this.options.ignoreChallenges) {
            const challenge = message.challenge as { id: string; from: { username: string } };
            const from = this.options.acceptFrom;
            const accept = from === "*" || from === challenge.from.username;
            this.send(this.live, { type: "answerChallenge", id: challenge.id, accept });
        } else if (message.type === "error") {
            this.note(`live error: ${String(message.code)} ${String(message.message ?? "")}`);
        }
    }

    search(): void {
        this.state = "searching";
        this.send(this.live, {
            type: "search",
            mode: this.options.mode,
            rated: this.options.rated,
        });
    }

    async challenge(username: string): Promise<void> {
        const to = await this.lookup(username);
        this.send(this.live, {
            type: "challenge",
            to,
            mode: this.options.mode,
            rated: this.options.rated,
        });
        this.state = "challenging";
    }

    /** Joins a room, says ready, and plays each match the host starts. */
    async joinRoom(code: string): Promise<void> {
        const ws = await this.open(`/v1/rooms/${code}`);
        this.room = ws;
        this.state = "in room";
        ws.addEventListener("message", (event) => {
            const message = JSON.parse(String(event.data)) as Json;
            if (message.type === "room") {
                const members = message.members as { player: { id: string }; ready: boolean }[];
                const me = members.find((m) => m.player.id === this.playerId);
                if (me && !me.ready && message.state === "lobby") {
                    this.send(ws, { type: "ready", ready: true });
                }
            } else if (message.type === "started") {
                this.play(String(message.matchId)).catch((error: unknown) =>
                    this.note(`room match: ${String(error)}`),
                );
            } else if (message.type === "closed") {
                this.state = "idle";
            }
        });
    }

    // Playing one match

    private async play(matchId: string): Promise<void> {
        if (this.duel || this.stopped) return;
        this.state = "playing";
        const ws = await this.open(`/v1/duels/${matchId}`);
        this.duel = ws;
        let pingId = 0;
        const sent = new Map<number, number>();
        const pinger = setInterval(() => {
            pingId++;
            sent.set(pingId, Date.now());
            this.send(ws, { type: "ping", id: pingId, t: Date.now(), rtt: this.rtt });
        }, 1000);
        for (let i = 0; i < 3; i++) {
            pingId++;
            sent.set(pingId, Date.now());
            this.send(ws, { type: "ping", id: pingId, t: Date.now(), rtt: this.rtt });
        }
        const match = new Match(this, ws, matchId);
        await new Promise<void>((resolve) => {
            ws.addEventListener("message", (event) => {
                const message = JSON.parse(String(event.data)) as Json;
                if (message.type === "pong") {
                    const at = sent.get(Number(message.id));
                    if (at !== undefined) this.sync(at, Date.now(), Number(message.at));
                    return;
                }
                match.on(message).catch((error: unknown) => this.note(`duel: ${String(error)}`));
            });
            ws.addEventListener("close", () => resolve());
            match.onDone = resolve;
        });
        clearInterval(pinger);
        if (this.duel === ws) this.duel = null;
        if (ws.readyState === WebSocket.OPEN) ws.close(1000);
        const next = match.rematchId;
        if (next) return this.play(next);
        this.state = "idle";
        if (!this.stopped && this.results.length < this.options.games && !this.room) {
            if (this.options.behaviour !== "disconnector") this.search();
        }
    }

    stop(): void {
        this.stopped = true;
        this.state = "stopped";
        for (const ws of [this.live, this.room, this.duel]) {
            if (ws && ws.readyState === WebSocket.OPEN) ws.close(1000);
        }
    }

    /**
     * One pong into the clock estimate. Like the app, the bot keeps the median of recent samples:
     * a single slow round trip (the duel loading, a pause in this process) makes a lopsided
     * sample, and taking it alone would start the bot's answers early and break the server's
     * elapsed-time check.
     */
    private sync(sentAt: number, receivedAt: number, serverAt: number): void {
        const rtt = Math.max(0, receivedAt - sentAt);
        this.rtts = [...this.rtts, rtt].slice(-SYNC_SAMPLES);
        this.offsets = [...this.offsets, serverAt - (sentAt + rtt / 2)].slice(-SYNC_SAMPLES);
        this.rtt = median(this.rtts);
        this.offset = median(this.offsets);
    }

    // Used by Match

    serverNow(): number {
        return Date.now() + this.offset;
    }

    waitUntilServer(at: number): Promise<void> {
        return wait(this.local(at) - Date.now());
    }

    record(result: BotResult): void {
        this.results.push(result);
        this.note(`result ${result.ending} ${String(result.result)} score ${result.score}`);
    }

    transmit(ws: WebSocket, message: Json): void {
        this.send(ws, message);
    }

    noteLine(line: string): void {
        this.note(line);
    }
}

type Question = { idx: number; a: number; op: string; b: number; answer: number };

/** One duel from the bot's side. */
class Match {
    private readonly bot: Bot;
    private readonly ws: WebSocket;
    private readonly matchId: string;
    private you = 0;
    private startAt = 0;
    private readonly questions = new Map<number, Question>();
    private idx = 0;
    private busy = false;
    private answered = 0;
    private gone = false;
    private result: BotResult | null = null;
    onDone: () => void = () => undefined;
    rematchId: string | null = null;

    constructor(bot: Bot, ws: WebSocket, matchId: string) {
        this.bot = bot;
        this.ws = ws;
        this.matchId = matchId;
    }

    private get o(): BotOptions {
        return this.bot.options;
    }

    async on(message: Json): Promise<void> {
        switch (message.type) {
            case "snapshot":
                this.you = Number(message.you);
                if (message.startAt) this.startAt = Number(message.startAt);
                return this.fromSnapshot(message);
            case "start":
                this.startAt = Number(message.at);
                return this.sprintNext();
            case "questions":
                for (const q of message.items as Question[]) this.questions.set(q.idx, q);
                return this.sprintNext();
            case "ack":
                return this.onAck(message);
            case "round":
                return this.reachRound(message);
            case "sequence":
                return this.recallRound(message);
            case "result":
                return this.onResult(message);
            case "saved":
                if (this.result) this.result.saved = true;
                return this.afterSaved();
            case "rematchStart":
                this.rematchId = String(message.matchId);
                return this.onDone();
            case "rematchClosed":
                return this.onDone();
            case "error":
                this.bot.noteLine(
                    `duel error ${String(message.code)}: ${String(message.message ?? "")}`,
                );
                return;
        }
    }

    private fromSnapshot(message: Json): void {
        const sprint = message.sprint as { idx: number; questions: Question[] } | null;
        if (sprint) {
            this.idx = sprint.idx;
            for (const q of sprint.questions) this.questions.set(q.idx, q);
        }
    }

    /** After each counted answer: resign or drop if this bot does that. */
    private misbehave(): boolean {
        this.answered++;
        if (this.o.behaviour === "resigner" && this.answered >= 5) {
            this.bot.noteLine("resigning");
            this.bot.transmit(this.ws, { type: "resign" });
            return true;
        }
        if (this.o.behaviour === "disconnector" && this.answered >= 3) {
            this.bot.noteLine("dropping the connection");
            this.gone = true;
            this.ws.close(1000);
            this.bot.stop();
            return true;
        }
        return false;
    }

    private timeFor(): number {
        return this.o.behaviour === "cheater"
            ? 90 + Math.round(Math.random() * 40)
            : jitter(this.o.speedMs);
    }

    // Sprint

    private async sprintNext(): Promise<void> {
        if (this.o.mode !== "sprint" || this.busy || this.gone || !this.startAt) return;
        const q = this.questions.get(this.idx);
        if (!q) return;
        this.busy = true;
        await this.bot.waitUntilServer(this.startAt);
        const elapsed = this.timeFor();
        await wait(elapsed);
        const right = Math.random() < this.o.accuracy || this.o.behaviour === "cheater";
        const value = right ? q.answer : q.answer + (q.answer > 5 ? -1 : 1);
        const digits = String(Math.abs(value)).length;
        const firstKey = this.o.behaviour === "cheater" ? 60 : Math.round(elapsed * 0.45);
        const gap = Math.max(40, Math.round((elapsed - firstKey) / Math.max(1, digits)));
        const keys = Array.from({ length: Math.max(0, digits - 1) }, () =>
            this.o.behaviour === "cheater" ? 30 : jitter(gap),
        );
        this.bot.transmit(this.ws, { type: "answer", idx: q.idx, value, elapsed, firstKey, keys });
    }

    private async onAck(message: Json): Promise<void> {
        const outcome = String(message.outcome);
        if (outcome === "correct" || outcome === "missed") {
            this.idx = Number(message.idx) + 1;
            if (outcome === "correct" && this.misbehave()) return;
        }
        // Stay busy through the wrong-answer lock: questions topped up meanwhile must not start
        // the next answer early, since the server shows the next question only when it ends.
        if (outcome === "wrong" || outcome === "missed") {
            await wait(Number(message.lockedUntil ?? 0) - this.bot.serverNow());
        }
        this.busy = false;
        await this.sprintNext();
    }

    // Reach

    private async reachRound(message: Json): Promise<void> {
        const tiles = message.tiles as number[];
        const target = Number(message.target);
        const round = Number(message.round);
        await this.bot.waitUntilServer(Number(message.startsAt));
        const found = solve(tiles).get(target);
        let path = found ? treeToPath(tiles, found.example) : [];
        if (Math.random() >= this.o.accuracy) path = path.slice(0, 1);
        const board = replayPath(tiles, target, path);
        if (!board) return;
        const startedAt = Date.now();
        for (const step of board.steps) {
            if (this.gone) return;
            await wait(this.timeFor());
            this.bot.transmit(this.ws, {
                type: "step",
                round,
                a: board.tiles[step.a],
                op: step.op,
                b: board.tiles[step.b],
                elapsed: Date.now() - startedAt,
            });
        }
        if (path.length > 0) this.misbehave();
    }

    // Recall

    private async recallRound(message: Json): Promise<void> {
        const numbers = message.numbers as number[];
        const slot = Number(message.flashMs) + Number(message.blankMs);
        const opens = Number(message.startsAt) + numbers.length * slot;
        await this.bot.waitUntilServer(opens);
        const elapsed = this.timeFor();
        await wait(elapsed);
        if (this.gone) return;
        const sum = numbers.reduce((a, b) => a + b, 0);
        const right = Math.random() < this.o.accuracy || this.o.behaviour === "cheater";
        this.bot.transmit(this.ws, {
            type: "sum",
            round: Number(message.round),
            value: right ? sum : sum + 1,
            elapsed,
            firstKey: Math.round(elapsed * 0.5),
            keys: [],
        });
        this.misbehave();
    }

    // The end

    private onResult(message: Json): void {
        const seats = message.seats as {
            seat: number;
            result: number | null;
            score: number;
            rating: number | null;
            ratingAfter: number | null;
        }[];
        const mine = seats.find((s) => s.seat === this.you);
        this.result = {
            matchId: this.matchId,
            ending: String(message.ending),
            result: mine?.result ?? null,
            score: mine?.score ?? 0,
            rating: mine?.rating ?? null,
            ratingAfter: mine?.ratingAfter ?? null,
            saved: message.saving === false,
        };
        if (this.result.saved) this.afterSaved();
    }

    private afterSaved(): void {
        if (!this.result || this.bot.results.some((r) => r.matchId === this.matchId)) return;
        this.bot.record(this.result);
        if (this.o.rematch && this.bot.results.length < this.o.games) {
            this.bot.transmit(this.ws, { type: "rematch", want: true });
            return;
        }
        this.bot.transmit(this.ws, { type: "leave" });
        this.onDone();
    }
}
