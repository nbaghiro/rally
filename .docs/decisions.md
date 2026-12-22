# Decisions

Naib's decisions override `plan.md`, `product.md` and everything else in the repo. Each entry is
dated. Build defaults are the plan's recommendations, used so the build can go ahead; each one
stays a default until Naib confirms or changes it here.

## 18 December 2026: architecture

1. **The live layer runs on Cloudflare Durable Objects:** one object per duel, room, matchmaking
   queue and player, with server-authoritative question generation and answer checking, and
   plain WebSockets to the clients.
2. **Data and sign-in use Neon Postgres and Neon Auth,** set up the way Cellwise, Tondo and
   Linework do it. Supabase, which `multiplayer-backends.md` recommended, is no longer part of
   the plan.
3. **The data model is minimal:** single-word table names, facts and events stored, and anything
   that can be computed from them left out of the tables.

## Build defaults, pending Naib's confirmation

These are the recommendations from `plan.md`'s open decisions. The build follows them until Naib
decides otherwise.

1. **League tiers and rating divisions** (default, pending confirmation). The metals stay with
   rating divisions, and weekly leagues get their own names. The design's "Gold league" copy
   changes to match.
2. **Overall rating** (default, pending confirmation). The fixed 50/30/20 weighting. It is
   computed, not stored, so changing the weights later costs nothing.
3. **Rated friend duels** (default, pending confirmation). Allowed, with a limit of 3 rated games
   per pair per day, enforced by a query over `seats`.
4. **Under-13 players** (default, pending confirmation). Blocked at launch. School accounts come
   later with their own legal work.
5. **Pricing** (default, pending confirmation). Regional prices from day one through the store
   tiers, the yearly plan shown first, and the 7-day trial. The $5.99 and $39.99 figures in
   `product.md` stay working prices until set.
6. **Day boundaries** (default, pending confirmation). Local midnight for the daily and streaks;
   `days` stores the player's local date.
7. **Launch region** (default, pending confirmation). Neon in AWS us-east-2, as in Cellwise and
   Linework, unless the launch markets India first.
8. **Orange as brand and "you"** (default, pending confirmation). Kept, with the blue
   alternative in Settings. The colour tokens in `packages/brand/src/tokens.ts` follow this.
9. **Name** (default, pending confirmation). Rally, with `rally.app` as the site address, the
   bundle id and Android package `app.rally.duels`, and the scheme `rally`. Each is one setting
   (`SITE_URL`, `PUBLIC_SITE_URL`, `EXPO_PUBLIC_SITE_URL` and `RALLY_APP_ID`), so the trademark
   and store-name check can change them without code changes.
10. **Apple sign-in method** (default, pending confirmation). Native if the M0 prototype passes;
    otherwise the web redirect with the handoff, as for Google.
11. **Web player technology** (default, pending confirmation). The Expo web export under `/play`,
    with a small renderer over the rules package as the fallback if the bundle is too heavy.
    Measured on 19 December (see that entry): 2.5 s to Play a duel on fast 4G, so the
    recommendation is to keep the export and not build the fallback.
12. **Email code wording** (default, pending confirmation). The copy follows whatever expiry and
    attempt limits Neon enforces, rather than Rally running its own codes.

## 18 December 2026: build notes from the scaffold

These are choices made while setting up the repo. They don't change the plan.

- **The fakes server is its own app,** `apps/fakes`, a small Hono server on Node at 9509. It
  holds the Apple and Google stand-in pages, the RevenueCat webhook sender and the Expo push
  sink. Keeping it out of the Worker keeps it out of the deployed bundle. The Worker's stand-in
  Neon Auth (`/fake/neon`) stays inside the Worker, as `plan.md` describes.
- **Docker uses its default bridge network.** On this machine Docker's address pools are used up
  by other projects' networks, so Compose couldn't create a `rally_default` network. Both
  services use `network_mode: bridge` and are reached only through their published ports.
- **`local.yaml`'s project label is `duels-tmp`,** the folder's name, because the dev proxy's
  scoped sync needs it to match. The hostnames are still `rally`, `api.rally`, `admin.rally` and
  `mail.rally`. A full sync currently stops on a conflict between two other repos
  (`parley` and `parley-cleanup`), so this repo was synced with `--project duels-tmp`.
- **The Worker's Hyperdrive id in `wrangler.jsonc` is all zeros.** `wrangler dev` uses the
  `localConnectionString` instead; the real id is set at deploy and goes into `setup.md`.
- **The blue alternative is `#1F5BFF`** (deep `#1546D6`, tint `#DDE6FF`). Neither the design nor
  `product.md` gives a value. It keeps at least 3:1 against white for large type and stays apart
  from the hatched ink in lightness, which `tokens.test.ts` checks for both palettes.
- **Fonts are committed as static TTFs** in `packages/brand/fonts`: Kanit's five italic weights
  from Google Fonts, and Manrope cut at 400 to 800 from the variable font by
  `instance-fonts.py`. `pnpm brand` copies them to the app and the site. JetBrains Mono, which the
  design uses for small labels, wasn't embedded then (it was on 20 December).
- **Wrangler's usage metrics are off** (`send_metrics: false`), so local development sends
  nothing to Cloudflare.
- **The site's dev script passes `--ignore-lock`.** Astro 7 moves `astro dev` into the background
  when it detects an agent, which would make `pnpm dev` think the site had stopped. With the flag
  it stays in the foreground; `strictPort` still refuses a second server on 9500.

## 18 December 2026: spikes answered on this machine

These answer `plan.md`'s spike questions as far as a laptop can. Every number below comes from
one MacBook with an Apple M4 Pro on macOS 26.3.1, running workerd through `wrangler dev` 4.176.0,
Docker Postgres 18 and the bots on the same machine while other builds were running. They show
behaviour, not production latency or cost. The checks that need Cloudflare, Neon or Apple are
scripted and listed at the end with the command that runs each.

The spike code lives in `apps/spike`, a throwaway Worker (`rally-spike`, port 9512, inspector
9513) kept apart from the real Worker so none of it reaches the deployed bundle. `pnpm spike`
starts it; each script's `--dry-run` starts it if nothing answers on 9512 and stops only what it
started.

**Does a pending end alarm keep a duel object from hibernating? Locally, no.** `PlainDuel` and
`AlarmDuel` differ only in the alarm the second one sets 90 seconds ahead when a duel starts.
Each counts its constructions in storage, so a count above one means workerd evicted the object
and rebuilt it while both hibernatable sockets stayed open.
`pnpm spike:hibernation --dry-run --duels 1000 --parallel 50 --gaps 8000,9000,10000,11000,12000,30000 --per-gap 6`:

- 1,000 short duels per class (20 answers each, about 3.6 s per duel) all finished, and no object
  was evicted during play. Answer round trips through the object were p50 16 ms and p95 402 ms
  for `PlainDuel`, p50 10 ms and p95 356 ms for `AlarmDuel`, with 50 duels (100 sockets) at a
  time on one laptop. An earlier run of 100 duels per class, 25 at a time, gave p50 2 to 2.5 ms
  and p95 5 to 8 ms, so the tail comes from this machine's load rather than the object.
- With both bots silent after the third answer, 6 duels per class per gap: no evictions at 8 s or
  9 s of idle, and every object evicted at 10, 11, 12 and 30 s, in both classes. Local workerd
  evicts an idle object with hibernatable sockets after about 10 seconds whether or not an alarm
  is pending. In 4 more `AlarmDuel`s with a 15-second limit and a 25-second silence, every object
  was evicted and its alarm then fired on the rebuilt object and ended the duel.
- After an eviction, the first answer took p50 2 to 83 ms depending on the gap (up to 12 samples
  each), against 1 to 11 ms for ordinary answers in the same runs.

