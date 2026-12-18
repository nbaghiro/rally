# Rally: build plan

This is the plan for building Rally v1: the architecture, the database schema, the repo layout,
local development, testing, the milestones and the risks. It follows Naib's three decisions of
18 December 2026:

1. The live layer runs on **Cloudflare Durable Objects**: one object per duel, room, matchmaking
   queue and player, with server-authoritative question generation and answer checking, and plain
   WebSockets to the clients.
2. Data and sign-in use **Neon Postgres and Neon Auth**, set up the way Cellwise, Tondo and
   Linework do it. Supabase, which `multiplayer-backends.md` recommended, is no longer part of
   the plan.
3. The **data model is minimal**: single-word table names, facts and events stored, and anything
   that can be computed from them left out of the tables.

The product it builds is `product.md`, and the design is the Rally direction in
`.scratchpad/rally/`. A visual summary of this plan is `.scratchpad/rally/plan.html`. Nothing is
built yet. Vendor docs were read on **18 December 2026**; the sources are at the end, and facts I
could not confirm on an official page are marked **unverified**. I signed up for nothing and made
no paid calls.

## Summary

- **Clients:** one Expo app for iOS, Android and the web player, an Astro marketing site and a
  small admin console. All of them talk to one Cloudflare Worker, never to Neon directly.
- **Live layer:** the Worker routes HTTP and WebSocket traffic to four Durable Object classes:
  `Player` (presence, challenges, match found), `Queue` (one per mode and rated setting), `Duel`
  (one per match, ghosts included) and `Room` (one per room code). The rules live in a plain
  TypeScript package with no Cloudflare imports, so they can move to a Node server later.
- **Data:** Neon Postgres holds 23 tables in v1. The Worker and the objects reach it through
  Hyperdrive. Postgres is read when a search starts and written when a duel ends, never during
  play. Match logs (keystrokes and client timings) go to R2.
- **Sign-in:** Neon Auth with email codes, Google and Apple. The Worker proxies Neon, hands the
  app Neon's opaque session token plus a 15-minute EdDSA JWT, and verifies that JWT on every
  request and socket against Neon's JWKS, with no network call per request.
- **v1 cut:** milestones M0 to M7 below. Weekly events, replays, seasons, achievements, follow
  and activity, and the full web app are v1.1.

## Architecture

```
 Expo app (iOS, Android)   web player (Expo web, /play)   site (Astro)   admin (Vite, Access)
        │  HTTPS + WSS             │                            │              │
        └──────────────┬───────────┘                            │              │
                       ▼                                        ▼              ▼
             Cloudflare Worker  (Hono: /v1 API, auth proxy, webhooks, cron, static assets)
              │  verifies Neon JWT or guest JWT; forwards trusted player id to objects
              ├─▶ Player DO   one per player: presence, friend fan-out, challenges, match found
              ├─▶ Queue DO    one per mode × rated: tickets, widening windows, ghost offers
              ├─▶ Duel DO     one per match: seed, stream, clock, answers, result, outbox
              ├─▶ Room DO     one per code: members, host settings, starts Duels
              │
              ├── Hyperdrive ──▶ Neon Postgres (AWS)  ◀── Neon Auth (neon_auth schema)
              ├── R2           match logs, 12-month lifecycle
              ├── Cache API    leaderboards and league tables, 30 to 60 s
              └── Cron         league settlement, views, pushes, purges, deletions

 Outside: Neon Auth (sessions, OTP webhook) · Resend (code emails) · Expo Push · RevenueCat
          (webhook) · Sentry · Cloudflare Access (admin SSO)
```

### Clients

- **App (`apps/app`).** Expo with Expo Router, the pinned catalogue shared with Linework and
  Pottage, `react-native-purchases` for Pro, `expo-secure-store` for the session token and
  `partysocket` for reconnecting WebSockets. The duel screens use the same rules package as the
  server to check answers locally and to run practice offline.
- **Web player.** The same Expo app exported for the web (`expo export -p web`) and served under
  `/play` by the Worker's static assets. v1 is the guest ghost duel and its result screen; v1.1
  turns on the rest. This settles the open question in `product.md` 1.2 in favour of React Native
  for Web, because it keeps one set of duel screens. If the export is too heavy for a landing
  page (measured in M4), the fallback is a small web renderer over the same rules package.
- **Site (`apps/site`).** Astro, static, served by the Worker's static assets on the main domain.
  No JavaScript beyond the hero demo.
- **Admin (`apps/admin`).** Vite and React, served on `admin.` behind Cloudflare Access, which
  gives SSO with two-factor sign-in. The Worker checks the `Cf-Access-Jwt-Assertion` header and the
  `staff` table on every admin route.

### The Worker

One Worker (`apps/worker`) built with Hono. It serves:

- `/v1/*`: the JSON API (profile, history, daily, leagues, leaderboards, friends, settings,
  events, purchases state) with zod schemas from `packages/contract`.
- `/v1/auth/*`: the Neon Auth proxy and the guest token route (below).
- `/v1/live`: the WebSocket upgrade for the `Player` object, and `/v1/duels/:id` and
  `/v1/rooms/:code` upgrades for `Duel` and `Room`.
- Webhooks: Neon Auth `send.otp`, RevenueCat.
- Cron Triggers: hourly and nightly jobs (listed under Jobs).
- Static assets: the site, `/play` and the admin build.

The objects are only reachable through the Worker's bindings, so they trust the player id the
Worker passes in a header after verifying the token. They never parse a client token themselves.

### Durable Objects

| Class | Key | Holds | Talks to |
| --- | --- | --- | --- |
| `Player` | player id | the player's home socket while the app is open, online friends, pending challenge, active match id | friends' `Player` objects, `Queue`, `Duel` |
| `Queue` | mode and rated, for example `sprint:rated` | tickets (player, rating, deviation, joined at, rough region, blocked ids, pair counts) | `Player`, `Duel`, Postgres for ghost candidates |
| `Duel` | match id (uuidv7) | seed, generator version, seats, per-seat question index, lock, timestamps, answers so far, the outbox | both sockets, Postgres, R2, `Player` |
| `Room` | room code | members, ready flags, host, settings, the current match id, the code's last close time | members' sockets, `Duel` |

**Presence.** The app opens one socket to its `Player` object while it is in the foreground. On
connect and disconnect the object tells each friend's `Player` object, which keeps a set of online
friends. Presence is pushed when it changes, so opening the Friends tab reads one object instead
of up to 500.

**One live duel per player.** The `Player` object holds the active match id. Joining a queue,
accepting a challenge or starting a room match all go through it, so a player can't be in two
duels at once. This also means rating updates for one player never run concurrently.

**Room codes.** A new room picks a random code and asks `Room` for that code. The object refuses
if it is open, or closed less than 7 days ago (it keeps the close time in its own storage).
There is no rooms table.

