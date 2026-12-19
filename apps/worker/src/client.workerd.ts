// A test client for the object tests: players made through the development route, sockets
// opened through the Worker, and the dev clock moved forward with the due alarm run at once.
import { SELF, env as testEnv, runDurableObjectAlarm } from "cloudflare:test";

import { setClockOffset } from "./clock.ts";
import type { Env } from "./env.ts";

/** The Worker's bindings, as the test runner provides them from wrangler.jsonc. */
export const env = testEnv as unknown as Env;

export type Message = Record<string, unknown> & { type: string };

const BASE = "http://localhost:9501";

export async function post(path: string, body: unknown, jwt?: string): Promise<Response> {
    return SELF.fetch(`${BASE}${path}`, {
        method: "POST",
        headers: {
            "content-type": "application/json",
            ...(jwt ? { authorization: `Bearer ${jwt}` } : {}),
        },
        body: JSON.stringify(body),
    });
}

/** Any request to the Worker, with a JSON body and a bearer JWT when given. */
export async function call(
    method: string,
    path: string,
    options: { body?: unknown; jwt?: string; headers?: Record<string, string> } = {},
): Promise<Response> {
    return SELF.fetch(`${BASE}${path}`, {
        method,
        redirect: "manual",
        headers: {
            ...(options.body === undefined ? {} : { "content-type": "application/json" }),
            ...(options.jwt ? { authorization: `Bearer ${options.jwt}` } : {}),
            ...options.headers,
        },
        body: options.body === undefined ? null : JSON.stringify(options.body),
    });
}

/** A fresh address for each test, so Mailpit searches and stand-in users never collide. */
export function freshEmail(label: string): string {
    return `${label}-${crypto.randomUUID().slice(0, 8)}@rally.localhost`;
}

export const MAILPIT = "http://localhost:9506";
export const FAKES = "http://localhost:19509";