This is Miniflare's behaviour, labelled as local. Cloudflare's billing rule ("alarms ... prevent
hibernation") may differ in production, and only billed GB-seconds settle the cost question.
Since a live duel exchanges messages every second or two, it rarely idles for 10 seconds anyway;
the difference matters for the minute after the last message. The real `Duel` will set its end
alarm as planned, delete its storage at the end, and close the sockets as soon as a result is
written, which keeps the alarm's window short either way. The script's stand-in analytics
(`GB-s` from local wall clocks) only prove the query and parsing; they aren't a cost estimate.

**Hyperdrive from inside a Durable Object: works locally.** `Probe` runs the match-write shape
from an object, one transaction that creates a temporary table and sends the same
`insert ... on conflict do nothing` twice, so the second must write nothing. It did, in every run.
Through the local Hyperdrive binding with `pg` (a fresh connection per transaction, since local
Hyperdrive doesn't pool), three runs of 200 transactions gave p50 15 to 18 ms, p95 41 to 56 ms
and a worst case of 101 ms. Neon through a real Hyperdrive config is still to measure.

**The database seam takes both drivers.** `packages/db/src/driver.ts` gives the Worker one
`Driver` with `query` and `transaction(statements)`: `pgDriver` (Hyperdrive with `pg`, the
default) and `httpDriver` (`@neondatabase/serverless` 1.2.2 over HTTP, the fallback plan.md
names). Because the HTTP driver can't hold a transaction open across round trips, writes are
shaped as a batch of statements run as one transaction, never as an interactive transaction;
the match write already fits that. `DATABASE_DRIVER` (`pg` or `http`) and `NEON_HTTP_URL` choose
it in the Worker's config, which refuses `http` without the pooled string.
`neon-http-stand-in.ts` speaks the HTTP driver's request and reply shapes over local Postgres, so
the HTTP path runs in tests and in the spike without Neon. `driver.db.test.ts` runs the same
conflict and rollback tests through both. From the object, the HTTP path over that stand-in took
p50 9 to 13 ms; that measures the shim, not Neon.

**`@neon/auth/server` under `nodejs_compat`: it imports and runs in workerd, but the proxy uses
fetch.** Version 0.8.2, as in Cellwise and Tondo, loaded in the spike Worker, signed in by email
code against the stand-in, set its session cookie and read the session. Its server API returns
only the response body and the cookies it parses, never the response headers, so the
`set-auth-jwt` header that `plan.md` relies on can't reach the caller through it (read in
`dist/server.js` and confirmed by the spike's `/auth/sdk`). So the Worker's auth proxy calls Neon
Auth's HTTP endpoints with `fetch` (`/email-otp/send-verification-otp`, `/sign-in/email-otp`,
`/sign-in/social`, `/get-session`, `/sign-out`, `/delete-user`, `/.well-known/jwks.json`), which
is plan.md's fallback and is also what the SDK does underneath. The SDK isn't a Worker dependency.

**jose verifies EdDSA tokens through a key rotation, in workerd and on Node.**
`apps/spike/src/rotation.ts` (tested in `rotation.test.ts`) signs Ed25519 tokens and verifies them
with `createRemoteJWKSet` over an in-memory JWKS. The first token fetched the set once; later
tokens used the cache; a wrong issuer and an expired token were refused without a fetch; a token
from a newly published key triggered one refetch and verified; the old key kept verifying while
cached; a token from an unpublished key was refused after one refetch, and the old key was refused
once that refetch had dropped it. Verification took 0.09 ms per token on Node (200 rounds). The
spike sets `cooldownDuration` to 0 to see each refetch; the Worker keeps jose's 30-second default,
which bounds how often tokens with unknown `kid`s can make it fetch the set.

**Apple sign-in: web redirect with the handoff by default, native behind a setting.** Native
`signIn.social` with an `idToken` can't be settled without Neon and a real Apple token, so
build default 10 resolves to the fallback for now. The Worker's `APPLE_SIGN_IN` setting is
`redirect` unless set to `native`, which is turned on only after `pnpm spike:neon` passes the
Apple check against the `dev` branch. Both paths keep Apple's refresh token for revocation.

**Session length, OTP sign-up and the JWT's lifetime** are answered only by the stand-in so far
(7 days, a code creates the user, 15 minutes), which copies what `plan.md` expects. The real values
come from the Neon run below, and the copy in `product.md` 1.4 follows them.

**India latency.** `scripts/spike-latency.ts` runs bot duels against the spike Worker and
records answer round trips through the object, edge pings the object never sees, the colo each
request entered at and the colo each object ran in (asked from the object only on staging). Its
dry run (10 duels, 360 answers) gave p50 2 ms locally, which says only that the script works.

### Checks still waiting on a vendor

None of these have run. Each needs Naib's go-ahead because it deploys or signs in to a real
service, and none use another project's keys.

1. **Deploy the spike Worker to staging once** (needs a Cloudflare account, the Neon `dev` branch
   and a Hyperdrive config pointing at its direct connection string). From `apps/spike`:
   `pnpm exec wrangler hyperdrive create rally-spike-dev --connection-string="<dev direct string>"`,
   put the id in `env.staging.hyperdrive` in `wrangler.jsonc`, then
   `pnpm exec wrangler secret put NEON_HTTP_URL --env staging` (the pooled string) and
   `pnpm exec wrangler deploy --env staging`. Delete it afterwards with
   `pnpm exec wrangler delete --env staging`.
2. **Billed GB-seconds with and without the alarm:**
   `CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… pnpm spike:hibernation --url "$SPIKE_URL"`
   (1,000 duels per class, then the idle-gap sweep, then Cloudflare's analytics after five
   minutes; the token needs Account Analytics read).
3. **Neon Auth and Neon from an object:**
   `NEON_AUTH_BASE_URL=… NEON_SMOKE_EMAIL=… NEON_SMOKE_ORIGIN=… SPIKE_URL=… pnpm spike:neon`
   (asks for the emailed code unless `NEON_SMOKE_OTP` is set). It reports whether a code creates
   the user, `set-auth-jwt` on `get-session` by bearer or cookie, JWKS verification, the session
   length and the JWT's lifetime, the Hyperdrive and HTTP transactions from an object, and
   whether `delete-user` works.
4. **Native Apple sign-in:** the same command with `APPLE_ID_TOKEN` and `APPLE_ID_NONCE` taken from
   Sign in with Apple in a development build on "Shared iPhone 17 Pro". It needs the Apple
   Developer team, the bundle id and the native sign-in button, so it runs when the sign-in
   screens are built.
5. **Latency from India:** on a machine in India,
   `pnpm spike:latency --url "$SPIKE_URL" --duels 50`. It writes the round trips and colos to
   `.tmp/spike/` for this file.
6. **A sandbox purchase and refund on each store:** with a RevenueCat project whose webhook
   points at a Worker with stand-ins off, `PURCHASE_WORKER_URL=… PURCHASE_EMAIL=… pnpm
   e2e:purchase --store app_store` (then `play_store`). It signs in to the account by emailed
   code, then waits while you buy Pro in a development build with the store's sandbox tester and
   then refund it, and reads `GET /v1/pro` after each. It needs `EXPO_PUBLIC_REVENUECAT_IOS_KEY`
   and `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` in the build, `REVENUECAT_WEBHOOK_AUTH` on the
   Worker, and sandbox testers in App Store Connect and Play Console. `pnpm e2e:purchase
   --dry-run` runs the same steps against the stand-ins on the test stack, through the fakes'
   RevenueCat, for both stores.

## 18 December 2026: rating and progress rules

These are choices made while writing `packages/rules`. Each is a build default until Naib
confirms or changes it.

- **League tier names** (default, pending confirmation). Club, County, Regional, National,
  Masters and Champions, lowest first. Six tiers line up with the six rating divisions, so a new
  player's first tier is their Sprint division's place on the ladder. The names live in
  `leagues.ts`, so renaming them is one change.
- **Timezone bands.** Nine bands of 3 hours from UTC−12 to UTC+14. Each band's week runs on a
  fixed reference offset (UTC−11, −8, −5, −2, +1, +4, +7, +10, +13), so daylight saving never
  moves the settlement time.
- **Small league groups.** When a group is too small for both the top 7 and the bottom 5,
  promotion wins, and only the places below 7th go down. A group of 10 sends 7 up and 3 down.
- **Travel and streaks.** A date skipped only by moving east doesn't count as missed. The rule
  compares the real time between the end of one played date and the start of the next, which
  needs the timezone each day was played in. `days` doesn't store it yet, so without it the
  player's current timezone is used and only the outage and freeze rules apply.
- **Aborts.** The third abort in 24 hours and every one after it counts as a loss and holds the
  player out of the queue for 5 minutes from that abort.
- **Ghost volatility.** A ghost duel halves the change in volatility as well as in rating and
  deviation.
- **Purchase types.** The RevenueCat webhook stores events as `trial`, `initial_purchase`,
  `renewal`, `product_change`, `uncancellation`, `cancellation`, `billing_issue` (with the end of
  the grace period as `expires_at`), `expiration` and `refund`, which is what `pro.ts` reads.

## 18 December 2026: contract and the cross-runtime smoke test

Choices made while writing `packages/contract` and the shared rules smoke test. They don't
change the plan.

- **Matchmaking travels on the Player socket.** Clients never open a socket to `Queue`. They send
  `search`, `cancel` and `acceptGhost` to their `Player` object, which holds the ticket in the
  queue and relays the queue's answers (`searching`, `ghostOffer`, `paceOffer`, `searchStopped`,
  `matched`). `queue.ts` holds those messages and the calls between the two objects.
