// The `Room` object, one per room code: members with ready flags, the host and their settings,
// and the matches it starts on `Duel` objects. A code is refused while its room is open and for
// 7 days after it closes; the room keeps that close time in its own storage. Rooms close after
// 30 minutes without a match or when the host closes them.
import { DurableObject } from "cloudflare:workers";

import { CLOSE_CODES, type ErrorCode } from "@rally/contract/errors";
import { PROTOCOL, parseMessage } from "@rally/contract/protocol";
import {
    RoomClientMessage,
    type RoomRefusal,
    type RoomServerMessage,
    type RoomSettings,
    type RoomStanding,
    type RoomState,
    ROOM_SIZE_FREE,
} from "@rally/contract/room";
import { roomBoard } from "@rally/db/matches";
import { playerById } from "@rally/db/players";

import { INTERNAL, errorResponse } from "./api.ts";
import { iso, now, realTime } from "./clock.ts";
import { database } from "./database.ts";
import type { Env } from "./env.ts";
import { startMatch } from "./matches.ts";

export const IDLE_MS = 30 * 60_000;
export const REUSE_MS = 7 * 24 * 60 * 60_000;

type Member = { playerId: string; username: string | null; ready: boolean; joinedAt: number };

type Data = {
    code: string;
    open: boolean;
    host: string;
    capacity: 4 | 8;
    settings: RoomSettings;
    members: Member[];
    state: "lobby" | "playing";
    matchId: string | null;
    closesAt: number;
    closedAt: number | null;
    openedAt?: number;
    board?: RoomStanding[];
};

export type RoomOpen = {
    code: string;
    host: string;
    hostUsername: string | null;
    settings: RoomSettings;
    capacity: 4 | 8;
};

/**
 * Turns a player away over the socket rather than with an HTTP status, which a browser or phone
 * can't read from a failed upgrade: the reason first, then a close the client won't retry.
 */
function refuse(reason: RoomRefusal["reason"], capacity: RoomRefusal["capacity"]): Response {
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    server.accept();
    const refusal: RoomRefusal = { type: "refused", reason, capacity };
    server.send(JSON.stringify(refusal));
    server.close(CLOSE_CODES.refused, "Can't join this room.");
    return new Response(null, {
        status: 101,
        webSocket: client,
        headers: { "sec-websocket-protocol": PROTOCOL },
    });
}

export class Room extends DurableObject<Env> {
    private data: Data | null | undefined;

    private load(): Data | null {
        if (this.data === undefined) this.data = this.ctx.storage.kv.get<Data>("room") ?? null;
        return this.data;
    }

    private save(): void {
        const data = this.data;
        if (!data) return;
        this.ctx.storage.kv.put("room", data);
        const at = data.open
            ? data.state === "lobby"
                ? data.closesAt
                : null
            : (data.closedAt ?? now()) + REUSE_MS;
        if (at !== null) this.ctx.storage.setAlarm(realTime(at)).catch(() => undefined);
    }

    /** Whether the player has an open socket other than `closing`, which is still listed. */
    private connected(playerId: string, closing?: WebSocket): boolean {
        return this.ctx
            .getWebSockets(playerId)
            .some((ws) => ws !== closing && ws.readyState === WebSocket.OPEN);
    }

    private view(data: Data, closing?: WebSocket): RoomState {
        return {
            type: "room",
            code: data.code,
            host: data.host,
            members: data.members.map((m) => ({
                player: { id: m.playerId, username: m.username },
                ready: m.ready,
                connected: this.connected(m.playerId, closing),
                joinedAt: m.joinedAt,
            })),
            capacity: data.capacity,
            settings: data.settings,
            state: data.state,
            matchId: data.matchId,
            closesAt: data.closesAt,
            board: data.board ?? [],
        };
    }

    private send(message: RoomServerMessage, to?: string): void {
        const text = JSON.stringify(message);
        for (const ws of this.ctx.getWebSockets(to)) {
            try {
                ws.send(text);
            } catch {
                // webSocketClose handles it.
            }
        }
    }

