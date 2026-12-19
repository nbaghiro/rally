// The `Queue` object, one per mode and rated setting. While it holds tickets it wakes every
// 500 ms: it pairs tickets whose widening windows contain each other (closest rating, then
// longest wait, then the same region), keeps blocked pairs, pairs over the rated limit and
// held players apart, offers a ghost at 8 seconds, a pace line at 30 seconds when no ghost is
// in range, and stops a search at 90 seconds. A guest plays ghosts only, so a guest's ticket is
// never paired and gets its ghost, or a pace line, on the first tick. Empty, it sleeps and costs
// nothing.
import { DurableObject } from "cloudflare:workers";

import { QueueCall, type QueueTicket } from "@rally/contract/queue";
import { pickGhost, type Ghost } from "@rally/db/ghosts";
import {
    GHOST_OFFER_SECONDS,
    PACE_OFFER_SECONDS,
    SEARCH_LIMIT_SECONDS,
    pairGames,
    pairTickets,
    type Ticket,
} from "@rally/rules/matchmaking";

import { now, realTime } from "./clock.ts";
import { database } from "./database.ts";
import type { Env } from "./env.ts";
import { announce, bandFor, startMatch } from "./matches.ts";

export const TICK_MS = 500;

/** Queue health looks back this far. */
export const STATS_MS = 3_600_000;

/** What the admin's queue health reads from one queue. */
export type QueueStats = {
    /** Players searching now, by band. */
    searching: { band: number; players: number }[];
    /** Waits from joining to a match or an accepted ghost over the last hour, by band. */
    waits: { band: number; ms: number }[];
    /** Pace lines offered over the last hour. */
    paceOffers: number;
};

type Stats = { waits: { at: number; band: number; ms: number }[]; pace: number[] };

type Entry = QueueTicket & {
    offer: { id: string; ghost: Ghost } | null;
    /** 0 before the ghost check at 8 s, 1 after it, 2 after the second look at 30 s. */
    looked: number;
};

function toRules(entry: Entry, at: number): Ticket {
    return {
        playerId: entry.playerId,
        rating: entry.rating,
        provisional: entry.provisional,
        joinedAt: entry.joinedAt,
        region: entry.region,
        blocked: entry.blocked,
        held: entry.held,
        pairCounts: Object.fromEntries(
            Object.entries(entry.pairs).map(([id, times]) => [id, pairGames(times, at)]),
        ),
    };
}

export class Queue extends DurableObject<Env> {
    private entries: Entry[] | undefined;

    private load(): Entry[] {
        this.entries ??= this.ctx.storage.kv.get<Entry[]>("tickets") ?? [];
        return this.entries;
    }

    private save(): void {
        const entries = this.load();
        this.ctx.storage.kv.put("tickets", entries);
        if (entries.length > 0) {
            this.ctx.storage
                .getAlarm()
                .then((alarm) =>
                    alarm === null
                        ? this.ctx.storage.setAlarm(realTime(now() + TICK_MS))
                        : undefined,
                )
                .catch(() => undefined);
        }
    }

    private stats(at: number): Stats {
        const stored = this.ctx.storage.kv.get<Stats>("stats") ?? { waits: [], pace: [] };
        return {
            waits: stored.waits.filter((w) => w.at > at - STATS_MS).slice(-5000),
            pace: stored.pace.filter((t) => t > at - STATS_MS).slice(-5000),
        };
    }

    private noteWait(entries: readonly Entry[], at: number): void {
        const stats = this.stats(at);
        for (const entry of entries) {
            stats.waits.push({
                at,
                band: bandFor(entry.mode, [entry.rating]),
                ms: Math.max(0, at - entry.joinedAt),
            });
        }
        this.ctx.storage.kv.put("stats", stats);
    }

    private notePace(at: number): void {
        const stats = this.stats(at);
        stats.pace.push(at);
        this.ctx.storage.kv.put("stats", stats);
    }

    /** Searching players by band, and the last hour's waits and pace offers. */
    async health(): Promise<QueueStats> {
        const at = now();
        const stats = this.stats(at);
        const bands = new Map<number, number>();
        for (const entry of this.load()) {
            const band = bandFor(entry.mode, [entry.rating]);
            bands.set(band, (bands.get(band) ?? 0) + 1);
        }
        return {
            searching: [...bands].map(([band, players]) => ({ band, players })),
            waits: stats.waits.map(({ band, ms }) => ({ band, ms })),
            paceOffers: stats.pace.length,
        };
    }

    private remove(playerId: string): Entry | null {
        const entries = this.load();
        const found = entries.find((e) => e.playerId === playerId) ?? null;
        this.entries = entries.filter((e) => e.playerId !== playerId);
        return found;
    }

