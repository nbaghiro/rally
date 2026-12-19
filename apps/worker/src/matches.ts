// Starting a match, whoever starts it: the queue, a challenge, a room or a rematch. It mints the
// uuidv7 id and the seed, picks the question band, claims every live player (one live duel each)
// and hands the seats to a new `Duel`.
import type { SeatPlate } from "@rally/contract/duel";
import type { MatchKind, Mode } from "@rally/contract/primitives";
import type { RoomSettings } from "@rally/contract/room";
import type { Ghost } from "@rally/db/ghosts";
import { matchId as mintMatchId } from "@rally/db/matches";
import { playerById } from "@rally/db/players";
import { ratingCards } from "@rally/db/ratings";
import { START, displayedDeviation } from "@rally/rules/glicko";
import { REACH_VERSION, reachBandFor } from "@rally/rules/reach";
import { isProvisional } from "@rally/rules/ratings";
import { RECALL_VERSION, recallBandFor } from "@rally/rules/recall";
import { SPRINT_VERSION, sprintBandFor } from "@rally/rules/sprint";

import { now } from "./clock.ts";
import { database } from "./database.ts";
import type { Env } from "./env.ts";

export type SeatSetup = {
    seat: number;
    /** The live player; null for a ghost seat. */
    playerId: string | null;
    username: string | null;
    /** The recorded seat a ghost plays back, with the recorded player's rating facts. */
    ghost: { matchId: string; seat: number; playerId: string; deviation: number } | null;
    rating: number;
    provisional: boolean;
};

export type DuelSetup = {
    matchId: string;
    mode: Mode;
    kind: MatchKind;
    rated: boolean;
    seed: number;
    generator: number;
    band: number;
    settings: RoomSettings | null;
    room: string | null;
    seats: SeatSetup[];
    /** Both plates show until then; the duel socket opens after it. */
    revealUntil: number;
};

export type MatchPlayer = {
    playerId: string;
    username: string | null;
    /** Known already (a queue ticket or a finished match); read from Postgres otherwise. */
    rating?: { rating: number; provisional: boolean };
};

/** The plates show for this long before the duel socket opens. */
export const REVEAL_MS = 3_000;

export const VERSIONS: Record<Mode, number> = {
    sprint: SPRINT_VERSION,
    reach: REACH_VERSION,
    recall: RECALL_VERSION,
};

export function bandFor(mode: Mode, ratings: readonly number[]): number {
    if (mode === "sprint") return sprintBandFor(ratings);
    if (mode === "reach") return reachBandFor(ratings);
    return recallBandFor(ratings);
}

/** The band a recorded run was played at: stored with the match, or from its seats' ratings. */
export function ghostBand(ghost: Ghost): number {
    const stored = ghost.settings.band;
    if (typeof stored === "number") return stored;
    const ratings = ghost.seatRatings.filter((r): r is number => r !== null);
    return bandFor(ghost.mode, ratings.length > 0 ? ratings : [ghost.rating]);
}

/** A random seed that fits `matches.seed` and the rules' PRNG. */
export function newSeed(): number {
    const words = crypto.getRandomValues(new Uint32Array(2));
    return ((words[0] as number) & 0x1fffff) * 2 ** 32 + (words[1] as number);
}

export function plate(seat: SeatSetup): SeatPlate {
    const id = seat.playerId ?? seat.ghost?.playerId ?? null;
    return {
        seat: seat.seat,
        player: id === null ? null : { id, username: seat.username },
        ghost: seat.ghost !== null,
        rating: Math.round(seat.rating),
        provisional: seat.provisional,
    };
}

/** Tells each live player in a two-seat match who they are playing, through their `Player`. */
export async function announce(env: Env, setup: DuelSetup): Promise<void> {
    const kind = setup.kind === "room" ? null : setup.kind;
    if (kind === null) return;
    await Promise.allSettled(
        setup.seats
            .filter((seat) => seat.playerId !== null)
            .map((seat) => {
                const other = setup.seats.find((s) => s.seat !== seat.seat) as SeatSetup;
                return env.PLAYER.getByName(seat.playerId as string).queueEvent({
                    type: "matched",
                    matchId: setup.matchId,
                    mode: setup.mode,
                    rated: setup.rated,
                    kind,
                    opponent: plate(other),
                    revealUntil: setup.revealUntil,
                });
            }),
    );
}