/** The text of the newest email Mailpit caught for an address, waiting up to `ms`. */
export async function mailTo(
    email: string,
    ms = 5_000,
): Promise<{ subject: string; text: string }> {
    const until = Date.now() + ms;
    while (Date.now() < until) {
        const search = await fetch(
            `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`,
        );
        const found = (await search.json()) as { messages?: { ID: string; Subject: string }[] };
        const first = found.messages?.[0];
        if (first) {
            const message = (await (
                await fetch(`${MAILPIT}/api/v1/message/${first.ID}`)
            ).json()) as { Text: string };
            return { subject: first.Subject, text: message.Text };
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`No email to ${email} within ${ms} ms.`);
}

export type TestPlayer = { playerId: string; username: string; jwt: string };

export async function makePlayer(ratings: Record<string, number> = {}): Promise<TestPlayer> {
    const response = await post("/v1/dev/players", { ratings });
    if (response.status !== 201) throw new Error(`dev players: ${await response.text()}`);
    return (await response.json()) as TestPlayer;
}

/** Moves the dev clock in the Worker and in this test module, which may be separate copies. */
async function clock(body: unknown): Promise<void> {
    const response = await post("/v1/dev/clock", body);
    const { offsetMs } = (await response.json()) as { offsetMs: number };
    setClockOffset(offsetMs);
}

export async function advance(ms: number): Promise<void> {
    await clock({ advanceMs: ms });
}

export async function resetClock(): Promise<void> {
    await clock({ offsetMs: 0 });
}

export async function serverNow(): Promise<number> {
    const response = await SELF.fetch(`${BASE}/v1/dev/clock`);
    return Date.parse(((await response.json()) as { now: string }).now);
}

/** Runs a Duel's alarm now, after moving the clock forward so its timer is due. */
export async function fireDuel(matchId: string, ms = 0): Promise<void> {
    if (ms) await advance(ms);
    await runDurableObjectAlarm(env.DUEL.getByName(matchId));
}

export class Client {
    readonly ws: WebSocket;
    readonly received: Message[] = [];
    /** Every message, kept after `next` takes one. */
    readonly all: Message[] = [];
    private waiters: { test: (m: Message) => boolean; done: (m: Message) => void }[] = [];
    closed: { code: number } | null = null;

    private constructor(ws: WebSocket) {
        this.ws = ws;
        ws.addEventListener("message", (event) => {
            const message = JSON.parse(String(event.data)) as Message;
            this.received.push(message);
            this.all.push(message);
            for (const waiter of [...this.waiters]) {
                if (waiter.test(message)) {
                    this.waiters = this.waiters.filter((w) => w !== waiter);
                    waiter.done(message);
                }
            }
        });
        ws.addEventListener("close", (event) => {
            this.closed = { code: event.code };
        });
    }

    static async open(path: string, jwt: string): Promise<Client> {
        const response = await SELF.fetch(`${BASE}${path}`, {
            headers: { upgrade: "websocket", "sec-websocket-protocol": `rally.v1, bearer.${jwt}` },
        });
        const ws = response.webSocket;
        if (!ws)
            throw new Error(`No socket for ${path}: ${response.status} ${await response.text()}`);
        ws.accept();
        return new Client(ws);
    }

    /** Opens a socket the server turns away: the reason it sent and the close code after. */
    static async refused(path: string, jwt: string): Promise<{ message: Message; code: number }> {
        const client = await Client.open(path, jwt);
        const message = await client.next("refused");
        const until = Date.now() + 2_000;
        while (!client.closed && Date.now() < until) await wait(20);
        return { message, code: client.closed?.code ?? 0 };
    }

    send(message: Message): void {
        this.ws.send(JSON.stringify(message));
    }

    /** The first message of a type already received or still to come, matching `test`. */
    next(type: string, test: (m: Message) => boolean = () => true, ms = 8_000): Promise<Message> {
        const match = (m: Message) => m.type === type && test(m);
        const seen = this.received.find(match);
        if (seen) {
            this.received.splice(this.received.indexOf(seen), 1);
            return Promise.resolve(seen);
        }
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.waiters = this.waiters.filter((w) => w.done !== done);
                reject(
                    new Error(
                        `No ${type} within ${ms} ms; got ${this.received.map((r) => r.type).join(", ")}`,
                    ),
                );
            }, ms);
            const done = (m: Message) => {
                clearTimeout(timer);
                this.received.splice(this.received.indexOf(m), 1);
                resolve(m);
            };
            this.waiters.push({ test: match, done });
        });
    }

    close(): void {
        if (this.ws.readyState === WebSocket.OPEN) this.ws.close(1000);
    }
}

export function wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Registers a device with a push token for the player, as the app does on launch. */
export async function withPushToken(player: TestPlayer): Promise<string> {
    const token = `ExponentPushToken[test-${crypto.randomUUID().slice(0, 12)}]`;
    const response = await call("PUT", `/v1/devices/${crypto.randomUUID()}`, {
        jwt: player.jwt,
        body: { platform: "ios", version: "1.0.0", pushToken: token, integrity: null },
    });
    if (!response.ok) throw new Error(`device: ${response.status} ${await response.text()}`);
    return token;
}

export type SentPush = { to: string; title?: string; body?: string; data?: { url?: string } };

/** What the fakes' push sink received for a token, waiting up to `ms` for at least `count`. */
export async function pushesTo(token: string, count = 1, ms = 5_000): Promise<SentPush[]> {
    const until = Date.now() + ms;
    let found: SentPush[];
    do {
        const reply = (await (await fetch(`${FAKES}/push/test/sent`)).json()) as {
            sent: SentPush[];
        };
        found = reply.sent.filter((p) => p.to === token);
        if (found.length >= count) return found;
        await new Promise((resolve) => setTimeout(resolve, 100));
    } while (Date.now() < until);
    return found;
}

/** Sets the dev clock to an exact time. */
export async function setClock(at: number): Promise<void> {
    await clock({ at: new Date(at).toISOString() });
}

/** A player made with a username, timezone or country of the test's choosing. */
export async function makePlayerWith(input: {
    username?: string;
    timezone?: string;
    country?: string;
    ratings?: Record<string, number>;
}): Promise<TestPlayer> {
    const response = await post("/v1/dev/players", input);
    if (response.status !== 201) throw new Error(`dev players: ${await response.text()}`);
    return (await response.json()) as TestPlayer;
}
