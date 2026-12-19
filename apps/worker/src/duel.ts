// The `Duel` object, one per match. It owns the clock, the question stream, every answer and the
// result: two (or up to eight) sockets through the Hibernation API, clock sync and a start time
// three seconds ahead, disconnects, forfeits, aborts and voids, a checkpoint in storage after
// every change, the outbox that writes the result to Postgres exactly once, the match log in R2
// and the 15-second rematch window. When the result is written and the window has closed it
// deletes its storage and is never addressed again.
import { DurableObject } from "cloudflare:workers";

import {
    DuelClientMessage,
    type DuelResult,
    type DuelServerMessage,
    type DuelSnapshot,
    type SeatResultView,
} from "@rally/contract/duel";
import { CLOSE_CODES, type ErrorCode } from "@rally/contract/errors";
import { MAX_MESSAGES_PER_SECOND, PROTOCOL, parseMessage } from "@rally/contract/protocol";
import type { Ending, SeatResult } from "@rally/contract/primitives";
import { devicesFor, playerById } from "@rally/db/players";
import { floorsFor, ghostRun, usuals } from "@rally/db/ghosts";
import {
    abortTimes,
    matchWrite,
    pairHistory,
    type MatchWrite,
    type RatingFact,
    type SeatFact,
} from "@rally/db/matches";
import { ratingCards } from "@rally/db/ratings";
import { holdForMatch } from "@rally/db/safety";
import { abortIsLoss } from "@rally/rules/aborts";
import { localDate } from "@rally/rules/calendar";
import { START, rateDuel, type Rating } from "@rally/rules/glicko";
import { PAIR_LIMIT, PAIR_PERIOD_MS, pairGames } from "@rally/rules/matchmaking";
import { endingResults, resultsFromPlaces } from "@rally/rules/outcome";
import { scoreSuspicion, type TemplateHistory } from "@rally/rules/suspicion";

import { INTERNAL, errorResponse } from "./api.ts";
import { iso, now, realTime } from "./clock.ts";
import { database } from "./database.ts";
import type { Env } from "./env.ts";
import {
    answerFacts,
    placesWithOut,
    suspicionAnswers,
    type Fx,
    type Game,
    type GameMessage,
    type Recorded,
    type SeatView,
} from "./game.ts";
import { enrol } from "./league.ts";
import { plate, startMatch, type DuelSetup } from "./matches.ts";
import { reach } from "./reach.ts";
import { recall } from "./recall.ts";
import { sprint } from "./sprint.ts";

/** The countdown: the server sends a start time this far ahead. */
export const COUNTDOWN_MS = 3_000;
/** Clock-sync pings each client sends before the countdown starts. */
export const SYNC_PINGS = 3;
/** Without enough pings, the countdown starts anyway this long after everyone connects. */
export const SYNC_WAIT_MS = 2_000;
/** Silence after which a seat counts as disconnected. */
export const HEARTBEAT_MS = 3_000;
/** Disconnected time in total that forfeits. */
export const FORFEIT_MS = 20_000;
/** Away before a first answer for this long aborts; also the time allowed to connect. */
export const ABORT_MS = 10_000;
export const REMATCH_MS = 15_000;
/** Protocol violations that void a match and hold the player. */
export const VIOLATION_LIMIT = 5;
/** Round trips are capped so a client can't stretch the latency rule. */
export const MAX_RTT_MS = 1_000;
const WRITE_BACKOFF_MS = [1_000, 5_000, 30_000];
const WRITE_EVERY_MS = 5 * 60_000;
const WRITE_FOR_MS = 24 * 60 * 60_000;
const MAX_LOG = 2_000;

type SeatState = {
    connected: boolean;
    everConnected: boolean;
    lastSeen: number;
    awayMs: number;
    awaySince: number | null;
    pings: number;
    rtt: number;
    rtts: number[];
    out: boolean;
    violations: number;
    window: { start: number; count: number };
    rematch: boolean;
    left: boolean;
};

type LogEntry = { at: number; seat: number; kind: string; detail?: unknown };

type Outcome = {
    ending: Ending;
    endedAt: number;
    places: number[];
    results: SeatResult[];
    scores: number[];
    /** The seat that aborted, resigned or forfeited. */
    seat: number | null;
    /** Players to hold for protocol violations. */
    holds: string[];
};

type Outbox = {
    write: MatchWrite | null;
    views: SeatResultView[] | null;
    rematchRated: boolean;
    written: boolean;
    logged: boolean;
    attempts: number;
    firstTry: number;
    /** Whether a result without the rating figures went out while Postgres was unreachable. */
    sentBare: boolean;
};