export type Started = { matchId: string; setup: DuelSetup };

export type StartInput = {
    mode: Mode;
    kind: MatchKind;
    rated: boolean;
    settings: RoomSettings | null;
    room: string | null;
    players: MatchPlayer[];
    ghost?: Ghost;
};

/**
 * Starts a match, or returns the id of a player who is already in one. Claims are released if
 * any player can't be claimed or the `Duel` fails to start.
 */
export async function startMatch(
    env: Env,
    input: StartInput,
): Promise<{ ok: true; started: Started } | { ok: false; busy: string | null }> {
    const missing = input.players.filter((p) => !p.rating).map((p) => p.playerId);
    const at = now();
    if (missing.length > 0) {
        const cards = await ratingCards(database(env), missing, input.mode);
        for (const player of input.players) {
            if (player.rating) continue;
            const card = cards.find((c) => c.playerId === player.playerId);
            player.rating = card
                ? {
                      rating: card.rating,
                      provisional: isProvisional(
                          card.games,
                          displayedDeviation(card, Date.parse(card.playedAt), at),
                      ),
                  }
                : { rating: START.rating, provisional: true };
        }
    }
    const unnamed = input.players.filter((p) => p.username === null);
    if (unnamed.length > 0) {
        const db = database(env);
        const found = await Promise.all(unnamed.map((p) => playerById(db, p.playerId)));
        unnamed.forEach((p, i) => (p.username = found[i]?.username ?? null));
    }
    const ratings = input.players.map((p) => p.rating?.rating ?? START.rating);
    const fixed = input.settings && input.settings.band !== "auto" ? input.settings.band : null;
    const band = fixed ?? (input.ghost ? ghostBand(input.ghost) : bandFor(input.mode, ratings));
    const seats: SeatSetup[] = input.players.map((p, seat) => ({
        seat,
        playerId: p.playerId,
        username: p.username,
        ghost: null,
        rating: p.rating?.rating ?? START.rating,
        provisional: p.rating?.provisional ?? true,
    }));
    if (input.ghost) {
        seats.push({
            seat: seats.length,
            playerId: null,
            username: input.ghost.username,
            ghost: {
                matchId: input.ghost.matchId,
                seat: input.ghost.seat,
                playerId: input.ghost.playerId,
                deviation: input.ghost.deviation,
            },
            rating: input.ghost.rating,
            provisional: false,
        });
    }
    const id = mintMatchId(at);
    const setup: DuelSetup = {
        matchId: id,
        mode: input.mode,
        kind: input.kind,
        rated: input.rated && seats.length === 2,
        seed: input.ghost?.seed ?? newSeed(),
        generator: input.ghost?.generator ?? VERSIONS[input.mode],
        band,
        settings: input.settings,
        room: input.room,
        seats,
        revealUntil: at + (input.kind === "room" ? 0 : REVEAL_MS),
    };
    const claimed: string[] = [];
    for (const player of input.players) {
        const leaveQueue = input.kind !== "queue" && input.kind !== "ghost";
        const ok = await env.PLAYER.getByName(player.playerId).claim(
            player.playerId,
            id,
            leaveQueue,
        );
        if (!ok) {
            await release(env, claimed, id);
            return { ok: false, busy: player.playerId };
        }
        claimed.push(player.playerId);
    }
    try {
        await env.DUEL.getByName(id).start(setup);
    } catch (error) {
        await release(env, claimed, id);
        throw error;
    }
    return { ok: true, started: { matchId: id, setup } };
}

async function release(env: Env, players: readonly string[], matchId: string): Promise<void> {
    await Promise.all(
        players.map((id) =>
            env.PLAYER.getByName(id)
                .release(matchId)
                .catch(() => undefined),
        ),
    );
}
