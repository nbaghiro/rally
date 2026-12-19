import { z } from "zod";

import { FlagName } from "./config.ts";
import { IntegrityVerdict } from "./devices.ts";
import { IsoTime } from "./protocol.ts";
import {
    Day,
    Ending,
    MatchId,
    MatchKind,
    Mode,
    Platform,
    PlayerCard,
    PlayerId,
    SeatResult,
} from "./primitives.ts";
import { ProView } from "./purchases.ts";
import { ReportReason } from "./reports.ts";

/**
 * The admin console's API under `/v1/admin` (product.md 6.2). Deployed, Cloudflare Access puts
 * the signed-in staff member's JWT in `Cf-Access-Jwt-Assertion` and the Worker checks it and the
 * `staff` table on every route. Locally the console asks the fakes' Access stand-in for a token
 * and sends the same header itself. Each route lists the roles that may call it; every write
 * carries a reason and is recorded in `audits`.
 */

export const ACCESS_HEADER = "Cf-Access-Jwt-Assertion";

/** The fakes on 9509 mint stand-in Access tokens: `POST /access/token` with this body. */
export const AccessStandIn = z.object({ email: z.email().max(254) });
export const AccessStandInToken = z.object({ token: z.string().min(1) });

export const StaffRole = z.enum(["support", "moderator", "reviewer", "admin"]);
export type StaffRole = z.infer<typeof StaffRole>;

/** Roles that see players' email addresses (product.md 6.2). */
export const EMAIL_ROLES: readonly StaffRole[] = ["support", "admin"];

export const ALL_ROLES: readonly StaffRole[] = StaffRole.options;

/** `GET /v1/admin/me`. */
export const StaffSelf = z.object({ email: z.email(), role: StaffRole });
export type StaffSelf = z.infer<typeof StaffSelf>;

/** Every action needs one, written to `audits` with the change. */
export const Reason = z.string().trim().min(3).max(500);

export const Audit = z.object({
    staff: z.string(),
    action: z.string(),
    target: z.string(),
    reason: z.string(),
    data: z.unknown(),
    at: IsoTime,
});
export type Audit = z.infer<typeof Audit>;

// Player lookup

/** `GET /v1/admin/players?q=`: a username, an id, or an email for roles that see emails. */
export const PlayerSearch = z.object({ q: z.string().trim().min(1).max(254) });

export const PlayerHit = z.object({
    id: PlayerId,
    username: z.string().nullable(),
    /** Null when the caller's role doesn't see emails, or for a guest. */
    email: z.string().nullable(),
    guest: z.boolean(),
    deleted: z.boolean(),
    createdAt: IsoTime,
});
export type PlayerHit = z.infer<typeof PlayerHit>;

export const PlayerHits = z.object({ items: z.array(PlayerHit) });
export type PlayerHits = z.infer<typeof PlayerHits>;

export const SanctionType = z.enum(["hold", "warn", "rename", "restrict", "ban"]);
export type SanctionType = z.infer<typeof SanctionType>;

export const Sanction = z.object({
    id: z.uuid(),
    type: SanctionType,
    startsAt: IsoTime,
    endsAt: IsoTime.nullable(),
    reason: z.string(),
    /** Null when the system added it. */
    staff: z.string().nullable(),
    active: z.boolean(),
});
export type Sanction = z.infer<typeof Sanction>;

export const ReportStatus = z.enum(["open", "assigned", "closed"]);
export type ReportStatus = z.infer<typeof ReportStatus>;

export const ReportOutcome = z.enum(["upheld", "dismissed"]);
export type ReportOutcome = z.infer<typeof ReportOutcome>;

export const AdminReport = z.object({
    id: z.uuid(),
    reporter: PlayerCard,
    subject: PlayerCard,
    matchId: MatchId.nullable(),
    reason: ReportReason,
    note: z.string().nullable(),
    at: IsoTime,
    status: ReportStatus,
    /** The staff member it's assigned to, or who closed it. */
    staff: z.string().nullable(),
    outcome: z.string().nullable(),
    closedAt: IsoTime.nullable(),
    /**
     * Set when this is the player's appeal of a decision on their own account: the decision's id.
     * Someone other than whoever made the decision closes it; upheld ends the decision.
     */
    appeal: z.uuid().nullable().default(null),
});
export type AdminReport = z.infer<typeof AdminReport>;

