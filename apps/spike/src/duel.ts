// A throwaway duel for the hibernation and latency spikes. Two bot sockets join with a seat, race
// through `questions` answers, and the first to finish ends it. Sockets use the hibernation API.
// `AlarmDuel` also schedules the end alarm when the duel starts, as the real `Duel` will, so the
// two classes differ only in that pending alarm. Each object counts its constructions in storage:
// a count above one means the object was evicted and rebuilt while its sockets stayed open.
import { DurableObject } from "cloudflare:workers";

import type { Env } from "./env.ts";

export type Message =
    | {
          t: "start";
          questions: number;
          seat: number;
          constructions: number;
          colo: string;
          objectColo: string;
      }
    | { t: "ack"; q: number; at: number }
    | { t: "progress"; seat: number; q: number }
    | { t: "end"; reason: "finished" | "alarm"; winner: number | null; constructions: number };

const LIMIT_MS = 90_000;

class SpikeDuel extends DurableObject<Env> {
    protected withAlarm = false;
    private constructions = 0;
    private colo = "unknown";

    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        ctx.blockConcurrencyWhile(async () => {
            this.constructions = ((await ctx.storage.get<number>("constructions")) ?? 0) + 1;
            await ctx.storage.put("constructions", this.constructions);
            this.colo = (await ctx.storage.get<string>("colo")) ?? "unknown";
        }).catch(() => undefined);
        ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    }

    override async fetch(request: Request): Promise<Response> {
        if (request.headers.get("upgrade") !== "websocket") {
            return Response.json({ constructions: this.constructions });
        }
        const url = new URL(request.url);
        const seat = Number(url.searchParams.get("seat") ?? "0");
        const questions = Number(url.searchParams.get("questions") ?? "20");
        const limit = Math.min(
            LIMIT_MS,
            Math.max(1000, Number(url.searchParams.get("limit") ?? LIMIT_MS)),
        );
        await this.ctx.storage.put("questions", questions);
        await this.ctx.storage.put("limit", limit);
        if (url.searchParams.get("colo")) {
            this.colo = url.searchParams.get("colo") ?? this.colo;
            await this.ctx.storage.put("colo", this.colo);
        }
        const pair = new WebSocketPair();
        this.ctx.acceptWebSocket(pair[1], [String(seat)]);
        if (this.ctx.getWebSockets().length === 2) await this.start(questions);
        return new Response(null, { status: 101, webSocket: pair[0] });
    }

    /** Where this object runs. Only asked on staging; locally there is no colo. */
    private async objectColo(): Promise<string> {
        if (this.env.SPIKE_ENV === "local") return "local";
        try {
            const trace = await fetch("https://www.cloudflare.com/cdn-cgi/trace");
            return /^colo=(\w+)$/m.exec(await trace.text())?.[1] ?? "unknown";
        } catch {
            return "unknown";
        }
    }

    private async start(questions: number): Promise<void> {
        if (this.withAlarm) {
            const limit = (await this.ctx.storage.get<number>("limit")) ?? LIMIT_MS;
            await this.ctx.storage.setAlarm(Date.now() + limit);
        }
        const objectColo = await this.objectColo();
        for (const socket of this.ctx.getWebSockets()) {
            const seat = Number(this.ctx.getTags(socket)[0]);
            this.send(socket, {
                t: "start",
                questions,
                seat,
                constructions: this.constructions,
                colo: this.colo,
                objectColo,
            });
        }
    }

    private send(socket: WebSocket, message: Message): void {
        try {
            socket.send(JSON.stringify(message));
        } catch {
            // The other side has gone; the duel still ends for the one that's left.
        }
    }

    override async webSocketMessage(socket: WebSocket, data: string | ArrayBuffer): Promise<void> {
        const message = JSON.parse(String(data)) as { t: string; q?: number };
        if (message.t !== "answer" || typeof message.q !== "number") return;
        const seat = Number(this.ctx.getTags(socket)[0]);
        const q = message.q;
        this.send(socket, { t: "ack", q, at: Date.now() });
        for (const other of this.ctx.getWebSockets()) {
            if (other !== socket) this.send(other, { t: "progress", seat, q });
        }
        const questions = (await this.ctx.storage.get<number>("questions")) ?? 20;
        if (q >= questions) await this.end("finished", seat);
    }

    override async alarm(): Promise<void> {
        await this.end("alarm", null);
    }

    override async webSocketClose(socket: WebSocket, code: number): Promise<void> {
        socket.close(code, "closing");
        if (this.ctx.getWebSockets().length <= 1) await this.ctx.storage.deleteAll();
    }

    private async end(reason: "finished" | "alarm", winner: number | null): Promise<void> {
        const constructions = this.constructions;
        for (const socket of this.ctx.getWebSockets()) {
            this.send(socket, { t: "end", reason, winner, constructions });
            socket.close(1000, "duel over");
        }
        await this.ctx.storage.deleteAlarm();
        await this.ctx.storage.deleteAll();
    }
}

export class PlainDuel extends SpikeDuel {}

export class AlarmDuel extends SpikeDuel {
    protected override withAlarm = true;
}
