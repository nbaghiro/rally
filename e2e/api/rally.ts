// The scripted client the API journeys drive: HTTP calls checked against the rally.v1 contract,
// WebSockets that ping once a second as the app does, players from the development route or the
// stand-in sign-in, the stack's dev clock and jobs, the fakes' push sink, Mailpit and the
// stack's database for the facts a journey should leave behind.
import { expect } from "@playwright/test";

import { pgDriver, type Driver } from "@rally/db/driver";
import { matchId, matchWrite } from "@rally/db/matches";
import { valuesOf, type DailyPath } from "@rally/rules/daily";
import { solve, treeToPath } from "@rally/rules/reach";

export const API = process.env.E2E_WORKER_URL ?? "http://127.0.0.1:19501";
export const FAKES = process.env.E2E_FAKES_URL ?? "http://127.0.0.1:19509";
export const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:9506";

export type Json = Record<string, unknown>;
export type Message = Json & { type: string };

/** Any request to the Worker, with a JSON body and a bearer JWT when given. */
export async function call(
    method: string,
    path: string,
    options: { body?: unknown; jwt?: string; headers?: Record<string, string> } = {},
): Promise<Response> {
    return fetch(`${API}${path}`, {
        method,
        redirect: "manual",
        headers: {
            ...(options.body === undefined ? {} : { "content-type": "application/json" }),
            ...(options.jwt ? { authorization: `Bearer ${options.jwt}` } : {}),
            ...options.headers,
        },
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
}

/** A 2xx reply's body, parsed with the route's contract schema. */
export async function json<T>(response: Response, schema: { parse(v: unknown): T }): Promise<T> {
    const text = await response.text();
    if (!response.ok) throw new Error(`${response.status} ${response.url}: ${text}`);
    return schema.parse(JSON.parse(text));
}

/** The error code of a non-2xx reply. */
export async function errorCode(response: Response): Promise<string> {
    const body = (await response.json()) as { error?: { code?: string } };
    return body.error?.code ?? `no error code (${response.status})`;
}

export function wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Polls `read` until `done` holds for its value, or fails with the last value. */
export async function until<T>(
    read: () => Promise<T>,
    done: (value: T) => boolean,
    ms = 10_000,
): Promise<T> {
    const end = Date.now() + ms;
    let value = await read();
    while (!done(value)) {
        if (Date.now() > end) throw new Error(`Timed out; last value ${JSON.stringify(value)}`);
        await wait(150);
        value = await read();
    }
    return value;
}

// Players

export type Player = { playerId: string; username: string; jwt: string };

let counter = 0;

/** A username no other run has used, under 20 characters. */
export function uniqueName(prefix: string): string {
    counter++;
    const tail = `${Date.now().toString(36).slice(-5)}${counter.toString(36)}`;
    return `${prefix.slice(0, 11)}_${tail}`.toLowerCase();
}

/** A signed-up player from the development route, as the bots and dev links make them. */
export async function newPlayer(
    input: {
        prefix?: string;
        timezone?: string;
        country?: string;
        ratings?: Partial<Record<"sprint" | "reach" | "recall", number>>;
    } = {},
): Promise<Player> {
    const reply = await call("POST", "/v1/dev/players", {
        body: {
            username: uniqueName(input.prefix ?? "racer"),
            timezone: input.timezone ?? "UTC",
            country: input.country ?? null,
            ratings: input.ratings ?? {},
        },
    });
    if (reply.status !== 201) throw new Error(`dev players: ${await reply.text()}`);
    return (await reply.json()) as Player;
}

/** A new token for a player, signed on the server's clock, for after the clock has moved on. */
export async function signInAgain(player: Player): Promise<Player> {
    const reply = await call("POST", "/v1/dev/sign-in", { body: { username: player.username } });
    if (!reply.ok) throw new Error(`dev sign-in: ${await reply.text()}`);
    return (await reply.json()) as Player;
}

export type Guest = { jwt: string; playerId: string };

export async function newGuest(): Promise<Guest> {
    const reply = await call("POST", "/v1/auth/guest", { body: {} });
    if (!reply.ok) throw new Error(`guest: ${await reply.text()}`);
    return (await reply.json()) as Guest;
}

export function freshEmail(label: string): string {
    return `api-${label}-${Date.now().toString(36)}${(++counter).toString(36)}@rally.localhost`;
}

/** The newest sign-in code the stand-in sent to an address, read from the email in Mailpit. */
export async function codeFor(email: string): Promise<string> {
    const mail = await mailTo(email, (m) => /code/i.test(m.subject));
    const code = /\b(\d{6})\b/.exec(mail.text)?.[1];
    if (!code) throw new Error(`No code in the email to ${email}`);
    return code;
}

export type Session = {
    jwt: string;
    session: string;
    playerId: string;
    needsProfile: boolean;
    merged?: boolean;
};

/** Signs in by email code, the code read from the email as a person would. */
export async function signInByEmail(email: string, guest?: string): Promise<Session> {
    const start = await call("POST", "/v1/auth/email/start", { body: { email } });
    expect(start.status).toBe(204);
    const code = await codeFor(email);
    const reply = await call("POST", "/v1/auth/email/verify", {
        body: { email, code, ...(guest ? { guest } : {}) },
    });
    if (!reply.ok) throw new Error(`verify: ${reply.status} ${await reply.text()}`);
    return (await reply.json()) as Session;
}

// The dev clock and jobs

export async function serverNow(): Promise<number> {
    const reply = await call("GET", "/v1/dev/clock");
    return Date.parse(((await reply.json()) as { now: string }).now);
}

async function clock(body: unknown): Promise<number> {
    const reply = await call("POST", "/v1/dev/clock", { body });
    if (!reply.ok) throw new Error(`clock: ${await reply.text()}`);
    return Date.parse(((await reply.json()) as { now: string }).now);
}

export function advance(ms: number): Promise<number> {
    return clock({ advanceMs: ms });
}

export function setClock(at: number): Promise<number> {
    return clock({ at: new Date(at).toISOString() });
}

export async function resetClock(): Promise<void> {
    await clock({ offsetMs: 0 });
}

export async function runJob(job: "hourly" | "ghosts" | "nightly" | "monthly"): Promise<string[]> {
    const reply = await call("POST", `/v1/dev/jobs/${job}`, { body: {} });
    if (!reply.ok) throw new Error(`job ${job}: ${await reply.text()}`);
    return ((await reply.json()) as { steps: string[] }).steps;
}

// Push and email

/** Registers an install with a push token, as the app does on launch. */
export async function withPushToken(player: { jwt: string }): Promise<string> {
    const token = `ExponentPushToken[api-${crypto.randomUUID().slice(0, 12)}]`;
    const reply = await call("PUT", `/v1/devices/${crypto.randomUUID()}`, {
        jwt: player.jwt,
        body: { platform: "ios", version: "1.0.0", pushToken: token, integrity: null },
    });
    if (!reply.ok) throw new Error(`device: ${reply.status} ${await reply.text()}`);
    return token;
}

export type SentPush = {
    to: string;
    title?: string;
    body?: string;
    data?: { url?: string; category?: string };
};

/** What the fakes' push sink holds for a token, waiting up to `ms` for at least `count`. */
export async function pushesTo(token: string, count = 1, ms = 5_000): Promise<SentPush[]> {
    const end = Date.now() + ms;
    for (;;) {
        const reply = (await (await fetch(`${FAKES}/push/test/sent`)).json()) as {
            sent: SentPush[];
        };
        const found = reply.sent.filter((p) => p.to === token);
        if (found.length >= count || Date.now() >= end) return found;
        await wait(150);
    }
}

export type Mail = { subject: string; text: string; html: string };

/** The newest email Mailpit caught for an address that matches `test`. */
export async function mailTo(
    email: string,
    test: (mail: { subject: string }) => boolean = () => true,
    ms = 10_000,
): Promise<Mail> {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        const search = await fetch(
            `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`,
        );
        const found = (await search.json()) as { messages?: { ID: string; Subject: string }[] };
        const hit = found.messages?.find((m) => test({ subject: m.Subject }));
        if (hit) {
            const message = (await (await fetch(`${MAILPIT}/api/v1/message/${hit.ID}`)).json()) as {
                Text: string;
                HTML: string;
            };
            return { subject: hit.Subject, text: message.Text, html: message.HTML };
        }
        await wait(200);
    }
    throw new Error(`No matching email to ${email} within ${ms} ms.`);
}

/** Every subject Mailpit holds for an address, newest first. */
export async function subjectsTo(email: string): Promise<string[]> {
    const search = await fetch(
        `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`,
    );
    const found = (await search.json()) as { messages?: { Subject: string }[] };
    return (found.messages ?? []).map((m) => m.Subject);
}

// The stack's database, for the facts a journey leaves

let db: Driver | null = null;

export function database(): Driver {
    const url = process.env.E2E_DATABASE_URL;
    if (!url) throw new Error("E2E_DATABASE_URL isn't set; run the suite with pnpm e2e:api.");
    db ??= pgDriver(url);
    return db;
}

export async function rows(text: string, values: unknown[] = []): Promise<Json[]> {
    return (await database().query({ text, values })).rows;
}

// Sockets

let pingId = 0;

/**
 * A WebSocket as the app opens one: `rally.v1` plus the bearer subprotocol, a ping every second
 * with the last round trip, and every message kept so a journey can wait for the next of a type.
 */
export class Socket {
    readonly ws: WebSocket;
    readonly all: Message[] = [];
    private pending: Message[] = [];
    private waiters: { test: (m: Message) => boolean; done: (m: Message) => void }[] = [];
    private pinger: ReturnType<typeof setInterval> | null = null;
    closed: { code: number } | null = null;

    private constructor(ws: WebSocket) {
        this.ws = ws;
        ws.addEventListener("message", (event) => {
            const message = JSON.parse(String(event.data)) as Message;
            this.all.push(message);
            const waiter = this.waiters.find((w) => w.test(message));
            if (waiter) {
                this.waiters = this.waiters.filter((w) => w !== waiter);
                waiter.done(message);
            } else {
                this.pending.push(message);
            }
        });
        ws.addEventListener("close", (event) => {
            this.closed = { code: event.code };
            this.stopPinging();
        });
    }

    static open(path: string, jwt: string, ping = true): Promise<Socket> {
        const url = `${API.replace(/^http/, "ws")}${path}`;
        const ws = new WebSocket(url, ["rally.v1", `bearer.${jwt}`]);
        const socket = new Socket(ws);
        return new Promise((resolve, reject) => {
            ws.addEventListener("open", () => {
                if (ping) socket.startPinging();
                resolve(socket);
            });
            ws.addEventListener("error", () => reject(new Error(`Socket to ${path} failed.`)));
        });
    }

    startPinging(): void {
        this.pinger ??= setInterval(() => {
            this.ping().catch(() => undefined);
        }, 1000);
    }

    stopPinging(): void {
        if (this.pinger) clearInterval(this.pinger);
        this.pinger = null;
    }

    /** Sends one ping; resolves with its pong. */
    ping(rtt = 20): Promise<Message> {
        if (this.ws.readyState !== WebSocket.OPEN) return Promise.resolve({ type: "closed" });
        const id = ++pingId;
        this.send({ type: "ping", id, t: Date.now(), rtt });
        return this.next("pong", (m) => m.id === id);
    }

    send(message: Message): void {
        this.ws.send(JSON.stringify(message));
    }

    /** The first message of a type already received or still to come that matches `test`. */
    next(type: string, test: (m: Message) => boolean = () => true, ms = 10_000): Promise<Message> {
        const match = (m: Message) => m.type === type && test(m);
        const seen = this.pending.find(match);
        if (seen) {
            this.pending = this.pending.filter((m) => m !== seen);
            return Promise.resolve(seen);
        }
        return new Promise((resolve, reject) => {
            const done = (m: Message) => {
                clearTimeout(timer);
                resolve(m);
            };
            const timer = setTimeout(() => {
                this.waiters = this.waiters.filter((w) => w.done !== done);
                const got = this.pending.map((m) => m.type).join(", ");
                reject(new Error(`No ${type} within ${ms} ms; holding ${got}`));
            }, ms);
            this.waiters.push({ test: match, done });
        });
    }

    /** Whether a message of a type has arrived at any point. */
    saw(type: string, test: (m: Message) => boolean = () => true): boolean {
        return this.all.some((m) => m.type === type && test(m));
    }

    /** Waits for the server to close the socket. */
    async closing(ms = 5_000): Promise<number> {
        const end = Date.now() + ms;
        while (!this.closed && Date.now() < end) await wait(25);
        return this.closed?.code ?? 0;
    }

    close(): void {
        this.stopPinging();
        if (this.ws.readyState === WebSocket.OPEN) this.ws.close(1000);
    }
}

const sockets: Socket[] = [];

/** Opens a socket that `closeAll` shuts at the end of the test. */
export async function open(path: string, jwt: string): Promise<Socket> {
    const socket = await Socket.open(path, jwt);
    sockets.push(socket);
    return socket;
}

/** The `/v1/live` socket, after its hello. */
export async function live(player: { jwt: string }): Promise<Socket> {
    const socket = await open("/v1/live", player.jwt);
    await socket.next("hello");
    return socket;
}

export function closeAll(): void {
    for (const socket of sockets.splice(0)) socket.close();
}

/** Pings every socket and waits for the pongs, as clients do while the clock moves. */
export async function sync(...clients: Socket[]): Promise<void> {
    await Promise.all(clients.map((client) => client.ping()));
}

/** The afterEach every journey shares: sockets closed and the dev clock back to real time. */
export async function tidy(): Promise<void> {
    closeAll();
    await resetClock();
}

// Duels

export type Question = { idx: number; answer: number; template: number };

export type Seat = { socket: Socket; seat: number };

/** One player's side of a duel: their socket, their seat and the questions sent to it. */
export class Side {
    readonly socket: Socket;
    readonly seat: number;

    constructor(socket: Socket, seat: number) {
        this.socket = socket;
        this.seat = seat;
    }

    question(idx: number): Question {
        for (const m of this.socket.all) {
            const items =
                m.type === "questions"
                    ? (m.items as Question[])
                    : m.type === "snapshot"
                      ? ((m.sprint as { questions: Question[] } | null)?.questions ?? [])
                      : [];
            const found = items.find((q) => q.idx === idx);
            if (found) return found;
        }
        throw new Error(`Question ${idx} wasn't sent to seat ${this.seat}.`);
    }
}

/** Opens each player's duel socket, waits for the snapshot and the start, and runs the countdown. */
export async function enter(matchId: string, ...players: { jwt: string }[]): Promise<Side[]> {
    const sides: Side[] = [];
    for (const player of players) {
        const socket = await open(`/v1/duels/${matchId}`, player.jwt);
        const snapshot = await socket.next("snapshot");
        sides.push(new Side(socket, Number(snapshot.you)));
    }
    const all = sides.map((s) => s.socket);
    for (let i = 0; i < 3; i++) await sync(...all);
    await Promise.all(all.map((s) => s.next("start", () => true, 15_000)));
    await advance(3_100);
    await sync(...all);
    return sides;
}

/** Moves the dev clock on with every connected side pinging, so the duel's timers come due. */
export async function tick(ms: number, ...sides: Side[]): Promise<void> {
    await advance(ms);
    await sync(...sides.map((s) => s.socket));
}

/**
 * Answers a Sprint question after `ms` on the dev clock, with the timing a person's keypad
 * gives: a first key well after the question shows and uneven gaps between keys.
 */
export async function answer(
    side: Side,
    idx: number,
    options: {
        right?: boolean;
        ms?: number;
        elapsed?: number;
        others?: Side[];
        bot?: boolean;
    } = {},
): Promise<Message> {
    const ms = options.ms ?? 900;
    // A bot types instantly in an even rhythm and reports less time than the server saw.
    const elapsed = options.elapsed ?? (options.bot ? Math.round(ms * 0.3) : ms - 40);
    const q = side.question(idx);
    await tick(ms, side, ...(options.others ?? []));
    const value = options.right === false ? q.answer + 1 : q.answer;
    side.socket.send({
        type: "answer",
        idx,
        value,
        elapsed,
        firstKey: options.bot ? 40 : Math.round(elapsed * 0.45),
        keys: String(Math.abs(value))
            .slice(1)
            .split("")
            .map((_, i) => (options.bot ? 100 : 140 + ((i * 53 + idx * 31) % 120))),
    });
    return side.socket.next("ack", (m) => m.idx === idx);
}

/** Answers Sprint questions from `from` until the result arrives or `to` is reached. */
export async function race(
    side: Side,
    from: number,
    to: number,
    others: Side[] = [],
    bot = false,
): Promise<void> {
    for (let idx = from; idx < to; idx++) {
        const ack = await answer(side, idx, { others, bot });
        expect(ack.outcome).toBe("correct");
    }
}

/** Two players searching the same queue until the queue pairs them. */
export async function pair(
    a: Player,
    b: Player,
    mode: "sprint" | "reach" | "recall",
    rated = true,
): Promise<{ matchId: string; la: Socket; lb: Socket; matched: Message[] }> {
    const la = await live(a);
    const lb = await live(b);
    la.send({ type: "search", mode, rated });
    await la.next("searching");
    lb.send({ type: "search", mode, rated });
    await lb.next("searching");
    const matched = await Promise.all([la.next("matched"), lb.next("matched")]);
    expect(matched[0]?.matchId).toBe(matched[1]?.matchId);
    return { matchId: String(matched[0]?.matchId), la, lb, matched };
}

/** A rated Sprint between two players from the queue, played to 20 by `winner`. */
export async function sprintWin(
    winner: Player,
    loser: Player,
    bot = false,
): Promise<{ matchId: string; result: Message; sides: Side[] }> {
    const { matchId, la, lb } = await pair(winner, loser, "sprint");
    const sides = await enter(matchId, winner, loser);
    const [w, l] = sides as [Side, Side];
    await race(w, 0, 20, [l], bot);
    const result = await w.socket.next("result");
    await w.socket.next("saved", () => true, 15_000);
    w.socket.send({ type: "leave" });
    l.socket.send({ type: "leave" });
    la.close();
    lb.close();
    return { matchId, result, sides };
}

/** The shortest way to a target from the tiles, written by value as clients send steps. */
export function solution(tiles: number[], target: number): DailyPath {
    const found = solve(tiles).get(target);
    if (!found) throw new Error(`${target} can't be made from ${tiles.join(", ")}.`);
    return valuesOf(tiles, treeToPath(tiles, found.example));
}

/**
 * Ten rated games won against `rival`, written as the Duel writes them, ending at `rating` 10
 * points a game: enough to place a player who has no rating in the mode yet.
 */
export async function place(
    player: string,
    rival: string,
    rating: number,
    mode: "sprint" | "reach" | "recall" = "sprint",
): Promise<void> {
    const start = Date.now() - 3_600_000;
    for (let i = 0; i < 10; i++) {
        const ended = start + i * 60_000;
        const before = rating - (10 - i) * 10;
        const after = before + 10;
        await database().transaction(
            matchWrite({
                id: matchId(ended),
                mode,
                kind: "queue",
                rated: true,
                seed: 900 + i,
                generator: 1,
                settings: {},
                room: null,
                colo: "local",
                startedAt: new Date(ended - 90_000).toISOString(),
                endedAt: new Date(ended).toISOString(),
                ending: "finished",
                seats: [player, rival].map((playerId, seat) => ({
                    seat,
                    playerId,
                    ghost: null,
                    result: seat === 0 ? 1 : 0,
                    rating: seat === 0 ? before : 1200,
                    deviation: 60,
                    ratingAfter: seat === 0 ? after : 1200,
                    deviationAfter: 60,
                    volatilityAfter: 0.06,
                    suspicion: null,
                    answers: [],
                })),
                ratings: [
                    { playerId: player, rating: after, deviation: 60, volatility: 0.06 },
                    { playerId: rival, rating: 1200, deviation: 60, volatility: 0.06 },
                ],
                days: [],
            }),
        );
    }
}

/** Rated games between two players over the last hour, as the Duel writes them, for the pair limit. */
export async function playedRated(a: string, b: string, count: number): Promise<void> {
    const start = Date.now() - 3_600_000;
    for (let i = 0; i < count; i++) {
        const ended = start + i * 120_000;
        await database().transaction(
            matchWrite({
                id: matchId(ended),
                mode: "sprint",
                kind: "friend",
                rated: true,
                seed: 700 + i,
                generator: 1,
                settings: {},
                room: null,
                colo: "local",
                startedAt: new Date(ended - 90_000).toISOString(),
                endedAt: new Date(ended).toISOString(),
                ending: "finished",
                seats: [a, b].map((playerId, seat) => ({
                    seat,
                    playerId,
                    ghost: null,
                    result: seat === i % 2 ? 1 : 0,
                    rating: null,
                    deviation: null,
                    ratingAfter: null,
                    deviationAfter: null,
                    volatilityAfter: null,
                    suspicion: null,
                    answers: [],
                })),
                ratings: [],
                days: [],
            }),
        );
    }
}

// Staff, through the fakes' Cloudflare Access stand-in

export type Staff = { email: string; token: string };

/** A member of staff with a role, signed in through the Access stand-in. */
export async function newStaff(
    role: "support" | "moderator" | "reviewer" | "admin",
    label = role,
): Promise<Staff> {
    const email = freshEmail(`staff-${label}`);
    const saved = await call("POST", "/v1/dev/staff", { body: { email, role } });
    if (saved.status !== 201) throw new Error(`dev staff: ${await saved.text()}`);
    const reply = await fetch(`${FAKES}/access/token`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
    });
    return { email, token: ((await reply.json()) as { token: string }).token };
}

