// The bots control server on 9511, and a command line for bot duels. Tests, Maestro flows and
// people start scripted opponents over HTTP:
//
//   POST   /bots         { action: "queue" | "accept" | "challenge" | "room" | "idle", ...options }
//   GET    /bots         every bot with its state, results and recent log
//   GET    /bots/:id
//   DELETE /bots/:id     stops one bot; DELETE /bots stops them all
//
// `pnpm bots` runs the server. `pnpm bots duel --mode reach --rated` plays two bots against each
// other and prints both results; `--ghost` plays one bot against a ghost instead.
import { createServer, type IncomingMessage } from "node:http";

import { Bot, type Behaviour, type BotOptions, type Mode } from "./bot.ts";

export const BOTS_PORT = 9511;
const API = process.env.RALLY_API_URL ?? "http://localhost:9501";

const MODES: Mode[] = ["sprint", "reach", "recall"];
const BEHAVIOURS: Behaviour[] = ["normal", "cheater", "disconnector", "resigner"];

export type StartRequest = Partial<BotOptions> & {
    action?: "queue" | "accept" | "challenge" | "room" | "idle";
    /** For `challenge`: the username to challenge. */
    to?: string;
    /** For `accept`: accept challenges from this username ("*" for anyone). */
    from?: string;
    /** For `room`: the room code to join. */
    code?: string;
};

/** Fills in defaults and checks a start request. */
export function botOptions(input: StartRequest, api = API): BotOptions {
    const mode = input.mode ?? "sprint";
    if (!MODES.includes(mode)) throw new Error(`mode must be one of ${MODES.join(", ")}`);
    const behaviour = input.behaviour ?? "normal";
    if (!BEHAVIOURS.includes(behaviour)) {
        throw new Error(`behaviour must be one of ${BEHAVIOURS.join(", ")}`);
    }
    const accuracy = input.accuracy ?? 0.92;
    if (accuracy < 0 || accuracy > 1) throw new Error("accuracy must be between 0 and 1");
    return {
        api: input.api ?? api,
        mode,
        rated: input.rated ?? true,
        rating: input.rating ?? 1200,
        speedMs: input.speedMs ?? 1600,
        accuracy,
        behaviour,
        acceptGhost: input.acceptGhost ?? false,
        rematch: input.rematch ?? false,
        games: input.games ?? 1,
        ...(input.username ? { username: input.username } : {}),
        ...(input.from ? { acceptFrom: input.from } : {}),
    };
}

const bots = new Map<string, Bot>();
let counter = 0;

export async function startBot(input: StartRequest): Promise<Bot> {
    const options = botOptions(input);
    if (input.action === "accept" && !options.acceptFrom) options.acceptFrom = "*";
    if (input.action === "idle") options.ignoreChallenges = true;
    counter++;
    const bot = new Bot(`bot-${counter}`, options);
    await bot.start();
    bots.set(bot.id, bot);
    if (input.action === "queue") bot.search();
    if (input.action === "challenge") {
        if (!input.to) throw new Error("challenge needs `to`, a username");
        await bot.challenge(input.to);
    }
    if (input.action === "room") {
        if (!input.code) throw new Error("room needs `code`, a room code");
        await bot.joinRoom(input.code.toUpperCase());
    }
    return bot;
}

function view(bot: Bot) {
    return {
        id: bot.id,
        playerId: bot.playerId,
        username: bot.username,
        mode: bot.options.mode,
        rating: bot.options.rating,
        behaviour: bot.options.behaviour,
        state: bot.state,
        results: bot.results,
        log: bot.log.slice(-20),
    };
}

async function readJson(request: IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString("utf8");
    return text ? JSON.parse(text) : {};
}

function serve(port: number): void {
    const server = createServer((request, response) => {
        const url = new URL(request.url ?? "/", `http://localhost:${port}`);
        const send = (status: number, body: unknown) => {
            response.writeHead(status, { "content-type": "application/json" });
            response.end(JSON.stringify(body));
        };
        const handle = async () => {
            const id = /^\/bots\/([\w-]+)$/.exec(url.pathname)?.[1];
            if (request.method === "GET" && url.pathname === "/health")
                return send(200, { ok: true });
            if (request.method === "GET" && url.pathname === "/bots") {
                return send(200, { bots: [...bots.values()].map(view) });
            }
            if (request.method === "POST" && url.pathname === "/bots") {
                const bot = await startBot((await readJson(request)) as StartRequest);
                return send(201, view(bot));
            }
            if (request.method === "DELETE" && url.pathname === "/bots") {
                for (const bot of bots.values()) bot.stop();
                bots.clear();
                return send(200, { stopped: true });
            }
            const bot = id ? bots.get(id) : undefined;
            if (id && !bot) return send(404, { error: "No such bot." });
            if (bot && request.method === "GET") return send(200, view(bot));
            if (bot && request.method === "DELETE") {
                bot.stop();
                bots.delete(bot.id);
                return send(200, { stopped: bot.id });
            }
            return send(404, { error: "No such route." });
        };
        handle().catch((error: unknown) =>
            send(400, { error: error instanceof Error ? error.message : String(error) }),
        );
    });
    server.once("error", (error) => {
        process.stderr.write(`Bots control couldn't start on ${port}: ${error.message}\n`);
        process.exit(1);
    });
    server.listen(port, "127.0.0.1", () => {
        process.stdout.write(`Bots control on http://localhost:${port}, playing against ${API}\n`);
    });
}

function flag(args: string[], name: string): string | undefined {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
}

/** Two bots (or one and a ghost) play until each has its results, then the results print. */
async function duel(args: string[]): Promise<void> {
    const mode = (flag(args, "mode") ?? "sprint") as Mode;
    const rated = args.includes("--rated");
    const ghost = args.includes("--ghost");
    const games = Number(flag(args, "games") ?? 1);
    const speedMs = Number(flag(args, "speed") ?? 900);
    const rating = Number(flag(args, "rating") ?? 1400);
    const players = await Promise.all(
        Array.from({ length: ghost ? 1 : 2 }, (_, i) =>
            startBot({
                action: "queue",
                mode,
                rated,
                rating: rating + i * 20,
                speedMs: speedMs + i * 150,
                games,
                acceptGhost: ghost,
                rematch: !ghost && games > 1,
            }),
        ),
    );
    const deadline = Date.now() + 10 * 60_000;
    while (players.some((p) => p.results.length < games && p.state !== "stopped")) {
        if (Date.now() > deadline) throw new Error("The bots took longer than 10 minutes.");
        await new Promise((resolve) => setTimeout(resolve, 250));
    }
    for (const p of players) p.stop();
    process.stdout.write(
        `${JSON.stringify(
            players.map((p) => ({ username: p.username, results: p.results })),
            null,
            2,
        )}\n`,
    );
}

if (import.meta.main) {
    const [command, ...args] = process.argv.slice(2);
    if (command === "duel") {
        duel(args).then(
            () => process.exit(0),
            (error: unknown) => {
                process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
                process.exit(1);
            },
        );
    } else {
        serve(Number(process.env.BOTS_PORT ?? BOTS_PORT));
    }
}
