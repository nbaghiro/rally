// Guest to account merge and account deletion (product.md 1.4 and 5.1, plan.md "Guests" and
// "Sign-out and deletion").
import type { Driver, Statement } from "./driver.ts";
import { text } from "./rows.ts";

/** Days between asking for deletion and the rows going. Signing back in cancels it. */
export const DELETION_DAYS = 30;

/** The guest's first duel, rated at ghost weight when it becomes a new account's first game. */
export type FirstDuel = {
    matchId: string;
    seat: number;
    rating: number;
    deviation: number;
    ratingAfter: number;
    deviationAfter: number;
    volatilityAfter: number;
    /** When the duel ended, which becomes the rating's `played_at`. */
    endedAt: string;
};

/**
 * Moves a guest's rows to an account and deletes the guest, in one transaction. The account's
 * player row is made from the guest's if the sign-up hasn't written it yet. Rows the account
 * already has for the same key (a daily, a streak day, a mode's rating) win over the guest's.
 *
 * `firstDuel` is given only when the account is new: the first duel then becomes its first
 * rated Sprint game. Signing in to an existing account brings XP and practice over but leaves
 * that account's rating alone, which the guard on `ratings` also makes sure of.
 */
export function mergeGuest(guestId: string, accountId: string, firstDuel?: FirstDuel): Statement[] {
    const ids = [guestId, accountId];
    const move = (table: string, column = "player_id", keep = ""): Statement => ({
        text: `update ${table} set ${column} = $2 where ${column} = $1${keep}`,
        values: ids,
    });
    const statements: Statement[] = [
        {
            text: `select expect(exists (
                    select 1 from players where id = $1 and signed_up_at is null
                ) and $1 <> $2, 'not a guest')`,
            values: ids,
        },
        {
            text: `insert into players (id, timezone, settings, created_at)
                select $2::uuid, timezone, settings, created_at from players where id = $1
                on conflict (id) do nothing`,
            values: ids,
        },
    ];
    if (firstDuel) {
        const unrated = (account: string) =>
            `not exists (select 1 from ratings where player_id = ${account} and mode = 'sprint')`;
        statements.push(
            {
                text: `update seats set rating = $5, deviation = $6, rating_after = $7,
                        deviation_after = $8, volatility_after = $9
                    where match_id = $3 and seat = $4 and player_id in ($1, $2)
                        and rating_after is null and ${unrated("$2")}`,
                values: [
                    guestId,
                    accountId,
                    firstDuel.matchId,
                    firstDuel.seat,
                    firstDuel.rating,
                    firstDuel.deviation,
                    firstDuel.ratingAfter,
                    firstDuel.deviationAfter,
                    firstDuel.volatilityAfter,
                ],
            },
            {
                text: `update matches set rated = true
                    where id = $2 and mode = 'sprint' and kind = 'ghost' and ${unrated("$1")}`,
                values: [accountId, firstDuel.matchId],
            },
            {
                text: `insert into ratings (player_id, mode, rating, deviation, volatility, played_at)
                    select $2::uuid, 'sprint'::mode, $4::real, $5::real, $6::real, $7::timestamptz
                    where exists (
                        select 1 from seats where match_id = $3 and player_id in ($1, $2)
                            and rating_after is not null
                    )
                    on conflict do nothing`,
                values: [
                    guestId,
                    accountId,
                    firstDuel.matchId,
                    firstDuel.ratingAfter,
                    firstDuel.deviationAfter,
                    firstDuel.volatilityAfter,
                    firstDuel.endedAt,
                ],
            },
        );
    }
    const unless = (table: string, key: string) =>
        ` and not exists (select 1 from ${table} t where t.player_id = $2 and t.${key} = ${table}.${key})`;
    statements.push(
        move("seats"),
        move("drills"),
        move("devices"),
        move("purchases"),
        move("pushes"),
        move("sanctions"),
        move("plays", "player_id", unless("plays", "day")),
        move("days", "player_id", unless("days", "day")),
        move("ratings", "player_id", unless("ratings", "mode")),
        move("reports", "reporter_id"),
        move("reports", "subject_id"),
        // Bounded by the guest's creation (with a day for device clocks) so only recent
        // partitions are scanned.
        {
            text: `update events set player_id = $2 where player_id = $1
                and at >= (select created_at - interval '1 day' from players where id = $1)`,
            values: ids,
        },
        { text: "delete from players where id = $1 and signed_up_at is null", values: [guestId] },
    );
    return statements;
}

/** Deactivates an account at once; the rows go after 30 days unless the player signs back in. */
export function requestDeletion(playerId: string, at: string): Statement {
    return {
        text: "update players set deleted_at = $2 where id = $1 and deleted_at is null",
        values: [playerId, at],
    };
}

export function cancelDeletion(playerId: string): Statement {
    return { text: "update players set deleted_at = null where id = $1", values: [playerId] };
}

/** Accounts whose 30 days have passed, for the nightly job (which also removes the Neon user). */
export async function dueDeletions(db: Driver, now: string, limit = 500): Promise<string[]> {
    const { rows } = await db.query({
        text: `select id from players
            where deleted_at is not null and deleted_at <= $1::timestamptz - make_interval(days => $2)
            order by deleted_at limit $3`,
        values: [now, DELETION_DAYS, limit],
    });
    return rows.map((row) => text(row, "id"));
}

/**
 * Deletes players and everything they own. Their seats stay, with no player, so opponents'
 * history shows "Deleted player"; their analytics events lose the player id.
 */
export function deletePlayers(ids: readonly string[]): Statement[] {
    return [
        {
            text: "update events set player_id = null where player_id = any($1::uuid[])",
            values: [ids],
        },
        { text: "delete from players where id = any($1::uuid[])", values: [ids] },
    ];
}