**Pace lines run on the device.** The pace line is unrated and earns drill XP, so it doesn't need
the server. When the queue offers it, the app starts a local pace drill using the rules package
and a snapshot of pace times, which is also how offline practice works. Only ghosts and live
opponents create `Duel` objects.

### A duel, end to end

1. **Search.** The player taps Play. The app sends `search` on its `Player` socket. The `Player`
   object checks that there's no active match and no queue cooldown, and adds a ticket to
   `Queue("sprint:rated")` with the rating it reads from `ratings` (one indexed query through
   Hyperdrive).
2. **Pair.** While it holds tickets, `Queue` runs an alarm every 500 ms. It widens each ticket's
   window by the table in `product.md` 2.2 and pairs two tickets when each is inside the other's
   window, excluding blocked pairs, pairs over the rated limit and held players (`sanctions`).
   It is idle and costs nothing when empty.
3. **Ghost offer.** At 8 seconds, `Queue` picks a ghost from the `ghosts` view (eligible recorded
   seats near the rating) and sends the offer through `Player`. If accepted, it creates a `Duel`
   with one live seat and one ghost seat.
4. **Create.** `Queue` mints a uuidv7 match id and a seed, picks a location hint between the two
   players' rough regions, and calls `Duel.start` with the seats. Both `Player` objects send
   `matched` with the match id. Match found reaches both players in one hop from `Queue`.
5. **Connect and count down.** Both apps open `/v1/duels/:id`. `Duel` uses the WebSocket
   Hibernation API, runs three clock-sync pings, then sends a start time 3 seconds ahead.
6. **Play.** `Duel` generates the stream from the seed with the rules package, sends each player
   the next three questions with their answers (`product.md` 2.3 explains why sending answers
   costs nothing in fairness), and receives each submitted answer with the client's elapsed time.
   It re-checks the answer, stamps its own receive time, applies the one-second lock on wrong
   answers, and sends progress to both sockets. A ghost seat is played by `Duel` from the recorded
   seat's answer times.
7. **End.** At 20 correct, at 90 seconds (an alarm), on resign, forfeit or abort, `Duel`
   computes the result with the rules package, including the latency rule for close finishes.
8. **Write.** `Duel` puts the complete result record in its own SQLite storage first (the outbox),
   then writes it to Postgres in one transaction: the `matches` row, the `seats` rows, the
   `answers` rows, the `ratings` update and, if it counts, the `days` row. It uploads the match log
   to R2 at `logs/<match id>.json.gz`.
9. **Tell.** `Duel` sends the result and rating change on both sockets, which stay open for the
   15-second rematch window, and clears the active match on both `Player` objects.
10. **Sleep.** After the rematch window and a confirmed write, `Duel` deletes its storage and is
    never addressed again.

### Writing results: transactions and idempotency

- **The match id is the idempotency key.** The transaction starts with
  `insert into matches ... on conflict (id) do nothing returning id`. If no row comes back, the
  match was already written and the transaction stops. A retried write can't double-count a
  rating or XP.
- **The outbox survives restarts.** If Postgres or Hyperdrive fails, `Duel` keeps the record and
  retries from an alarm with backoff (1 s, 5 s, 30 s, then every 5 minutes for 24 hours), and the
  result screen shows the computed result with "Saving your rating" until the write lands. After 24
  hours the record is reported to Sentry and kept in the object for a manual replay.
- **Ratings are computed inside the transaction.** The transaction reads both players' `ratings`
  rows `for update`, computes Glicko-2 from those values (not the values at search time), writes
  the after values on `seats` and updates `ratings`. Ghost seats use half weight and never change
  the recorded player.
- **Transaction-scoped only.** Hyperdrive pools in transaction mode and doesn't support session
  advisory locks, so every lock in the schema code is a row lock or `pg_advisory_xact_lock`.
- **Room and friend matches** follow the same path; rooms of three or more write seats and
  answers with no rating columns.

### Reconnects

- A socket that drops is replaced by `partysocket`, which reconnects with backoff. The app
  reconnects to the same `Duel` id; the object sends a full snapshot (scores, both question
  indexes, lock state, time left) and play resumes.
- `Duel` marks a seat disconnected after 3 seconds without a heartbeat and tells the opponent.
  The match clock keeps running. Total disconnected time over 20 seconds forfeits, by alarm.
- If the object is evicted or restarted mid-duel, its in-memory state is gone, so `Duel` writes a
  small checkpoint to its storage on every accepted answer (one SQLite row update, which is cheap
  and synchronous in the object). On restart it rebuilds from the checkpoint. If both players are
  gone for more than 20 seconds, the match is void and no rating changes.
- The `Player` socket also reconnects on foreground. On connect it sends the active match id, if
  any, so a player who switches apps mid-duel returns straight to it.

### Anti-cheat hooks

All of these sit in the rules package and `Duel`, with the review tools in admin.

- **Protocol checks in `Duel`:** an answer for a question not yet sent, a client elapsed time that
  is negative or longer than the server's view plus the measured round-trip time, malformed
  messages or more than 20 messages a second. Repeated violations void the match and add a
  `hold` sanction.
- **Per-match suspicion.** At the end, `Duel` scores each seat from answer times against the human
  floor per template (`floors` view, loaded into the object at start), inter-key rhythm from the
  client log, first-keystroke times under 150 ms and performance jumps against the player's recent
  medians. The score is stored on `seats.suspicion`.
- **Holds.** A nightly job sums recent suspicion per player and adds a `hold` sanction above the
  threshold. `Queue` reads active holds and pairs held players only with each other or ghosts.
- **Device integrity.** App Attest and Play Integrity verdicts are checked by the Worker when the
  app registers a device and stored on `devices`. The web player has none and uses stricter
  thresholds.
- **Evidence.** The R2 match log holds keystroke intervals, client elapsed times, focus and
  background events and round-trip times. The admin match inspector reads it with the `answers`
  rows and rebuilds the questions from the seed.

### Sign-in with Neon Auth

This mirrors Cellwise and the Linework plan: the app only talks to our API, and the API talks to
Neon server to server. What's different is that the API is a Worker and the live layer needs to
check identity on every socket without calling Neon each time.

**Flows.**

- **Email code.** `POST /v1/auth/email/start` calls Neon's email OTP with type `sign-in`. Neon
  posts `send.otp` to `/v1/auth/neon/webhook`; the Worker checks the Ed25519 signature with
  WebCrypto and sends the email through Resend. The email holds the six-digit code and a link to
  `rally.app/auth?code=…`, which opens the app through Universal Links and App Links and fills the
  code in. This gives `product.md` 1.4 its link and code in one email with one Neon flow, instead
  of running Magic Link and OTP side by side. `POST /v1/auth/email/verify` signs in. Code expiry
  and attempt limits are Neon's (Linework found they aren't configurable), so the copy in 1.4
  ("15 minutes, five attempts") changes to match whatever Neon enforces.