export const AdminRating = z.object({
    mode: Mode,
    rating: z.number(),
    deviation: z.number(),
    provisional: z.boolean(),
    games: z.number().int().nonnegative(),
    playedAt: IsoTime.nullable(),
});
export type AdminRating = z.infer<typeof AdminRating>;

export const AdminDevice = z.object({
    id: z.string(),
    platform: Platform,
    version: z.string(),
    integrity: IntegrityVerdict.nullable(),
    push: z.boolean(),
    seenAt: IsoTime,
});
export type AdminDevice = z.infer<typeof AdminDevice>;

export const AdminPurchase = z.object({
    id: z.string(),
    type: z.string(),
    product: z.string(),
    store: z.string(),
    expiresAt: IsoTime.nullable(),
    at: IsoTime,
});
export type AdminPurchase = z.infer<typeof AdminPurchase>;

/** One of the player's matches, from their seat. */
export const AdminMatchRow = z.object({
    id: MatchId,
    mode: Mode,
    kind: MatchKind,
    rated: z.boolean(),
    ending: Ending,
    startedAt: IsoTime,
    endedAt: IsoTime,
    opponent: PlayerCard.nullable(),
    ghost: z.boolean(),
    result: SeatResult,
    rating: z.number().nullable(),
    ratingAfter: z.number().nullable(),
    suspicion: z.number().nullable(),
});
export type AdminMatchRow = z.infer<typeof AdminMatchRow>;

/** `GET /v1/admin/players/:id`. */
export const PlayerFile = z.object({
    player: PlayerHit.extend({
        country: z.string().nullable(),
        timezone: z.string(),
        signedUpAt: IsoTime.nullable(),
        deletedAt: IsoTime.nullable(),
        /** 13 to 17: friends-only challenges and not searchable (product.md 5.2). */
        teen: z.boolean(),
    }),
    standing: z.object({ held: z.boolean(), banned: z.boolean(), restricted: z.boolean() }),
    ratings: z.array(AdminRating),
    /** The latest 50 matches, newest first. */
    matches: z.array(AdminMatchRow),
    reports: z.object({ about: z.array(AdminReport), filed: z.array(AdminReport) }),
    sanctions: z.array(Sanction),
    pro: ProView.pick({ pro: true, status: true, product: true, expiresAt: true }),
    purchases: z.array(AdminPurchase),
    devices: z.array(AdminDevice),
    audits: z.array(Audit),
});
export type PlayerFile = z.infer<typeof PlayerFile>;

// Match inspector

/** One answer as the match log has it, with the client's own figures. */
export const LoggedAnswer = z.object({
    idx: z.number().int().nonnegative(),
    template: z.number().int().nonnegative(),
    ms: z.number().int().nonnegative().nullable(),
    wrong: z.number().int().nonnegative(),
    value: z.number().int().nullable(),
    clientMs: z.number().int().nonnegative().optional(),
    firstKey: z.number().int().nonnegative().optional(),
    keys: z.array(z.number().int().nonnegative()).optional(),
    /** Server time of the answer, epoch ms. */
    at: z.number().int().nonnegative(),
});
export type LoggedAnswer = z.infer<typeof LoggedAnswer>;

/** The R2 match log (`logs/<match id>.json.gz`), version 1, as `Duel` writes it. */
export const MatchLog = z.looseObject({
    version: z.literal(1),
    startAt: z.number().int().nullable(),
    colo: z.string().nullable().optional(),
    seats: z.array(
        z.object({
            seat: z.number().int().min(0).max(7),
            rtts: z.array(z.number().nonnegative()),
            awayMs: z.number().nonnegative(),
            violations: z.number().int().nonnegative(),
            played: z.array(LoggedAnswer),
        }),
    ),
    events: z.array(
        z.object({
            at: z.number().int(),
            seat: z.number().int().min(-1).max(7),
            kind: z.string(),
            detail: z.unknown().optional(),
        }),
    ),
});
export type MatchLog = z.infer<typeof MatchLog>;

