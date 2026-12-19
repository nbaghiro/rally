// The admin's match inspector: the match and every seat's answers from Postgres, the human floor
// per template, the R2 match log with the client's own timings and keystrokes, and each seat's
// fair-play signals worked out again with the rules package. The console rebuilds the questions
// from the seed, generator and band with the same rules package the duel used.
import {
    MatchLog,
    type InspectedSeat,
    type MatchFile,
    type SeatSignals,
} from "@rally/contract/admin";
import type { Driver } from "@rally/db/driver";
import { floorsFor } from "@rally/db/ghosts";
import { matchRecord } from "@rally/db/matches";
import { auditsFor, standings } from "@rally/db/safety";
import { scoreSuspicion, type SuspicionAnswer } from "@rally/rules/suspicion";

import type { Env } from "./env.ts";
import { bandFor } from "./matches.ts";

type RawLog = { seats?: { seat?: number; attested?: boolean }[] };

/** The match log from R2, or null when it is missing or unreadable. */
export async function readLog(
    env: Env,
    matchId: string,
): Promise<{ log: MatchLog; raw: RawLog } | null> {
    const object = await env.LOGS.get(`logs/${matchId}.json.gz`).catch(() => null);
    if (!object) return null;
    try {
        const text = await new Response(
            object.body.pipeThrough(new DecompressionStream("gzip")),
        ).text();
        const raw = JSON.parse(text) as unknown;
        const parsed = MatchLog.safeParse(raw);
        return parsed.success ? { log: parsed.data, raw: raw as RawLog } : null;
    } catch {
        return null;
    }
}

function median(values: readonly number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2
        ? (sorted[mid] as number)
        : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

export async function inspectMatch(
    env: Env,
    db: Driver,
    matchId: string,
): Promise<MatchFile | null> {
    const match = await matchRecord(db, matchId);
    if (!match) return null;
    const ids = match.seats.flatMap((s) => (s.playerId ? [s.playerId] : []));
    const [floors, found, audits, standing] = await Promise.all([
        floorsFor(db, match.mode),
        readLog(env, matchId),
        auditsFor(db, matchId),
        standings(db, ids),
    ]);
    const stored = match.settings.band;
    const ratings = match.seats.flatMap((s) => (s.rating === null ? [] : [s.rating]));
    const band =
        typeof stored === "number"
            ? stored
            : bandFor(match.mode, ratings.length > 0 ? ratings : [1200]);
    const seats: InspectedSeat[] = match.seats.map((seat) => {
        const logged = found?.log.seats.find((s) => s.seat === seat.seat) ?? null;
        const attested = found?.raw.seats?.find((s) => s.seat === seat.seat)?.attested;
        const live = seat.ghostOf === null && seat.playerId !== null;
        let signals: SeatSignals | null = null;
        if (live && logged) {
            const answers: SuspicionAnswer[] = logged.played.flatMap((p) =>
                p.ms === null
                    ? []
                    : [
                          {
                              template: p.template,
                              ms: p.ms,
                              ...(p.clientMs === undefined ? {} : { clientMs: p.clientMs }),
                              ...(p.firstKey === undefined ? {} : { firstKeyMs: p.firstKey }),
                              ...(p.keys ? { keyIntervals: p.keys } : {}),
                          },
                      ],
            );
            const rtts = logged.rtts;
            signals = scoreSuspicion({
                answers,
                floors,
                history: new Map(),
                rttMs: rtts.length > 0 ? Math.min(1000, median(rtts)) : 0,
                attested: attested ?? false,
            }).signals;
        }
        return {
            seat: seat.seat,
            player: seat.playerId
                ? { id: seat.playerId, username: seat.username }
                : seat.ghostOf?.playerId
                  ? { id: seat.ghostOf.playerId, username: seat.ghostOf.username }
                  : null,
            ghostOf: seat.ghost,
            ghost: seat.ghostOf !== null,
            result: seat.result,
            rating: seat.rating,
            deviation: seat.deviation,
            ratingAfter: seat.ratingAfter,
            deviationAfter: seat.deviationAfter,
            suspicion: seat.suspicion,
            signals,
            attested: live ? (attested ?? null) : null,
            held: seat.playerId ? (standing.get(seat.playerId)?.held ?? false) : false,
            answers: seat.answers.map((a) => ({
                idx: a.idx,
                template: a.template,
                ms: a.ms,
                wrong: a.wrong,
                value: a.value,
            })),
        };
    });
    return {
        id: match.id,
        mode: match.mode,
        kind: match.kind,
        rated: match.rated,
        seed: match.seed,
        generator: match.generator,
        band,
        settings: match.settings,
        room: match.room,
        colo: match.colo,
        startedAt: match.startedAt,
        endedAt: match.endedAt,
        ending: match.ending,
        seats,
        floors: Object.fromEntries([...floors].map(([template, ms]) => [String(template), ms])),
        log: found?.log ?? null,
        audits: audits.map(({ id: _id, ...entry }) => entry),
    };
}