- **Times.** Socket messages use server-clock epoch milliseconds, because clients sync to the
  server and schedule against those numbers. HTTP bodies use ISO 8601 times.
- **One routes table.** `routes.ts` lists every `/v1` route with its query, body and reply
  schemas and who may call it (`none`, any `player` including guests, an `account`, or a
  `webhook`). The Worker validates against it and the API tests can walk it. The paths follow
  `plan.md`'s Worker section and `product.md`; a few names are mine, such as `GET /v1/lobby`
  (everything the lobby draws in one request), `GET /v1/config` (minimum protocol and
  maintenance) and `PUT /v1/devices/:id`.
- **The Neon `send.otp` webhook body** (`event_type`, and `data` with `email`, `otp` and `type`)
  is written from Neon's description of the event and hasn't been checked against a real
  delivery. The schema keeps unknown fields so a difference shows up in the logs; the Neon smoke
  run in M3 should confirm it.
- **RevenueCat refunds.** RevenueCat has no refund event: a refund arrives as `CANCELLATION` with
  `cancel_reason: "CUSTOMER_SUPPORT"`. The webhook schema accepts any event type so unknown ones
  can be acknowledged, and the fake on 9509 now sends refunds that way. The Worker stores them as
  `refund` for `pro.ts`.
- **The Workers test integration is `@cloudflare/vitest-plugin`.** `@cloudflare/vitest-pool-workers`
  was renamed, and its last release (0.23.0) needs Vitest 4. `@cloudflare/vitest-plugin` 1.13
  works with the catalogue's Vitest 5, so the Worker keeps one Vitest version. Its tests run in
  two projects: `node` for plain TypeScript and `workerd` for `*.workerd.test.ts`, which load the
  Worker's own `wrangler.jsonc`. The `Duel`, `Queue` and `Room` object tests can use the same
  project.
- **The app's smoke test runs under `jest-expo` on Node.** It checks that the rules package
  resolves and transforms through the app's Babel preset and module resolution, and gives the
  same output. It doesn't run on Hermes; a check on the device would need a test screen in a
  development build.
- **Timezone data differs between runtimes.** The first workerd run disagreed with Node about
  `America/Vancouver` on 18 December 2026: workerd (`@cloudflare/vitest-plugin` 1.13, Miniflare
  5.20261216) puts it at UTC−7 all winter, and Node 26.10 (tzdata 2026a) at UTC−8. Node's database
  still has standard time for British Columbia this winter, so workerd's must be a newer release
  with a rule change there; I haven't confirmed which tzdata release workerd ships. Local
  dates for streaks, leagues and the daily come from these databases, so the server's answer
  is the one that counts: the `days` row and league bands are computed in the Worker, and the
  app should show what the server returns rather than recomputing local dates for those. The
  smoke test now uses zones whose rules weren't changing, so it tests the rules rather than
  tzdata versions.

## 18 December 2026: the database package

Choices made while writing `packages/db`. None of them adds a table or a stored derived value.

- **Facts in Drizzle, views in SQL.** `schema.ts` declares the 23 tables and Drizzle Kit
  generates `0001_tables.sql` from it. Two clauses in that file are added by hand, the
  `PARTITION BY RANGE` on `answers` (by `match_id`) and on `events` (by `at`), because Drizzle
  can't declare them; its snapshot only compares columns, so later migrations are unaffected.
  Everything Drizzle can't express is in the custom migration `0002_views.sql`: the partition
  functions, the guard function and every view.
- **Partitions by month.** `make_partitions(month)` creates `answers_YYYY_MM` and
  `events_YYYY_MM`; the migration makes three months back and three ahead, and the monthly job
  calls it for the month after next. `answers` bounds come from `uuidv7_floor(time)`, the lowest
  uuidv7 for a moment, so a time range becomes a match id range and prunes partitions.
  `drop_partitions(parent, before)` drops whole months for the retention jobs.
- **Views.** `scores`, `games` (rated games and peak per mode), `rivals` (head-to-head),
  `usuals` ("your usual" over the last 50 answers per template), `pro`, `holds`, `aborts` and
  `boards` (leaderboards with `rank()`, global and per country) are plain views. `ghosts` and
  `floors` are materialized views with unique indexes so the jobs can refresh them
  concurrently. The floor is the 1st percentile of right-first-time answers by players rated
  1600 or more in the last 90 days, with at least 100 answers per template; both numbers are
  mine. `displayed_deviation()` mirrors the rules' idle growth so SQL and TypeScript agree on
  who is provisional.
- **One way to count a score.** Every mode writes `answers.ms` only on an answer or round that
  counts: a correct Sprint answer, a survived Recall round, and a Reach round the seat took
  (by the exact solve or the closest tile, so both seats of a shared round get it). `scores` is
  then the count of non-null `ms` for every mode. In Reach `ms` is the time the winning tile was
  reached, and `value` stays the best tile.
- **An aborted match stores only the aborting seat.** `ending = abort` can't say who left, and
  the other player didn't play, so the `Duel` writes the match with the seat of the player who
  aborted. The `aborts` view and the cooldown count those seats.
- **The match write is a batch, not an interactive transaction.** The HTTP fallback can't hold
  a transaction open, so `matchWrite` returns statements that are each safe to repeat: inserts
  with `on conflict do nothing`, and a `ratings` upsert that never moves a rating back past a
  later `played_at`. `Duel` reads both ratings at the end of the match and computes Glicko-2
  from those; one live duel per player means nothing else changes them in between. Guards that
  must stop a batch call `expect(condition, message)`, which raises and rolls it back.
- **Rating resets and refunds** are audit entries with action `rating.reset` or
  `rating.refund` and the new `mode`, `rating`, `deviation` and `volatility` in `data`, written in
  the same batch as the `ratings` row. `pnpm db:rebuild-ratings` takes the later of the last rated
  seat and the last such entry per player and mode, reports any difference, and with `--write`
  replaces the table. A void sets `ending` only; the views that count results skip voids.
- **Deleted players.** Deletion removes the player row, and the foreign keys do the rest: owned
  rows cascade, `seats.player_id` becomes null so opponents' history shows "Deleted player", and
  the ghost pool drops the runs at its next refresh. `events` has no foreign key, so
  `deletePlayers` clears its player ids explicitly.
- **The guest merge** moves the guest's seats, drills, devices, purchases, pushes, sanctions,
  reports, events, dailies and streak days to the account, keeping the account's own row where
  both have one for the same day or mode, then deletes the guest. Only for a new account does
  the guest's first ghost duel become a rated Sprint game at the ghost weight the Worker
  computes; an existing account's rating is left alone.
- **Demo data.** `pnpm db:seed` (in `scripts/seed.ts`, because it uses the rules package) plays
  60 days of rated duels per mode with the real generators and Glicko-2, starting each player
  from a `rating.reset` so `rebuild-ratings` agrees with the result. The demo accounts in
  `packages/db/src/demo.ts` use `.test` addresses, which the stand-in auth can sign in. It
  refuses any database that isn't local unless given `--allow-remote`.
- **`pnpm check:schema`** (`scripts/schema-check.ts`, part of `pnpm check`) reads the migrations
  and `schema.ts`. It fails on a table outside plan.md's 23, a missing one, a name that isn't a
  single lowercase word, a column whose name says it holds a derived value, or a disagreement
  between Drizzle and the SQL. The four kept values are the `ratings` cache, `seats.result` with
  the rating facts at match time, `answers.template` and `members.move`.