type State = {
    setup: DuelSetup;
    colo: string;
    createdAt: number;
    phase: DuelSnapshot["phase"];
    startAt: number | null;
    endsAt: number | null;
    seats: SeatState[];
    game: object | null;
    ghosts: (Recorded[] | null)[];
    floors: [number, number][];
    history: [number, TemplateHistory][][];
    attested: boolean[];
    timers: Record<string, number>;
    outcome: Outcome | null;
    outbox: Outbox | null;
    rematch: { until: number; started: string | null; closed: boolean } | null;
    log: LogEntry[];
};

const GAMES = { sprint, reach, recall } as unknown as Record<string, Game<object>>;

/** Spread assumed for a player's own per-template times when only the median is known. */
const HISTORY_SPREAD = 0.35;

function newSeat(): SeatState {
    return {
        connected: false,
        everConnected: false,
        lastSeen: 0,
        awayMs: 0,
        awaySince: null,
        pings: 0,
        rtt: 0,
        rtts: [],
        out: false,
        violations: 0,
        window: { start: 0, count: 0 },
        rematch: false,
        left: false,
    };
}

function median(values: readonly number[]): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)] as number;
}

export class Duel extends DurableObject<Env> {
    private state: State | null | undefined;

    // Loading and saving

    private load(): State | null {
        if (this.state === undefined) this.state = this.ctx.storage.kv.get<State>("state") ?? null;
        return this.state;
    }

    private save(): void {
        const state = this.state;
        if (!state) return;
        this.ctx.storage.kv.put("state", state);
        const next = Math.min(...Object.values(state.timers));
        if (Number.isFinite(next)) {
            this.ctx.storage.setAlarm(realTime(next)).catch(() => undefined);
        } else {
            this.ctx.storage.deleteAlarm().catch(() => undefined);
        }
    }

    private setTimer(name: string, at: number | null): void {
        const state = this.load();
        if (!state) return;
        if (at === null) delete state.timers[name];
        else state.timers[name] = at;
    }

    // Sockets

    private sockets(seat: number | null): WebSocket[] {
        return this.ctx.getWebSockets(seat === null ? undefined : `seat:${seat}`);
    }

    private send(seat: number | null, message: DuelServerMessage): void {
        const text = JSON.stringify(message);
        for (const ws of this.sockets(seat)) {
            try {
                ws.send(text);
            } catch {
                // A socket closing under us is handled by webSocketClose.
            }
        }
    }

    private error(seat: number, code: ErrorCode, message?: string): void {
        this.send(seat, { type: "error", code, ...(message ? { message } : {}) });
    }

    private record(seat: number, kind: string, detail?: unknown): void {
        const state = this.load();
        if (!state || state.log.length >= MAX_LOG) return;
        state.log.push({ at: now(), seat, kind, ...(detail === undefined ? {} : { detail }) });
    }

    private views(state: State): SeatView[] {
        return state.setup.seats.map((seat, i) => ({
            live: seat.playerId !== null,
            out: state.seats[i]?.out ?? false,
            rtt: state.seats[i]?.rtt ?? 0,
        }));
    }

    private fx(at: number): Fx {
        return {
            now: at,
            send: (seat, message) => this.send(seat, message),
            timer: (name, when) => this.setTimer(`g.${name}`, when),
            violation: (seat, reason) => this.violation(seat, reason),
        };
    }

    private game(state: State): Game<object> {
        return GAMES[state.setup.mode] as Game<object>;
    }

    // Starting

    /** Called once by whoever made the match, before the players are told. */
    async start(setup: DuelSetup): Promise<void> {
        if (this.load()) return;
        const db = database(this.env);
        const ghosts = await Promise.all(
            setup.seats.map((seat) =>
                seat.ghost ? ghostRun(db, seat.ghost.matchId, seat.ghost.seat) : null,
            ),
        );
        const live = setup.seats.filter((s) => s.playerId !== null);
        const optional = async <T>(work: () => Promise<T>, fallback: T): Promise<T> => {
            try {
                return await work();
            } catch {
                return fallback;
            }
        };
        const floors = await optional(
            async () => [...(await floorsFor(db, setup.mode)).entries()],
            [] as [number, number][],
        );
        const history = await Promise.all(
            setup.seats.map((seat) =>
                seat.playerId === null
                    ? []
                    : optional(
                          async () => {
                              const rows = await usuals(db, seat.playerId as string, setup.mode);
                              return rows
                                  .filter((u) => u.medianMs !== null)
                                  .map(
                                      (u) =>
                                          [
                                              u.template,
                                              {
                                                  median: u.medianMs as number,
                                                  spread: HISTORY_SPREAD,
                                                  count: u.answers,
                                              },
                                          ] as [number, TemplateHistory],
                                  );
                          },
                          [] as [number, TemplateHistory][],
                      ),
            ),
        );
        const attested = await Promise.all(
            setup.seats.map((seat) =>
                seat.playerId === null
                    ? true
                    : optional(async () => {
                          const devices = await devicesFor(db, seat.playerId as string);
                          return devices.some((d) => d.integrity === "passed");
                      }, false),
            ),
        );
        const at = now();
        this.state = {
            setup,
            colo: "local",
            createdAt: at,
            phase: "connecting",
            startAt: null,
            endsAt: null,
            seats: setup.seats.map(() => newSeat()),
            game: null,
            ghosts,
            floors,
            history,
            attested,
            timers: { connect: Math.max(at, setup.revealUntil) + ABORT_MS },
            outcome: null,
            outbox: null,
            rematch: null,
            log: [],
        };
        if (live.length === 0) throw new Error("A duel needs a live player.");
        this.save();
    }

