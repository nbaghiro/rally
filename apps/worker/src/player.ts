// The `Player` object, one per player, holding the `/v1/live` socket while the app is in the
// foreground: presence to and from friends, matchmaking relayed to and from the `Queue`,
// challenges, and the one match the player is in. Every way into a match claims it here first,
// so nobody plays two duels at once and their rating is never updated twice concurrently.
import { DurableObject } from "cloudflare:workers";

import { CLOSE_CODES, type ErrorCode } from "@rally/contract/errors";
import {
    CHALLENGE_TTL_MS,
    PlayerClientMessage,
    type IncomingChallenge,
    type PlayerServerMessage,
} from "@rally/contract/player";
import type { Mode, PlayerCard } from "@rally/contract/primitives";
import { PROTOCOL, parseMessage } from "@rally/contract/protocol";
import { queueKey, type QueueEvent, type QueueTicket } from "@rally/contract/queue";
import { blockedWith, friendIds } from "@rally/db/friends";
import { abortTimes, pairHistory } from "@rally/db/matches";
import { isGuest, playerById } from "@rally/db/players";
import { ratingCards } from "@rally/db/ratings";
import { standings } from "@rally/db/safety";
import { queueCooldownEnds } from "@rally/rules/aborts";
import { START, displayedDeviation } from "@rally/rules/glicko";
import { PAIR_LIMIT, PAIR_PERIOD_MS, pairGames } from "@rally/rules/matchmaking";
import { isProvisional } from "@rally/rules/ratings";

import { INTERNAL, errorResponse } from "./api.ts";
import type { AppleGrant } from "./apple.ts";
import { iso, now, realTime } from "./clock.ts";
import { database } from "./database.ts";
import type { Env } from "./env.ts";
import { announce, startMatch } from "./matches.ts";
import { challengePush, sendPush } from "./push.ts";

type Outgoing = { id: string; to: PlayerCard; mode: Mode; rated: boolean; expiresAt: number };

type State = {
    playerId: string;
    username: string | null;
    guest: boolean;
    region: string;
    activeMatch: string | null;
    searching: { mode: Mode; rated: boolean; since: number } | null;
    incoming: IncomingChallenge[];
    outgoing: Outgoing | null;
    online: string[];
    friends: string[];
};

type Challenge = { id: string; from: PlayerCard; mode: Mode; rated: boolean; expiresAt: number };

export class Player extends DurableObject<Env> {
    private state: State | null | undefined;

    private load(): State | null {
        if (this.state === undefined) this.state = this.ctx.storage.kv.get<State>("state") ?? null;
        return this.state;
    }

    private init(playerId: string): State {
        const state = this.load();
        if (state) return state;
        this.state = {
            playerId,
            username: null,
            guest: true,
            region: "",
            activeMatch: null,
            searching: null,
            incoming: [],
            outgoing: null,
            online: [],
            friends: [],
        };
        return this.state;
    }

    private save(): void {
        const state = this.state;
        if (!state) return;
        this.ctx.storage.kv.put("state", state);
        const times = [
            ...state.incoming.map((c) => c.expiresAt),
            ...(state.outgoing ? [state.outgoing.expiresAt] : []),
        ];
        if (times.length > 0) {
            this.ctx.storage.setAlarm(realTime(Math.min(...times))).catch(() => undefined);
        }
    }

    private send(message: PlayerServerMessage): void {
        const text = JSON.stringify(message);
        for (const ws of this.ctx.getWebSockets()) {
            try {
                ws.send(text);
            } catch {
                // webSocketClose handles it.
            }
        }
    }

    private error(code: ErrorCode, message?: string): void {
        this.send({ type: "error", code, ...(message ? { message } : {}) });
    }

    /** Whether a socket other than `closing` is still open. A closing socket is still listed. */
    private online(closing?: WebSocket): boolean {
        return this.ctx
            .getWebSockets()
            .some((ws) => ws !== closing && ws.readyState === WebSocket.OPEN);
    }

    // The socket