## 18 December 2026: the Worker and the live layer

- **Every match stores its band in `settings.band`.** Sprint, Reach and Recall streams depend on
  the difficulty band as well as the seed, so a ghost or a replay rebuilds the same questions
  from the stored band. Seeded matches without one fall back to the mean of the seat ratings.
- **Clients report their round trip in `Ping.rtt`.** Only the client can time it, and the
  server uses it, capped at 1 second, as slack when it checks a client's elapsed time against
  its own view and in the latency rule for close finishes.
- **The dev clock is an offset in the Worker's module.** `POST /v1/dev/clock` moves it, and
  objects convert their timer times back to real time when they set an alarm. Locally the
  Worker and its objects share one isolate, so one offset covers both. Like the job trigger, it
  is refused unless stand-ins are on.
- **Ratings are read before the write, not locked inside it.** This follows the batch decision
  above: `Duel` reads both rating cards, computes Glicko-2 and sends one idempotent batch.
  While Postgres is unreachable the result goes out without the rating figures, the write is
  retried after 1, 5 and 30 seconds and then every 5 minutes for 24 hours, and `saved` follows
  once it lands.
- **A third abort in 24 hours is a rated loss.** The aborting seat is rated as a loss against
  the opponent, and the opponent's rating doesn't change. Earlier aborts store only the aborting
  seat, as before.
- **A ghost seat plays from its recorded answers.** A recorded miss is played back 4 seconds
  after its question appeared, and a Reach round without a recorded time at 60% of the round.
  The ghost is rated at its recorded rating and deviation with half weight, and the recorded
  player's rating is never touched.
- **Object tests run in workerd against a throwaway database.** `vitest.objects.ts` makes a
  migrated database with a ghost pool on the `TEST_DATABASE_URL` server and hands it to the
  Hyperdrive binding. `pg` reaches its Workers socket through an alias, because the test
  runner's module fallback skips the `workerd` export condition.


## 18 December 2026: accounts

Choices made while building sign-in, sign-up, deletion and devices. None of them adds a table or
a stored derived value.

- **The `send.otp` webhook follows Neon's reference, not the earlier guess.** The body is an
  envelope (`event_id`, `event_type`, `timestamp`, `user`) with the code in
  `event_data.otp_code`, and the signature is a detached Ed25519 JWS in
  `Neon-Better-Auth-Signature` over `timestamp.base64url(body)`, with the key named by
  `Neon-Better-Auth-Signature-Kid` in the same JWKS as the session JWTs. The Worker refuses
  deliveries older than 5 minutes, answers 500 when the email can't be sent so Neon retries, and
  passes the event id to Resend as the idempotency key so a retry sends one email. The contract
  in `auth.ts` changed to match. A real delivery still hasn't been seen; `pnpm spike:neon` with
  `NEON_SMOKE_WORKER_URL` checks it end to end.
- **The sign-in email states Neon's expiry.** It reads the minutes from `event_data.expires_at`
  instead of repeating `product.md`'s "15 minutes, five attempts", which follows build default
  12. The stand-in uses Better Auth's defaults: 5 minutes and five attempts.
- **The profile comes after the first sign-in.** Email, Google and Apple each end with a Neon
  session. If the account has no profile yet, the reply says `needsProfile`, and
  `POST /v1/auth/sign-up` takes the birth month, the username, the timezone and the guest JWT.
  The guest merge happens there, in the same transaction as the player row, so an under-13 who
  is refused never takes the guest's rows. Signing in to an account that already has a profile
  merges the guest at sign-in, without touching that account's rating.
- **An under-13 sign-up removes the identity it made.** The Worker calls Neon's `delete-user`
  with the brand-new session (fresh enough for Better Auth), falling back to
  `delete from neon_auth."user"`, and answers `age_blocked`. The device flag that stops an
  immediate retry belongs to the app.
- **Age counts from the end of the birth month.** Only year and month are asked, so a player
  born in December 2013 counts as 13 from January 2027. This never lets a 12-year-old in; at
  most it delays a 13-year-old by a month. The rule is in `packages/rules/src/age.ts`.
- **Teen defaults are written at sign-up.** 13 to 17-year-olds get challenges from friends only
  and aren't findable by username. Under 16, `PATCH /v1/me` refuses changes to those two
  settings; from 16 they are theirs to change.
- **Usernames.** `packages/rules/src/usernames.ts` holds the shape, the reserved words and the
  word filter, so the app can check as the player types. Blocked words are matched after reading
  digits as letters, dropping dots and underscores and collapsing repeated letters; a short list
  of words common inside ordinary names only counts as a whole name or a whole part. A blocked
  name answers `username_invalid`, a reserved one `username_reserved`, and a taken or held one
  `username_taken` with three free suggestions. The hold and the change limit come from `names`.
- **Short-lived secrets live in the `Player` object.** The 60-second handoff code
  (`<player id>.<random>`), App Attest challenges (5 minutes) and Apple refresh tokens from
  native sign-in are kept in that player's object storage, which needs no table. The handoff is
  taken once.
- **Apple tokens for revocation.** Native sign-in sends Apple's authorization code with the
  idToken, and the Worker swaps it for a refresh token (client id: the bundle id) and keeps it in
  the `Player` object. Redirect sign-ins leave the token with Neon in `neon_auth.account`
  (client id: the Services ID), which the deletion job reads. Neon doesn't document that table's
  columns, so the query reads their names from the catalogue and accepts camel or snake case;
  the smoke run reports which the branch uses.
- **Deletion.** `DELETE /v1/me` sets `deleted_at`, signs the account out everywhere through
  Neon's `revoke-sessions` and closes its socket. Signing back in within 30 days clears it. The
  nightly job then deletes our rows, revokes each Apple refresh token, removes the Neon user and
  clears the `Player` object. It removes the Neon user with
  `delete from neon_auth."user"` rather than `delete-user`, because a job has no fresh session.
  With the stand-ins on there is no such table, so the stand-in hands the job a fresh session and
  the job calls the stand-in's `delete-user`; the address then signs in as a new user, as it
  would on Neon (18 Dec 2026).
  Failed vendor calls are counted in the job's steps.
- **Integrity verdicts are `passed` or `failed`.** `devices.integrity` stores the contract's
  verdict, and `Duel` treats `passed` as attested. A vendor error answers `unavailable` and
  leaves the stored verdict as it was. App Attest is checked in the Worker (CBOR, the chain to
  Apple's App Attestation root, the nonce, the key id, the app id hash, the counter and the
  environment from `APP_ATTEST_ENVIRONMENT`); Play Integrity is decoded by Google's API with a
  service account. Neither has run against a real device yet, and the Play check doesn't yet bind
  the token to a server nonce.
- **Country changes aren't limited yet.** `product.md` allows one change every 30 days, but no
  fact records when the country changed, so `countryChangeAt` is always null for now. Adding an
  audit entry on each change would give the fact without a new column.
- **The stand-in auth is closer to Neon.** It serves the same endpoints the proxy calls, signs
  session tokens instead of storing them (so local sessions outlive a restart), gives demo
  addresses their fixed ids and other addresses an id derived from the address, delivers a
  signed `send.otp` webhook to the Worker's own handler, and runs Google and Apple through the
  pages on the fakes server. The object tests start the fakes on 19509.

## 18 December 2026: sign-in on the phones and the web player

Choices made while building the sign-in screens and the checks that run them. None of them adds a
table or a stored derived value.

- **A web redirect sign-in lands on the Worker's own origin.** `to=web` used to send the handoff
  to `SITE_URL/play/auth`. The web player is served by the Worker under `/play`, so the callback
  now lands on `/play/auth` on the origin the sign-in started from. That is the same address in
  production and also works on the test stack.
- **The web player calls its own origin; the phones call `EXPO_PUBLIC_API_URL`.** Expo web
  under Metro on 9504 therefore can't sign in; the sign-in suite uses the exported player served
  by the Worker.
- **Apple is offered on iPhone and the web only**, as `product.md` 1.4 says. Android shows
  Google and email; the Android run of the Apple flow checks the button isn't there.
- **The app signs in with Apple by redirect.** That follows build default 10 and the spike
  result. The Worker's native route stays behind `APPLE_SIGN_IN=native`; the app doesn't call it
  yet, because that needs `expo-apple-authentication` and the Apple team, and waits on the Neon
  check of `signIn.social` with an `idToken`.