    /** The calls a `Player` makes: join, leave and accept a ghost offer. */
    async call(input: QueueCall): Promise<boolean> {
        const call = QueueCall.parse(input);
        if (call.type === "join") {
            this.remove(call.ticket.playerId);
            this.load().push({ ...call.ticket, offer: null, looked: 0 });
            this.save();
            return true;
        }
        if (call.type === "leave") {
            this.remove(call.playerId);
            this.save();
            return true;
        }
        const entry = this.load().find((e) => e.playerId === call.playerId);
        if (!entry?.offer || entry.offer.id !== call.offer) return false;
        this.remove(entry.playerId);
        this.save();
        const started = await startMatch(this.env, {
            mode: entry.mode,
            kind: "ghost",
            rated: entry.rated,
            settings: null,
            room: null,
            players: [
                {
                    playerId: entry.playerId,
                    username: null,
                    rating: { rating: entry.rating, provisional: entry.provisional },
                },
            ],
            ghost: entry.offer.ghost,
        }).catch(() => null);
        if (!started?.ok) return false;
        this.noteWait([entry], now());
        await announce(this.env, started.started.setup);
        return true;
    }

    override async alarm(): Promise<void> {
        const at = now();
        await this.stopOld(at);
        await this.pair(at);
        await this.offer(at);
        this.save();
    }

    /** For tests and the admin's queue health: the tickets held now. */
    async tickets(): Promise<QueueTicket[]> {
        return this.load().map(({ offer: _offer, looked: _looked, ...ticket }) => ticket);
    }

    private async stopOld(at: number): Promise<void> {
        const old = this.load().filter((e) => at - e.joinedAt >= SEARCH_LIMIT_SECONDS * 1000);
        for (const entry of old) {
            this.remove(entry.playerId);
            await this.env.PLAYER.getByName(entry.playerId)
                .queueEvent({ type: "searchStopped", reason: "limit", retryAt: null })
                .catch(() => undefined);
        }
    }

    private async pair(at: number): Promise<void> {
        const groups = new Map<boolean, Entry[]>();
        for (const entry of this.load()) {
            if (entry.guest) continue;
            groups.set(entry.rated, [...(groups.get(entry.rated) ?? []), entry]);
        }
        for (const [rated, entries] of groups) {
            const pairs = pairTickets(
                entries.map((e) => toRules(e, at)),
                rated,
                at,
            );
            for (const [a, b] of pairs) {
                const first = this.remove(a.playerId);
                const second = this.remove(b.playerId);
                if (!first || !second) {
                    for (const back of [first, second]) if (back) this.load().push(back);
                    continue;
                }
                await this.match(first, second);
            }
        }
    }

    private async match(first: Entry, second: Entry): Promise<void> {
        const players = [first, second].map((e) => ({
            playerId: e.playerId,
            username: null,
            rating: { rating: e.rating, provisional: e.provisional },
        }));
        try {
            const started = await startMatch(this.env, {
                mode: first.mode,
                kind: "queue",
                rated: first.rated,
                settings: null,
                room: null,
                players,
            });
            if (started.ok) {
                this.noteWait([first, second], now());
                await announce(this.env, started.started.setup);
                return;
            }
            for (const entry of [first, second]) {
                if (entry.playerId === started.busy) {
                    await this.env.PLAYER.getByName(entry.playerId)
                        .queueEvent({ type: "searchStopped", reason: "cancelled", retryAt: null })
                        .catch(() => undefined);
                } else {
                    this.load().push(entry);
                }
            }
        } catch {
            this.load().push(first, second);
        }
    }

    private async offer(at: number): Promise<void> {
        for (const entry of [...this.load()]) {
            const waited = (at - entry.joinedAt) / 1000;
            const due =
                (entry.looked === 0 && (entry.guest || waited >= GHOST_OFFER_SECONDS)) ||
                (entry.looked === 1 && !entry.offer && waited >= PACE_OFFER_SECONDS);
            if (!due) continue;
            entry.looked = entry.guest ? 2 : entry.looked + 1;
            const ghost = await pickGhost(database(this.env), {
                mode: entry.mode,
                rating: entry.rating,
                seekerId: entry.playerId,
            }).catch(() => null);
            const player = this.env.PLAYER.getByName(entry.playerId);
            if (ghost) {
                entry.offer = { id: crypto.randomUUID(), ghost };
                await player
                    .queueEvent({
                        type: "ghostOffer",
                        offer: entry.offer.id,
                        mode: entry.mode,
                        ghost: {
                            seat: 1,
                            player: { id: ghost.playerId, username: ghost.username },
                            ghost: true,
                            rating: Math.round(ghost.rating),
                            provisional: false,
                        },
                    })
                    .catch(() => undefined);
            } else if (entry.looked === 2) {
                this.notePace(at);
                await player
                    .queueEvent({ type: "paceOffer", mode: entry.mode, rating: entry.rating })
                    .catch(() => undefined);
            }
        }
    }
}