    /** Whether the match is still being played, for a `Player` checking a stale claim. */
    async live(): Promise<boolean> {
        const state = this.load();
        return state !== null && state.outcome === null;
    }

    // Connecting

    override async fetch(request: Request): Promise<Response> {
        const state = this.load();
        if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
            return errorResponse("bad_request", "Expected a WebSocket upgrade.");
        }
        if (!state) return errorResponse("match_over", "This match has ended.");
        const playerId = request.headers.get(INTERNAL.player);
        const seat = state.setup.seats.findIndex(
            (s) => s.playerId !== null && s.playerId === playerId,
        );
        if (seat < 0) return errorResponse("forbidden", "Not a player in this match.");
        const colo = request.headers.get(INTERNAL.colo);
        if (colo && state.colo === "local") state.colo = colo;
        for (const old of this.sockets(seat)) {
            old.close(CLOSE_CODES.replaced, "Opened again elsewhere.");
        }
        const pair = new WebSocketPair();
        const [client, server] = [pair[0], pair[1]];
        this.ctx.acceptWebSocket(server, [`seat:${seat}`]);
        server.serializeAttachment({ seat });
        const at = now();
        server.send(JSON.stringify(this.snapshot(state, seat, at)));
        if (state.outcome && state.outbox?.views) server.send(JSON.stringify(this.result(state)));
        this.connected(seat, at);
        this.save();
        return new Response(null, {
            status: 101,
            webSocket: client,
            headers: { "sec-websocket-protocol": PROTOCOL },
        });
    }

    private connected(seat: number, at: number): void {
        const state = this.load();
        const s = state?.seats[seat];
        if (!state || !s) return;
        s.lastSeen = at;
        if (s.connected) return;
        s.connected = true;
        s.everConnected = true;
        if (s.awaySince !== null) {
            s.awayMs += at - s.awaySince;
            s.awaySince = null;
        }
        this.setTimer(`away:${seat}`, null);
        this.record(seat, "connected");
        this.send(null, { type: "presence", seat, connected: true, awayMs: s.awayMs });
        if (state.phase === "connecting") this.maybeBegin(state, at);
    }

    private away(seat: number, at: number, why: string): void {
        const state = this.load();
        const s = state?.seats[seat];
        if (!state || !s || !s.connected) return;
        s.connected = false;
        s.awaySince = at;
        this.record(seat, "away", why);
        this.send(null, { type: "presence", seat, connected: false, awayMs: s.awayMs });
        if (state.phase !== "countdown" && state.phase !== "playing" && state.phase !== "between") {
            return;
        }
        const answered = this.answered(state, seat);
        this.setTimer(
            `away:${seat}`,
            answered ? at + Math.max(0, FORFEIT_MS - s.awayMs) : at + ABORT_MS,
        );
    }

    private answered(state: State, seat: number): boolean {
        return state.game !== null && this.game(state).played(state.game, seat).length > 0;
    }

    private livingSeats(state: State): number[] {
        return state.setup.seats.flatMap((s, i) => (s.playerId !== null ? [i] : []));
    }

    private maybeBegin(state: State, at: number): void {
        const live = this.livingSeats(state);
        if (!live.every((seat) => state.seats[seat]?.connected)) return;
        if (live.every((seat) => (state.seats[seat]?.pings ?? 0) >= SYNC_PINGS)) {
            this.begin(state, at);
        } else if (state.timers.begin === undefined) {
            this.setTimer("begin", at + SYNC_WAIT_MS);
        }
    }

    private begin(state: State, at: number): void {
        if (state.phase !== "connecting") return;
        const startAt = at + COUNTDOWN_MS;
        const game = this.game(state);
        state.phase = "countdown";
        state.startAt = startAt;
        this.setTimer("connect", null);
        this.setTimer("begin", null);
        state.game = game.create({
            mode: state.setup.mode,
            seed: state.setup.seed,
            generator: state.setup.generator,
            band: state.setup.band,
            settings: state.setup.settings,
            seats: state.setup.seats.length,
            startAt,
            ghosts: state.ghosts,
        });
        state.endsAt = game.endsAt(state.game);
        this.send(null, { type: "start", at: startAt, endsAt: state.endsAt });
        game.start(state.game, this.fx(at), this.views(state));
        this.setTimer("play", startAt);
        this.setTimer("watch", at + HEARTBEAT_MS);
    }

    // Messages

    override async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
        const state = this.load();
        const { seat } = ws.deserializeAttachment() as { seat: number };
        const s = state?.seats[seat];
        if (!state || !s) {
            ws.close(CLOSE_CODES.ended, "This match has ended.");
            return;
        }
        const at = now();
        if (at - s.window.start >= 1000) s.window = { start: at, count: 0 };
        s.window.count++;
        if (s.window.count > MAX_MESSAGES_PER_SECOND) {
            if (s.window.count === MAX_MESSAGES_PER_SECOND + 1) {
                this.violation(seat, "more than 20 messages in a second");
            }
            return this.after(state);
        }
        const parsed = parseMessage(DuelClientMessage, data);
        if (!parsed.ok) {
            this.violation(seat, `${parsed.reason} message`);
            return this.after(state);
        }
        const message = parsed.message;
        if (message.type !== "focus" || message.state === "foreground") this.connected(seat, at);
        switch (message.type) {
            case "ping":
                s.pings++;
                if (message.rtt !== undefined) {
                    s.rtt = Math.min(MAX_RTT_MS, Math.round(message.rtt));
                    if (s.rtts.length < 200) s.rtts.push(s.rtt);
                }
                ws.send(JSON.stringify({ type: "pong", id: message.id, t: message.t, at }));
                if (state.phase === "connecting") this.maybeBegin(state, at);
                break;
            case "focus":
                this.record(seat, "focus", message.state);
                if (message.state === "background") this.away(seat, at, "background");
                break;
            case "resign":
                if (state.phase === "countdown" || state.phase === "playing") {
                    this.record(seat, "resign");
                    await this.resign(state, seat);
                }
                break;
            case "rematch":
                await this.rematch(state, seat, message.want);
                break;
            case "leave":
                this.leave(state, seat);
                break;
            default:
                if (state.game && (state.phase === "countdown" || state.phase === "playing")) {
                    this.game(state).message(
                        state.game,
                        seat,
                        message as GameMessage,
                        this.fx(at),
                        this.views(state),
                    );
                }
        }
        return this.after(state);
    }

    override async webSocketClose(ws: WebSocket): Promise<void> {
        await this.closed(ws);
    }

    override async webSocketError(ws: WebSocket): Promise<void> {
        await this.closed(ws);
    }

    private async closed(ws: WebSocket): Promise<void> {
        const state = this.load();
        if (!state) return;
        const { seat } = ws.deserializeAttachment() as { seat: number };
        const open = this.sockets(seat).filter((other) => other !== ws && other.readyState === 1);
        if (open.length === 0) this.away(seat, now(), "closed");
        await this.after(state);
    }

    private violation(seat: number, reason: string): void {
        const state = this.load();
        const s = state?.seats[seat];
        if (!state || !s) return;
        s.violations++;
        this.record(seat, "violation", reason);
        this.error(seat, "protocol_violation", reason);
    }

    /** After every event: end the match if it is over, then checkpoint. */
    private async after(state: State): Promise<void> {
        if (state.outcome === null) {
            const cheat = state.seats.findIndex((s) => s.violations >= VIOLATION_LIMIT);
            if (cheat >= 0) {
                await this.finish(state, "void", cheat);
            } else if (state.game && (state.phase === "countdown" || state.phase === "playing")) {
                const standing = this.game(state).standing(state.game, now(), this.views(state));
                if (standing.over) await this.finish(state, "finished", null);
            }
        }
        this.save();
    }

    // Timers

    override async alarm(): Promise<void> {
        const state = this.load();
        if (!state) return;
        const at = now();
        const due = Object.entries(state.timers)
            .filter(([, when]) => when <= at)
            .sort((a, b) => a[1] - b[1]);
        for (const [name] of due) {
            delete state.timers[name];
            await this.fire(state, name, at);
        }
        await this.after(state);
    }

    private async fire(state: State, name: string, at: number): Promise<void> {
        if (name.startsWith("g.")) {
            if (state.game && state.outcome === null) {
                this.game(state).timer(state.game, name.slice(2), this.fx(at), this.views(state));
            }
            return;
        }
        if (name === "connect" && state.phase === "connecting") {
            const missing = this.livingSeats(state).filter((seat) => !state.seats[seat]?.connected);
            const anyone = this.livingSeats(state).some((seat) => state.seats[seat]?.everConnected);
            if (missing.length === 0) return this.begin(state, at);
            return this.finish(state, anyone ? "abort" : "void", missing[0] ?? null);
        }
        if (name === "begin") return this.begin(state, at);
        if (name === "play" && state.phase === "countdown") {
            state.phase = "playing";
            return;
        }
        if (name === "watch") {
            if (state.phase !== "countdown" && state.phase !== "playing") return;
            for (const seat of this.livingSeats(state)) {
                const s = state.seats[seat] as SeatState;
                if (s.connected && at - s.lastSeen >= HEARTBEAT_MS) this.away(seat, at, "silent");
            }
            const next = this.livingSeats(state)
                .map((seat) => state.seats[seat] as SeatState)
                .filter((s) => s.connected)
                .map((s) => s.lastSeen + HEARTBEAT_MS);
            this.setTimer("watch", Math.max(at + 500, Math.min(at + HEARTBEAT_MS, ...next)));
            return;
        }
        if (name.startsWith("away:")) return this.awayTooLong(state, Number(name.slice(5)), at);
        if (name === "write") return this.settle(state);
        if (name === "rematch") return this.rematchClosed(state, "expired");
        if (name === "cleanup") return this.cleanup(state);
    }

    private async awayTooLong(state: State, seat: number, at: number): Promise<void> {
        const s = state.seats[seat];
        if (!s || s.connected || s.awaySince === null || state.outcome) return;
        if (!this.answered(state, seat)) return this.finish(state, "abort", seat);
        if (s.awayMs + (at - s.awaySince) < FORFEIT_MS) {
            this.setTimer(`away:${seat}`, s.awaySince + FORFEIT_MS - s.awayMs);
            return;
        }
        const live = this.livingSeats(state);
        if (live.every((i) => !state.seats[i]?.connected)) return this.finish(state, "void", null);
        if (live.length <= 2 && state.setup.seats.length === 2) {
            return this.finish(state, "forfeit", seat);
        }
        s.out = true;
        this.record(seat, "out", "forfeit");
    }

    private async resign(state: State, seat: number): Promise<void> {
        if (state.setup.seats.length === 2) return this.finish(state, "resign", seat);
        const s = state.seats[seat] as SeatState;
        s.out = true;
        const live = this.livingSeats(state).filter((i) => !state.seats[i]?.out);
        if (live.length === 0) await this.finish(state, "finished", null);
    }

    // The result

    private async finish(state: State, ending: Ending, seat: number | null): Promise<void> {
        if (state.outcome) return;
        const at = now();
        const n = state.setup.seats.length;
        const standing = state.game
            ? this.game(state).standing(state.game, at, this.views(state))
            : null;
        const scores = standing?.scores ?? state.setup.seats.map(() => 0);
        let places = state.setup.seats.map(() => 0);
        let results: SeatResult[];
        if (ending === "finished" && standing) {
            places = placesWithOut(
                standing.places,
                state.seats.map((s) => s.out),
            );
            results = resultsFromPlaces(places);
        } else if ((ending === "resign" || ending === "forfeit") && seat !== null) {
            results = endingResults(ending, n, seat);
            places = places.map((_, i) => (i === seat ? 1 : 0));
        } else {
            results = endingResults(ending === "abort" ? "abort" : "void", n);
        }
        const holds =
            ending === "void"
                ? state.setup.seats
                      .filter(
                          (s, i) =>
                              s.playerId && (state.seats[i]?.violations ?? 0) >= VIOLATION_LIMIT,
                      )
                      .map((s) => s.playerId as string)
                : [];
        state.outcome = { ending, endedAt: at, places, results, scores, seat, holds };
        state.phase = "ended";
        for (const name of Object.keys(state.timers)) delete state.timers[name];
        this.record(seat ?? -1, "end", ending);
        state.outbox = {
            write: null,
            views: null,
            rematchRated: false,
            written: false,
            logged: false,
            attempts: 0,
            firstTry: at,
            sentBare: false,
        };
        const rematchable =
            (state.setup.kind === "queue" || state.setup.kind === "friend") &&
            (ending === "finished" || ending === "resign" || ending === "forfeit");
        if (rematchable) {
            state.rematch = { until: at + REMATCH_MS, started: null, closed: false };
            this.setTimer("rematch", at + REMATCH_MS);
        }
        this.save();
        await this.released(state);
        await this.settle(state);
    }

    /**
     * Once the result is saved: each live account joins this week's league if it hasn't yet
     * (the duel earned XP), and a room recomputes its leaderboard.
     */
    private async afterWrite(state: State, write: MatchWrite): Promise<void> {
        const db = database(this.env);
        const at = Date.parse(write.endedAt);
        const work: Promise<unknown>[] = [];
        if (write.ending !== "abort" && write.ending !== "void") {
            for (const seat of write.seats) {
                if (seat.playerId) work.push(enrol(db, seat.playerId, at).catch(() => false));
            }
        }
        if (state.setup.room) work.push(this.env.ROOM.getByName(state.setup.room).refreshBoard());
        await Promise.allSettled(work);
    }

    /** Frees the players for their next match, and the room for Play again. */
    private async released(state: State): Promise<void> {
        const { matchId, room } = state.setup;
        const work: Promise<unknown>[] = this.livingSeats(state).map((seat) =>
            this.env.PLAYER.getByName(state.setup.seats[seat]?.playerId as string).clearActive(
                matchId,
            ),
        );
        if (room) work.push(this.env.ROOM.getByName(room).matchEnded(matchId));
        await Promise.allSettled(work);
    }

    private result(state: State): DuelResult {
        const outbox = state.outbox as Outbox;
        const outcome = state.outcome as Outcome;
        const views =
            outbox.views ??
            state.setup.seats.map((_, seat) => ({
                seat,
                result: outcome.results[seat] ?? null,
                place: (outcome.places[seat] ?? 0) + 1,
                score: outcome.scores[seat] ?? 0,
                rating: null,
                ratingAfter: null,
                deviation: null,
                deviationAfter: null,
                expected: null,
            }));
        return {
            type: "result",
            ending: outcome.ending,
            seats: views,
            saving: !outbox.written,
            ghost: state.setup.seats.some((s) => s.ghost !== null),
            rematchRated: outbox.rematchRated,
            rematchUntil: state.rematch && !state.rematch.closed ? state.rematch.until : null,
        };
    }

    /**
     * Builds the record once (reading the ratings, timezones and abort history it needs), then
     * writes it. Any failure leaves the record in the outbox and retries from the alarm.
     */
    private async settle(state: State): Promise<void> {
        const outbox = state.outbox;
        if (!outbox || outbox.written) return;
        const db = database(this.env);
        try {
            if (!outbox.write) {
                await this.build(state, outbox);
                this.save();
                this.send(null, this.result(state));
            }
            const write = outbox.write as MatchWrite;
            const outcome = state.outcome as Outcome;
            await db.transaction([
                ...matchWrite(write),
                ...outcome.holds.map((playerId) =>
                    holdForMatch(playerId, write.id, "Repeated protocol violations", write.endedAt),
                ),
            ]);
            outbox.written = true;
            this.setTimer("write", null);
            await this.afterWrite(state, write);
            if (outbox.sentBare) this.send(null, this.result(state));
            this.send(null, { type: "saved" });
            await this.saveLog(state);
            this.save();
            this.maybeCleanup(state);
        } catch (error) {
            outbox.attempts++;
            this.record(-1, "write failed", error instanceof Error ? error.message : String(error));
            if (!outbox.write && !outbox.sentBare) {
                outbox.sentBare = true;
                this.send(null, this.result(state));
            }
            const elapsed = now() - outbox.firstTry;
            if (elapsed < WRITE_FOR_MS) {
                const wait = WRITE_BACKOFF_MS[outbox.attempts - 1] ?? WRITE_EVERY_MS;
                this.setTimer("write", now() + wait);
            }
            this.save();
        }
    }

    private async build(state: State, outbox: Outbox): Promise<void> {
        const db = database(this.env);
        const { setup } = state;
        const outcome = state.outcome as Outcome;
        const endedAt = outcome.endedAt;
        const live = this.livingSeats(state);
        const ids = live.map((seat) => setup.seats[seat]?.playerId as string);
        const cards = await ratingCards(db, ids, setup.mode);
        const sideOf = (seat: number): { rating: Rating; playedAt: number; ghost: boolean } => {
            const s = setup.seats[seat];
            if (!s) throw new Error(`No seat ${seat}`);
            if (s.ghost) {
                return {
                    rating: {
                        rating: s.rating,
                        deviation: s.ghost.deviation,
                        volatility: START.volatility,
                    },
                    playedAt: endedAt,
                    ghost: true,
                };
            }
            const card = cards.find((c) => c.playerId === s.playerId);
            return card
                ? {
                      rating: card,
                      playedAt: Date.parse(card.playedAt),
                      ghost: false,
                  }
                : { rating: START, playedAt: endedAt, ghost: false };
        };
        const results = [...outcome.results];
        let rateSeats: number[] = [];
        const counts =
            setup.rated &&
            setup.seats.length === 2 &&
            (outcome.ending === "finished" ||
                outcome.ending === "resign" ||
                outcome.ending === "forfeit");
        if (counts) rateSeats = live;
        if (outcome.ending === "abort" && outcome.seat !== null) {
            const aborter = setup.seats[outcome.seat]?.playerId;
            if (aborter) {
                const times = (await abortTimes(db, aborter)).map((t) => Date.parse(t));
                if (abortIsLoss([...times, endedAt], endedAt)) {
                    results[outcome.seat] = 0;
                    if (setup.rated && setup.seats.length === 2) rateSeats = [outcome.seat];
                }
            }
        }
        const rated = new Map<number, ReturnType<typeof rateDuel>>();
        for (const seat of rateSeats) {
            const other = seat === 0 ? 1 : 0;
            const me = sideOf(seat);
            const them = sideOf(other);
            rated.set(
                seat,
                rateDuel({
                    player: { rating: me.rating, playedAt: me.playedAt },
                    opponent: { rating: them.rating, playedAt: them.playedAt },
                    score: results[seat] ?? 0,
                    ghost: them.ghost,
                    now: endedAt,
                }),
            );
        }
        const floors = new Map(state.floors);
        const seatsToWrite =
            outcome.ending === "abort" && outcome.seat !== null
                ? [outcome.seat]
                : setup.seats.map((_, i) => i);
        const seats: SeatFact[] = seatsToWrite.map((seat) => {
            const s = setup.seats[seat] as DuelSetup["seats"][number];
            const r = rated.get(seat);
            const played = state.game ? this.game(state).played(state.game, seat) : [];
            const suspicion =
                s.playerId === null || played.length === 0
                    ? null
                    : scoreSuspicion({
                          answers: suspicionAnswers(played),
                          floors,
                          history: new Map(state.history[seat] ?? []),
                          rttMs: median(state.seats[seat]?.rtts ?? []),
                          attested: state.attested[seat] ?? false,
                      }).score;
            return {
                seat,
                playerId: s.playerId,
                ghost: s.ghost ? { matchId: s.ghost.matchId, seat: s.ghost.seat } : null,
                result: results[seat] ?? null,
                rating: r ? r.before.rating : s.ghost && setup.rated ? s.rating : null,
                deviation: r
                    ? r.before.deviation
                    : s.ghost && setup.rated
                      ? s.ghost.deviation
                      : null,
                ratingAfter: r?.after.rating ?? null,
                deviationAfter: r?.after.deviation ?? null,
                volatilityAfter: r?.after.volatility ?? null,
                suspicion,
                answers: answerFacts(played),
            };
        });
        const ratings: RatingFact[] = [...rated.entries()].map(([seat, r]) => ({
            playerId: setup.seats[seat]?.playerId as string,
            rating: r.after.rating,
            deviation: r.after.deviation,
            volatility: r.after.volatility,
        }));
        // A day counts for the streak with a finished rated duel, ghosts included (product.md 3.5).
        const counted = setup.rated && rateSeats.length > 0 && outcome.ending !== "abort";
        const days: MatchWrite["days"] = [];
        if (counted) {
            for (const id of ids) {
                const player = await playerById(db, id);
                days.push({ playerId: id, day: localDate(endedAt, player?.timezone ?? "UTC") });
            }
        }
        if (setup.rated && live.length === 2 && state.rematch) {
            const [a, b] = ids as [string, string];
            const history = await pairHistory(db, a, iso(endedAt - PAIR_PERIOD_MS));
            const times = (history[b] ?? []).map((t) => Date.parse(t));
            outbox.rematchRated = pairGames([...times, endedAt], endedAt) < PAIR_LIMIT;
        }
        outbox.write = {
            id: setup.matchId,
            mode: setup.mode,
            kind: setup.kind,
            rated: setup.rated,
            seed: setup.seed,
            generator: setup.generator,
            settings: { ...(setup.settings ?? {}), band: setup.band },
            room: setup.room,
            colo: state.colo,
            startedAt: iso(state.startAt ?? state.createdAt),
            endedAt: iso(endedAt),
            ending: outcome.ending,
            seats,
            ratings,
            days,
        };
        outbox.views = setup.seats.map((_, seat) => {
            const r = rated.get(seat);
            return {
                seat,
                result: results[seat] ?? null,
                place: (outcome.places[seat] ?? 0) + 1,
                score: outcome.scores[seat] ?? 0,
                rating: r?.before.rating ?? null,
                ratingAfter: r?.after.rating ?? null,
                deviation: r?.before.deviation ?? null,
                deviationAfter: r?.after.deviation ?? null,
                expected: r?.expected ?? null,
            };
        });
    }

    /** The match log for the fair-play review, at `logs/<match id>.json.gz`. */
    private async saveLog(state: State): Promise<void> {
        const outbox = state.outbox;
        if (!outbox || outbox.logged) return;
        const body = JSON.stringify({
            version: 1,
            matchId: state.setup.matchId,
            setup: state.setup,
            colo: state.colo,
            startAt: state.startAt,
            outcome: state.outcome,
            seats: state.setup.seats.map((_, seat) => ({
                seat,
                rtts: state.seats[seat]?.rtts ?? [],
                awayMs: state.seats[seat]?.awayMs ?? 0,
                violations: state.seats[seat]?.violations ?? 0,
                attested: state.attested[seat] ?? false,
                played: state.game ? this.game(state).played(state.game, seat) : [],
            })),
            events: state.log,
        });
        try {
            const zipped = new Response(
                new Blob([body]).stream().pipeThrough(new CompressionStream("gzip")),
            );
            await this.env.LOGS.put(
                `logs/${state.setup.matchId}.json.gz`,
                await zipped.arrayBuffer(),
                {
                    httpMetadata: { contentType: "application/json", contentEncoding: "gzip" },
                },
            );
            outbox.logged = true;
        } catch (error) {
            this.record(-1, "log failed", error instanceof Error ? error.message : String(error));
        }
    }

    // Rematch, leaving and cleanup

    private async rematch(state: State, seat: number, want: boolean): Promise<void> {
        const window = state.rematch;
        const s = state.seats[seat];
        if (!state.outcome || !s) return;
        if (!window || window.closed || window.started || now() > window.until) {
            return this.error(seat, "match_over", "Rematch is closed.");
        }
        s.rematch = want;
        this.send(null, { type: "rematch", seat, want });
        const live = this.livingSeats(state);
        if (!want || !live.every((i) => state.seats[i]?.rematch && !state.seats[i]?.left)) return;
        window.closed = true;
        const views = state.outbox?.views;
        const started = await startMatch(this.env, {
            mode: state.setup.mode,
            kind: state.setup.kind,
            rated: state.setup.rated && (state.outbox?.rematchRated ?? false),
            settings: null,
            room: null,
            players: live.map((i) => {
                const setupSeat = state.setup.seats[i] as DuelSetup["seats"][number];
                const after = views?.[i]?.ratingAfter;
                return {
                    playerId: setupSeat.playerId as string,
                    username: setupSeat.username,
                    rating: {
                        rating: after ?? setupSeat.rating,
                        provisional: setupSeat.provisional,
                    },
                };
            }),
        }).catch(() => null);
        if (!started?.ok) {
            this.send(null, { type: "rematchClosed", reason: "declined" });
            return;
        }
        window.started = started.started.matchId;
        this.setTimer("rematch", null);
        this.send(null, { type: "rematchStart", matchId: started.started.matchId });
        this.setTimer("cleanup", now() + 1_000);
    }

    private leave(state: State, seat: number): void {
        const s = state.seats[seat];
        if (!s || !state.outcome) return;
        s.left = true;
        if (state.rematch && !state.rematch.closed) {
            state.rematch.closed = true;
            this.setTimer("rematch", null);
            for (const other of this.livingSeats(state)) {
                if (other !== seat) this.send(other, { type: "rematchClosed", reason: "left" });
            }
        }
        this.maybeCleanup(state);
    }

    private rematchClosed(state: State, reason: "expired"): void {
        if (!state.rematch || state.rematch.closed) return this.maybeCleanup(state);
        state.rematch.closed = true;
        this.send(null, { type: "rematchClosed", reason });
        this.maybeCleanup(state);
    }

    private maybeCleanup(state: State): void {
        const windowOpen = state.rematch !== null && !state.rematch.closed;
        if (state.outbox?.written && !windowOpen) this.setTimer("cleanup", now() + 1_000);
    }

    private async cleanup(state: State): Promise<void> {
        if (!state.outbox?.written) return;
        for (const ws of this.sockets(null)) {
            try {
                ws.close(CLOSE_CODES.ended, "This match has ended.");
            } catch {
                // Already closed.
            }
        }
        this.state = null;
        await this.ctx.storage.deleteAlarm();
        await this.ctx.storage.deleteAll();
    }

    // Snapshots

    private snapshot(state: State, seat: number, at: number): DuelSnapshot {
        const views = this.views(state);
        const mode = state.game
            ? this.game(state).snapshot(state.game, seat, at, views)
            : {
                  scores: state.setup.seats.map(() => 0),
                  sprint: null,
                  reach: null,
                  recall: null,
              };
        return {
            type: "snapshot",
            matchId: state.setup.matchId,
            mode: state.setup.mode,
            kind: state.setup.kind,
            rated: state.setup.rated,
            generator: state.setup.generator,
            settings: state.setup.settings,
            you: seat,
            seats: state.setup.seats.map(plate),
            phase: state.phase,
            now: at,
            startAt: state.startAt,
            endsAt: state.endsAt,
            connected: state.setup.seats.map((s, i) =>
                s.playerId === null ? true : (state.seats[i]?.connected ?? false),
            ),
            ...mode,
        };
    }
}