- **Until M4 the signed-in home is the account screen**: the username, the email and Sign out.
  The welcome screen offers "Create an account" and "I have an account" until the guest duel
  exists to put behind "Play a duel".
- **A failed age gate holds this device for 24 hours**, through a flag in the secure store.
  `product.md` 1.4 asks for a flag that stops an immediate retry without giving a length.
- **The profile step has "Sign in with another account"**, so a player who signed in with the
  wrong method isn't stuck before choosing a username.
- **`pnpm e2e:signin`** runs `02-sign-in-email`, `03-sign-in-google` and `04-sign-in-apple` on
  "Shared iPhone 17 Pro" and `Linework_Pixel`, then `e2e/web/sign-in.e2e.ts` in Chrome.
  `--dry-run` uses the stand-ins: it starts the dev Worker, the fakes and Metro if they aren't
  running, rebuilds `/play`, starts the test stack (`pnpm stack`: a fresh database, the fakes on
  19509, the Worker on 19501), reads codes from Mailpit through the fakes' `/mail/code`, and
  stops only what it started. Without `--dry-run` it expects Workers set up against the Neon
  `dev` branch with stand-ins off, makes addresses from `SIGNIN_EMAIL`, asks for each emailed
  code at the terminal (served to the flows on 9514), and waits up to five minutes for a person
  to finish Google's and Apple's own pages. That run hasn't happened; it needs the branch.
- **Development builds and Maestro.** The flows open the development build on Metro with the
  `exp+rally://expo-development-client` link, connect by hand if the launcher ignores it (seen
  on Android), and close the developer menu it can show on a first launch. A session left in the
  iOS keychain from an earlier run is signed out first, because clearing app state doesn't clear
  the keychain and the shared simulator's keychain is never reset.

## 18 December 2026: the app kit and shell

- **One kit file.** The buttons, fields, notices, pages and mark that sign-in used are folded
  into `ui.tsx` with the rest of the primitives, so a screen imports its building blocks from
  one place. `motion.tsx` holds every animation.
- **The hatch is drawn as SVG polygons.** The design's `repeating-linear-gradient(-62deg, ...)`
  (7 of ink, 3 of lighter ink) becomes one parallelogram per band per period, sized from the
  box's layout, drawn by `Stripes` (geometry in `apps/app/src/stripes.ts`). A rotated pattern
  tile, the first version, rendered as a sawtooth on iOS. Moving stripes (the searching plate,
  the lobby card) slide by one horizontal period and loop.
- **Labels for opponents.** Live opponents carry LIVE on the hatch, ghosts GHOST in a dashed
  outline and pace lines PACE in a solid outline, on plates, the scoreboard and the badges, so
  the kind of opponent never rests on colour.
- **The mono labels are JetBrains Mono** (400 and 500), as the design sets them, since
  20 December (see that entry). They were Manrope before.
- **Sounds are synthesised** by `packages/brand/src/sounds.ts` and written to
  `apps/app/assets/sounds` by `pnpm brand`: short tones, no samples, so there's nothing to
  license. Each plays at 60% volume, mixes with music and follows the silent switch.
- **Signed in or a guest, the phones open on the lobby tabs.** The web player in v1 stays as it
  was: the welcome screen, or the account page when signed in. Everything outside the guest duel,
  practice, sign-in and `/dev` shows "This part of Rally is in the app" on the web
  (`web-player.ts`). The sign-out in the Maestro flows now goes You, Settings, Account.
- **The web dev server calls the API's address.** Expo web on 9504 is another origin than the
  Worker, so in development builds the web player uses `EXPO_PUBLIC_API_URL`, and the Worker
  answers cross-origin requests from 9504 only while the stand-ins are on. The exported player
  under `/play` still calls its own origin. This replaces the earlier note that Expo web on 9504
  can't sign in.
- **Purchases have three layers.** RevenueCat when a store key is set, a development stub that
  sends the webhook through the fakes, and "unavailable" (the web player, or a build with
  neither). Pro is always read back from `GET /v1/pro`.
- **Device registration runs once per launch per player**, with App Attest or Play Integrity
  evidence until the Worker has a verdict. Simulators, emulators and the web send none.
- **Push permission is never asked at launch.** `askForPush` takes the moment it's for (a
  streak reminder turned on, the first challenge sent) and asks once. Development builds without
  an EAS project register `ExponentPushToken[dev-<install id>]`, which the fakes' push sink takes.

## 19 December 2026: the M4 gate

Fixes and measurements from the first M4 acceptance run. None of them adds a table or a stored
derived value.

- **The lobby, profile and history routes exist.** The app already called `GET /v1/config`,
  `/v1/lobby`, `/v1/players/me`, `/v1/history`, `/v1/matches/:id`, `/v1/pro` and
  `POST /v1/events`, and the Worker answered 404, so a new account's lobby said its ratings
  couldn't be loaded and matchmaking fell back to "1200?". Each now follows the contract and
  computes its numbers on read: ratings, the "?" rule and divisions from `ratings` and `seats`,
  the streak from `days` and `outages`, XP and the level from the activity facts, and the league
  place from this week's group, all with the rules package. `GET /v1/players/:username` and the
  social parts of a profile come with friends.
- **Config lives in the audit log.** Maintenance and the minimum protocol are the newest
  `config.maintenance` (`{ on, until, message }`) and `config.min_protocol` (`{ version }`)
  audits on the target `config`, which the admin's Config page will write. The launch day is
  the first scheduled puzzle's date. `GET /v1/config` is cached for 60 seconds.
- **A guest's ghost comes at once.** A guest plays ghosts only (`product.md` 1.3), so the queue
  never pairs a guest's ticket with a live player and offers the ghost, or a pace line when no
  ghost is in range, on its first tick instead of at 8 seconds. A guest's rated search is
  refused with `account_required`. Accounts still get the 8-second offer.
- **The scoreboard says what the opponent is.** Its spoken label now ends the opponent's name
  with "(ghost)" or "(pace line)", as the visible tag does.
- **Bots keep a median clock and wait out the lock.** The bots control's Sprint bot sometimes
  answered the question after a miss before the server showed it, and took its clock offset
  from the latest pong alone. Both broke the server's elapsed-time check with
  `protocol_violation`. The bot now stays busy through the wrong-answer lock and uses the median
  of its last seven samples, as the app does. Two bots at 60% accuracy played three duels each
  with no violation; the previous bot hit two in two duels.
- **Reach and Recall results put Rematch first.** The rematch is open for 15 seconds, and their
  round lists are long enough that Rematch sat below the fold, past the time a player (or a test)
  takes to scroll. Their actions now come straight after the rating maths; Sprint keeps the
  design's order, with its short timing chart above the actions.
- **Maestro hides the development tools button.** The development build's floating Tools
  button sat over the result's Done and the timer. `shared/open.yaml` now opens the build with
  `__expo_disable_fab=1` and `__expo_disable_auto_launch=1`, which last for that process only.
  Store builds don't have the button.
- **New checks.** `05-first-duel` (first launch to a ghost duel, the result and Save your
  rating with an email code), `06-live-bot` (rated duels against a bot in each mode with a
  rematch and a trip to the home screen, needing `pnpm bots`; the bot answers every 2.5 s so
  the duel is still running when the app comes back), `e2e/web/guest-duel.e2e.ts` (the
  same first duel in the web player by keyboard only, ending signed up) and
  `e2e/web/load.e2e.ts`. The test stack now starts with one recorded run in the beginner band
  so the guest duel has a ghost.

### First question on Android

`pnpm measure:first-question` builds a release APK for `Linework_Pixel` (a release blocks plain
HTTP, so the build briefly gets a manifest that allows it for the local Worker, then the overlay is
removed), clears the app, launches it and taps Play a duel. Three runs on this Mac's emulator
against the dev Worker:

| Run | Launch to Play a duel | Tap to first question | First question |
| --- | --- | --- | --- |
| 1 | 4.8 s | 5.1 s | 9.8 s |
| 2 | 1.4 s | 4.5 s | 5.9 s |
| 3 | 1.6 s | 4.5 s | 6.1 s |

