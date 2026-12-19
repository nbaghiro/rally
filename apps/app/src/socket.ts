import "./socket-events.ts";
import ReconnectingWebSocket, { type CloseEvent } from "partysocket/ws";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { z } from "zod";

import { DuelServerMessage, type DuelClientMessage } from "@rally/contract/duel";
import { CLOSE_CODES } from "@rally/contract/errors";
import { PlayerServerMessage, type PlayerClientMessage } from "@rally/contract/player";
import { parseMessage, socketProtocols, type Pong } from "@rally/contract/protocol";
import { RoomServerMessage, type RoomClientMessage } from "@rally/contract/room";

import { apiUrl, dropJwt, jwt, markUpdateRequired } from "./api.ts";

/**
 * The three sockets: `/v1/live` to the player's own `Player` object, `/v1/duels/:id` to a `Duel`
 * and `/v1/rooms/:code` to a `Room`. Each offers `rally.v1` and the JWT as `bearer.<jwt>`
 * (plan.md "Verifying in the Worker"), reconnects with backoff through partysocket, pings once a
 * second for the heartbeat and the clock sync, and keeps the latest snapshot so a screen can draw
 * at once after a reconnect. Close codes that mean "this is over" stop the reconnects.
 */

export type SocketStatus = "connecting" | "open" | "reconnecting" | "closed";

type Typed = { type: string };

/** Pongs kept for the clock offset; the median of these is used, as product.md 2.3 says. */
const SYNC_SAMPLES = 7;
const PING_MS = 1000;

/** Close codes after which reconnecting can't help. */
const FINAL = new Set<number>([
    CLOSE_CODES.update_required,
    CLOSE_CODES.protocol_violation,
    CLOSE_CODES.ended,
    CLOSE_CODES.replaced,
    CLOSE_CODES.room_closed,
    CLOSE_CODES.refused,
]);

function wsUrl(path: string): string {
    return `${apiUrl().replace(/^http/, "ws")}${path}`;
}

export class LiveSocket<In extends Typed, Out extends Typed> {
    readonly path: string;
    private readonly socket: ReconnectingWebSocket;
    private readonly schema: z.ZodType<In>;
    private readonly listeners = new Set<(message: In) => void>();
    private readonly statusListeners = new Set<() => void>();
    private readonly latest = new Map<string, In>();
    private timer: ReturnType<typeof setInterval> | null = null;
    private pingId = 0;
    private offsets: number[] = [];
    private rtts: number[] = [];
    private opened = false;
    status: SocketStatus = "connecting";
    /** The close code that ended the socket for good, if any. */
    closeCode: number | null = null;

    constructor(path: string, schema: z.ZodType<In>) {
        this.path = path;
        this.schema = schema;
        this.socket = new ReconnectingWebSocket(
            () => wsUrl(path),
            async () => socketProtocols(await jwt()),
            {
                maxReconnectionDelay: 8000,
                minReconnectionDelay: 400 + Math.random() * 400,
                connectionTimeout: 6000,
                maxEnqueuedMessages: 0,
                shouldReconnectOnClose: (event: CloseEvent) => !FINAL.has(event.code),
            },
        );
        this.socket.addEventListener("open", () => {
            this.opened = true;
            this.setStatus("open");
            this.ping();
            this.timer ??= setInterval(() => this.ping(), PING_MS);
        });
        this.socket.addEventListener("close", (event) => {
            if (event.code === CLOSE_CODES.unauthorized) dropJwt();
            if (event.code === CLOSE_CODES.update_required) markUpdateRequired();
            if (FINAL.has(event.code)) {
                this.closeCode = event.code;
                this.stopTimer();
                this.setStatus("closed");
                return;
            }
            this.setStatus(this.opened ? "reconnecting" : "connecting");
        });
        this.socket.addEventListener("message", (event) => {
            const data: unknown = event.data;
            if (typeof data !== "string") return;
            const parsed = parseMessage(this.schema, data);
            if (!parsed.ok) return;
            const message = parsed.message;
            if (message.type === "pong") this.pong(message as unknown as Pong);
            this.latest.set(message.type, message);
            for (const listener of this.listeners) listener(message);
        });
    }

    private setStatus(next: SocketStatus) {
        if (this.status === next) return;
        this.status = next;
        for (const listener of this.statusListeners) listener();
    }

    private stopTimer() {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
    }

    private ping() {
        if (this.socket.readyState !== ReconnectingWebSocket.OPEN) return;
        const rtt = this.rtt();
        this.socket.send(
            JSON.stringify({
                type: "ping",
                id: this.pingId++,
                t: Date.now(),
                ...(rtt === null ? {} : { rtt: Math.round(rtt) }),
            }),
        );
    }