/** The fair-play signals for one seat, from the rules package's suspicion model. */
export const SeatSignals = z.object({
    belowFloor: z.number().int().nonnegative(),
    fastFirstKeys: z.number().int().nonnegative(),
    rhythm: z.number().nullable(),
    flatness: z.number().nullable(),
    jump: z.number().nullable(),
    clockGap: z.number().nullable(),
});
export type SeatSignals = z.infer<typeof SeatSignals>;

export const InspectedSeat = z.object({
    seat: z.number().int().min(0).max(7),
    player: PlayerCard.nullable(),
    /** The recorded seat a ghost plays back; null for a live seat or a pace line. */
    ghostOf: z.object({ matchId: MatchId, seat: z.number().int() }).nullable(),
    ghost: z.boolean(),
    result: SeatResult,
    rating: z.number().nullable(),
    deviation: z.number().nullable(),
    ratingAfter: z.number().nullable(),
    deviationAfter: z.number().nullable(),
    suspicion: z.number().nullable(),
    /** Null when the signals can't be worked out, such as for a ghost. */
    signals: SeatSignals.nullable(),
    /** The device's attestation at match time: false on the web or after a failed check. */
    attested: z.boolean().nullable(),
    held: z.boolean(),
    answers: z.array(
        z.object({
            idx: z.number().int().nonnegative(),
            template: z.number().int().nonnegative(),
            ms: z.number().int().nonnegative().nullable(),
            wrong: z.number().int().nonnegative(),
            value: z.number().int().nullable(),
        }),
    ),
});
export type InspectedSeat = z.infer<typeof InspectedSeat>;

/** `GET /v1/admin/matches/:id`. The questions are rebuilt from `seed`, `generator` and `band`. */
export const MatchFile = z.object({
    id: MatchId,
    mode: Mode,
    kind: MatchKind,
    rated: z.boolean(),
    seed: z.number().int().nonnegative(),
    generator: z.number().int().positive(),
    band: z.number().int().nonnegative(),
    settings: z.record(z.string(), z.unknown()),
    room: z.string().nullable(),
    colo: z.string().nullable(),
    startedAt: IsoTime,
    endedAt: IsoTime,
    ending: Ending,
    seats: z.array(InspectedSeat).min(1).max(8),
    /** Human floor per template id in ms, from the `floors` view. */
    floors: z.record(z.string(), z.number()),
    /** Null when the log is missing from R2. */
    log: MatchLog.nullable(),
    audits: z.array(Audit),
});
export type MatchFile = z.infer<typeof MatchFile>;

// Queues

/** A hold that hasn't ended: the fair-play review queue, oldest first. */
export const HoldCase = z.object({
    id: z.uuid(),
    player: PlayerCard,
    startsAt: IsoTime,
    /** 72 hours after the hold started (product.md 5.4). */
    dueAt: IsoTime,
    reason: z.string(),
    staff: z.string().nullable(),
    /** Summed suspicion over the period the nightly job looks at. */
    suspicion: z.number(),
    /** Rated matches since the hold started. */
    matches: z.number().int().nonnegative(),
});
export type HoldCase = z.infer<typeof HoldCase>;

export const HoldQueue = z.object({ items: z.array(HoldCase) });
export type HoldQueue = z.infer<typeof HoldQueue>;

/** `GET /v1/admin/reports`. */
export const ReportQuery = z.object({
    status: z.enum(["open", "mine", "closed"]).default("open"),
});
export const ReportQueue = z.object({ items: z.array(AdminReport) });
export type ReportQueue = z.infer<typeof ReportQueue>;

/** Take a case (`mine: true`) or hand it back. */
export const Assign = z.object({ mine: z.boolean() });

export const ReportClose = z.object({ outcome: ReportOutcome, reason: Reason });

// Actions

const ForPlayer = z.object({ playerId: PlayerId, reason: Reason });

