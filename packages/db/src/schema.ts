// The v1 tables from plan.md's Schema section: facts and events only. Anything that can be
// computed from these (scores, counts, streaks, ranks, divisions, XP, standings, Pro and hold
// state) is computed in the rules package or the views in migrations, never stored here.
// `scripts/schema-check.ts` holds this file to that.
import { sql } from "drizzle-orm";
import {
    bigint,
    boolean,
    char,
    check,
    date,
    foreignKey,
    index,
    integer,
    jsonb,
    numeric,
    pgEnum,
    pgTable,
    primaryKey,
    real,
    smallint,
    text,
    timestamp,
    uuid,
} from "drizzle-orm/pg-core";

import { citext } from "./columns.ts";

const at = (name: string) => timestamp(name, { withTimezone: true, mode: "string" });

export const mode = pgEnum("mode", ["sprint", "reach", "recall"]);
export const kind = pgEnum("kind", ["queue", "friend", "room", "ghost"]);
export const ending = pgEnum("ending", ["finished", "resign", "forfeit", "abort", "void"]);
export const sanction = pgEnum("sanction", ["hold", "warn", "rename", "restrict", "ban"]);

// Players

export const players = pgTable("players", {
    id: uuid("id").primaryKey(),
    username: citext("username").unique(),
    born: date("born", { mode: "string" }),
    country: char("country", { length: 2 }),
    timezone: text("timezone").notNull().default("UTC"),
    settings: jsonb("settings").notNull().default({}),
    createdAt: at("created_at").notNull().defaultNow(),
    signedUpAt: at("signed_up_at"),
    deletedAt: at("deleted_at"),
});

const owner = () =>
    uuid("player_id")
        .notNull()
        .references(() => players.id, { onDelete: "cascade" });

export const names = pgTable(
    "names",
    {
        username: citext("username").notNull(),
        playerId: owner(),
        releasedAt: at("released_at").notNull(),
    },
    (t) => [primaryKey({ columns: [t.username, t.releasedAt] }), index().on(t.playerId)],
);

export const devices = pgTable(
    "devices",
    {
        id: uuid("id").primaryKey(),
        playerId: owner(),
        platform: text("platform").notNull(),
        pushToken: text("push_token"),
        version: text("version").notNull(),
        integrity: text("integrity"),
        seenAt: at("seen_at").notNull().defaultNow(),
    },
    (t) => [
        index().on(t.playerId),
        check("devices_platform", sql`${t.platform} in ('ios', 'android', 'web')`),
    ],
);

// Play

export const matches = pgTable(
    "matches",
    {
        id: uuid("id")
            .primaryKey()
            .default(sql`uuidv7()`),
        mode: mode("mode").notNull(),
        kind: kind("kind").notNull(),
        rated: boolean("rated").notNull(),
        seed: bigint("seed", { mode: "number" }).notNull(),
        generator: smallint("generator").notNull(),
        settings: jsonb("settings").notNull().default({}),
        room: char("room", { length: 6 }),
        colo: text("colo").notNull(),
        startedAt: at("started_at").notNull(),
        endedAt: at("ended_at").notNull(),
        ending: ending("ending").notNull(),
    },
    (t) => [
        index()
            .on(t.room)
            .where(sql`${t.room} is not null`),
    ],
);

export const seats = pgTable(
    "seats",
    {
        matchId: uuid("match_id")
            .notNull()
            .references(() => matches.id, { onDelete: "cascade" }),
        seat: smallint("seat").notNull(),
        // Null for a ghost seat, and for a player whose account has been deleted.
        playerId: uuid("player_id").references(() => players.id, { onDelete: "set null" }),
        ghostMatch: uuid("ghost_match"),
        ghostSeat: smallint("ghost_seat"),
        result: numeric("result", { precision: 2, scale: 1, mode: "number" }),
        rating: real("rating"),
        deviation: real("deviation"),
        ratingAfter: real("rating_after"),
        deviationAfter: real("deviation_after"),
        volatilityAfter: real("volatility_after"),
        suspicion: real("suspicion"),
    },
    (t) => [
        primaryKey({ columns: [t.matchId, t.seat] }),
        index().on(t.playerId, t.matchId.desc()),
        index().on(t.ghostMatch, t.ghostSeat),
        foreignKey({
            columns: [t.ghostMatch, t.ghostSeat],
            foreignColumns: [t.matchId, t.seat],
        }),
        check("seats_seat", sql`${t.seat} between 0 and 7`),
        check("seats_result", sql`${t.result} in (0, 0.5, 1)`),
        check(
            "seats_ghost",
            sql`(${t.ghostMatch} is null) = (${t.ghostSeat} is null) and (${t.ghostMatch} is null or ${t.playerId} is null)`,
        ),
    ],
);