    private pong(message: Pong) {
        const now = Date.now();
        const rtt = Math.max(0, now - message.t);
        this.rtts = [...this.rtts, rtt].slice(-SYNC_SAMPLES);
        this.offsets = [...this.offsets, message.at - (message.t + rtt / 2)].slice(-SYNC_SAMPLES);
    }

    /** The latest round trip's median, in milliseconds, or null before the first pong. */
    rtt(): number | null {
        return median(this.rtts);
    }

    /** The server's clock now, from the median offset of recent pings. */
    serverNow(): number {
        return Date.now() + (median(this.offsets) ?? 0);
    }

    /** True once at least three pings have answered, enough to schedule against server times. */
    synced(): boolean {
        return this.offsets.length >= 3;
    }

    /** The server time as a local `Date.now()` value, for scheduling a timer. */
    toLocal(serverTime: number): number {
        return serverTime - (median(this.offsets) ?? 0);
    }

    send(message: Out): void {
        if (this.socket.readyState !== ReconnectingWebSocket.OPEN) return;
        this.socket.send(JSON.stringify(message));
    }

    /** The last message of a type, such as the duel's `snapshot` or the player's `hello`. */
    last<T extends In["type"]>(type: T): Extract<In, { type: T }> | null {
        return (this.latest.get(type) as Extract<In, { type: T }> | undefined) ?? null;
    }

    on(listener: (message: In) => void): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    onStatus(listener: () => void): () => void {
        this.statusListeners.add(listener);
        return () => {
            this.statusListeners.delete(listener);
        };
    }

    /** Opens again after `close()` or a final close, for example when the app returns. */
    reconnect(): void {
        this.closeCode = null;
        this.setStatus(this.opened ? "reconnecting" : "connecting");
        this.socket.reconnect();
    }

    close(): void {
        this.stopTimer();
        this.socket.close(1000);
        this.setStatus("closed");
    }
}

function median(values: readonly number[]): number | null {
    if (values.length === 0) return null;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)] ?? null;
}

export type PlayerSocket = LiveSocket<PlayerServerMessage, PlayerClientMessage>;
export type DuelSocket = LiveSocket<DuelServerMessage, DuelClientMessage>;
export type RoomSocket = LiveSocket<RoomServerMessage, RoomClientMessage>;

export function openDuel(matchId: string): DuelSocket {
    return new LiveSocket(`/v1/duels/${encodeURIComponent(matchId)}`, DuelServerMessage);
}

export function openRoom(code: string): RoomSocket {
    return new LiveSocket(`/v1/rooms/${encodeURIComponent(code)}`, RoomServerMessage);
}

// The Player socket, one per app while it is in the foreground.

let live: PlayerSocket | null = null;
const liveListeners = new Set<() => void>();

function emitLive() {
    for (const listener of liveListeners) listener();
}

/** Opens the player's socket, or returns the one already open. */
export function connectLive(): PlayerSocket {
    if (live && live.status !== "closed") return live;
    live = new LiveSocket("/v1/live", PlayerServerMessage);
    emitLive();
    return live;
}

/** Closes the player's socket, when the app goes to the background or the player signs out. */
export function disconnectLive(): void {
    live?.close();
    live = null;
    emitLive();
}

export function liveSocket(): PlayerSocket | null {
    return live;
}

/** The player's socket while it exists, for screens that search, challenge or show presence. */
export function useLive(): PlayerSocket | null {
    return useSyncExternalStore(
        (listener) => {
            liveListeners.add(listener);
            return () => {
                liveListeners.delete(listener);
            };
        },
        () => live,
        () => live,
    );
}

/** A socket's status, re-rendering when it changes. */
export function useSocketStatus(
    socket: { status: SocketStatus; onStatus: (l: () => void) => () => void } | null,
): SocketStatus {
    const subscribe = useCallback(
        (listener: () => void) => (socket ? socket.onStatus(listener) : () => undefined),
        [socket],
    );
    const read = () => socket?.status ?? "closed";
    return useSyncExternalStore(subscribe, read, read);
}

/** Calls `listener` for every message on a socket while the component is mounted. */
export function useMessages<In extends Typed>(
    socket: { on: (listener: (message: In) => void) => () => void } | null,
    listener: (message: In) => void,
): void {
    useEffect(() => {
        if (!socket) return;
        return socket.on(listener);
    }, [socket, listener]);
}
