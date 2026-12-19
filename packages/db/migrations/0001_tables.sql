-- Drizzle Kit generated this from src/schema.ts. The two PARTITION BY clauses were added by hand:
-- Drizzle has no way to declare them, and its snapshot only compares columns, so later
-- migrations are unaffected. Partitions themselves come from make_partitions() in 0002_views.
CREATE TYPE "public"."ending" AS ENUM('finished', 'resign', 'forfeit', 'abort', 'void');--> statement-breakpoint
CREATE TYPE "public"."kind" AS ENUM('queue', 'friend', 'room', 'ghost');--> statement-breakpoint
CREATE TYPE "public"."mode" AS ENUM('sprint', 'reach', 'recall');--> statement-breakpoint
CREATE TYPE "public"."sanction" AS ENUM('hold', 'warn', 'rename', 'restrict', 'ban');--> statement-breakpoint
CREATE TABLE "answers" (
	"match_id" uuid NOT NULL,
	"seat" smallint NOT NULL,
	"idx" smallint NOT NULL,
	"template" smallint NOT NULL,
	"ms" integer,
	"wrong" smallint DEFAULT 0 NOT NULL,
	"value" integer,
	CONSTRAINT "answers_match_id_seat_idx_pk" PRIMARY KEY("match_id","seat","idx")
) PARTITION BY RANGE ("match_id");
--> statement-breakpoint
CREATE TABLE "audits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"staff" "citext" NOT NULL,
	"action" text NOT NULL,
	"target" text NOT NULL,
	"reason" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "blocks" (
	"player_id" uuid NOT NULL,
	"blocked_id" uuid NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blocks_player_id_blocked_id_pk" PRIMARY KEY("player_id","blocked_id")
);
--> statement-breakpoint
CREATE TABLE "days" (
	"player_id" uuid NOT NULL,
	"day" date NOT NULL,
	CONSTRAINT "days_player_id_day_pk" PRIMARY KEY("player_id","day")
);
--> statement-breakpoint
CREATE TABLE "devices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"player_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"push_token" text,
	"version" text NOT NULL,
	"integrity" text,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "devices_platform" CHECK ("devices"."platform" in ('ios', 'android', 'web'))
);
--> statement-breakpoint
CREATE TABLE "drills" (
	"id" uuid PRIMARY KEY NOT NULL,
	"player_id" uuid NOT NULL,
	"mode" "mode" NOT NULL,
	"template" smallint,
	"started_at" timestamp with time zone NOT NULL,
	"ms" integer[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "events" (
	"player_id" uuid,
	"name" text NOT NULL,
	"props" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
) PARTITION BY RANGE ("at");
--> statement-breakpoint
CREATE TABLE "friends" (
	"a" uuid NOT NULL,
	"b" uuid NOT NULL,
	"asker" uuid NOT NULL,
	"asked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"accepted_at" timestamp with time zone,
	CONSTRAINT "friends_a_b_pk" PRIMARY KEY("a","b"),
	CONSTRAINT "friends_order" CHECK ("friends"."a" < "friends"."b"),
	CONSTRAINT "friends_asker" CHECK ("friends"."asker" in ("friends"."a", "friends"."b"))
);
--> statement-breakpoint
CREATE TABLE "leagues" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"week" date NOT NULL,
	"tier" smallint NOT NULL,
	"band" smallint NOT NULL,
	CONSTRAINT "leagues_monday" CHECK (extract(isodow from "leagues"."week") = 1)
);
--> statement-breakpoint
CREATE TABLE "matches" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"mode" "mode" NOT NULL,
	"kind" "kind" NOT NULL,
	"rated" boolean NOT NULL,
	"seed" bigint NOT NULL,
	"generator" smallint NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"room" char(6),
	"colo" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone NOT NULL,
	"ending" "ending" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "members" (
	"league_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"move" smallint,
	CONSTRAINT "members_league_id_player_id_pk" PRIMARY KEY("league_id","player_id"),
	CONSTRAINT "members_move" CHECK ("members"."move" in (-1, 0, 1))
);
--> statement-breakpoint
CREATE TABLE "names" (
	"username" "citext" NOT NULL,
	"player_id" uuid NOT NULL,
	"released_at" timestamp with time zone NOT NULL,
	CONSTRAINT "names_username_released_at_pk" PRIMARY KEY("username","released_at")
);
--> statement-breakpoint
CREATE TABLE "outages" (
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	CONSTRAINT "outages_starts_at_pk" PRIMARY KEY("starts_at"),
	CONSTRAINT "outages_order" CHECK ("outages"."ends_at" > "outages"."starts_at")
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" uuid PRIMARY KEY NOT NULL,
	"username" "citext",
	"born" date,
	"country" char(2),
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"signed_up_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "players_username_unique" UNIQUE("username")
);
--> statement-breakpoint
CREATE TABLE "plays" (
	"player_id" uuid NOT NULL,
	"day" date NOT NULL,
	"opened_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	"path" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"five" integer[],
	CONSTRAINT "plays_player_id_day_pk" PRIMARY KEY("player_id","day")
);
--> statement-breakpoint
CREATE TABLE "purchases" (
	"id" text PRIMARY KEY NOT NULL,
	"player_id" uuid NOT NULL,
	"type" text NOT NULL,
	"product" text NOT NULL,
	"store" text NOT NULL,
	"expires_at" timestamp with time zone,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pushes" (
	"player_id" uuid NOT NULL,
	"category" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "puzzles" (
	"day" date PRIMARY KEY NOT NULL,
	"tiles" smallint[] NOT NULL,
	"target" integer NOT NULL,
	"generator" smallint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ratings" (
	"player_id" uuid NOT NULL,
	"mode" "mode" NOT NULL,
	"rating" real NOT NULL,
	"deviation" real NOT NULL,
	"volatility" real NOT NULL,
	"played_at" timestamp with time zone NOT NULL,
	CONSTRAINT "ratings_player_id_mode_pk" PRIMARY KEY("player_id","mode")
);
--> statement-breakpoint
CREATE TABLE "reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reporter_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"match_id" uuid,
	"reason" text NOT NULL,
	"note" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"outcome" text,
	"staff" "citext",
	CONSTRAINT "reports_reason" CHECK ("reports"."reason" in ('cheating', 'username', 'harassment', 'other'))
);
--> statement-breakpoint
CREATE TABLE "sanctions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"player_id" uuid NOT NULL,
	"type" "sanction" NOT NULL,
	"starts_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends_at" timestamp with time zone,
	"reason" text NOT NULL,
	"staff" "citext"
);
--> statement-breakpoint
CREATE TABLE "seats" (
	"match_id" uuid NOT NULL,
	"seat" smallint NOT NULL,
	"player_id" uuid,
	"ghost_match" uuid,
	"ghost_seat" smallint,
	"result" numeric(2, 1),
	"rating" real,
	"deviation" real,
	"rating_after" real,
	"deviation_after" real,
	"volatility_after" real,
	"suspicion" real,
	CONSTRAINT "seats_match_id_seat_pk" PRIMARY KEY("match_id","seat"),
	CONSTRAINT "seats_seat" CHECK ("seats"."seat" between 0 and 7),
	CONSTRAINT "seats_result" CHECK ("seats"."result" in (0, 0.5, 1)),
	CONSTRAINT "seats_ghost" CHECK (("seats"."ghost_match" is null) = ("seats"."ghost_seat" is null) and ("seats"."ghost_match" is null or "seats"."player_id" is null))
);
--> statement-breakpoint
CREATE TABLE "staff" (
	"email" "citext" PRIMARY KEY NOT NULL,
	"role" text NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_role" CHECK ("staff"."role" in ('support', 'moderator', 'reviewer', 'admin'))
);
--> statement-breakpoint
ALTER TABLE "answers" ADD CONSTRAINT "answers_match_id_seat_seats_match_id_seat_fk" FOREIGN KEY ("match_id","seat") REFERENCES "public"."seats"("match_id","seat") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_blocked_id_players_id_fk" FOREIGN KEY ("blocked_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "days" ADD CONSTRAINT "days_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drills" ADD CONSTRAINT "drills_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friends" ADD CONSTRAINT "friends_a_players_id_fk" FOREIGN KEY ("a") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friends" ADD CONSTRAINT "friends_b_players_id_fk" FOREIGN KEY ("b") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_league_id_leagues_id_fk" FOREIGN KEY ("league_id") REFERENCES "public"."leagues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "names" ADD CONSTRAINT "names_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plays" ADD CONSTRAINT "plays_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plays" ADD CONSTRAINT "plays_day_puzzles_day_fk" FOREIGN KEY ("day") REFERENCES "public"."puzzles"("day") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pushes" ADD CONSTRAINT "pushes_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_reporter_id_players_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_subject_id_players_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sanctions" ADD CONSTRAINT "sanctions_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seats" ADD CONSTRAINT "seats_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seats" ADD CONSTRAINT "seats_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seats" ADD CONSTRAINT "seats_ghost_match_ghost_seat_seats_match_id_seat_fk" FOREIGN KEY ("ghost_match","ghost_seat") REFERENCES "public"."seats"("match_id","seat") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audits_target_at_index" ON "audits" USING btree ("target","at");--> statement-breakpoint
CREATE INDEX "blocks_blocked_id_index" ON "blocks" USING btree ("blocked_id");--> statement-breakpoint
CREATE INDEX "devices_player_id_index" ON "devices" USING btree ("player_id");--> statement-breakpoint
CREATE INDEX "drills_player_id_started_at_index" ON "drills" USING btree ("player_id","started_at");--> statement-breakpoint
CREATE INDEX "friends_b_index" ON "friends" USING btree ("b");--> statement-breakpoint
CREATE INDEX "leagues_week_tier_band_index" ON "leagues" USING btree ("week","tier","band");--> statement-breakpoint
CREATE INDEX "matches_room_index" ON "matches" USING btree ("room") WHERE "matches"."room" is not null;--> statement-breakpoint
CREATE INDEX "members_player_id_index" ON "members" USING btree ("player_id");--> statement-breakpoint
CREATE INDEX "names_player_id_index" ON "names" USING btree ("player_id");--> statement-breakpoint
CREATE INDEX "plays_day_index" ON "plays" USING btree ("day");--> statement-breakpoint
CREATE INDEX "purchases_player_id_at_index" ON "purchases" USING btree ("player_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "pushes_player_id_sent_at_index" ON "pushes" USING btree ("player_id","sent_at");--> statement-breakpoint
CREATE INDEX "ratings_mode_rating_index" ON "ratings" USING btree ("mode","rating" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "reports_subject_id_index" ON "reports" USING btree ("subject_id");--> statement-breakpoint
CREATE INDEX "reports_at_index" ON "reports" USING btree ("at") WHERE "reports"."closed_at" is null;--> statement-breakpoint
CREATE INDEX "sanctions_player_id_starts_at_index" ON "sanctions" USING btree ("player_id","starts_at");--> statement-breakpoint
CREATE INDEX "seats_player_id_match_id_index" ON "seats" USING btree ("player_id","match_id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "seats_ghost_match_ghost_seat_index" ON "seats" USING btree ("ghost_match","ghost_seat");