export function asStaff(staff: Staff, method: string, path: string, body?: unknown) {
    return call(method, path, {
        ...(body === undefined ? {} : { body }),
        headers: { "Cf-Access-Jwt-Assertion": staff.token },
    });
}

/** Sends a RevenueCat event through the fakes, as a store purchase reaches the Worker. */
export async function storeEvent(body: Record<string, unknown>): Promise<Json> {
    const reply = await fetch(`${FAKES}/revenuecat/send`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
    });
    const sent = (await reply.json()) as Json;
    expect(sent.worker).toEqual({ status: 200 });
    return sent;
}

export type Account = Player & { email: string; session: string };

/** An account made the way a person makes one: an email code, then the age gate and a name. */
export async function newAccount(
    label: string,
    input: { born?: string; timezone?: string } = {},
): Promise<Account> {
    const email = freshEmail(label);
    const session = await signInByEmail(email);
    const username = uniqueName(label);
    const reply = await call("POST", "/v1/auth/sign-up", {
        jwt: session.jwt,
        body: {
            session: session.session,
            born: input.born ?? "1994-03",
            username,
            timezone: input.timezone ?? "UTC",
        },
    });
    if (reply.status !== 200) throw new Error(`sign-up: ${reply.status} ${await reply.text()}`);
    return {
        playerId: session.playerId,
        username,
        jwt: session.jwt,
        email,
        session: session.session,
    };
}