    private broadcast(closing?: WebSocket): void {
        const data = this.load();
        if (data?.open) this.send(this.view(data, closing));
    }

    private error(to: string, code: ErrorCode, message?: string): void {
        this.send({ type: "error", code, ...(message ? { message } : {}) }, to);
    }

    /** Opens the room under this code, unless it is open or closed less than 7 days ago. */
    async open(input: RoomOpen): Promise<boolean> {
        const data = this.load();
        const at = now();
        if (data?.open) return false;
        if (
            data?.closedAt !== null &&
            data?.closedAt !== undefined &&
            at - data.closedAt < REUSE_MS
        ) {
            return false;
        }
        this.data = {
            code: input.code,
            open: true,
            host: input.host,
            capacity: input.capacity,
            settings: input.settings,
            members: [
                { playerId: input.host, username: input.hostUsername, ready: false, joinedAt: at },
            ],
            state: "lobby",
            matchId: null,
            closesAt: at + IDLE_MS,
            closedAt: null,
            openedAt: at,
            board: [],
        };
        this.save();
        return true;
    }

    override async fetch(request: Request): Promise<Response> {
        if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
            return errorResponse("bad_request", "Expected a WebSocket upgrade.");
        }
        const data = this.load();
        const playerId = request.headers.get(INTERNAL.player);
        if (!playerId) return errorResponse("unauthorized");
        if (!data || !data.open) {
            return refuse(
                data?.closedAt ? "closed" : "not_found",
                data?.capacity ?? ROOM_SIZE_FREE,
            );
        }
        let member = data.members.find((m) => m.playerId === playerId);
        if (!member) {
            if (data.state === "playing") return refuse("playing", data.capacity);
            if (data.members.length >= data.capacity) return refuse("full", data.capacity);
            const player = await playerById(database(this.env), playerId);
            if (!player || player.deletedAt) return errorResponse("unauthorized");
            member = { playerId, username: player.username, ready: false, joinedAt: now() };
            data.members.push(member);
        }
        for (const old of this.ctx.getWebSockets(playerId)) {
            old.close(CLOSE_CODES.replaced, "Opened again elsewhere.");
        }
        const pair = new WebSocketPair();
        const [client, server] = [pair[0], pair[1]];
        this.ctx.acceptWebSocket(server, [playerId]);
        server.serializeAttachment({ playerId });
        this.save();
        this.broadcast();
        return new Response(null, {
            status: 101,
            webSocket: client,
            headers: { "sec-websocket-protocol": PROTOCOL },
        });
    }

    override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
        const data = this.load();
        const { playerId } = ws.deserializeAttachment() as { playerId: string };
        if (!data?.open) return ws.close(CLOSE_CODES.room_closed, "This room has closed.");
        const parsed = parseMessage(RoomClientMessage, raw);
        if (!parsed.ok) return this.error(playerId, "bad_request", `${parsed.reason} message`);
        const message = parsed.message;
        const member = data.members.find((m) => m.playerId === playerId);
        if (!member) return ws.close(CLOSE_CODES.room_closed, "You're no longer in this room.");
        const host = data.host === playerId;
        switch (message.type) {
            case "ping":
                ws.send(JSON.stringify({ type: "pong", id: message.id, t: message.t, at: now() }));
                return;
            case "ready":
                member.ready = message.ready;
                break;
            case "settings":
                if (!host) return this.error(playerId, "not_host");
                if (data.state !== "lobby") return this.error(playerId, "room_playing");
                if (
                    message.settings.mode === "sprint" &&
                    message.settings.templates &&
                    data.capacity !== 8
                ) {
                    return this.error(playerId, "pro_required");
                }
                data.settings = message.settings;
                for (const m of data.members) m.ready = false;
                break;
            case "start":
                if (!host) return this.error(playerId, "not_host");
                await this.start(data, playerId);
                break;
            case "leave":
                this.leave(data, playerId);
                ws.close(CLOSE_CODES.room_closed, "You left the room.");
                break;
            case "close":
                if (!host) return this.error(playerId, "not_host");
                return this.close(data, "host");
        }
        this.save();
        this.broadcast();
    }

    override async webSocketClose(ws: WebSocket): Promise<void> {
        this.broadcast(ws);
    }

    override async webSocketError(ws: WebSocket): Promise<void> {
        this.broadcast(ws);
    }

    private async start(data: Data, by: string): Promise<void> {
        if (data.state !== "lobby") return this.error(by, "room_playing");
        const here = data.members.filter((m) => this.connected(m.playerId));
        if (here.length < 2) return this.error(by, "conflict", "A room match needs two players.");
        if (here.some((m) => m.playerId !== data.host && !m.ready)) {
            return this.error(by, "conflict", "Not everyone is ready.");
        }
        if (data.settings.rated && here.length !== 2) {
            return this.error(by, "bad_request", "Rated room matches need exactly two players.");
        }
        const started = await startMatch(this.env, {
            mode: data.settings.mode,
            kind: "room",
            rated: data.settings.rated && here.length === 2,
            settings: data.settings,
            room: data.code,
            players: here.map((m) => ({ playerId: m.playerId, username: m.username })),
        }).catch(() => null);
        if (!started) return this.error(by, "server_error");
        if (!started.ok) return this.error(by, "in_duel", "Someone is already in a match.");
        data.state = "playing";
        data.matchId = started.started.matchId;
        this.send({ type: "started", matchId: started.started.matchId });
    }

    private leave(data: Data, playerId: string): void {
        data.members = data.members.filter((m) => m.playerId !== playerId);
        if (data.host === playerId) {
            const next = [...data.members].sort((a, b) => a.joinedAt - b.joinedAt)[0];
            if (next) data.host = next.playerId;
        }
    }

    private close(data: Data, reason: "host" | "idle"): void {
        this.send({ type: "closed", reason });
        for (const ws of this.ctx.getWebSockets()) {
            try {
                ws.close(CLOSE_CODES.room_closed, "This room has closed.");
            } catch {
                // Already closed.
            }
        }
        data.open = false;
        data.closedAt = now();
        data.members = [];
        data.matchId = null;
        data.state = "lobby";
        this.save();
    }

    /** The `Duel` a room started has ended: back to the lobby for Play again. */
    async matchEnded(matchId: string): Promise<void> {
        const data = this.load();
        if (!data?.open || data.matchId !== matchId) return;
        data.state = "lobby";
        data.matchId = null;
        data.closesAt = now() + IDLE_MS;
        for (const m of data.members) m.ready = false;
        this.save();
        this.broadcast();
    }

    /**
     * A match this room started has been saved: the room's leaderboard is recomputed from its
     * matches since it opened, so a code reused after 7 days starts a fresh board.
     */
    async refreshBoard(): Promise<void> {
        const data = this.load();
        if (!data?.open) return;
        const since = data.openedAt ?? data.closesAt - IDLE_MS;
        const rows = await roomBoard(database(this.env), data.code, iso(since)).catch(() => null);
        if (!rows) return;
        data.board = rows.map((r) => ({
            player: { id: r.playerId, username: r.username },
            played: r.played,
            wins: r.wins,
            points: r.points,
        }));
        this.save();
        this.broadcast();
    }

    override async alarm(): Promise<void> {
        const data = this.load();
        if (!data) return;
        const at = now();
        if (data.open && data.state === "lobby" && at >= data.closesAt)
            return this.close(data, "idle");
        if (!data.open && data.closedAt !== null && at >= data.closedAt + REUSE_MS) {
            this.data = null;
            await this.ctx.storage.deleteAll();
            return;
        }
        this.save();
    }

    /** For tests and the admin. */
    async inspect(): Promise<Data | null> {
        return this.load();
    }
}
