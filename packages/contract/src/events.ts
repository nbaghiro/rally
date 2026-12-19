import { z } from "zod";

/**
 * `POST /v1/events`: first-party analytics, batched by the app. Gameplay facts are never sent as
 * events; they are queries over matches and seats. Renewals, cancellations and refunds come from
 * the store webhooks, not the app.
 */
export const EVENT_NAMES = [
    "app_open",
    "first_duel_started",
    "first_duel_finished",
    "save_prompt_shown",
    "account_created",
    "queue_joined",
    "match_found",
    "ghost_offered",
    "ghost_accepted",
    "pace_offered",
    "search_cancelled",
    "match_finished",
    "rematch_requested",
    "abort",
    "resign",
    "daily_started",
    "daily_finished",
    "daily_shared",
    "drill_started",
    "drill_finished",
    "room_created",
    "room_joined",
    "challenge_sent",
    "challenge_accepted",
    "pro_card_shown",
    "trial_started",
    "subscribed",
    "push_permission_result",
    "notification_opened",
    "freeze_used",
    "streak_lost",
    "report_sent",
] as const;

export const EventName = z.enum(EVENT_NAMES);

/** Events the Worker writes itself from the store webhooks, never sent by the app. */
export const STORE_EVENT_NAMES = ["renewal", "cancellation", "refund"] as const;
export type StoreEventName = (typeof STORE_EVENT_NAMES)[number];
export type EventName = z.infer<typeof EventName>;

/** Flat properties only: no nested objects, so nothing personal hides in a blob. */
export const EventProps = z
    .record(z.string().max(40), z.union([z.string().max(200), z.number(), z.boolean(), z.null()]))
    .refine((props) => Object.keys(props).length <= 20, { message: "At most 20 properties" });

export const AppEvent = z.object({
    name: EventName,
    props: EventProps.default({}),
    at: z.iso.datetime({ offset: true }),
});
export type AppEvent = z.infer<typeof AppEvent>;

export const EventBatch = z.object({ events: z.array(AppEvent).min(1).max(100) });
export type EventBatch = z.infer<typeof EventBatch>;