export const AdminAction = z.discriminatedUnion("type", [
    ForPlayer.extend({ type: z.literal("warn") }),
    /** Replaces the username with a generated one such as player_48213 (product.md 5.3). */
    ForPlayer.extend({ type: z.literal("rename") }),
    ForPlayer.extend({ type: z.literal("hold") }),
    /** Ends the player's open hold: the review found nothing. */
    ForPlayer.extend({ type: z.literal("clear") }),
    /** `days` null is permanent. */
    ForPlayer.extend({
        type: z.literal("ban"),
        days: z.number().int().min(1).max(365).nullable(),
    }),
    ForPlayer.extend({ type: z.literal("unban") }),
    /** No challenges or friend requests for `days`, or until lifted when null. */
    ForPlayer.extend({
        type: z.literal("restrict"),
        days: z.number().int().min(1).max(365).nullable(),
    }),
    ForPlayer.extend({ type: z.literal("unrestrict") }),
    ForPlayer.extend({ type: z.literal("reset"), mode: Mode }),
    /** Reverses the rating changes of the player's rated matches since `since` for opponents. */
    ForPlayer.extend({ type: z.literal("refund"), since: IsoTime }),
    z.object({ type: z.literal("void"), matchId: MatchId, reason: Reason }),
    ForPlayer.extend({ type: z.literal("grant"), days: z.number().int().min(1).max(366) }),
]);
export type AdminAction = z.infer<typeof AdminAction>;
export type AdminActionType = AdminAction["type"];

/** Who may take each action. Admins may take them all. */
export const ACTION_ROLES: Record<AdminActionType, readonly StaffRole[]> = {
    warn: ["moderator", "reviewer", "admin"],
    rename: ["moderator", "admin"],
    hold: ["reviewer", "admin"],
    clear: ["reviewer", "admin"],
    ban: ["moderator", "reviewer", "admin"],
    unban: ["moderator", "reviewer", "admin"],
    restrict: ["moderator", "admin"],
    unrestrict: ["moderator", "admin"],
    reset: ["reviewer", "admin"],
    refund: ["reviewer", "admin"],
    void: ["reviewer", "admin"],
    grant: ["support", "admin"],
};

/** What an action changed, for the console's confirmation. */
export const ActionReply = z.object({ action: z.string(), target: z.string(), at: IsoTime });
export type ActionReply = z.infer<typeof ActionReply>;

// Daily schedule

/** `GET /v1/admin/puzzles`: the next 60 days, today first. */
export const ScheduleQuery = z.object({
    from: Day.optional(),
    days: z.coerce.number().int().min(1).max(60).default(60),
});

export const ScheduledDay = z.object({
    day: Day,
    tiles: z.array(z.number().int().positive()).min(2).max(8),
    target: z.number().int().positive(),
    generator: z.number().int().positive(),
    /** False when no row exists yet and the reply shows what the generator would give. */
    scheduled: z.boolean(),
    /** Attempts so far; a day with attempts can't be swapped. */
    plays: z.number().int().nonnegative(),
});
export type ScheduledDay = z.infer<typeof ScheduledDay>;

export const Schedule = z.object({
    launchDay: Day,
    today: Day,
    days: z.array(ScheduledDay),
});
export type Schedule = z.infer<typeof Schedule>;

/** `PUT /v1/admin/puzzles/:day`: the console picks a replacement with the rules package. */
export const PuzzleSwap = z.object({
    tiles: z.array(z.number().int().positive()).min(2).max(8),
    target: z.number().int().positive(),
    generator: z.number().int().positive(),
    reason: Reason,
});
export type PuzzleSwap = z.infer<typeof PuzzleSwap>;

// Queue health

export const QueueHealth = z.object({
    at: IsoTime,
    /** Players searching now, per queue and band, with the wait over the last hour. */
    searching: z.array(
        z.object({
            mode: Mode,
            rated: z.boolean(),
            band: z.number().int().nonnegative(),
            players: z.number().int().nonnegative(),
            waitP50Ms: z.number().nonnegative().nullable(),
            waitP95Ms: z.number().nonnegative().nullable(),
        }),
    ),
    /** Rated games over the last hour and how many were against a ghost or a pace line. */
    share: z.array(
        z.object({
            mode: Mode,
            games: z.number().int().nonnegative(),
            ghost: z.number().int().nonnegative(),
            pace: z.number().int().nonnegative(),
        }),
    ),
    /** Duel objects running now, by Cloudflare location. */
    duels: z.array(z.object({ colo: z.string(), live: z.number().int().nonnegative() })),
});
export type QueueHealth = z.infer<typeof QueueHealth>;