- **Google.** Neon supports Google only as a browser redirect. The app opens
  `/v1/auth/google/start` in `expo-web-browser`; Neon returns to the Worker's callback, which
  swaps the verifier for a session, stores it under a one-time code for 60 seconds, and redirects
  to `rally://auth?handoff=<code>`. The app posts the code to `/v1/auth/handoff`. This is the
  handoff from the Linework plan.
- **Apple.** Neon documents Apple only as a web redirect with a Services ID; native iOS sign-in
  with the app's bundle id is **unverified** (it is the blocker in `linework/.docs/neon-auth-plan.md`,
  and Neon's OAuth page still doesn't mention it today). M0 prototypes `signIn.social` with an
  `idToken`. If that fails, v1 ships Apple through the same web redirect and handoff as Google,
  which works on every platform. The Worker keeps Apple's refresh token for revocation on account
  deletion either way.

**Tokens.**

- The Worker returns two things: Neon's **session token** (opaque, long-lived) and a **JWT**
  (EdDSA, 15 minutes). The session token goes in `expo-secure-store` (localStorage on the web);
  the JWT stays in memory.
- Neon issues the JWT through its JWT plugin. Per Neon's JWT guide it comes back on the session
  request in the `set-auth-jwt` header, is signed with Ed25519, and has `iss` and `aud` set to the
  origin of the Auth URL and `sub` set to the user id.
- When the JWT is close to expiry, the app calls `POST /v1/auth/refresh` with the session token.
  The Worker calls Neon's `get-session` with it and returns the new JWT. So Neon is asked once per
  15 minutes per active player, not on every request.

**Verifying in the Worker.**

```ts
const jwks = createRemoteJWKSet(new URL(`${env.NEON_AUTH_BASE_URL}/.well-known/jwks.json`));
const origin = new URL(env.NEON_AUTH_BASE_URL).origin;
const { payload } = await jwtVerify(token, jwks, {
    algorithms: ["EdDSA"],
    issuer: origin,
    audience: origin,
});
```

`jose` runs on Workers with WebCrypto. The key set is fetched once per isolate and refetched when a
token carries an unknown `kid`. HTTP requests send the JWT as a bearer header. WebSockets can't set
headers from a browser, so the app sends it as a second subprotocol
(`new WebSocket(url, ["rally.v1", "bearer." + jwt])`); the Worker verifies it, answers with
`rally.v1`, and forwards the upgrade to the object with the player id in an internal header.

**Player ids.** `players.id` is Neon Auth's user id for accounts, as in Tondo, so the JWT's `sub`
is the player id with no lookup. There is no foreign key to `neon_auth.user`, because local Docker
and the tests have no such schema.

**Guests.** The first duel needs no account (`product.md` 1.3). `POST /v1/auth/guest` creates a
`players` row with a random id and returns a guest JWT signed by the Worker's own Ed25519 key
(issuer `rally-guest`, 30 days, refreshable). The verifier accepts both issuers; guest tokens are
refused on routes that need an account. On sign-up the Worker moves the guest's rows to the new
account id in one transaction and deletes the guest row, which is the merge `product.md` 1.4
describes.

**Sign-out and deletion.** A JWT stays valid for up to 15 minutes after sign-out. For deletion
that is closed by `Player`, which checks `players.deleted_at` on connect, and by `Queue`, which
reads the player row on every search. Deletion follows Cellwise: our rows first, then Neon's
`delete-user`, with `delete from neon_auth."user"` as the fallback.

**Whether `@neon/auth/server` runs on Workers** is **unverified**. Cellwise and Tondo run it on
Node. M0 checks it under `nodejs_compat`; if it doesn't run, the proxy calls Neon Auth's HTTP
endpoints with `fetch`, which is all the SDK does for these flows.

### Connecting to Neon

- **Hyperdrive with `pg`.** Neon's Cloudflare guide recommends Hyperdrive with a native driver and
  the direct (non-pooled) connection string, because Hyperdrive does the pooling. Drizzle's
  node-postgres driver sits on top.
- **From Durable Objects.** Objects use the Worker's bindings, so Hyperdrive should be available in
  them, but I found no Cloudflare page that says so. This is **unverified** and an M0 check. The
  fallback is Neon's serverless driver over HTTP (`@neondatabase/serverless`), which only needs
  `fetch` and the pooled connection string.
- **Load on Postgres.** Postgres is touched at search start (one read), at match end (one
  transaction) and by the HTTP API. At the `multiplayer-backends.md` assumption of 500k duels a
  day at 100k DAU, that is about 6 match writes a second on average. Hyperdrive's pool sits in
  front of Neon, so the number of Worker isolates doesn't become the number of Postgres
  connections. M7's load test checks this.
- **Region.** One Neon project in an AWS region, since Neon Auth is AWS only. Postgres is never in
  the duel path, so its distance from players affects only search start, result saving and screen
  loads. See open decision 7.
- **Branches** as in Cellwise: `production`, `staging` and `dev`, each with its own Auth URL and
  users. Local work uses Docker Postgres with the stand-in auth; `dev` is for checking real Neon.
- **Migrations.** Drizzle Kit generates SQL migrations into `packages/db/migrations`.
  `pnpm db:migrate` runs before `wrangler deploy`, against the direct connection string. Every
  migration must work with the previous Worker version still serving, so columns are added before
  they're used and dropped a release after they stop being read. A risky migration is tried first
  on a short-lived branch of `production`.

### Storage, push, analytics, payments, email

- **R2.** One bucket for match logs, `logs/<match id>.json.gz`, written by `Duel`. The key comes
  from the match id, so there is no table for it. A lifecycle rule deletes logs after 12 months,
  which ends replays for older matches as `product.md` 2.14 says; per-question times stay in
  `answers`. Ghosts don't need their own objects: playback uses the recorded seat's `answers`.
  Share cards are drawn on the device.
- **Push.** Expo's push service over HTTPS from the Worker, with tokens on `devices`. Challenges
  and friend requests go at once; scheduled ones (streak at risk, league ending, daily ready) go
  from the hourly cron, which picks players whose local time matches. `pushes` records each send
  for the two-a-day cap.
- **Analytics.** First party, as the concept requires. The app batches events to `POST /v1/events`
  and the Worker inserts them into `events`, partitioned by month and kept 13 months. Gameplay
  facts are never duplicated as events: queue waits, ghost share and match outcomes are queries
  over `matches` and `seats`. Crashes go to Sentry (`@sentry/react-native`,
  `@sentry/cloudflare`) with personal data scrubbed.
