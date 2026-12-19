// First-party analytics, and the monthly partitions of `events` and `answers`.
import type { Statement } from "./driver.ts";

export type Event = {
    playerId: string | null;
    name: string;
    props: Record<string, unknown>;
    at: string;
};

/** A batch of events from `POST /v1/events`, in one insert. */
export function saveEvents(events: readonly Event[]): Statement {
    return {
        text: `insert into events (player_id, name, props, at)
            select * from unnest($1::uuid[], $2::text[], $3::jsonb[], $4::timestamptz[])`,
        values: [
            events.map((e) => e.playerId),
            events.map((e) => e.name),
            events.map((e) => JSON.stringify(e.props)),
            events.map((e) => e.at),
        ],
    };
}

/** Creates a month's partitions of `answers` and `events` (the monthly job runs it ahead). */
export function makePartitions(month: string): Statement {
    return { text: "select make_partitions($1::date)", values: [month] };
}

/** Answers are kept 12 months and events 13; whole months before the cut-offs are dropped. */
export function dropPartitions(answersBefore: string, eventsBefore: string): Statement[] {
    return [
        { text: "select drop_partitions('answers', $1::date)", values: [answersBefore] },
        { text: "select drop_partitions('events', $1::date)", values: [eventsBefore] },
    ];
}