The median is 6.1 s against the 15 s budget. Tap to question includes the guest session, the
ghost offer on the queue's first tick and the duel's countdown. Maestro waits for the welcome
animation to settle before it taps, which adds about 13 s that no player sees, so the script adds
the two parts instead of reporting the run's wall time. An emulator on an M-series Mac is not a
mid-range phone; the number to trust is a run on a real one, which hasn't happened yet. The first
attempt, on the development build, took 37 s to the welcome screen because the development client
loads its bundle from Metro and Maestro checks the launcher's screens on the way; that is the
harness, not the app.

### Web player first load

Measured by `e2e/web/load.e2e.ts` on this Mac (Chrome, cold cache, Chrome's network and 4x CPU
throttling) against the exported player served by the test stack's Worker:

| Profile | Play a duel shown | First contentful paint | Sent |
| --- | --- | --- | --- |
| Fast 4G (9 Mbps, 60 ms) | 2.5 s | 2.3 s | 1,295 KB, 715 KB of it script |
| Slow 4G (1.6 Mbps, 150 ms) | 8.3 s | 7.9 s | the same |

The export is 5.9 MB on disk, of which the welcome screen loads the 1,295 KB above.

**Recommendation on decision 11:** keep the Expo web export. 2.5 s to a usable welcome screen
on fast 4G is acceptable for a first duel, and the export shares every screen, the keypad and
the duel with the phones, where a separate renderer over the rules package would need its own
duel screen, result screen and sign-in. The fast 4G figure is now a budget: the load test fails
above 4 s. Slow 4G at 8 s is the weak case; the first things to try, before a second renderer,
are splitting the sign-in and settings screens out of the first chunk and preloading the two
fonts. Naib still needs to confirm decision 11.

## 19 December 2026: progress and social on the server

Choices made while building the daily, drills, streaks, leagues, leaderboards, friends, rooms,
push and the account emails. None of them adds a table or a stored derived value.

- **Daily paths are stored by value.** The contract already sent steps as values (75 × 6, then
  450 + 25) and the SQL that decides "solved" reads values, but the rules replayed steps as board
  indexes. `boardFromValues` in `packages/rules/src/daily.ts` now replays values, picking an
  unused tile with each value, and `dailyOutcome` uses it. `valuesOf` turns index steps from the
  duel screens into values. The committed smoke output didn't change.
- **The daily schedules itself.** If the admin hasn't scheduled a date, the first request for it
  inserts the generator's puzzle (`on conflict do nothing`), so a missing schedule never stops
  the daily. The launch day is still the first scheduled date.
- **Late closes.** The server can't see when a phone lost its connection, so "submitted within 10
  minutes" is read as: a close more than 10 minutes after the player's local day ended doesn't
  count as solved (the solving step is dropped from the stored path). The attempt still counts
  for the streak and XP as attempted.
- **The archive** (Pro) serves any scheduled day since launch that is no longer servable. Archive
  attempts are computed and returned but not stored, so they never touch scores, streaks or XP.
- **Share text.** `shareText` in the rules builds "Rally Daily 214 · 467 in 3 steps · 0:31",
  one square per step (🟧 add, 🟦 subtract, 🟥 multiply, 🟨 divide) and a row for five a day
  (🟩 right, ⬜ missed). An unsolved attempt reads "475 of 467". `GET /v1/daily` returns it as
  `share` once the attempt is done, and the reply now says `archive`.
- **Streak days count rated duels only.** The duel wrote a `days` row for every finished match;
  product.md 3.5 counts only rated duels (ghosts included) and the daily, so unrated duels and
  rooms no longer write one.
- **Joining a league.** After anything that earns XP (a saved duel, a daily, a drill upload), the
  Worker puts an account into the first open group of its tier and timezone band, or a new one.
  Guests aren't in leagues. Nothing joins between a week's end (Sunday 21:00 in the band's
  reference time) and the next Monday. A first tier comes from the Sprint division, as the rules
  say.
- **Settlement.** The hourly job settles every group whose week has ended in its band and still
  has members without a move, oldest first, so a missed hour is caught up by the next one. A move
  is written once. The league screen shows "settling" between the week's end and the
  settlement. Members get the league result push.
- **League ending** goes at Sunday 18:00 in the band's reference time to players within three
  places of the promotion or relegation line (places 5 to 10 around the promotion line, and the
  three places either side of the first relegated place).
- **Leaderboards and the league table use the Cache API** (`caches.open("rally")`): boards and
  each player's place for 60 seconds, a group's table for 30. The friends board is read fresh.
  A player's place is only given on their own country's board.
- **Findable.** A player who turns off "findable" can't be found by username, by a friend request
  or on `GET /v1/players/:username`, except by people they're already connected to. A request
  from a profile link or QR code (by player id) still works, because that was shared on purpose.
  A block hides each player from the other everywhere, and the blocked player isn't told.
- **Room leaderboard.** The room recomputes its board from `matches.room` and `scores` after each
  of its matches is saved, counting matches since the room opened: wins by result in a
  two-player match and by the top score in a bigger one, then points (scores summed). It is part
  of the room state, so a reused code starts with an empty board.
- **Push.** `push.ts` sends to Expo's push API (`EXPO_ACCESS_TOKEN` when the project uses
  enhanced security), or to the fakes' sink with the stand-ins on. Each push checks the
  category's setting, goes to every device with a token, clears tokens Expo reports as
  `DeviceNotRegistered`, and is logged in `pushes`. The cap counts non-transactional pushes since
  the start of the player's local day. The trial reminder is a billing notice, so it can't be
  turned off and doesn't count toward the cap. Scheduled reminders aren't sent twice within 20
  hours, so a repeated job run is harmless. A challenge is pushed only when the player has no
  socket open (the app is in the background), with a 60-second ttl.
- **Reminder hours.** The streak and daily reminders fire in the hour of the chosen time
  (20:30 fires in the 20:00 run), from Postgres' timezone database. A timezone Postgres doesn't
  know is skipped for reminders rather than failing the job.
- **Deep links in pushes** use the scheme with the app path: `rally:///challenge?id=…`,
  `/friend-requests`, `/u/<username>`, `/streak`, `/daily`, `/league`, `/fair-play` and
  `/settings/subscription`.
- **Emails.** Sign-up sends a welcome email and a deletion request sends the date and how to
  cancel, both to the address on the session. `fairPlayEmail` covers a warning, a rating reset,
  a suspension, a ban and an appeal receipt, for the admin's review actions; holds are never
  emailed (product.md 5.4). Each carries an idempotency key for Resend.

## 19 December 2026: safety, money and analytics on the server

These are the choices made while building reports, sanctions, the admin API, RevenueCat and
analytics in the Worker. None of them adds a table.

- **Appeals are reports.** A player appeals a notice by filing a report about their own account
  with the reason "other" and a note that starts `Appeal (<decision id>):`. Appeals don't count
  toward the ten-a-day limit. Someone other than the staff member who made the decision has to
  close it, and closing it as upheld ends the sanction if it's still running. The player gets an
  email either way.
- **Assignment is an audit entry.** Taking or releasing a report or a hold writes `assign` to
  `audits` with `{ to }`; the newest entry wins.
- **A decision on a held player closes the case.** A warning, a ban or a rating reset while the
  player is on hold ends the hold, closes the cheating reports about them as upheld, tells the
  reporters through the report push and sends the fair-play email. A rating reset always sends
  it. A warning, suspension or ban outside a case shows on the player's fair-play screen without
  an email.
- **Refunds give back only what opponents lost.** Each opponent who lost points to the player
  gets them back in one `rating.refund` audit per mode, listing the matches, so a second refund
  skips them. Opponents see it as a notice on their fair-play screen; there's no push.
- **A forced rename** gives the player a generated name like `player_48213` (product.md), rather
  than clearing the username as the admin contract's comment says. It doesn't use up the
  player's own 30-day change.
- **Restrictions** are a new admin action (`restrict` and `unrestrict`, for moderators and
  admins). A restricted or banned player can't send friend requests, challenge or create a room.
- **Granted Pro** is a purchase row with the store `rally` and the product `rally_pro_grant`, so
  `pro` computes it like any other.
- **Store events in analytics.** Renewals, cancellations and refunds from the webhook go into
  `events` once per webhook event, and only when the player has analytics on. Sandbox events are
  ignored in production.