- **Payments.** RevenueCat with `react-native-purchases`, app user id set to the player id. Its
  webhook posts to the Worker, which checks the authorisation header and inserts into `purchases`
  with the event id as the key, so a repeated delivery is ignored. Whether a player has Pro is
  computed from their latest purchase events. Stripe on the web is v1.1 or later.
- **Email.** Resend, for the sign-in codes (through the Neon webhook) and account emails.

### Jobs (Cron Triggers)

| When | Job |
| --- | --- |
| Every hour | Settle leagues whose week ended in that hour's timezone band: compute final places from XP and write `members.move`. Send scheduled pushes for players whose local hour matches. |
| Every 10 minutes | Refresh the `ghosts` materialized view. |
| Nightly | Refresh `floors`. Sum suspicion and add holds. Purge `pushes` older than 30 days. Finish deletions older than 30 days. Drop `events` partitions older than 13 months. |
| Monthly | Create next month's partitions for `answers` and `events`. |

## Schema

Twenty-three tables in v1, all with single-word names, plus one in v1.1. Questions, scores,
totals, counts, streaks, ranks, divisions, XP and standings are not stored. Each is computed from
the facts below, and the table after the schema says where.

Conventions: ids are `uuid`; match ids are uuidv7 (Postgres 18's `uuidv7()`), so ordering by
match id is ordering by time and history needs no extra timestamp. Times are `timestamptz`.
`mode` is an enum (`sprint`, `reach`, `recall`). Player-owned rows cascade on delete.

### Players

**`players`**: one row per person or guest.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid pk | Neon Auth's user id for accounts; random for guests |
| `username` | citext null, unique | null for guests |
| `born` | date null | first day of the birth month; asked at sign-up |
| `country` | char(2) null | from the store region or IP, editable every 30 days |
| `timezone` | text | IANA name, updated by the app |
| `settings` | jsonb | keypad, colours, privacy, notification choices |
| `created_at` | timestamptz | |
| `signed_up_at` | timestamptz null | null while a guest |
| `deleted_at` | timestamptz null | deletion requested; rows go after 30 days |

Email and sign-in methods live in Neon Auth's `neon_auth` schema and are read from the session,
not copied. Held, banned and Pro states are computed (below).

**`names`**: usernames a player has left, for the 30-day hold and the 30-day change limit.

| Column | Type | Notes |
| --- | --- | --- |
| `username` | citext | |
| `player_id` | uuid | |
| `released_at` | timestamptz | |

Key `(username, released_at)`; index `player_id`.

**`devices`**: one row per app install.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid pk | install id generated by the app |
| `player_id` | uuid | |
| `platform` | text | ios, android, web |
| `push_token` | text null | |
| `version` | text | app version |
| `integrity` | text null | App Attest or Play Integrity verdict |
| `seen_at` | timestamptz | |

Index `player_id`.

### Play

**`matches`**: one row per finished, aborted or void duel.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid pk | uuidv7, minted by `Queue`, `Room` or `Player`; the idempotency key |
| `mode` | mode | |
| `kind` | enum | `queue`, `friend`, `room`, `ghost` |
| `rated` | boolean | |
| `seed` | bigint | |
| `generator` | smallint | generator version in the rules package |
| `settings` | jsonb | room length, fixed band, custom types; empty for queue matches |
| `room` | char(6) null | room code |
| `colo` | text | Cloudflare location the `Duel` ran in, for latency analysis |
| `started_at` | timestamptz | |
| `ended_at` | timestamptz | |
| `ending` | enum | `finished`, `resign`, `forfeit`, `abort`, `void` |

Indexes: `room` where not null. `ending` is kept because resigns, forfeits and aborts are events
that the answers can't show; an admin void changes it and writes `audits`.

**`seats`**: one row per player in a match.

| Column | Type | Notes |
| --- | --- | --- |
| `match_id` | uuid | |
| `seat` | smallint | 0 to 7 |
| `player_id` | uuid null | null for a ghost seat |
| `ghost_match` | uuid null | the recorded seat this ghost plays back |
| `ghost_seat` | smallint null | |
| `result` | numeric(2,1) null | 1, 0.5 or 0; null when aborted or void, and in rooms of 3 or more, which are ranked by score |
| `rating` | real null | before; null when unrated |
| `deviation` | real null | before |
| `rating_after` | real null | |
| `deviation_after` | real null | |
| `volatility_after` | real null | |
| `suspicion` | real null | fair-play score at match end |

Key `(match_id, seat)`; indexes `(player_id, match_id desc)` and `(ghost_match, ghost_seat)`.

`result` is stored because the server decides it with information the answers don't carry:
resigns, forfeits, the latency rule for close finishes and Reach's closest-tile rule. The rating
columns are facts at match time: the result screen's "How this was calculated" shows them, they
survive later rating resets, and they make `ratings` rebuildable. `suspicion` is the output of the
fair-play model version in use at the time, which can't be recomputed after the model changes.

**`answers`**: one row per question reached (Sprint) or round played (Reach, Recall) per seat.

| Column | Type | Notes |
| --- | --- | --- |
| `match_id` | uuid | |
| `seat` | smallint | |
| `idx` | smallint | question or round index |
| `template` | smallint | template id from the rules package |
| `ms` | integer null | server time from shown to correct; null if missed |
| `wrong` | smallint | wrong attempts |
| `value` | integer null | Reach: best tile; Recall: the typed sum |

Key `(match_id, seat, idx)`. Range-partitioned by month on `match_id`: uuidv7 values sort by time,
so each month's bounds are two uuids. About 50 rows per duel, so this is the largest table; at
`multiplayer-backends.md`'s 100k DAU assumption it is roughly 750 million rows a month, and 12
months are kept. The partitions make the purge a `drop`.

`template` is the one denormalised column in the schema. It can be rebuilt from the seed and
generator, but weak-spot stats, "your usual" and the human floors are SQL over many matches, and
regenerating streams for each row there isn't practical.

**`ratings`**: the current Glicko-2 state per player and mode.

| Column | Type | Notes |
| --- | --- | --- |
| `player_id` | uuid | |
| `mode` | mode | |
| `rating` | real | |
| `deviation` | real | as of `played_at` |
| `volatility` | real | |
| `played_at` | timestamptz | last rated game, or the last admin reset |

Key `(player_id, mode)`; index `(mode, rating desc)`.

This is a cache, kept on purpose. Glicko-2 depends on the order of every game, so the current
rating is the after-values of the player's last rated seat, or the last reset in `audits`. Reading
that for one player is cheap, but leaderboards and matchmaking need every player's current rating
sorted, and that would mean a "latest seat per player" scan across `seats` on every read. The row is
written in the same transaction as the seat, and `pnpm db:rebuild-ratings` recomputes it from
`seats` and `audits` to check it. The deviation shown to the player grows with the days since
`played_at`, computed on read.

### Daily and practice

**`puzzles`**: the scheduled daily puzzles.

| Column | Type | Notes |
| --- | --- | --- |
| `day` | date pk | |
| `tiles` | smallint[] | |
| `target` | integer | |
| `generator` | smallint | |

The daily number is the days since launch. The shortest solution comes from the solver in the
rules package. The five-a-day stream is seeded from the date.

**`plays`**: one attempt per player per daily.

| Column | Type | Notes |
| --- | --- | --- |
| `player_id` | uuid | |
| `day` | date | |
| `opened_at` | timestamptz | server time the puzzle opened |
| `closed_at` | timestamptz null | solved, gave up or timed out |
| `path` | jsonb | the steps taken |
| `five` | integer[] | five-a-day times in ms; null entries are misses |

Key `(player_id, day)`; index `day`. Solved, step count and time are computed from `path` and the
two times.

**`drills`**: finished practice sessions and pace lines, uploaded when online.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid pk | made on the device, so a repeated upload is ignored |
| `player_id` | uuid | |
| `mode` | mode | |
| `template` | smallint null | null for a mixed drill |
| `started_at` | timestamptz | clamped to the last 7 days and not later than now |
| `ms` | integer[] | per question; null entries are misses |

Index `(player_id, started_at)`. Drill answers never feed weak-spot stats (`product.md` 2.13),
which is why they're kept apart from `answers`.

### Progress

**`days`**: each local date on which a player did something that counts for the streak.

| Column | Type | Notes |
| --- | --- | --- |
| `player_id` | uuid | |
| `day` | date | the player's local date when it happened |

Key `(player_id, day)`. Written with the rated seat or the daily attempt. The local date is
stored because the player's timezone can change later; recomputing it from timestamps would move
days around after travel. Current streak, longest streak, freezes earned, freezes held and frozen
days are all computed from this list and `outages`.

**`outages`**: periods when the service was down for over an hour, which protect streaks.

| Column | Type |
| --- | --- |
| `starts_at` | timestamptz |
| `ends_at` | timestamptz |

**`leagues`**: one weekly group of up to 30.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid pk | |
| `week` | date | the Monday |
| `tier` | smallint | |
| `band` | smallint | timezone band |

Index `(week, tier, band)`.

**`members`**: who is in which group.

| Column | Type | Notes |
| --- | --- | --- |
| `league_id` | uuid | |
| `player_id` | uuid | |
| `joined_at` | timestamptz | |
| `move` | smallint null | +1, 0 or −1, written at settlement |

Key `(league_id, player_id)`; index `player_id`.

League points are computed from the week's facts. `move` is stored because the settlement is an
announcement: once a player has been told "You moved up to Platinum", a later void or rating refund
mustn't silently move them back. Next week's tier is the last group's tier plus its `move`, and a
player's first tier comes from their Sprint division.

### Social

**`friends`**: one row per pair, requested or accepted.

| Column | Type | Notes |
| --- | --- | --- |
| `a` | uuid | the lower id |
| `b` | uuid | the higher id |
| `asker` | uuid | who sent the request |
| `asked_at` | timestamptz | |
| `accepted_at` | timestamptz null | null while pending |

Key `(a, b)`; index `b`.

**`blocks`**

| Column | Type |
| --- | --- |
| `player_id` | uuid |
| `blocked_id` | uuid |
| `at` | timestamptz |

Key `(player_id, blocked_id)`; index `blocked_id`.

### Money and messages

**`purchases`**: RevenueCat webhook events.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | text pk | RevenueCat's event id |
| `player_id` | uuid | |
| `type` | text | initial purchase, renewal, cancellation, expiration, billing issue, refund |
| `product` | text | |
| `store` | text | |
| `expires_at` | timestamptz null | |
| `at` | timestamptz | |

Index `(player_id, at desc)`.

**`pushes`**: sent notifications, for the daily cap.

| Column | Type |
| --- | --- |
| `player_id` | uuid |
| `category` | text |
| `sent_at` | timestamptz |

Index `(player_id, sent_at)`. Kept 30 days.

### Safety and operations

**`reports`**

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid pk | |
| `reporter_id` | uuid | |
| `subject_id` | uuid | |
| `match_id` | uuid null | |
| `reason` | text | cheating, username, harassment, other |
| `note` | text null | |
| `at` | timestamptz | |
| `closed_at` | timestamptz null | |
| `outcome` | text null | |
| `staff` | citext null | |

Indexes: `subject_id`, and `at` where `closed_at` is null (the queue).

**`sanctions`**: holds, warnings, renames, restrictions and bans.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid pk | |
| `player_id` | uuid | |
| `type` | enum | `hold`, `warn`, `rename`, `restrict`, `ban` |
| `starts_at` | timestamptz | |
| `ends_at` | timestamptz null | null while it lasts; a cleared hold gets an end |
| `reason` | text | |
| `staff` | citext null | null when added by the system |

Index `(player_id, starts_at)`. A fair-play case is a hold: the review queue is the holds that
haven't ended, oldest first, and the 72-hour target is measured from `starts_at`. Ending a hold and
adding a ban are two writes and two audit entries, so no separate cases table is needed.

**`staff`**

| Column | Type | Notes |
| --- | --- | --- |
| `email` | citext pk | the Cloudflare Access identity |
| `role` | text | support, moderator, reviewer, admin |
| `added_at` | timestamptz | |

**`audits`**: every staff action, and rating resets and refunds.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid pk | |
| `staff` | citext | |
| `action` | text | |
| `target` | text | a player, match or puzzle id |
| `reason` | text | |
| `data` | jsonb | the values set, for example a reset rating |
| `at` | timestamptz | |

Index `(target, at)`.

**`events`**: first-party analytics.

| Column | Type | Notes |
| --- | --- | --- |
| `player_id` | uuid null | null when analytics are off or for under-13 guests, which send none |
| `name` | text | |
| `props` | jsonb | |
| `at` | timestamptz | |

Range-partitioned by month on `at`; kept 13 months.

### v1.1

**`contests`**: weekly events (`id`, `format`, `opens_at`, `closes_at`, `seed`). An entry is a
`matches` row with `kind = contest` and one seat, so entries need no table of their own.
Achievements, seasons, follow and activity are computed from existing facts; if a query proves too
slow, a materialized view comes before a table.

### Where each derived value is computed

"Rules" means the pure TypeScript package `packages/rules`, run in the Worker or an object over
facts read from Postgres. "SQL" means a query or view in `packages/db`.

| Value | Computed from | Where |
| --- | --- | --- |
| Questions, answers, Reach puzzles | `seed`, `generator` | Rules, in `Duel`, the app and admin |
| Score of a seat | `answers` | Rules, and a SQL view `scores` for history lists |
| Games per mode, provisional "?" | count of rated `seats`; `ratings.deviation` | SQL, then Rules for the provisional rule |
| Peak rating | max of `seats.rating_after` | SQL |
| Displayed deviation | `ratings.deviation`, days since `played_at` | Rules |
| Division, with the 25-point demotion margin | the player's recent `seats` rating history | Rules |
| Overall weighted rating | `ratings` | Rules |
| Leaderboards and your position | `ratings`, eligibility from `seats`, `sanctions`, `players.settings` | SQL with `rank()`, cached 60 s in the Cache API; friends boards uncached |
| XP per activity, daily caps, pair-limit exclusions | `seats`, `matches`, `plays`, `drills` | Rules over the facts |
| Level | lifetime XP | Rules |
| League points and table | XP for the group's week, `members` | Rules, cached 30 s |
| League tier | last `members.move`, `leagues.tier`, Sprint division | Rules |
| Streak, longest, freezes, frozen days | `days`, `outages` | Rules |
| Daily solved, steps, time, percentile | `plays`, `puzzles` | Rules; percentile in SQL |
| Head-to-head | `seats` joined on `matches` | SQL |
| Ghost pool and uses | `seats`, `matches`, `ratings`, `sanctions`, use counts from `seats.ghost_match` | SQL materialized view `ghosts`, every 10 minutes |
| Human floor per template | 1st percentile of `answers.ms` by top players | SQL materialized view `floors`, nightly |
| "Your usual", weak spots, slowest template | `answers` of the player's last rated seats | SQL |
| Held, banned, restricted | `sanctions` where `ends_at` is null or later | SQL |
| Pro and trial state | latest `purchases` per player | SQL |
| Abort count and queue cooldown | `matches` with `ending = abort` in 24 hours | SQL, read by `Queue` |
| Username change allowed | `names.released_at` | SQL |
| Guest | `signed_up_at` is null | SQL |
| Email | `neon_auth.user` | Neon session |
| Queues, presence, rooms, live duel state | | Durable Objects only |

## Repo layout

A pnpm workspace in the style of Pottage and Linework: `apps/*` and `packages/*`, the shared
Expo catalogue in `pnpm-workspace.yaml`, a root `CLAUDE.md`, and `pnpm check` as the one command
that must pass.

```
apps/
  app/        Expo app: iOS, Android, and the web player export. src/ holds one file per screen
              or concept (duel.tsx, results.tsx, lobby.tsx, socket.ts, session.ts, copy.ts).
              maestro/ holds the flows.
  worker/     Cloudflare Worker and Durable Objects: index.ts (routes), auth.ts, player.ts,
              queue.ts, duel.ts, room.ts, jobs.ts, push.ts, purchases.ts, admin.ts, fakes.ts.
              wrangler.jsonc.
  site/       Astro marketing site and legal pages.
  admin/      Vite and React console behind Cloudflare Access.
packages/
  rules/      Pure TypeScript, imports nothing: generators per mode and version, the answer
              checker, Reach solver, Glicko-2, the matchmaking window and pairing policy, the
              latency rule, scoring, divisions, XP, streaks, leagues, suspicion scoring.
  contract/   zod schemas for HTTP bodies and every WebSocket message, versioned by protocol.
  db/         Drizzle schema, migrations, queries and views; runs on Node and on Workers.
  brand/      Rally tokens, Kanit and Manrope, the mark, icons.
e2e/          Playwright: site, web player, API.
scripts/      ports.ts, load.ts (bot duels), rebuild-ratings.ts, neon-smoke.ts.
.docs/        product, plan, decisions.
```

Rules for the layout, from Pottage's `CLAUDE.md`:

- `packages/rules` imports nothing from the repo or from Cloudflare. It is the part that would
  move to a Node or Colyseus server if Durable Object costs ever call for it; only `duel.ts`,
  `queue.ts`, `room.ts` and `player.ts` would be rewritten.
- `contract` imports only zod. `db` imports `contract`. Apps never import each other.
- One file per concept, longer files rather than many small ones, no `utils`, `helpers`, `types`
  or `components` folders and no barrel files.
- Tests sit beside the code they test.
- Style: 4 spaces, double quotes, semicolons, width 100, no `any`, no `console` in app code, no
  `void` on floating promises, comments only for a non-obvious reason, no phase numbers in code.
  Prettier and ESLint enforce it.
- Commits are a single line, no co-author trailer. Decisions that change the plan get a dated
  entry in `.docs/decisions.md`.

`pnpm check` runs `format:check`, `lint`, `typecheck`, `test` (unit and object tests) and
`check:ports`. CI runs it plus the Playwright suite on every push.

## Local development

### Ports

Rally takes **9500 to 9519**, with the test stack at 19500 to 19519. Nothing was listening there
on 18 December 2026 and no sibling repo's config uses them (9480 to 9482 are this repo's
scratchpad servers; 9490 to 9499 appear in an archived teams-app config). It is registered in the
shared ports memory.