    override async fetch(request: Request): Promise<Response> {
        if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
            return errorResponse("bad_request", "Expected a WebSocket upgrade.");
        }
        const playerId = request.headers.get(INTERNAL.player);
        if (!playerId) return errorResponse("unauthorized");
        const db = database(this.env);
        const player = await playerById(db, playerId);
        if (!player) return errorResponse("unauthorized", "No such player.");
        if (player.deletedAt) return errorResponse("account_deleted");
        const state = this.init(playerId);
        state.username = player.username;
        state.guest = isGuest(player);
        state.region = request.headers.get(INTERNAL.region) ?? state.region;
        for (const old of this.ctx.getWebSockets()) {
            old.close(CLOSE_CODES.replaced, "Opened again elsewhere.");
        }
        const pair = new WebSocketPair();
        const [client, server] = [pair[0], pair[1]];
        this.ctx.acceptWebSocket(server);
        state.friends = state.guest ? [] : await friendIds(db, playerId).catch(() => state.friends);
        const answers = await Promise.allSettled(
            state.friends.map((id) => this.env.PLAYER.getByName(id).presence(playerId, true)),
        );
        state.online = state.friends.filter(
            (_, i) => answers[i]?.status === "fulfilled" && answers[i].value === true,
        );
        if (state.activeMatch && !(await this.stillLive(state.activeMatch))) {
            state.activeMatch = null;
        }
        const at = now();
        this.expire(state, at);
        server.send(
            JSON.stringify({
                type: "hello",
                protocol: PROTOCOL,
                now: at,
                activeMatch: state.activeMatch,
                online: state.online,
                challenges: state.incoming,
                outgoing: state.outgoing
                    ? {
                          id: state.outgoing.id,
                          to: state.outgoing.to,
                          expiresAt: state.outgoing.expiresAt,
                      }
                    : null,
            } satisfies PlayerServerMessage),
        );
        this.save();
        return new Response(null, {
            status: 101,
            webSocket: client,
            headers: { "sec-websocket-protocol": PROTOCOL },
        });
    }

    override async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
        const state = this.load();
        if (!state) return ws.close(CLOSE_CODES.unauthorized, "Reconnect.");
        const parsed = parseMessage(PlayerClientMessage, data);
        if (!parsed.ok) return this.error("bad_request", `${parsed.reason} message`);
        const message = parsed.message;
        switch (message.type) {
            case "ping":
                ws.send(JSON.stringify({ type: "pong", id: message.id, t: message.t, at: now() }));
                return;
            case "search":
                await this.search(state, message.mode, message.rated);
                break;
            case "cancel":
                await this.stopSearch(state, "cancelled");
                break;
            case "acceptGhost": {
                if (!state.searching) return this.error("conflict", "Not searching.");
                const key = queueKey(state.searching.mode, state.searching.rated);
                const ok = await this.env.QUEUE.getByName(key).call({
                    type: "acceptGhost",
                    playerId: state.playerId,
                    offer: message.offer,
                });
                if (!ok) this.error("conflict", "That ghost is no longer available.");
                break;
            }
            case "challenge":
                await this.challenge(state, message.to, message.mode, message.rated);
                break;
            case "cancelChallenge":
                await this.cancelChallenge(state);
                break;
            case "answerChallenge":
                await this.answerChallenge(state, message.id, message.accept);
                break;
        }
        this.save();
    }

    override async webSocketClose(ws: WebSocket): Promise<void> {
        await this.gone(ws);
    }

    override async webSocketError(ws: WebSocket): Promise<void> {
        await this.gone(ws);
    }

    private async gone(ws: WebSocket): Promise<void> {
        const state = this.load();
        if (!state || this.online(ws)) return;
        if (state.searching) await this.stopSearch(state, "disconnected");
        await Promise.allSettled(
            state.friends.map((id) =>
                this.env.PLAYER.getByName(id).presence(state.playerId, false),
            ),
        );
        this.save();
    }

    // Presence

    /** A friend came online or went offline. Answers whether this player is online. */
    async presence(friendId: string, online: boolean): Promise<boolean> {
        const state = this.load();
        if (!state) return false;
        const known = state.online.includes(friendId);
        if (online && !known && !state.friends.includes(friendId)) return this.online();
        if (online && !known) state.online.push(friendId);
        if (!online && known) state.online = state.online.filter((id) => id !== friendId);
        if (known !== online) this.send({ type: "presence", playerId: friendId, online });
        this.save();
        return this.online();
    }

    /**
     * The friend list changed (a request accepted, a friend removed, a block): rereads it, tells
     * new friends this player is online and stops presence with the ones who left.
     */
    async refreshFriends(): Promise<void> {
        const state = this.load();
        if (!state || state.guest) return;
        const next = await friendIds(database(this.env), state.playerId).catch(() => null);
        if (!next) return;
        const added = next.filter((id) => !state.friends.includes(id));
        const removed = state.friends.filter((id) => !next.includes(id));
        state.friends = next;
        const here = this.online();
        for (const id of removed) {
            if (state.online.includes(id)) {
                state.online = state.online.filter((o) => o !== id);
                this.send({ type: "presence", playerId: id, online: false });
            }
        }
        await Promise.allSettled(
            removed.map((id) => this.env.PLAYER.getByName(id).presence(state.playerId, false)),
        );
        const answers = await Promise.allSettled(
            added.map((id) => this.env.PLAYER.getByName(id).presence(state.playerId, here)),
        );
        added.forEach((id, i) => {
            const answer = answers[i];
            if (answer?.status === "fulfilled" && answer.value && !state.online.includes(id)) {
                state.online.push(id);
                this.send({ type: "presence", playerId: id, online: true });
            }
        });
        this.save();
    }

    // The active match

    private async stillLive(matchId: string): Promise<boolean> {
        try {
            return await this.env.DUEL.getByName(matchId).live();
        } catch {
            return true;
        }
    }

    /** Takes the player for a match; false if they are already in another one. */
    async claim(playerId: string, matchId: string, leaveQueue: boolean): Promise<boolean> {
        const state = this.init(playerId);
        if (state.activeMatch && state.activeMatch !== matchId) {
            if (await this.stillLive(state.activeMatch)) return false;
        }
        state.activeMatch = matchId;
        if (leaveQueue && state.searching) {
            const key = queueKey(state.searching.mode, state.searching.rated);
            state.searching = null;
            await this.env.QUEUE.getByName(key)
                .call({ type: "leave", playerId: state.playerId })
                .catch(() => undefined);
        }
        this.save();
        return true;
    }

    /** Gives back a claim when the match didn't start after all. */
    async release(matchId: string): Promise<void> {
        await this.clearActive(matchId);
    }

    async clearActive(matchId: string): Promise<void> {
        const state = this.load();
        if (!state || state.activeMatch !== matchId) return;
        state.activeMatch = null;
        this.save();
    }

    /** A message from the queue for the client: searching, offers, a stop or a match. */
    async queueEvent(event: QueueEvent): Promise<void> {
        const state = this.load();
        if (!state) return;
        if (event.type === "matched" || event.type === "searchStopped") state.searching = null;
        this.send(event);
        this.save();
    }

    // Matchmaking

    private async search(state: State, mode: Mode, rated: boolean): Promise<void> {
        if (state.activeMatch) {
            if (await this.stillLive(state.activeMatch)) {
                return this.error("in_duel", "Finish the current match first.");
            }
            state.activeMatch = null;
        }
        if (rated && state.guest) return this.error("account_required");
        if (state.searching) await this.stopSearch(state, "cancelled", false);
        const db = database(this.env);
        const at = now();
        const me = state.playerId;
        const [player, aborts, cards, blocked, standing, pairs] = await Promise.all([
            playerById(db, me),
            abortTimes(db, me),
            ratingCards(db, [me], mode),
            blockedWith(db, me),
            standings(db, [me]),
            rated
                ? pairHistory(db, me, iso(at - PAIR_PERIOD_MS))
                : Promise.resolve<Record<string, string[]>>({}),
        ]);
        if (!player || player.deletedAt) return this.error("account_deleted");
        const stand = standing.get(me);
        if (stand?.banned) return this.error("forbidden", "This account can't play right now.");
        const cooldown = queueCooldownEnds(
            aborts.map((t) => Date.parse(t)),
            at,
        );
        if (cooldown !== null && cooldown > at) {
            this.send({ type: "searchStopped", reason: "cooldown", retryAt: cooldown });
            return;
        }
        const card = cards[0];
        const rating = card ?? { ...START, playedAt: iso(at), games: 0 };
        const deviation = displayedDeviation(rating, Date.parse(rating.playedAt), at);
        const provisional = isProvisional(card?.games ?? 0, deviation);
        const ticket: QueueTicket = {
            playerId: me,
            mode,
            rated,
            rating: rating.rating,
            deviation,
            provisional,
            region: state.region || "XX",
            joinedAt: at,
            blocked: blocked.slice(0, 10_000),
            held: stand?.held ?? false,
            guest: state.guest,
            pairs: Object.fromEntries(
                Object.entries(pairs).map(([id, times]) => [id, times.map((t) => Date.parse(t))]),
            ),
        };
        state.searching = { mode, rated, since: at };
        await this.env.QUEUE.getByName(queueKey(mode, rated)).call({ type: "join", ticket });
        this.send({ type: "searching", mode, rated, since: at, provisional });
    }

    private async stopSearch(
        state: State,
        reason: "cancelled" | "disconnected",
        tell = true,
    ): Promise<void> {
        const searching = state.searching;
        if (!searching) return;
        state.searching = null;
        await this.env.QUEUE.getByName(queueKey(searching.mode, searching.rated))
            .call({ type: "leave", playerId: state.playerId })
            .catch(() => undefined);
        if (tell) this.send({ type: "searchStopped", reason, retryAt: null });
    }

    // Challenges

    private card(state: State): PlayerCard {
        return { id: state.playerId, username: state.username };
    }

    private async challenge(state: State, to: string, mode: Mode, rated: boolean): Promise<void> {
        if (state.guest) return this.error("account_required");
        if (to === state.playerId)
            return this.error("bad_request", "You can't challenge yourself.");
        if (state.outgoing) return this.error("challenge_pending");
        if (state.activeMatch && (await this.stillLive(state.activeMatch))) {
            return this.error("in_duel");
        }
        const db = database(this.env);
        const [target, standing] = await Promise.all([
            playerById(db, to),
            standings(db, [state.playerId]),
        ]);
        if (!target || target.deletedAt || isGuest(target)) return this.error("not_found");
        const mine = standing.get(state.playerId);
        if (mine?.banned || mine?.restricted) {
            return this.error("forbidden", "Challenges are off for this account.");
        }
        const at = now();
        if (rated) {
            const pairs = await pairHistory(db, state.playerId, iso(at - PAIR_PERIOD_MS));
            const times = (pairs[to] ?? []).map((t) => Date.parse(t));
            if (pairGames(times, at) >= PAIR_LIMIT) return this.error("rated_limit");
        }
        const challenge: Challenge = {
            id: crypto.randomUUID(),
            from: this.card(state),
            mode,
            rated,
            expiresAt: at + CHALLENGE_TTL_MS,
        };
        const refused = await this.env.PLAYER.getByName(to).receiveChallenge(to, challenge);
        if (refused) return this.error(refused);
        state.outgoing = {
            id: challenge.id,
            to: { id: to, username: target.username },
            mode,
            rated,
            expiresAt: challenge.expiresAt,
        };
        this.send({
            type: "challengeSent",
            id: challenge.id,
            to: state.outgoing.to,
            expiresAt: challenge.expiresAt,
        });
    }

    /** A challenge arriving. Returns an error code when it can't be delivered. */
    async receiveChallenge(me: string, challenge: Challenge): Promise<ErrorCode | null> {
        const db = database(this.env);
        const player = await playerById(db, me);
        if (!player || player.deletedAt || isGuest(player)) return "not_found";
        const state = this.init(me);
        const privacy = (player.settings.privacy ?? {}) as { challenges?: string };
        const who = privacy.challenges ?? "everyone";
        if (who === "nobody") return "challenges_off";
        if (who === "friends" && !(await friendIds(db, me)).includes(challenge.from.id)) {
            return "challenges_off";
        }
        if ((await blockedWith(db, me)).includes(challenge.from.id)) return "blocked";
        if (state.activeMatch && (await this.stillLive(state.activeMatch))) return "in_duel";
        state.incoming = [
            ...state.incoming.filter((c) => c.from.id !== challenge.from.id),
            challenge,
        ];
        this.send({ type: "challenge", challenge });
        this.save();
        if (!this.online()) {
            this.ctx.waitUntil(
                sendPush(
                    this.env,
                    db,
                    challengePush({
                        to: me,
                        from: challenge.from.username,
                        mode: challenge.mode,
                        id: challenge.id,
                        rated: challenge.rated,
                    }),
                    now(),
                ).catch(() => "failed"),
            );
        }
        return null;
    }

    private async cancelChallenge(state: State): Promise<void> {
        const outgoing = state.outgoing;
        if (!outgoing) return;
        state.outgoing = null;
        await this.env.PLAYER.getByName(outgoing.to.id)
            .challengeClosed(outgoing.id, "cancelled")
            .catch(() => undefined);
        this.send({ type: "challengeClosed", id: outgoing.id, reason: "cancelled" });
    }

    private async answerChallenge(state: State, id: string, accept: boolean): Promise<void> {
        const challenge = state.incoming.find((c) => c.id === id);
        if (!challenge) return this.error("challenge_expired");
        state.incoming = state.incoming.filter((c) => c.id !== id);
        const sender = this.env.PLAYER.getByName(challenge.from.id);
        if (!accept) {
            await sender.challengeClosed(id, "declined").catch(() => undefined);
            this.send({ type: "challengeClosed", id, reason: "declined" });
            return;
        }
        const refused = await sender
            .challengeAccepted(id, this.card(state))
            .catch((): ErrorCode => "server_error");
        if (refused) {
            this.send({
                type: "challengeClosed",
                id,
                reason: refused === "challenge_expired" ? "expired" : "busy",
            });
        }
    }

    /** On the sender: the other player accepted, so the match starts. */
    async challengeAccepted(id: string, by: PlayerCard): Promise<ErrorCode | null> {
        const state = this.load();
        const outgoing = state?.outgoing;
        if (!state || !outgoing || outgoing.id !== id || outgoing.expiresAt < now()) {
            return "challenge_expired";
        }
        state.outgoing = null;
        const started = await startMatch(this.env, {
            mode: outgoing.mode,
            kind: "friend",
            rated: outgoing.rated,
            settings: null,
            room: null,
            players: [
                { playerId: state.playerId, username: state.username },
                { playerId: by.id, username: by.username },
            ],
        });
        this.send({
            type: "challengeClosed",
            id,
            reason: started.ok ? "accepted" : "busy",
        });
        this.save();
        if (!started.ok) return "in_duel";
        await announce(this.env, started.started.setup);
        return null;
    }

    async challengeClosed(id: string, reason: "cancelled" | "declined"): Promise<void> {
        const state = this.load();
        if (!state) return;
        const had = state.incoming.some((c) => c.id === id) || state.outgoing?.id === id;
        state.incoming = state.incoming.filter((c) => c.id !== id);
        if (state.outgoing?.id === id) state.outgoing = null;
        if (had) this.send({ type: "challengeClosed", id, reason });
        this.save();
    }

    private expire(state: State, at: number): void {
        for (const c of state.incoming.filter((c) => c.expiresAt <= at)) {
            this.send({ type: "challengeClosed", id: c.id, reason: "expired" });
        }
        state.incoming = state.incoming.filter((c) => c.expiresAt > at);
        if (state.outgoing && state.outgoing.expiresAt <= at) {
            this.send({ type: "challengeClosed", id: state.outgoing.id, reason: "expired" });
            state.outgoing = null;
        }
    }

    override async alarm(): Promise<void> {
        const state = this.load();
        if (!state) return;
        this.expire(state, now());
        this.save();
    }

    /** Challenges waiting for this player's answer, for the lobby. */
    async pendingChallenges(): Promise<number> {
        const state = this.load();
        if (!state) return 0;
        const at = now();
        return state.incoming.filter((c) => c.expiresAt > at).length;
    }

    /** For tests and the admin: the object's state. */
    async inspect(): Promise<State | null> {
        return this.load();
    }

    // Short-lived secrets for this player's sign-in: the Google and Apple handoff, App Attest
    // challenges. Each is taken once and is gone after `until`.

    async keep(key: string, value: string, until: number): Promise<void> {
        this.ctx.storage.kv.put(`secret:${key}`, { value, until });
    }

    async take(key: string): Promise<string | null> {
        const found = this.ctx.storage.kv.get<{ value: string; until: number }>(`secret:${key}`);
        this.ctx.storage.kv.delete(`secret:${key}`);
        return found && found.until > now() ? found.value : null;
    }

    /** Apple refresh tokens from native sign-in, kept to revoke when the account is deleted. */
    async keepApple(grant: AppleGrant): Promise<void> {
        const grants = this.ctx.storage.kv.get<AppleGrant[]>("apple") ?? [];
        if (grants.some((g) => g.refreshToken === grant.refreshToken)) return;
        this.ctx.storage.kv.put("apple", [...grants, grant]);
    }

    async appleGrants(): Promise<AppleGrant[]> {
        return this.ctx.storage.kv.get<AppleGrant[]>("apple") ?? [];
    }

    /** Ends the socket for a deactivated account. */
    async deactivate(): Promise<void> {
        for (const ws of this.ctx.getWebSockets()) {
            ws.close(CLOSE_CODES.unauthorized, "Account deactivated.");
        }
    }

    /** Forgets everything about the player once the account is deleted. */
    async forget(): Promise<void> {
        for (const ws of this.ctx.getWebSockets()) ws.close(CLOSE_CODES.ended, "Account deleted.");
        await this.ctx.storage.deleteAlarm();
        await this.ctx.storage.deleteAll();
        this.state = undefined;
    }
}