// Config

export const FeatureFlag = z.object({
    name: FlagName,
    on: z.boolean(),
    description: z.string(),
});
export type FeatureFlag = z.infer<typeof FeatureFlag>;

/** `GET /v1/admin/config`: what `GET /v1/config` serves, with the changes that set it. */
export const AdminConfig = z.object({
    maintenance: z
        .object({ until: IsoTime.nullable(), message: z.string().max(280).nullable() })
        .nullable(),
    minProtocol: z.number().int().positive(),
    /** The protocol version the current Worker speaks. */
    protocol: z.number().int().positive(),
    flags: z.array(FeatureFlag),
    history: z.array(Audit),
});
export type AdminConfig = z.infer<typeof AdminConfig>;

export const ConfigChange = z.discriminatedUnion("key", [
    z.object({
        key: z.literal("maintenance"),
        on: z.boolean(),
        until: IsoTime.nullable(),
        message: z.string().trim().max(280).nullable(),
        reason: Reason,
    }),
    z.object({
        key: z.literal("min_protocol"),
        version: z.number().int().positive(),
        reason: Reason,
    }),
    z.object({ key: z.literal("flag"), name: FlagName, on: z.boolean(), reason: Reason }),
]);
export type ConfigChange = z.infer<typeof ConfigChange>;

// Routes

export type AdminRoute = {
    roles: readonly StaffRole[];
    query?: z.ZodType;
    body?: z.ZodType;
    reply: z.ZodType | null;
};

const REVIEW: readonly StaffRole[] = ["reviewer", "admin"];
const REPORTS: readonly StaffRole[] = ["moderator", "reviewer", "admin"];
const ADMIN: readonly StaffRole[] = ["admin"];

/** Every admin route, checked by the Worker and walked by the API tests. */
export const ADMIN_ROUTES = {
    "GET /v1/admin/me": { roles: ALL_ROLES, reply: StaffSelf },
    "GET /v1/admin/players": { roles: ALL_ROLES, query: PlayerSearch, reply: PlayerHits },
    "GET /v1/admin/players/:id": { roles: ALL_ROLES, reply: PlayerFile },
    "GET /v1/admin/matches/:id": { roles: ALL_ROLES, reply: MatchFile },
    "GET /v1/admin/holds": { roles: REVIEW, reply: HoldQueue },
    "POST /v1/admin/holds/:id/assign": { roles: REVIEW, body: Assign, reply: HoldCase },
    "GET /v1/admin/reports": { roles: REPORTS, query: ReportQuery, reply: ReportQueue },
    "POST /v1/admin/reports/:id/assign": { roles: REPORTS, body: Assign, reply: AdminReport },
    "POST /v1/admin/reports/:id/close": { roles: REPORTS, body: ReportClose, reply: AdminReport },
    "POST /v1/admin/actions": { roles: ALL_ROLES, body: AdminAction, reply: ActionReply },
    "GET /v1/admin/puzzles": { roles: ADMIN, query: ScheduleQuery, reply: Schedule },
    "PUT /v1/admin/puzzles/:day": { roles: ADMIN, body: PuzzleSwap, reply: ScheduledDay },
    "GET /v1/admin/queues": { roles: ALL_ROLES, reply: QueueHealth },
    "GET /v1/admin/config": { roles: ADMIN, reply: AdminConfig },
    "PUT /v1/admin/config": { roles: ADMIN, body: ConfigChange, reply: AdminConfig },
} as const satisfies Record<string, AdminRoute>;

export type AdminRouteKey = keyof typeof ADMIN_ROUTES;

export function mayCall(role: StaffRole, key: AdminRouteKey): boolean {
    return (ADMIN_ROUTES[key].roles as readonly StaffRole[]).includes(role);
}

export function mayAct(role: StaffRole, action: AdminActionType): boolean {
    return ACTION_ROLES[action].includes(role);
}
