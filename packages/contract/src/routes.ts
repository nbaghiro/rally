import { z } from "zod";

import {
    DeleteAccount,
    DeleteAccountReply,
    ExportReply,
    Me,
    MePatch,
    SignedUp,
    SignUp,
    UsernameCheck,
    UsernameSuggestion,
} from "./account.ts";
import {
    AppleNative,
    EmailStart,
    EmailVerify,
    GuestSession,
    GuestStart,
    Handoff,
    NeonOtpWebhook,
    Refresh,
    Session,
    SignOut,
    SocialStart,
    Token,
} from "./auth.ts";
import { ServerConfig } from "./config.ts";
import { Daily, DailyClose, DailyOpen, DailyQuery, DailyResult } from "./daily.ts";
import { AttestChallenge, DeviceRegister, DeviceReply } from "./devices.ts";
import { DrillBatch, DrillBatchReply } from "./drills.ts";
import { EventBatch } from "./events.ts";
import { BlockAdd, Blocks, FriendAsk, FriendReply, Friends } from "./friends.ts";
import { Health } from "./health.ts";
import { HistoryPage, HistoryQuery, MatchRecord } from "./history.ts";
import { Leaderboard, LeaderboardQuery } from "./leaderboard.ts";
import { League } from "./league.ts";
import { Lobby, Profile } from "./profile.ts";
import { ProView, RevenueCatWebhook } from "./purchases.ts";
import { AppealAdd, FairPlay, ReportAdd, ReportReply } from "./reports.ts";
import { RoomCreate, RoomCreated } from "./room.ts";

/**
 * Every HTTP route under `/v1`, with the schemas for its query, body and reply. The Worker
 * validates against these and the API tests walk the table, so a route can't drift from its
 * contract. `reply: null` means 204 No Content or a redirect. `auth` says who may call it:
 * `none`, any `player` (a guest JWT is enough), an `account`, or a vendor `webhook` with its own
 * check. Socket upgrades are listed with `socket` and carry their messages in duel.ts, player.ts
 * and room.ts.
 */
export type Route = {
    auth: "none" | "player" | "account" | "webhook";
    query?: z.ZodType;
    body?: z.ZodType;
    reply: z.ZodType | null;
    socket?: true;
};

const Empty = z.object({}).strict();

export const ROUTES = {
    "GET /v1/health": { auth: "none", reply: Health },
    "GET /v1/config": { auth: "none", reply: ServerConfig },

    "POST /v1/auth/email/start": { auth: "none", body: EmailStart, reply: null },
    "POST /v1/auth/email/verify": { auth: "none", body: EmailVerify, reply: Session },
    "GET /v1/auth/google/start": { auth: "none", query: SocialStart, reply: null },
    "GET /v1/auth/apple/start": { auth: "none", query: SocialStart, reply: null },
    "GET /v1/auth/google/callback": { auth: "none", reply: null },
    "GET /v1/auth/apple/callback": { auth: "none", reply: null },
    "POST /v1/auth/apple/native": { auth: "none", body: AppleNative, reply: Session },
    "POST /v1/auth/handoff": { auth: "none", body: Handoff, reply: Session },
    "POST /v1/auth/refresh": { auth: "none", body: Refresh, reply: Token },
    "POST /v1/auth/guest": { auth: "none", body: GuestStart, reply: GuestSession },
    "POST /v1/auth/sign-out": { auth: "none", body: SignOut, reply: null },
    "POST /v1/auth/sign-up": { auth: "account", body: SignUp, reply: SignedUp },
    "POST /v1/auth/neon/webhook": { auth: "webhook", body: NeonOtpWebhook, reply: null },

    "GET /v1/me": { auth: "player", reply: Me },
    "PATCH /v1/me": { auth: "account", body: MePatch, reply: Me },
    "DELETE /v1/me": { auth: "account", body: DeleteAccount, reply: DeleteAccountReply },
    "POST /v1/me/export": { auth: "account", body: Empty, reply: ExportReply },
    "GET /v1/usernames/suggest": { auth: "player", reply: UsernameSuggestion },
    "GET /v1/usernames/:username": { auth: "player", reply: UsernameCheck },

    "GET /v1/lobby": { auth: "player", reply: Lobby },
    "GET /v1/players/me": { auth: "player", reply: Profile },
    "GET /v1/players/:username": { auth: "account", reply: Profile },
    "GET /v1/history": { auth: "player", query: HistoryQuery, reply: HistoryPage },
    "GET /v1/matches/:id": { auth: "player", reply: MatchRecord },

    "GET /v1/daily": { auth: "player", query: DailyQuery, reply: Daily },
    "POST /v1/daily/open": { auth: "player", body: DailyOpen, reply: Daily },
    "POST /v1/daily/close": { auth: "player", body: DailyClose, reply: DailyResult },

    "GET /v1/league": { auth: "account", reply: League },
    "GET /v1/leaderboards/:mode": { auth: "player", query: LeaderboardQuery, reply: Leaderboard },

    "GET /v1/friends": { auth: "account", reply: Friends },
    "POST /v1/friends": { auth: "account", body: FriendAsk, reply: null },
    "POST /v1/friends/:playerId/accept": { auth: "account", body: Empty, reply: FriendReply },
    "DELETE /v1/friends/:playerId": { auth: "account", reply: null },
    "GET /v1/blocks": { auth: "account", reply: Blocks },
    "POST /v1/blocks": { auth: "account", body: BlockAdd, reply: null },
    "DELETE /v1/blocks/:playerId": { auth: "account", reply: null },
    "POST /v1/reports": { auth: "account", body: ReportAdd, reply: ReportReply },
    "GET /v1/fair-play": { auth: "account", reply: FairPlay },
    "POST /v1/fair-play/appeals": { auth: "account", body: AppealAdd, reply: ReportReply },

    "POST /v1/rooms": { auth: "account", body: RoomCreate, reply: RoomCreated },
    "POST /v1/drills": { auth: "player", body: DrillBatch, reply: DrillBatchReply },
    "POST /v1/events": { auth: "player", body: EventBatch, reply: null },
    "POST /v1/devices/challenge": { auth: "player", body: Empty, reply: AttestChallenge },
    "PUT /v1/devices/:id": { auth: "player", body: DeviceRegister, reply: DeviceReply },

    "GET /v1/pro": { auth: "player", reply: ProView },
    "POST /v1/purchases/webhook": { auth: "webhook", body: RevenueCatWebhook, reply: null },

    "GET /v1/live": { auth: "player", reply: null, socket: true },
    "GET /v1/duels/:id": { auth: "player", reply: null, socket: true },
    "GET /v1/rooms/:code": { auth: "account", reply: null, socket: true },
} as const satisfies Record<string, Route>;

export type RouteKey = keyof typeof ROUTES;