- **Queue health** reads waits and pace offers from each Queue object's last hour. "Duels live"
  is approximated by matches that ended in the last five minutes, by location.
- **Feature flags** are `config.flag` audit entries; a flag's description is the reason given at
  its latest change. `/v1/config` serves them as `flags`.
- **The minimum app version** is served as the minimum protocol, which the admin already edits.
  There's no separate app version setting.
- **Staff** are added locally with `POST /v1/dev/staff` (stand-ins only) and in production with
  an insert into `staff`, written to `audits` by hand.

## 19 December 2026: Pro, reports, fair play and the admin console end to end

- **Where Pro shows.** The inline Pro card (`pro-card.tsx`) appears only where a Pro feature the
  player opened would be, so it never shows in onboarding, after a duel or unasked in the first
  3 days. It offers the free week while the player hasn't used it, and "See Rally Pro" after.
  The grace-period banner is the one Pro element outside a Pro feature: it shows on the lobby and
  the subscription screen only while the store is retrying a payment.
- **Subscription screen.** Status comes from `GET /v1/pro`; prices come from the store offering
  (the stub shows $5.99 and $39.99). The trial terms name the charge date (today plus 7 days) and
  the store before the buy button. The yearly tile shows a monthly figure only when the store's
  price string parses cleanly. The Pro list names only what exists now: full results and trends,
  the daily archive and rooms of 8.
- **Reports and blocks.** Report is a sheet (`/report?player=&name=&match=`) opened from a
  profile or a result against a live opponent, with an optional "also block". Block asks first,
  inline, on the profile and the result. Blocked players are listed in Settings.
- **Another player's profile** (`/u/:username`) is built here, because block and report from a
  profile need it: head-to-head, Add friend or Accept, Challenge, ratings, streak length, level,
  recent duels, Report and Block.
- **Fair play.** The app shows decisions and their appeals and the reports the player sent
  (`/fair-play`, also linked from Settings). A hold is never shown: the leaderboard reply no
  longer gives `held` as the reason you're missing (product.md 5.4).
- **Appeals in the console.** Appeals were stored as self-reports and showed in the report queue
  as "Other" with the raw note. `AdminReport.appeal` now carries the appealed decision, the note
  is the player's own words, and the console tags it "Appeal" and explains that someone else must
  close it.
- **Test flake fixed.** The fakes server listened before its routes were added, so the setup's
  health poll could build Hono's router early; the next `route()` threw and the fakes died, which
  showed up as "Network connection lost" in the workerd tests. It now answers 503 until ready.
  A rarer flake remains: the local Hyperdrive proxy sometimes drops connections mid-query
  ("Connection terminated unexpectedly"), about 1 run in 8 when the workerd files run in parallel.

## 19 December 2026: analytics from the app

- **Every event in `product.md` 6.3 has a sender.** The app now sends the matchmaking, match,
  daily, drill, room, challenge and streak events as well as the ones it sent before. Match
  starts and ends come from the duel's own state, so Sprint, Reach, Recall, ghosts and rooms all
  report the same way. A test in `apps/app/src/analytics.test.ts` fails if any name in the
  contract has no sender.
- **First duel is per install.** The device remembers whether its first duel has started and
  finished, so each event is sent once per install, guest or account.
- **Freezes and lost streaks are noticed by the app.** Streaks are computed on read, so nothing
  happens on the server at the moment a freeze is used. The streak view now lists the dates a
  freeze covered (`used`, apart from outage and travel days), and the app compares it with what
  it saw last on that device: a new date sends `freeze_used`, a shorter streak sends
  `streak_lost`. A player who never opens the app on a device sends neither, and a reinstall
  reports at most the latest freeze again.
- **Pace races count as drills.** `drill_started` and `drill_finished` carry `kind: "pace"` for
  the pace line offered from matchmaking.

## 19 December 2026: the local load test

`scripts/load.ts` is the load test from `plan.md`'s testing table. It makes bot accounts, ramps
pairs of Sprint bots into the real queue, plays rated duels through the real `Duel` objects and
match writes, and searches again after each saved result, so the number of live duels stays near
the target. Each step ramps, holds, drains and prints one row; the run stops at the first step
that misses a budget or has an error. Every bot runs in one Node process, so relay time (one
bot's answer leaving to the other bot receiving its `progress`) is read on one clock. It also
records answer acknowledgement, the time from `result` to `saved`, the gap between the two
players receiving `matched`, queue wait, Postgres connections from `pg_stat_activity`, the local
Worker's CPU from `ps`, and its own CPU and event-loop delay, so a slow client shows up rather
than reading as a slow server. Results go to `.tmp/load/`.

**Measured on this machine only.** One MacBook with an Apple M4 Pro (14 cores, 24 GB) on macOS
26.3.1, `wrangler dev` 4.176.0 (one local workerd), Docker Postgres 18.6 on 9502 and the bots on
the same laptop, with other builds running (load average about 6.8). Local Hyperdrive opens a
fresh Postgres connection for every query and transaction and doesn't pool. These numbers say
nothing about Cloudflare's network, real Hyperdrive, Neon or object placement; they show how the
code behaves under load on one laptop.

`node scripts/load.ts --steps 100,150,200,300,400 --ramp 20 --hold 60`, then
`--steps 100,125 --keep-going` to check the edge (60 s holds, bots answering every 1.6 s give or
take 30%, 92% right first time):

| Concurrent duels | Saved | Relay p50 / p95 | Ack p95 | Result to saved p95 | Queue wait p95 | Postgres connections, max | Worker CPU, mean / max of one core |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | 200 of 200 | 0.5 / 9.6 ms | 9.5 ms | 505 ms | 2.0 s | 12 | 3% / 8% |
| 100 (repeat) | 200 of 200 | 0.5 / 11.5 ms | 11.4 ms | 644 ms | 3.4 s | 19 | 3% / 8% |
| 125 | 250 of 250 | 0.9 / 58.6 ms | 62.4 ms | 560 ms | 4.6 s | 35 | 3.5% / 8% |
| 150 | 294 of 294 | 1.1 / 22.3 ms | 22.6 ms | 1,268 ms | 7.3 s | 62 | 4% / 9% |

Earlier steps of 25 and 50 duels gave relay p95 4 to 7 ms and result writes p95 65 to 75 ms.
Across all of these, match found reached both players within 0.5 ms of each other, no step had
an error, and the bots used 6 to 8% of a core with event-loop delay p99 about 12 ms.

- **Largest clean step on this laptop: 125 concurrent duels** (250 players). At 150, every
  duel still finished and saved and the relay stayed far inside its budget, but the time from
  `result` to `saved` passed the 1-second rating budget at p95.
- **The limit here is the database path, not the duel objects.** Workerd's CPU stayed under
  10% of a core and relay and acknowledgement stayed in the tens of milliseconds. What grew was
  queue wait (each search reads the player, aborts, ratings, blocks, standing and pair history)
  and result writes, alongside Postgres connections, which fits local Hyperdrive's connection
  per query. Production Hyperdrive pools, so this ceiling is expected to move; only the staging
  run can say where.
- **Queue wait has no realtime budget,** but p95 of 2 to 7 seconds with every bot at the same
  rating is long. It's worth watching in the staging run, together with the `Queue` object's
  share of CPU in Cloudflare's analytics (`plan.md`'s hot-queue risk).
- **Idle players are load too.** The first attempt held 1,600 accounts' live sockets open (and
  pinging once a second) while only 100 of them played. At 50 duels that run missed every budget
  (ack p95 1.4 s, writes p95 11 s), against no misses at 100 duels when only the players in the
  step were connected. The script now connects only each step's players. Before the bots pinged
  their live socket, the server closed live sockets that had sat idle through an earlier step;
  the bots now ping once a second, as the app does, and reconnect after a close.

**The 1,000-duel run against staging needs env.** It needs a staging Worker, Neon's direct
connection string for the connection count, and 2,000 staging accounts with fresh JWTs in a
file, one JSON object per line with `playerId`, `username` and `jwt`. Staging refuses the
development route the local run uses to make accounts, so `scripts/load-accounts.ts` makes them
through the Worker's public sign-in routes instead, in two steps:

- `node scripts/load-accounts.ts make --url "$STAGING_API_URL" --email <inbox> --database-url
  "$STAGING_DIRECT_URL" --count 2000` signs in `<inbox>` with a `+rally-load-<n>` tag per
  account, gives each new account a birth month and a `load_<n>` username through
  `/v1/auth/sign-up`, and saves the sessions to `.tmp/load/sessions.jsonl`. It runs once per
  staging branch and skips accounts already saved, so it can stop and start again. It reads
  each code from Neon Auth's `neon_auth.verification` table, where Better Auth keeps a plain
  code by default; the script stops with a clear message if that branch stores them another
  way. Each account still sends one email through Resend, so the inbox's domain has to accept
  2,000 messages and the staging Resend plan has to allow them.
- `node scripts/load-accounts.ts refresh --url "$STAGING_API_URL"` swaps every saved session for
  a fresh JWT through `/v1/auth/refresh` and writes `.tmp/load/accounts.jsonl`. Neon Auth's
  JWTs are expected to last 15 minutes, so it runs just before the load run.

`node scripts/load-accounts.ts --dry-run --count 20` runs both steps against the local Worker
and its stand-ins (code 000000). On 19 December it made 20 accounts and refreshed them, and
`node scripts/load.ts --url http://localhost.:9501 --accounts .tmp/load/dry-run-accounts.jsonl
--steps 10 --hold 20 --no-analytics`, which takes the deployed path, saved 10 of 10 duels
within every budget. The database code reader hasn't run against Neon yet; the first staging
`make` is its check. The load run's command is in `scripts/load.ts`'s header:
`CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… node scripts/load.ts --url "$STAGING_API_URL"
--accounts .tmp/load/accounts.jsonl --database-url "$STAGING_DIRECT_URL"
--steps 250,500,1000 --ramp 10 --hold 300 --script rally`. After the run it waits five minutes
and reads GB-seconds and CPU for the `Duel`, `Queue` and `Player` classes from Cloudflare's
analytics. Neon's CPU isn't readable over SQL, so it comes from the Neon console for the same
window. With 2,000 players the bots run in one process; if their event-loop delay or CPU climbs,
the run should be split across machines before its numbers are trusted.

## 19 December 2026: integration

Link pages without the app (product.md 1.5). `rally.app/r/KQ7M2P`, `/u/amara_o` and `/d/214`
used to fall through to the 404 page. The site now builds one link page (`apps/site/src/
link.astro`), and the Worker serves it for those three shapes with the room code, username or
daily number written in by `HTMLRewriter` (`apps/worker/src/links.ts`). Addresses that aren't a
valid code, username or daily number still get the 404. The page has no script, in keeping with
the site, so it doesn't check whether a room has closed; the app says that once it opens the
link. With the app installed, Universal Links and App Links open the app and the page isn't
seen.

The app's cached lobby, profile, leaderboards and drill suggestion are now kept per player. Before,
switching accounts on one device briefly showed the previous player's ratings and lobby until the
next load finished.

Coverage. `pnpm check:coverage` reads the inventory in product.md, the required platforms for
each v1 surface and the `@s<id>` tags on Playwright and API tests and the `tags:` on Maestro
flows, then writes `.docs/surface-coverage.md`. It isn't part of `pnpm check` yet, because most
cells are waiting on the E2E phase. `.docs/test-plan.md` lists every surface's states with the
test that covers or will cover each, and the rows that stay manual.

## 20 December 2026: design fidelity, round 1

These follow the design review against `.scratchpad/rally/`. Build defaults, pending Naib's
confirmation where marked.

- **JetBrains Mono is embedded** (default, pending confirmation). The review counted the Manrope
  labels as a wrong font, so the design's third face now ships: static 400 and 500 cuts in
  `packages/brand/fonts` (OFL), `FONT.mono400` and `FONT.mono500` in the app, and `--mono` on
  the site and in the admin console. Each WOFF2 the site serves is about 20 KB. If Naib prefers
  two families, the earlier Manrope labels come back by changing `TYPE.label`.
- **The blue palette swaps every accent.** Primary buttons, the caret, wrong-answer and notice
  colours, the pace VS and the drill's low timer read your palette rather than fixed orange.
  Orange stays only in the logo mark.
- **The site's reveals play once on a timer,** as the design's do, from a small inline script
  in the layout that adds `js` to the page and runs one IntersectionObserver. Without script
  nothing is hidden. The scroll-driven version never ran: the CSS minifier folds
  `animation-timeline` into the `animation` shorthand, which browsers then drop.
  `apps/site/src/motion.test.ts` fails if that pattern comes back.
- **The design pages are served by `pnpm design` on 9516,** inside Rally's range. Port 9482 was
  outside it and now belongs to another project's server.
- **Menus scale with Dynamic Type up to 1.6 times;** the duel and the daily puzzle, which are
  timed, keep their own fixed sizes.

## 20 December 2026: QA fixes, round 1

- **Small text on the site meets WCAG AA** (default, pending confirmation). The approved orange
  `#FF4A1A` stays for large type, fills, stripes and the logo. Two deeper tones join it in
  `packages/brand/src/tokens.ts`: `signalText` (`#C42F08`, 5:1 on wash) for orange labels under
  18.66 px bold, such as the section kickers, and `signalStrong` (`#D6330A`, 4.84:1 under white)
  behind small white text, such as the site's button labels and the hero's "A win like this"
  card. The muted grey moves from `#7A7A7A` to `#6B6B6B`, which is 4.76:1 on wash, in the site,
  the app and the emails. The app's own orange buttons keep `#FF4A1A` for now; their labels are
  the same size as the site's, so the same change would apply there if Naib confirms it.
  Reverting is three token values.
- **The data export is sent straight away.** `POST /v1/me/export` builds the JSON from the
  player's own rows (`exportData` in `packages/db/src/accounts.ts`: the account, usernames,
  devices without push tokens, ratings, dailies, drills, streak days, leagues, friends, blocks,
  purchases, notifications, fair-play decisions, reports they filed, analytics events and every
  duel with only their own answers) and emails it as an attachment through the same seam as the
  other account emails. The app still promises 72 hours, which leaves room to resend by hand.
  Nothing new is stored.
- **A Sprint answer the server refuses moves the client back.** The client moves to the next
  question as soon as an answer is right, so when the server refused one (an answer a few
  milliseconds before the start on a client whose clock estimate ran ahead, or a protocol
  check) the client waited for questions that never came and the duel ran out scoreless. An
  answer before the start is now acknowledged as stale rather than counted as a violation, and a
  stale or locked acknowledgement, or a protocol error, puts the client back on the question the
  server has it on.
- **The web player's load timing runs on its own,** as the `load` Playwright project after the
  rest of the web suite, so the suite's other browsers don't share the CPU it measures.
- **The Worker's object tests use 19519 for their fakes,** apart from the e2e stack's 19509, so
  `pnpm check` and an e2e run can happen at the same time.
- **`POST /v1/dev/config`** sets maintenance or the minimum protocol without staff sign-in, for
  the device flows. Like every dev route it answers only with the stand-ins on, and it writes the
  same audit rows as the console, under `dev@rally.localhost`.
- **Settling a league drops its cached table,** so the "being settled" banner goes as soon as
  the hourly job writes the moves, rather than up to 30 seconds later.
- **Development links ignore Expo's own `__expo_` parameters,** which the development build adds
  to every link and which the dev screen used to report as not understood.
- **An `idle` bot leaves challenges unanswered,** so a device flow can watch one run out.

## 21 December 2026: the lobby sparkline and the launch QA plan

- **The lobby sparkline** (Naib, 20 December). It hides until 5 rated games in the mode, spans at
  least 100 rating points so a small swing stays a gentle slope, has the caption "Last N duels"
  and a dot on the latest point. Before, it scaled to the points' own range, so a 67-point drop
  over 3 games looked like a crash.
- **The lobby card grows.** It has a minimum height of 210 rather than a fixed one, so a wrapped
  chip row isn't cut off.
- **Italic display text gets room for its overhang.** `overhang()` in `apps/app/src/ui.tsx` pads
  the right of Kanit italic numbers and headings by 8% of their size, with a matching negative
  margin so layouts keep their width.
- **The build's last device QA rounds were skipped.** The open rows from round 3, and Android,
  which didn't finish it, moved to the launch QA tickets in `launch-qa.md`, which Linear tracks
  through `scripts/linear-setup.ts`.