| Port | Service |
| --- | --- |
| 9500 | Site (Astro) |
| 9501 | Worker and Durable Objects (`wrangler dev`) |
| 9502 | Postgres (Docker) |
| 9503 | Metro (Expo) |
| 9504 | Web player (Expo web) |
| 9505 | Admin (Vite) |
| 9506 | Mailpit web |
| 9507 | Mailpit SMTP |
| 9508 | Drizzle Studio |
| 9509 | Fakes: Apple and Google sign-in pages, RevenueCat webhook sender, Expo push sink |
| 9510 | Wrangler inspector |
| 9511 to 9519 | Spare |

`local.yaml` maps `rally.localhost`, `api.rally.localhost`, `admin.rally.localhost` and
`mail.rally.localhost` through the shared dev proxy. Every dev server uses `strictPort`.

### Running it

```sh
pnpm install
pnpm services:up       # Postgres 18 and Mailpit in Docker, waits until healthy
pnpm db:migrate
pnpm dev               # Worker on 9501, site, admin, fakes
pnpm app               # Metro on 9503, then the shared simulator
```

- **Workers and objects locally.** `wrangler dev` runs the Worker and all four object classes in
  workerd through Miniflare, with object storage, R2 and the Cache API persisted under
  `.wrangler/state`. Alarms and WebSocket hibernation work locally, so the full duel runs on one
  laptop.