// Range-partitioned by month on match_id (uuidv7), in the migration that creates it.
export const answers = pgTable(
    "answers",
    {
        matchId: uuid("match_id").notNull(),
        seat: smallint("seat").notNull(),
        idx: smallint("idx").notNull(),
        template: smallint("template").notNull(),
        ms: integer("ms"),
        wrong: smallint("wrong").notNull().default(0),
        value: integer("value"),
    },
    (t) => [
        primaryKey({ columns: [t.matchId, t.seat, t.idx] }),
        foreignKey({
            columns: [t.matchId, t.seat],
            foreignColumns: [seats.matchId, seats.seat],
        }).onDelete("cascade"),
    ],
);

export const ratings = pgTable(
    "ratings",
    {
        playerId: owner(),
        mode: mode("mode").notNull(),
        rating: real("rating").notNull(),
        deviation: real("deviation").notNull(),
        volatility: real("volatility").notNull(),
        playedAt: at("played_at").notNull(),
    },
    (t) => [primaryKey({ columns: [t.playerId, t.mode] }), index().on(t.mode, t.rating.desc())],
);

// Daily and practice

export const puzzles = pgTable("puzzles", {
    day: date("day", { mode: "string" }).primaryKey(),
    tiles: smallint("tiles").array().notNull(),
    target: integer("target").notNull(),
    generator: smallint("generator").notNull(),
});

export const plays = pgTable(
    "plays",
    {
        playerId: owner(),
        day: date("day", { mode: "string" })
            .notNull()
            .references(() => puzzles.day),
        openedAt: at("opened_at").notNull(),
        closedAt: at("closed_at"),
        path: jsonb("path").notNull().default([]),
        five: integer("five").array(),
    },
    (t) => [primaryKey({ columns: [t.playerId, t.day] }), index().on(t.day)],
);

export const drills = pgTable(
    "drills",
    {
        id: uuid("id").primaryKey(),
        playerId: owner(),
        mode: mode("mode").notNull(),
        template: smallint("template"),
        startedAt: at("started_at").notNull(),
        ms: integer("ms").array().notNull(),
    },
    (t) => [index().on(t.playerId, t.startedAt)],
);

// Progress

export const days = pgTable(
    "days",
    {
        playerId: owner(),
        day: date("day", { mode: "string" }).notNull(),
    },
    (t) => [primaryKey({ columns: [t.playerId, t.day] })],
);

export const outages = pgTable(
    "outages",
    {
        startsAt: at("starts_at").notNull(),
        endsAt: at("ends_at").notNull(),
    },
    (t) => [
        primaryKey({ columns: [t.startsAt] }),
        check("outages_order", sql`${t.endsAt} > ${t.startsAt}`),
    ],
);

export const leagues = pgTable(
    "leagues",
    {
        id: uuid("id")
            .primaryKey()
            .default(sql`gen_random_uuid()`),
        week: date("week", { mode: "string" }).notNull(),
        tier: smallint("tier").notNull(),
        band: smallint("band").notNull(),
    },
    (t) => [
        index().on(t.week, t.tier, t.band),
        check("leagues_monday", sql`extract(isodow from ${t.week}) = 1`),
    ],
);

export const members = pgTable(
    "members",
    {
        leagueId: uuid("league_id")
            .notNull()
            .references(() => leagues.id, { onDelete: "cascade" }),
        playerId: owner(),
        joinedAt: at("joined_at").notNull().defaultNow(),
        move: smallint("move"),
    },
    (t) => [
        primaryKey({ columns: [t.leagueId, t.playerId] }),
        index().on(t.playerId),
        check("members_move", sql`${t.move} in (-1, 0, 1)`),
    ],
);

// Social

