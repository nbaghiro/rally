// Who the hourly job reminds: players with a push token whose chosen streak or daily reminder
// time falls in this hour where they are. The local hour and date come from Postgres' timezone
// database, and a timezone Postgres doesn't know is skipped rather than failing the whole run.
import type { Driver } from "./driver.ts";
import { bool, day, text } from "./rows.ts";

export type Reminder = {
    playerId: string;
    timezone: string;
    /** The player's local date now. */
    today: string;
    /** Their streak reminder is on and its hour is now. */
    streak: boolean;
    /** Their daily reminder is on and its hour is now. */
    daily: boolean;
    /** A day already counts for the streak today. */
    playedToday: boolean;
    /** Today's daily is already open or done. */
    dailyOpened: boolean;
};

export async function remindersAt(db: Driver, at: string): Promise<Reminder[]> {
    const { rows } = await db.query({
        text: `with zones as (select name from pg_timezone_names),
            local as (
                select p.id, p.timezone, p.settings,
                    ($1::timestamptz at time zone p.timezone) as wall
                from players p join zones z on z.name = p.timezone
                where p.deleted_at is null and p.signed_up_at is not null
                    and exists (
                        select 1 from devices d where d.player_id = p.id and d.push_token is not null
                    )
            ),
            chosen as (
                select l.*, l.wall::date as today, extract(hour from l.wall)::integer as hour,
                    coalesce((l.settings #>> '{notifications,streak}')::boolean, false)
                        and extract(hour from l.wall)::integer = split_part(
                            coalesce(l.settings #>> '{notifications,streakAt}', '20:00'), ':', 1
                        )::integer as streak,
                    coalesce((l.settings #>> '{notifications,daily}')::boolean, false)
                        and extract(hour from l.wall)::integer = split_part(
                            coalesce(l.settings #>> '{notifications,dailyAt}', '09:00'), ':', 1
                        )::integer as daily
                from local l
            )
            select c.id, c.timezone, c.today::text as today, c.streak, c.daily,
                exists (select 1 from days d where d.player_id = c.id and d.day = c.today)
                    as played_today,
                exists (select 1 from plays pl where pl.player_id = c.id and pl.day = c.today)
                    as daily_opened
            from chosen c where c.streak or c.daily
            order by c.id`,
        values: [at],
    });
    return rows.map((row) => ({
        playerId: text(row, "id"),
        timezone: text(row, "timezone"),
        today: day(row, "today"),
        streak: bool(row, "streak"),
        daily: bool(row, "daily"),
        playedToday: bool(row, "played_today"),
        dailyOpened: bool(row, "daily_opened"),
    }));
}