- **Postgres locally.** Docker `postgres:18` on 9502 as in Pottage. Hyperdrive's binding uses a
  `localConnectionString` pointing at it in `wrangler.jsonc`, so the same code path runs locally.
- **Auth locally.** `RALLY_STAND_INS=1` turns on `StandInAuth` inside the Worker, as in Cellwise:
  any email works, the code is `000000`, and it signs JWTs with a dev Ed25519 key and serves its
  own JWKS at `/fake/neon/.well-known/jwks.json`. `NEON_AUTH_BASE_URL` points there, so the JWT
  verification code is the same as production. The code email still goes through Mailpit, so the
  email itself is tested. The Apple and Google stand-in pages are on 9509. Production refuses to
  start with stand-ins on. To try real Neon, set the `dev` branch's Auth URL instead.
- **Other fakes.** RevenueCat (a script on 9509 posts webhook events), Expo push (the fake records
  messages), App Attest and Play Integrity (a fixed verdict). Real Neon, Resend, RevenueCat and
  Expo push are only used from `staging`.
- **Bots.** `pnpm bots` starts scripted players over WebSocket at a chosen rating and speed, so
  one person can test matchmaking, live duels and rooms on one device.

## Testing

| Layer | Tool | What it covers |
| --- | --- | --- |
| Rules | Vitest | Each generator's stream for fixed seeds against committed golden hashes, per version, so an old version never changes; band constraints and exclusions over many seeds; the Reach solver against brute force; Glicko-2 against Glickman's worked example; the window table and pairing rule; the latency rule; scoring per mode; divisions with the demotion margin; XP caps; streaks with freezes, outages and timezone changes; league settlement and tiers. |
| Objects | Vitest with `@cloudflare/vitest-pool-workers` | `Duel`: a full duel between two test sockets, the wrong-answer lock, the end at 20 and at 90 s by alarm, reconnect with a snapshot, forfeit after 20 s, abort, resign, a restart from the checkpoint, a duplicated result write leaving one row. `Queue`: pairing, widening, blocked and held players, the ghost offer at 8 s. `Room`: codes, host changes, the 7-day reuse rule. Auth: valid, expired, wrong issuer, unknown `kid`, guest tokens. |
| Database | Vitest against Docker Postgres | Migrations from empty, every view in the derived-values table against fixtures, the merge of a guest into an account, deletion, `rebuild-ratings` matching `ratings`. |
| Web | Playwright | The site, the guest ghost duel in the web player driven by keyboard, sign-in with the stand-in, and the API's contract. |
| Mobile | Maestro on "Shared iPhone 17 Pro" (`79F65AB7-1C89-46C4-8748-BA64272A6136`) and the shared Android emulator | First run to ghost duel to Save your rating; sign-in by email code; a live duel against a bot; rematch; a room with a bot; the daily; reconnect after backgrounding. One Maestro run at a time, output under the session scratchpad. |
| Load | `scripts/load.ts` against `staging` | Bot pairs ramped to 1,000 concurrent duels: relay latency p50 and p95, answer acknowledgement p95, result write time, Neon connections and CPU, and object GB-seconds from Cloudflare's analytics. |