export const friends = pgTable(
    "friends",
    {
        a: uuid("a")
            .notNull()
            .references(() => players.id, { onDelete: "cascade" }),
        b: uuid("b")
            .notNull()
            .references(() => players.id, { onDelete: "cascade" }),
        asker: uuid("asker").notNull(),
        askedAt: at("asked_at").notNull().defaultNow(),
        acceptedAt: at("accepted_at"),
    },
    (t) => [
        primaryKey({ columns: [t.a, t.b] }),
        index().on(t.b),
        check("friends_order", sql`${t.a} < ${t.b}`),
        check("friends_asker", sql`${t.asker} in (${t.a}, ${t.b})`),
    ],
);

export const blocks = pgTable(
    "blocks",
    {
        playerId: owner(),
        blockedId: uuid("blocked_id")
            .notNull()
            .references(() => players.id, { onDelete: "cascade" }),
        at: at("at").notNull().defaultNow(),
    },
    (t) => [primaryKey({ columns: [t.playerId, t.blockedId] }), index().on(t.blockedId)],
);

// Money and messages

export const purchases = pgTable(
    "purchases",
    {
        id: text("id").primaryKey(),
        playerId: owner(),
        type: text("type").notNull(),
        product: text("product").notNull(),
        store: text("store").notNull(),
        expiresAt: at("expires_at"),
        at: at("at").notNull(),
    },
    (t) => [index().on(t.playerId, t.at.desc())],
);

export const pushes = pgTable(
    "pushes",
    {
        playerId: owner(),
        category: text("category").notNull(),
        sentAt: at("sent_at").notNull().defaultNow(),
    },
    (t) => [index().on(t.playerId, t.sentAt)],
);

// Safety and operations

export const reports = pgTable(
    "reports",
    {
        id: uuid("id")
            .primaryKey()
            .default(sql`gen_random_uuid()`),
        reporterId: uuid("reporter_id")
            .notNull()
            .references(() => players.id, { onDelete: "cascade" }),
        subjectId: uuid("subject_id")
            .notNull()
            .references(() => players.id, { onDelete: "cascade" }),
        matchId: uuid("match_id").references(() => matches.id, { onDelete: "set null" }),
        reason: text("reason").notNull(),
        note: text("note"),
        at: at("at").notNull().defaultNow(),
        closedAt: at("closed_at"),
        outcome: text("outcome"),
        staff: citext("staff"),
    },
    (t) => [
        index().on(t.subjectId),
        index()
            .on(t.at)
            .where(sql`${t.closedAt} is null`),
        check(
            "reports_reason",
            sql`${t.reason} in ('cheating', 'username', 'harassment', 'other')`,
        ),
    ],
);

export const sanctions = pgTable(
    "sanctions",
    {
        id: uuid("id")
            .primaryKey()
            .default(sql`gen_random_uuid()`),
        playerId: owner(),
        type: sanction("type").notNull(),
        startsAt: at("starts_at").notNull().defaultNow(),
        endsAt: at("ends_at"),
        reason: text("reason").notNull(),
        staff: citext("staff"),
    },
    (t) => [index().on(t.playerId, t.startsAt)],
);

export const staff = pgTable(
    "staff",
    {
        email: citext("email").primaryKey(),
        role: text("role").notNull(),
        addedAt: at("added_at").notNull().defaultNow(),
    },
    (t) => [check("staff_role", sql`${t.role} in ('support', 'moderator', 'reviewer', 'admin')`)],
);

export const audits = pgTable(
    "audits",
    {
        id: uuid("id")
            .primaryKey()
            .default(sql`gen_random_uuid()`),
        staff: citext("staff").notNull(),
        action: text("action").notNull(),
        target: text("target").notNull(),
        reason: text("reason").notNull(),
        data: jsonb("data").notNull().default({}),
        at: at("at").notNull().defaultNow(),
    },
    (t) => [index().on(t.target, t.at)],
);

// Range-partitioned by month on `at`, in the migration that creates it. No foreign key: the
// player id is cleared on deletion by `deletePlayers`, and analytics never block a write.
export const events = pgTable("events", {
    playerId: uuid("player_id"),
    name: text("name").notNull(),
    props: jsonb("props").notNull().default({}),
    at: at("at").notNull().defaultNow(),
});