## Milestones

Estimates are my own, for one engineer working with agents, and will move.

### M0. Spikes (about 1 week)

Answer the questions that could change the architecture before building on it.

- A throwaway `Duel` with two bot sockets on a `staging` Worker, running 1,000 duels: measure
  billed GB-seconds per duel with and without a pending end alarm, to settle whether a scheduled
  alarm blocks hibernation (`multiplayer-backends.md`'s open cost question).
- Hyperdrive from inside a Durable Object to a Neon `dev` branch: a transaction with
  `on conflict do nothing`, timed.
- Neon Auth from the Worker: `@neon/auth/server` under `nodejs_compat`, `get-session` returning
  `set-auth-jwt`, `jose` verification, and native Apple `signIn.social` with an `idToken` on the
  shared simulator. Also note session length and whether OTP sign-in creates users.
- Latency from India: bot duels from a machine in India (a beta tester's laptop or, with Naib's
  go-ahead, a small VM in ap-south-1) against `staging`, recording round-trip times and the
  `colo` each object ran in.

**Accepted when** each spike has a written answer in `.docs/decisions.md`, with numbers, and the
fallbacks above are chosen where a spike failed.

### M1. Rules package (about 1.5 weeks)

Sprint, Reach and Recall generators with version 1 frozen, the checker, the Reach solver and puzzle
pool builder, Glicko-2, the matchmaking policy, the latency rule, scoring, divisions, XP, streaks,
leagues and suspicion scoring.

**Accepted when** the rules tests above pass, golden hashes are committed, and the same functions
run in Node, workerd and the app (a shared smoke test in each).

### M2. Live duels (about 2.5 weeks)

The Worker, `Player`, `Queue` and `Duel`, ghost duels, the outbox and the result write, R2 logs,
the stand-in auth with guest tokens, Docker Postgres with the v1 schema, bots.

**Accepted when** two bots and a person can play rated Sprint, Reach and Recall locally; the
object tests pass; killing the database mid-match still saves the result once it returns; a
restart mid-duel resumes from the checkpoint; ratings in `ratings` match `rebuild-ratings`.

### M3. Accounts (about 1.5 weeks)

Neon Auth through the Worker (email code with the Resend webhook, Google with the handoff, Apple
native or by redirect from M0), usernames and `names`, the age gate, guest merge, sign-out,
deletion, devices and integrity verdicts.

**Accepted when** each method signs in on iOS, Android and the web against the `dev` branch;
`neon-smoke.ts` passes; a guest's ghost duel becomes the account's first rated game; deleting an
account removes our rows and the Neon user.

### M4. The app (about 3 weeks)

The Rally screens: first run, lobby, matchmaking with ghost offer and pace line, the duel for each
mode, results with rating maths and timing, rematch, profile, history, settings with the
accessibility options; the web player guest duel; push permission at the right moments.

**Accepted when** the Maestro flows pass on the shared simulator and the Android emulator, the
Playwright web player flow passes, the first question appears within 15 seconds of first launch
on a mid-range Android phone, and the web player's first load is measured and acceptable.

### M5. Progress and social (about 2.5 weeks)

The daily and five a day with share text, streaks, XP and levels, leagues with settlement, the
leaderboards, friends, blocks, challenges, rooms up to 8, presence, push categories and the cap.

**Accepted when** the database view tests pass, a league week settles correctly with bots across
timezone bands, a room of 8 (bots and devices) plays Sprint, and challenges arrive by push within
5 seconds on a real device.

### M6. Safety, money and operations (about 2 weeks)

Fair-play holds and pairing, reports, the admin console v1 (player lookup, match inspector with
replay from seed and log, queues, actions with audits, daily schedule, queue health, config), Pro
through RevenueCat with the Pro surfaces, first-party analytics, Sentry.

**Accepted when** a seeded cheating bot is held within one nightly run and paired only with held
players and ghosts; every admin action writes `audits`; a sandbox purchase turns Pro on and a
refund turns it off; the analytics events in `product.md` 6.3 arrive.

### M7. Launch readiness: the v1 cut (about 2 weeks)

The load test, the site and legal pages, store listings, TestFlight and Play internal testing,
then a closed beta of a few hundred players that also fills the ghost pool.

**Accepted when** the load test meets the budgets in `product.md`'s realtime table at 1,000
concurrent duels, the beta's median queue wait and ghost share are within the targets, crash-free
sessions are above 99.5%, and the open decisions below are settled.

**After v1 (v1.1):** weekly events (`contests`), replays, seasons, achievements, follow and
activity, the full web app with Stripe, Estimate and Endurance, signed-in devices list.

## Risks

| Risk | Why it matters | How it's measured early | Mitigation |
| --- | --- | --- | --- |
| Durable Object duration billing | Cloudflare bills GB-seconds while an object is active. A duel exchanges messages every second or two, so it is rarely idle anyway, and it isn't clear whether a pending end alarm blocks hibernation. At 100k DAU this is the difference between about $300 and $2,900 a month in `multiplayer-backends.md`'s estimate. | M0 spike with 1,000 bot duels, read from Cloudflare's analytics; again in the M7 load test | Keep duels short-lived, delete storage at the end, and keep the rules portable so duels can move to a Node server if this dominates. |
| Neon connections from Workers | Many isolates and objects each opening connections could exhaust Neon's limit. | M0 spike; M7 load test watching Neon's connection count | Hyperdrive pools in front of Neon; Postgres is outside the duel loop; writes are one transaction per match. Fallback: the HTTP serverless driver. |
| Hyperdrive inside objects unconfirmed | No Cloudflare page says it is supported. | M0 spike | HTTP serverless driver from objects; or objects hand results to the Worker through a service binding. |
| Latency in India | Matiks' players are mostly in India. Objects are placed near the first request or a location hint, and a pair split across regions sees one side's round trip. | M0 from an Indian vantage point; `matches.colo` and client round trips in the beta | Location hints per pair; prefer same-region pairs (already in the policy); the latency rule for close finishes. |
| Native Apple sign-in through Neon | Undocumented; failed to be confirmed for Linework. | M0 prototype | Apple by web redirect with the handoff; or self-hosted Better Auth on the same Neon database. |
| Neon Auth beta parts | The server toolkit, the user API and the 0.x SDK are labelled beta, and OTP limits are fixed and unpublished. | M0 and M3 | Pin the SDK exactly, keep our own rate limits in the `Player` object, and keep the provider behind a seam with a stand-in. |
| Generator compatibility | Ghosts, replays and history rebuild questions from the seed; a changed generator breaks them. | Golden hashes in CI from M1 | Old versions stay in the package, selected by `matches.generator`. |
| A hot `Queue` object | One object per mode serialises all searches for that mode. | M7 load test | Shard queues by rating band and region when a single object passes a measured limit. |
| Two vendors in the sign-in path | A Neon Auth outage stops new sign-ins. | Uptime checks from M3 | Signed-in players keep playing for 15 minutes per token and the refresh errors are distinguished from "signed out", as in Cellwise. |

## Open decisions

Carried from `product.md`, with a recommendation for each, plus three this plan adds.

1. **League tiers and rating divisions share names.** Keep the metals for rating divisions and
   give weekly leagues their own names. The design's "Gold league" copy changes.
2. **Overall rating.** Keep the fixed 50/30/20 weighting. It is computed, not stored, so changing
   the weights later costs nothing.
3. **Rated friend duels.** Allow them with the limit of 3 rated games per pair per day. The limit
   is a query over `seats`, so it costs little to enforce.
4. **Under-13 players.** Block at launch. School accounts need their own legal work and can come
   with the Teams plan.
5. **Pricing.** Set regional prices from day one through the store tiers, show yearly first, and
   keep the 7-day trial. RevenueCat makes changing the offer a configuration change.
6. **Day boundaries.** Local midnight. `days` stores the local date, which is what makes this
   reliable across timezone changes.
7. **Launch region.** With Durable Objects the duel runs near the players wherever they are, so
   this decision is now only where Neon lives. I'd put it in AWS us-east-2 like Cellwise and
   Linework unless the launch markets India first, in which case the closest AWS region to India
   that Neon offers. M0's latency spike informs it.
8. **Orange as brand and "you".** Keep it, with the blue alternative for players who find orange
   hard to read. Colour tokens are set in M4, so this needs an answer before then.
9. **Name.** Run the trademark and store-name checks before M7; the domain and bundle ids are
   needed by M3 for Universal Links and Apple sign-in.
10. **Apple sign-in method** (new). Native if M0's prototype passes; otherwise web redirect for v1.
11. **Web player technology** (new). Expo web export, falling back to a small renderer over the
    rules package if the bundle is too heavy for a landing page.
12. **Email code wording** (new). `product.md` 1.4 promises a 15-minute code with five attempts;
    Neon fixes those. I'd change the copy to match Neon after M0 rather than build our own codes.

## Sources

Read on 18 December 2026.

- Neon Auth JWT plugin: EdDSA, 15 minutes, JWKS at `/.well-known/jwks.json`, `iss` and `aud` set to
  the Auth URL's origin, `set-auth-jwt` header: https://neon.com/docs/auth/guides/plugins/jwt
- Neon on Cloudflare Workers, Hyperdrive recommended with a native driver and the direct string,
  serverless driver as the alternative: https://neon.com/docs/guides/cloudflare-workers
- Neon Auth OAuth providers (Google, GitHub, Vercel, Microsoft, Apple, Discord; web redirect only):
  https://neon.com/docs/auth/guides/setup-oauth
- Neon Auth Magic Link (5 to 1,440 minutes, `send.magic_link` webhook):
  https://neon.com/docs/auth/guides/plugins/magic-link
- Durable Objects WebSockets and hibernation ("Events such as alarms, incoming requests, and
  scheduled callbacks prevent hibernation"; no duration charges while hibernated):
  https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- Hyperdrive pooling (transaction mode, no session advisory locks):
  https://developers.cloudflare.com/hyperdrive/concepts/connection-pooling/
- Hyperdrive inside Durable Objects: no official page found; one community example,
  https://answeroverflow.com/m/1309671759439597628 (unverified).

From sibling repos (docs and code only; no `.env` files read): `cellwise/.docs/auth.md`,
`api-and-data.md`, `local-development.md`, `deploy.md` and `AGENTS.md` for the proxy, stand-in,
branches and migrations; `linework/.docs/neon-auth-plan.md` (Neon facts checked 9 December 2026)
for the Apple gap, the Google handoff and the OTP webhook; `tondo/.docs/data-model.md` and
`deploy.md` for using Neon's user id as the primary key; `basilday/CLAUDE.md`, `package.json`,
`pnpm-workspace.yaml` and `docker-compose.yml` for the layout and conventions.
