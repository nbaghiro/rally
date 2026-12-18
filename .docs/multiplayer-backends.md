# Multiplayer backends for Rally

Rally is the working name. This compares hosted multiplayer backends and a roll-your-own
baseline for its live duels, then recommends one for v1. The product context is in
`concept.md` and `research.md`.

All vendor docs and pricing pages were read on **18 December 2026**. I did not sign up for
anything, log in or call a paid API. Facts I could not confirm on an official page are marked
**unverified**. Every cost figure is my own estimate from list prices, and the inputs are listed
below so they can be changed.

**Update, 18 December 2026.** Naib chose Durable Objects for the live layer, as recommended, but Neon Postgres and Neon Auth instead of Supabase for accounts and data, to match his other apps. `plan.md` is the build plan that follows from that; the Supabase parts below are kept as the comparison.

## Summary

For v1 I recommend **Cloudflare Durable Objects for the live layer** (matchmaking, duel rooms,
friend rooms and presence) **with Supabase for accounts and data** (auth with Apple, Google and
magic link, Postgres for profiles, ratings, leaderboards, leagues and the daily puzzle). Each duel
runs as one small TypeScript object near both players, holds the questions in memory, checks
every answer and pushes progress straight down both sockets. There are no servers, regions or
connection pools for us to run.

The runner-up is **Nakama**, either self-hosted or on Heroic Cloud. It ships the most
game features (matchmaker, authoritative matches, leaderboards, tournaments that can model
leagues, friends, presence, chat), but its JS client was last published in June 2024, the
open-source build is meant to run as a single node, and Heroic Cloud does not publish prices.

Rough monthly cost of the recommended path at list prices, with the assumptions below:

| | 1k DAU | 10k DAU | 100k DAU |
| --- | --- | --- | --- |
| Cloudflare (Workers Paid plus Durable Objects) | $5 to $30 | $30 to $290 | $300 to $2,900 |
| Supabase (Pro, compute, MAU overage) | $25 | $75 | $1,100 |
| **Total** | **about $30 to $55** | **about $100 to $370** | **about $1,400 to $4,000** |

The range comes from one open question: whether a duel object can hibernate between messages
while it waits for its 90-second end timer. If it can't, it is billed for the full two minutes of
every duel, and that is the upper figure. At 100k DAU the duration meter is the largest line, so
the duel logic should live in a plain TypeScript package that could also run on a Node server
if that cost becomes a problem.

Whichever backend we pick, we still build the game itself: question generation and answer
checking, Glicko-2 per mode, the matchmaking policy and ghost fallback, ghost recording and
playback, leagues and divisions, fair-play checks and the result screen data. No vendor here
ships those for a maths duel.

## Ranking

Ranked by fit for Rally: short, turn-light 1v1 duels with small messages, TypeScript clients on
React Native and web, a small team, and server-side question generation and validation.

| # | Option | Verdict |
| --- | --- | --- |
| 1 | Cloudflare Durable Objects + Supabase | Recommended. Authoritative TS room per duel at the edge, plain WebSockets, no servers. We build matchmaking, ratings and leaderboards. |
| 2 | Nakama (self-hosted or Heroic Cloud) | Runner-up. Most features out of the box; stale JS client, single-node open source, gated pricing. |
| 3 | Colyseus Cloud + Supabase | Closest like-for-like alternative to 1. TS rooms on Node with a rank-based queue room, React Native listed as supported, from $15 a month per location. We run more of the topology. |
| 4 | Roll-your-own (Node or Go, Postgres, Redis) | Cheapest at scale and fully portable, with the most ops: deploys, scaling, regions, reconnects. |
| 5 | Convex | Simplest programming model and server-authoritative by design, but single region and per-call pricing grows fast with per-answer mutations. |
| 6 | Rivet (Actors) | Capable TS actor runtime, but the company now leads with AI agents, React Native isn't documented and each cluster is single region. |
| 7 | Supabase on its own | Works, but answers go through an Edge Function and Postgres before a broadcast, and per-message pricing is the highest here at 100k DAU. |
| 8 | Firebase | Works with RTDB plus Cloud Functions, with extra hops and cold starts, three RTDB regions and the most lock-in. Dynamic Links ends 11 January 2027, which affects email-link sign-in. |
| 9 | Ably, Pusher | Good transport, no server logic, so we'd run our own server anyway and pay twice. Ably moved to MAU pricing on 5 November 2026. |
| 10 | AWS GameLift (FlexMatch) | FlexMatch has the exact widening rules we want and can run standalone, but the Realtime client is C# only and everything else is assembly from AWS parts. |
| 11 | PlayFab | Good matchmaking and leaderboards, but its realtime Lobby and Matchmaking SDKs are C/C++, the JS SDK is REST only and wasn't released in 2026, and the free tier is now 1,000 lifetime players. |
| 12 | Edgegap | Built-in widening matchmaker, but it starts a container per match and has no JS SDK. Built for engine game servers. |
| 13 | Photon (Realtime, Fusion, Quantum) | Relay only on the public cloud; server logic is C# plugins on Enterprise or self-hosted. Fusion and Quantum are Unity only. The new JS client is WebAssembly, with no React Native statement. |
| 14 | Unity Gaming Services | Generous free matchmaker and leaderboards, but Relay and the new server-authoritative tooling are Unity only, and Multiplay hosting ended on 1 April 2026. |
| 15 | Liveblocks | Built for collaborative documents and priced per user-minute; about $120k a month at 100k DAU. |
| – | Hathora | Not an option. Its game hosting shut down on 5 May 2026. |

## Workload assumptions

These drive every cost figure. Change them and the totals move roughly in proportion.

| Input | 1k DAU | 10k DAU | 100k DAU | Basis |
| --- | --- | --- | --- | --- |
| MAU | 4k | 40k | 400k | 4 × DAU, my assumption |
| Duels per day | 5k | 50k | 500k | 10 per player per day, 2 players per duel; ghost duels counted as duels |
| Duels per month | 150k | 1.5M | 15M | 30 days |
| Time connected per duel | 120 s | 120 s | 120 s | 90 s play plus countdown and result |
| Messages per duel | ~200 | ~200 | ~200 | ~50 answers in, ~150 progress and events out, each under 200 bytes |
| Peak concurrent connections | 50 | 500 | 5,000 | 5% of DAU, my assumption |
| Egress per duel | ~100 KB | ~100 KB | ~100 KB | Includes framing and TLS overhead, my assumption |

Costs are monthly, in USD, at list price, before tax and support plans, and leave out
engineering time, email sending, RevenueCat, analytics and error tracking.

## Cost comparison

| Option | 1k DAU | 10k DAU | 100k DAU | How it was estimated |
| --- | --- | --- | --- | --- |
| Cloudflare DO + Supabase | $30 to $55 | $100 to $370 | $1.4k to $4k | See the recommended path below |
| Nakama, self-hosted | ~$40 | ~$80 | ~$250 to $400 | One VM (Fly performance-1x $33 to performance-2x $66, or larger at 100k) plus managed Postgres ($19 to $72). Single node, no failover. |
| Nakama, Heroic Cloud | ~$600+ (unverified) | ~$600+ (unverified) | ~$1.2k to $2k+ (unverified) | Pricing page is gated. A search summary of the AWS Marketplace listing gives about $400 per Nakama CPU-month and $200 per DB CPU-month; the listing I opened showed no prices. |
| Colyseus Cloud + Supabase | ~$45 | ~$185 | ~$1.3k to $1.5k | $18 to $72 per server per location, 1 location at 1k and 3 at 10k and 100k, plus Upstash $20 for multi-process presence, plus Supabase as below |
| Roll-your-own | ~$35 | ~$110 | ~$250 to $1.3k | 2 small Fly VMs, Fly or Neon Postgres, Upstash fixed plan. The upper 100k figure adds Supabase Auth at 400k MAU; own auth would avoid it. |
| Convex | ~$59 | ~$550 | ~$5.6k | ~170 function calls per duel (each answer is a mutation plus two subscription updates), Professional with 2 seats |
| Rivet Cloud + Supabase | ~$70 | ~$145 | ~$1.55k | Hobby $18 plus one $29 or $52 node; Team $156 plus two $148 nodes at 100k; one region |
| Supabase only | ~$105 | ~$960 | ~$10.2k | 200 Realtime messages and 50 Edge Function calls per duel |
| Firebase only | ~$10 | ~$200 | ~$3.5k | RTDB downloads, 50 function calls per duel, Identity Platform MAU above 50k (whether that applies without upgrading is unverified) |
| Ably + own server | ~$165 | ~$1.26k | sales quote (list extrapolation ~$19k) | MAU packages: 5k MAU $129, 50k MAU $1,149 (annual billing), $0.05 per MAU over; plus own server. Message volume is high for an MAU plan, and fair-use thresholds are not published. |
| Pusher + own server | ~$135 | ~$810 | Enterprise quote | ~3M counted messages a day at 1k (Pro $99), ~30M at 10k (Growth $699), ~300M at 100k (over every listed plan) |
| Photon Realtime + own server | ~$45 | ~$205 | ~$1.75k | CCU plans: Basic 200 CCU $8, 500 CCU $95, Premium $0.29 per peak CCU ($580 minimum); plus our own validation server |
| AWS GameLift (FlexMatch + EC2) | ~$80 | ~$250 | ~$1.5k to $2k | FlexMatch $20 per million player packages and $1 per matchmaking hour (AWS says 1M packages usually stay under 720 hours), c6a.large at $0.099 an hour per region; plus own auth and data |
| PlayFab | ~$50+ | ~$400+ | ~$3.5k+ | ~20 matchmaking requests per duel at $9.90 per million, plus Multiplayer Servers VMs whose rates I could not read (unverified) |
| Unity Gaming Services | ~$10+ | ~$110+ | ~$1.1k+ | Matchmaker, Lobby, Leaderboards and Friends free under fair use; Cloud Code at $1.50 per million calls for 50 calls per duel. Still needs a room server we host elsewhere. |
| Edgegap | ~$190 | ~$970 | ~$8.7k | 0.25 vCPU container per duel for 2 minutes at $0.00115 per vCPU-minute, plus a Studio matchmaker (about $105, Edgegap's estimate) |
| Liveblocks | ~$1.2k | ~$12k | ~$120k | 4 collaboration user-minutes per duel at $0.002 each; also over Pro's 1,000 active rooms a month |

Supabase in the rows above is Pro at $25, with a Medium compute add-on at 10k ($60 less the $10
credit) and Large at 100k ($110 less the credit), plus 300k MAU over the 100k included at
$0.00325 each ($975). MAU is the biggest Supabase line at 100k DAU and depends on the 4 × DAU
guess.

## The recommended path

### Why Durable Objects and Supabase

- **It matches the shape of a duel.** A Durable Object is a single-threaded object with its own
  memory, storage and WebSockets, addressed by name. One object per duel holds the seed, the
  question list and both scores, checks each answer in order and sends progress to both players
  with no pub/sub hop. Our messages are tiny and turn-light, so one object easily handles a duel.
- **It runs near the players.** An object is created in the Cloudflare location nearest the first
  request, or in a region we pass as a `locationHint` (wnam, enam, weur, apac and others). The
  matchmaker can place each duel between its two players. Objects don't move after creation.
- **Clients need no SDK.** React Native and browsers both have WebSockets; `partysocket` (ISC)
  adds reconnection and buffering. All game code is TypeScript, shared with the clients.
- **It removes the ops we'd least want to own.** There are no servers, autoscaling, deploy
  draining, sticky sessions or regional fleets. Ghost duels, friend rooms and later group rooms
  are more objects of different classes.
- **Supabase covers the account side.** Auth has Apple, Google and magic link, with native Apple
  sign-in on iOS through `expo-apple-authentication`. Postgres holds everything durable, and its
  JWTs can be checked in the Worker against the project's JWKS endpoint
  (`/auth/v1/.well-known/jwks.json`) without a network call per request.
- **The bill starts small.** At 1k DAU the whole stack is about the price of the two base
  plans.

### What it costs us

- **We build matchmaking, ratings, leaderboards and leagues.** These are well understood for a
  1v1 game: a sorted queue per mode and region, the `glicko2` npm package (MIT, typed), indexed
  Postgres queries and a weekly job.
- **Duration billing.** Each object is billed as 128 MB for the time it is active or idle but
  unable to hibernate. Cloudflare's WebSocket guide says "events such as alarms, incoming
  requests, and scheduled callbacks prevent hibernation", and it is not clear to me whether a
  scheduled-but-not-yet-fired alarm keeps the object awake. Until we measure it, plan for the
  upper figure: about $2,900 a month in duration at 100k DAU.
- **Cloudflare lock-in at the room layer.** The Workers and Durable Object APIs are specific to
  Cloudflare, and there is no production self-host equivalent of global object placement. Keeping
  the duel logic in a pure package limits this: the same rules can run inside a Colyseus room or a
  Node server.
- **Two vendors.** Auth tokens cross from Supabase to Cloudflare, and match results cross back.
  Both directions are short and well documented.
- **Postgres is single region.** It is only touched at the start and end of a duel, never during
  play, so its distance does not affect in-duel latency.
- **PartyKit's hosted platform shut down on 23 October 2026.** Its libraries (`partyserver`,
  `partysocket`) live on as open source on top of Durable Objects in our own account; that is
  the part we'd use.

### Architecture sketch

```
 Expo app (iOS, Android)  ·  web player
   │                     │
   │ HTTPS               │ WSS (token from Supabase Auth)
   ▼                     ▼
 Supabase              Cloudflare Worker  ── verifies JWT against Supabase JWKS
 ├ Auth: Apple,          │
 │ Google, magic link    ├─▶ UserDO (one per player)
 ├ Postgres:             │     home socket while the app is open: presence, invites,
 │  profiles, ratings,   │     "match found", rating changes. Hibernates when quiet.
 │  matches, answers,    │
 │  leaderboards,        ├─▶ MatchmakerDO (one per mode and region)
 │  leagues, daily,      │     queue by rating; widen the window every 2 s; at 8 s offer a
 │  ghosts               │     ghost; create the DuelDO with a location hint between players
 ├ pg_cron: weekly       │
 │  league rollover      ├─▶ DuelDO (one per duel, or per ghost duel)
 │                       │     seed → questions, one at a time; validate each answer and
 │                       │     stamp server time; push progress to both; end at 20 correct
 │                       │     or 90 s; write the result
 │                       │
 │                       └─▶ RoomDO (friend rooms, up to 8)
 │                             host settings, invite code, then the same duel rules
 │
 └◀── match result, per-answer timings, Glicko-2 update in one transaction
      (Worker → Postgres through Hyperdrive or Supabase's API with a secret key)
```

A duel, step by step:

1. The player taps Play. The app's UserDO sends a ticket (player, mode, rating, deviation,
   rough region) to the MatchmakerDO for that mode.
2. The matchmaker pairs tickets whose ratings fall inside a window that widens every few
   seconds. After 8 seconds without a match it offers the player a labelled ghost run at their
   rating, loaded from Postgres.
3. On a match it creates a DuelDO with a location hint, and both UserDOs push "match found"
   with a short-lived match token.
4. Both apps open a WebSocket to the DuelDO. It sends a countdown, then question 1. Questions
   are generated server-side from the seed and released one at a time, so the client never holds
   the next answer.
5. Each answer is checked in the object, stamped with server time, and turned into a progress
   update for both sockets. A wrong answer starts the one-second lock on the server too.
6. At 20 correct or 90 seconds the object computes the result and writes it, with the
   per-answer timings, to Postgres. The rating change for each mode is computed with Glicko-2 in
   the same transaction (half weight for ghost duels), and the UserDOs push the new rating.
7. Leaderboards read from indexed tables, with the top-100 per region cached for a minute. A
   weekly job closes leagues, moves players between divisions and forms new groups of 30.

Ghost recordings are the per-answer timings of real duels, already stored for the result screen,
so they cost nothing extra to collect.

### What we build either way

- The question generator for each mode, seeded and scaled to the pair's rating, and the answer
  checker. This is the game.
- Glicko-2 per mode, provisional ratings and the weighted overall rating.
- The matchmaking policy: window widening, regions, the 8-second ghost offer, and avoiding
  repeat opponents.
- Ghost recording, selection and playback.
- Weekly leagues of 30, divisions and promotion, and the per-region top-100.
- Friend rooms with codes and links, and later group rooms and contests.
- Fair-play checks on solve times and patterns, reports and a review queue.
- The result screen data, history and Pro analysis.
- The daily puzzle and streaks.

Nakama would take the leaderboard, tournament, friends and presence plumbing off this list, but
not the items that make the product what it is.

### When to reconsider

- **If duration cost dominates at scale**, move DuelDOs to a Node server (Colyseus or our own)
  in two or three regions; the pure duel package makes this a port of the transport, not the
  rules.
- **If social features grow** (clubs, chat, group tournaments), Nakama's built-ins become more
  valuable, and a move to it is worth costing again.
- **If players cluster in one region** (Matiks' are mostly in India), place the matchmaker and
  Supabase there first.

## Vendor notes

Each section covers what the service handles, SDKs for React Native and web, server authority,
regions, pricing, lock-in, ops, users and fit. Sources follow each section.

### Cloudflare Durable Objects (and PartyKit / PartyServer)

- **Status:** SQLite-backed objects went GA in April 2025 and reached the Free plan in August
  2025; SQLite storage billing began in January 2026. PartyKit joined Cloudflare in 2024, and
  its hosted platform stopped deploys on 16 October 2026 and shut down on 23 October 2026. The
  libraries continue on Durable Objects.
- **Handles:** stateful objects with WebSockets (including a hibernation API), alarms, per-object
  SQLite storage. No auth, matchmaking, leaderboards, ratings, friends or chat products.
- **SDKs:** none needed; plain WebSocket. `partysocket` for reconnects. Whether it has React
  Native caveats is unverified.
- **Server authority:** full. Question generation and validation run inside the object.
- **Regions:** objects are created near the first request or by location hint, and stay there.
  Workers run at every Cloudflare location.
- **Pricing:** Workers Paid has a $5 monthly minimum. Durable Objects include 1M requests, then
  $0.15 per million; incoming WebSocket messages count at 20:1 and outgoing messages are free.
  Duration includes 400k GB-s, then $12.50 per million GB-s, billed at 128 MB per object while it
  is active or unable to hibernate. SQLite writes: 50M included, then $1 per million.
- **Lock-in and self-host:** the `workerd` runtime is open source, but object placement is not
  self-hostable (unverified). Game logic in plain TS ports easily.
- **Ops:** low.
- **Users:** Cloudflare's own multiplayer Doom demo, a Unity demo and a game-jam spotlight. I
  found no commercial studio case study.
- **Fit:** strong for short authoritative rooms; we build the game services.
- Sources: [DO pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/),
  [WebSockets and hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/),
  [data location](https://developers.cloudflare.com/durable-objects/reference/data-location/),
  [limits](https://developers.cloudflare.com/durable-objects/platform/limits/),
  [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/),
  [SQLite GA](https://developers.cloudflare.com/changelog/2025-04-07-sqlite-in-durable-objects-ga/),
  [PartyKit docs and shutdown notice](https://docs.partykit.io/),
  [PartyServer migration](https://docs.partykit.io/guides/migrate-to-partyserver/),
  [cloudflare/partykit](https://github.com/cloudflare/partykit),
  [multiplayer Doom](https://blog.cloudflare.com/doom-multiplayer-workers).

### Supabase

- **Status:** active and well funded; Realtime added Broadcast from Database (April 2025) and
  Broadcast Replay. Legacy `anon` and `service_role` keys are planned to be replaced in early
  2027.
- **Handles:** Auth (Apple, Google, magic link and more), Postgres, Realtime (Broadcast,
  Presence, Postgres Changes), Edge Functions, storage, `pg_cron`. No matchmaking, ratings or
  leaderboards.
- **SDKs:** `@supabase/supabase-js` for web and React Native (with AsyncStorage and a URL
  polyfill); mature.
- **Server authority:** through Edge Functions or Postgres functions, then a broadcast. There is
  no in-memory room, so each answer is several hops, and Realtime does not guarantee delivery.
- **Regions:** one region per project for the database; Edge Functions run near the user unless
  pinned.
- **Pricing:** Pro $25 a month with 100k MAU (then $0.00325), 5M Realtime messages (then $2.50
  per million), 500 peak connections (then $10 per 1,000), 2M function calls (then $2 per
  million). A broadcast counts once sent plus once per receiver. Compute add-ons from about $10
  (Micro) to $110 (Large).
- **Lock-in and self-host:** Apache-2.0 main repo and Realtime; data is plain Postgres. Low.
- **Ops:** low to medium (compute sizing, pooling).
- **Users:** game customers listed (Loot Donkey, Flick Games) use the database, auth and
  functions, not Realtime for live play.
- **Fit:** strong for accounts and data, weak for the duel loop on its own.
- Sources: [pricing](https://supabase.com/pricing),
  [Realtime message counting](https://supabase.com/docs/guides/platform/manage-your-usage/realtime-messages),
  [Realtime limits](https://supabase.com/docs/guides/realtime/limits),
  [Broadcast](https://supabase.com/docs/guides/realtime/broadcast),
  [Edge Function limits](https://supabase.com/docs/guides/functions/limits),
  [React Native quickstart](https://supabase.com/docs/guides/auth/quickstarts/react-native),
  [Apple sign-in](https://supabase.com/docs/guides/auth/social-login/auth-apple),
  [signing keys and JWKS](https://supabase.com/docs/guides/auth/signing-keys),
  [compute add-ons](https://supabase.com/docs/guides/platform/compute-and-disk).

### Nakama and Heroic Cloud

- **Status:** active. Nakama v3.43.0 was released on 14 December 2026 (Apache-2.0, about 13.9k
  GitHub stars). Heroic Cloud 2.0 was announced in January 2026.
- **Handles:** matchmaker, authoritative matches, leaderboards (seasonal, "around me"),
  tournaments with CRON resets and a tiered-leagues guide, friends, groups, parties, chat,
  presence, notifications, storage, purchase validation, auth (device, email and password, Apple,
  Google, Game Center, Facebook, Steam, custom). No magic link (custom auth hook) and no Glicko-2.
- **Matchmaking:** tickets with properties and a query; the window doesn't widen on its own.
  The docs suggest submitting more permissive tickets over time, or using server hooks. The
  default 15-second interval would need lowering for an 8-second ghost offer.
- **SDKs:** `@heroiclabs/nakama-js`, last published to npm as 2.8.0 on 21 June 2024 (the repo is
  still active). Documented React Native use; a base64 polyfill may be needed (unverified).
- **Server authority:** match handlers in TypeScript, Go or Lua, with a tick loop. One node runs
  thousands of matches. The TS runtime is an embedded JS VM, not Node, so npm packages need care.
- **Regions:** Heroic Cloud on GCP or AWS in North America, Europe and Asia; per-deployment
  region details unverified.
- **Pricing:** Heroic Cloud pricing is by Nakama CPU and database CPU with no DAU limits, but the
  page shows no figures. The AWS Marketplace rates quoted above are unverified. Self-hosting costs
  a VM and Postgres.
- **Lock-in and self-host:** Apache-2.0. Cluster-wide presence and match migration appear to be
  Enterprise features, which suggests open source is single node (unverified).
- **Ops:** low for one self-hosted node; scaling past it is the constraint.
- **Users:** Paradox, Remedy, Zynga, Bandai Namco, EA, Mattel (Pictionary Air), Kwalee, Gram
  Games, Catan Universe and others.
- **Fit:** good; the most complete game backend here.
- Sources: [nakama repo](https://github.com/heroiclabs/nakama),
  [matchmaker](https://heroiclabs.com/docs/nakama/concepts/multiplayer/matchmaker/),
  [authoritative multiplayer](https://heroiclabs.com/docs/nakama/concepts/multiplayer/authoritative/),
  [tournaments](https://heroiclabs.com/docs/nakama/concepts/tournaments/),
  [authentication](https://heroiclabs.com/docs/nakama/concepts/authentication/),
  [JS client](https://heroiclabs.com/docs/nakama/client-libraries/javascript/),
  [pricing](https://heroiclabs.com/pricing/),
  [Heroic Cloud 2.0](https://heroiclabs.com/blog/announcing-heroic-cloud-2/),
  [customers](https://heroiclabs.com/customers/),
  [AWS Marketplace listing](https://aws.amazon.com/marketplace/pp/prodview-zfxkalyjehlh2).

### Colyseus and Colyseus Cloud

- **Status:** active. 0.18 (August 2026) added prediction and lag compensation; MIT, about 7.7k
  stars.
- **Handles:** rooms with binary delta state sync, a matchmaker (`joinOrCreate`, filters), a
  queue room that groups by rank with a custom `compare`, a beta auth module (email, anonymous,
  OAuth; Apple and magic link not mentioned), presence across processes with Redis. No
  leaderboards, ratings, friends, tournaments or chat service.
- **SDKs:** `@colyseus/sdk` 0.18.10 (November 2026) and `@colyseus/react`; React Native is
  listed as supported. Whether an AsyncStorage shim is still needed is unverified.
- **Server authority:** a TypeScript `Room` on Node; many rooms per process.
- **Regions:** Cloud lists about 33 locations, each a separate endpoint.
- **Pricing:** "from $15/mo" per location on the page; the pricing JSON lists $12.50 (shared 1
  vCPU), $18 (1 vCPU, 1 GB) up to $240 to $270 (4 dedicated vCPU). No CCU limits, unlimited
  bandwidth, no free tier. Its FAQ says 1 vCPU handles about 1,000 to 2,000 connections for
  simple games.
- **Lock-in and self-host:** MIT; the same code runs anywhere.
- **Ops:** low on Cloud; moderate self-hosted at scale (Redis, load balancer, one public address
  per process).
- **Users:** Pixels, Bloxd.io, Kirka.io, SongTrivia2, Raft Wars Multiplayer.
- **Fit:** good for the room; the rest is ours.
- Sources: [docs](https://docs.colyseus.io/),
  [queue room](https://docs.colyseus.io/matchmaker/queue),
  [TypeScript SDK](https://docs.colyseus.io/getting-started/typescript),
  [scalability](https://docs.colyseus.io/scalability),
  [pricing](https://colyseus.io/pricing/),
  [pricing data](https://cloud-prod.colyseus.io/api/prices),
  [FAQ](https://docs.colyseus.io/faq),
  [site and customers](https://colyseus.io/).

### Rivet

- **Status:** active but repositioned around AI agents ("the orchestrator for agentic
  workloads"); v3.1.4 on 17 December 2026; Apache-2.0. The old game lobby and hosting product has
  been replaced by Actors.
- **Handles:** actors with per-actor SQLite, actions, broadcasts, WebSockets, scheduling,
  workflows and JWT auth. A multiplayer example includes a matchmaking actor. No leaderboards,
  ratings, friends or presence products.
- **SDKs:** `rivetkit` and `@rivetkit/react`. React Native and Expo are not mentioned
  (unverified whether they work).
- **Server authority:** a match actor per duel in TypeScript.
- **Regions:** one GCP region per cluster (US, Europe or Asia).
- **Pricing:** Free, Hobby $18, Team $156, Enterprise $740 a month, plus actor nodes from $18
  (¼ vCPU) to $327 (8 vCPU).
- **Lock-in and self-host:** Apache-2.0; self-host with Docker, Kubernetes or a VM.
- **Ops:** low on Cloud; the API moved from v2 to v3 in 15 months.
- **Users:** no official game case studies found.
- Sources: [pricing](https://rivet.dev/pricing), [actors](https://rivet.dev/docs/actors),
  [limits](https://rivet.dev/docs/actors/limits/), [changelog](https://rivet.dev/changelog/),
  [repo](https://github.com/rivet-dev/rivet),
  [game patterns example](https://github.com/rivet-dev/rivet/tree/main/examples/multiplayer-game-patterns).

### Convex

- **Status:** active; self-hostable since February 2025; new EU, Sydney and Canada regions.
- **Handles:** a reactive database where TypeScript mutations are transactions and queries
  re-run and push over one WebSocket; scheduled functions for timers; Convex Auth (magic link,
  Google, Apple) in beta, or Clerk and others. No matchmaking, ratings or leaderboards.
- **SDKs:** one `convex` package for React and React Native; the quickstart uses Expo.
- **Server authority:** yes, by design: each answer is a mutation.
- **Regions:** one region per deployment (US East, EU West, Sydney, Canada), fixed at creation.
- **Pricing:** Starter pay-as-you-go at $2.20 per million function calls after 1M; Professional
  $25 per developer a month with 25M calls, then $2 per million. Subscription updates count as
  function calls, which is what drives the 100k figure.
- **Lock-in and self-host:** FSL-1.1-Apache-2.0 (each version becomes Apache 2.0 after two
  years); the programming model is Convex-specific.
- **Ops:** the lowest for app code.
- **Users:** demos and community games only (Fast5, AI Town).
- Sources: [pricing](https://www.convex.dev/pricing),
  [limits](https://docs.convex.dev/production/state/limits),
  [regions](https://docs.convex.dev/production/regions),
  [scheduled functions](https://docs.convex.dev/scheduling/scheduled-functions),
  [React Native quickstart](https://docs.convex.dev/quickstart/react-native),
  [Convex Auth](https://labs.convex.dev/auth),
  [licence](https://github.com/get-convex/convex-backend),
  [multiplayer game post](https://stack.convex.dev/building-a-multiplayer-game).

### Firebase

- **Status:** active. Dynamic Links shuts down on 11 January 2027; email-link sign-in on mobile
  needs current Auth SDKs. React Native Firebase v26 is modular-only.
- **Handles:** Auth (Apple, Google, email link), Realtime Database with `onDisconnect` presence,
  Firestore, Cloud Functions. No game services.
- **SDKs:** `@react-native-firebase/*` (needs an Expo development build) and `firebase` for web;
  mature.
- **Server authority:** client writes an answer, a function validates and writes progress,
  listeners fire. Extra hops and cold starts; latency unverified.
- **Regions:** RTDB in us-central1, europe-west1 and asia-southeast1.
- **Pricing:** RTDB $1 per GB downloaded after 10 GB, including protocol overhead; functions
  $0.40 per million after 2M; Auth free to 50k MAU, then Identity Platform rates from $0.0055.
- **Lock-in:** the highest here; no self-host.
- **Users:** Google's Lotería Doodle, Firebase Quickdraw.
- Sources: [pricing](https://firebase.google.com/pricing),
  [RTDB billing](https://firebase.google.com/docs/database/usage/billing),
  [RTDB limits](https://firebase.google.com/docs/database/usage/limits),
  [RTDB locations](https://firebase.google.com/docs/database/locations),
  [Dynamic Links FAQ](https://firebase.google.com/support/dynamic-links-faq),
  [Identity Platform pricing](https://cloud.google.com/identity-platform/pricing),
  [React Native Firebase](https://rnfirebase.io/),
  [Lotería](https://firebase.blog/posts/2020/01/google-loteria-realtime-database).

### Ably, Pusher Channels and Liveblocks

All three document the same pattern for authoritative logic: answers go to our server, which
validates them and publishes the result through the vendor's API. That means running our own
server as well as paying for transport.

- **Ably:** Pub/Sub, Presence, Chat and LiveObjects; 12 regions plus edge, and a stated global
  median round trip of 37 ms. New signups since 5 November 2026 pay per MAU (Free 500 MAU; Pro
  from $29 for 1k MAU on annual billing; over 50k MAU is a sales quote; $0.05 per extra MAU).
  Messages still count toward an unpublished fair-use policy, and one publish to two subscribers
  counts as three messages. Old per-message prices are no longer published. Clients use
  `@ably/pubsub-device`, with an Expo guide that needs no polyfills. Customers include HubSpot,
  Genius Sports, Duolingo and NASCAR.
- **Pusher Channels:** owned by Bird, which now markets "Bird Realtime" alongside it. Plans run
  from Sandbox (100 connections, 200k messages a day) to Growth Plus ($1,199, 90M a day); one
  publish to 50 subscribers counts as 51. Client events are capped at 10 a second and can be
  tampered with. Each app sits in one of nine regional clusters. `pusher-js` has deprecated React
  Native support; `@pusher/pusher-websocket-react-native` wraps the native SDKs.
- **Liveblocks:** collaborative rooms, storage and presence, priced at $0.002 per user-minute
  when two or more people share a room, with caps on active rooms per plan (Pro 1,000 a month).
  React Native needs an `atob` polyfill. Multi-region is Enterprise only. Customers include
  Vercel, Typeform and PostHog.
- **Fit:** none of them is a good primary choice for Rally. Ably would be the pick if we wanted a
  managed transport in front of our own server.
- Sources: [Ably pricing](https://ably.com/pricing),
  [Ably pricing docs](https://ably.com/docs/platform/pricing),
  [Ably MAU pricing post](https://ably.com/blog/new-ably-per-minute-consumption-pricing),
  [Ably limits](https://ably.com/docs/platform/pricing/limits),
  [Ably message counting](https://ably.com/docs/platform/pricing/message-counting.md),
  [Ably fair usage](https://ably.com/docs/platform/pricing/fair-usage.md),
  [Ably latency](https://ably.com/docs/platform/architecture/latency.md),
  [Ably React Native](https://ably.com/docs/getting-started/react-native),
  [Pusher pricing](https://pusher.com/channels/pricing/),
  [Pusher client events](https://pusher.com/docs/channels/using_channels/events/),
  [Pusher clusters](https://pusher.com/docs/channels/miscellaneous/clusters/),
  [pusher-js](https://github.com/pusher/pusher-js),
  [Bird Realtime](https://bird.com/docs/guides/realtime/overview),
  [Liveblocks pricing](https://liveblocks.io/pricing),
  [Liveblocks client](https://liveblocks.io/docs/api-reference/liveblocks-client).

### AWS GameLift (now Amazon GameLift Servers) with FlexMatch

- **Status:** renamed Amazon GameLift Servers on 6 March 2025. Realtime gained a Node.js 24
  runtime in January 2026; fleets can scale to zero; bandwidth is free on generation 6 and later
  instances.
- **Handles:** FlexMatch rule sets with distance rules and time-based expansions (the official
  example widens skill distance at 15 s and 25 s), usable standalone or with hosting; managed
  EC2, containers, Anywhere and Realtime servers. No leaderboards, ratings, friends, presence,
  chat or player auth.
- **SDKs:** the Realtime client SDK is C# only; server SDKs are C++, C# and Go. From Node we'd
  call FlexMatch through `@aws-sdk/client-gamelift` on our backend.
- **Server authority:** Realtime scripts in JavaScript on Node 24, or any container; but no JS
  client for the Realtime protocol.
- **Regions:** AWS regions and Local Zones, with UDP ping beacons.
- **Pricing:** FlexMatch $20 per million player packages (50k free) and $1 per matchmaking hour
  (5 free), with no FlexMatch charge when used with GameLift hosting; c6a.large $0.099 an hour
  in Ohio.
- **Lock-in:** proprietary; FlexMatch is replaceable and Anywhere fleets run on our hardware.
- **Ops:** the highest of the game services here.
- **Users:** Netflix (Squid Game: Unleashed), MARVEL SNAP (standalone FlexMatch), Sloclap
  (Rematch), IllFonic.
- Sources: [FlexMatch pricing](https://aws.amazon.com/gamelift/pricing/flexmatch-pricing/),
  [servers pricing](https://aws.amazon.com/gamelift/servers/pricing/),
  [expansions](https://docs.aws.amazon.com/gameliftservers/latest/flexmatchguide/match-rulesets-components-expansion.html),
  [supported SDKs](https://docs.aws.amazon.com/gameliftservers/latest/developerguide/gamelift-supported.html),
  [Realtime](https://docs.aws.amazon.com/gameliftservers/latest/realtimeguide/realtime-intro.html),
  [release notes](https://docs.aws.amazon.com/gameliftservers/latest/developerguide/release-notes.html),
  [MARVEL SNAP case study](https://aws.amazon.com/solutions/case-studies/second-dinner-nuverse-case-study).

### Microsoft Azure PlayFab

- **Status:** new titles start in Evaluation Mode, capped at 1,000 lifetime players, without
  CloudScript or Multiplayer Servers. Foundation Mode (March 2026) is free only for titles with
  an Xbox publishing agreement. Multiplayer Servers VM prices rose about 6% on 1 November 2026.
  Docs are moving to docs.xbox.com.
- **Handles:** matchmaking with rules that widen over time, lobby, party chat, leaderboards and
  statistics with scheduled resets, auth (Apple, Google, Game Center, email and password, OpenID
  Connect; no magic link), CloudScript on Azure Functions, Multiplayer Servers. No Glicko,
  presence or tournaments found (unverified).
- **SDKs:** `playfab-web-sdk` and `playfab-sdk` are REST wrappers, last published 8 December 2025.
  Realtime Lobby, Matchmaking and notifications are documented for C/C++ SDKs only.
- **Server authority:** per-answer checks in CloudScript, but no way to push progress to the
  opponent without our own server or Multiplayer Servers.
- **Pricing:** pay-as-you-go from $0; matchmaking and lobby requests $9.90 per million; messages
  $1 per million; leaderboard writes $0.50 per million; CloudScript $0.22 per million. VM rates
  unverified.
- **Lock-in:** proprietary, no self-host.
- **Users:** Capcom (Monster Hunter Wilds), Valheim, Mobirix.
- Sources: [pricing](https://developer.microsoft.com/en-us/games/products/playfab/pricing/),
  [Evaluation Mode](https://learn.microsoft.com/en-us/gaming/playfab/pricing/development-mode),
  [Foundation Mode](https://developer.microsoft.com/en-us/games/articles/2026/03/gdc-2026-introducing-foundation-mode-for-playfab/),
  [matchmaking examples](https://learn.microsoft.com/en-us/gaming/playfab/multiplayer/matchmaking/config-examples),
  [leaderboards](https://learn.microsoft.com/en-us/gaming/playfab/features/new-leaderboards-statistics),
  [real-time notifications](https://learn.microsoft.com/en-us/gaming/playfab/features/real-time-notifications/overview),
  [client auth API](https://learn.microsoft.com/en-us/rest/api/playfab/client/authentication),
  [Capcom](https://www.microsoft.com/en/customers/story/25653-capcom-azure-playfab).

### Edgegap

- **Status:** active; 4 vCPU private fleet hosts at $79 a month announced on 16 December 2026.
  Co-maintains a Nakama integration.
- **Handles:** container hosting in 615+ edge locations and a matchmaker with rating-difference
  rules and time-based `expansions`, latency rules, parties and backfill. No leaderboards,
  friends, auth, ratings or storage.
- **SDKs:** Unity, Unreal and Godot; REST for everything else. No JS SDK.
- **Server authority:** any container, but the matchmaker's default is a container per match,
  which is a poor fit for many 90-second duels.
- **Pricing:** $0.00115 per vCPU-minute, $0.10 per GB egress; private fleet $0.0261 per vCPU-hour;
  matchmaker hosting about $105 a month for Studio (Edgegap's estimate).
- **Lock-in:** proprietary matchmaker; server images are portable.
- **Users:** 1047 Games (Splitgate), Path of Titans, 7 Days to Die, Halfbrick, OnBoard Chess.
- Sources: [pricing](https://edgegap.com/pricing),
  [matchmaking](https://docs.edgegap.com/learn/matchmaking),
  [deployments](https://docs.edgegap.com/learn/orchestration/deployments),
  [Nakama integration](https://docs.edgegap.com/docs/tools-and-integrations/deploy-from-nakama),
  [customers](https://edgegap.com/customers).

### Photon (Realtime, Fusion, Quantum)

- **Status:** active. A new TypeScript client, Realtime Core (`@photonengine/realtime-core`
  6.0.x, October to December 2026), compiles the native library to WebAssembly for browsers and
  Node 22+. The older `photon-realtime` 4.4 is legacy. Chat and PUN are legacy.
- **Handles:** rooms, lobbies, relayed events, custom auth via our endpoint. Skill matchmaking is
  built by us with SQL lobbies and client-side relaxation. No leaderboards, ratings or
  tournaments.
- **SDKs:** Fusion and Quantum are Unity only (C#). Realtime Core in React Native (Hermes) is not
  mentioned and may be hard because of WebAssembly (unverified).
- **Server authority:** C# plugins, only on Enterprise Cloud (2,000 CCU minimum) or self-hosted
  Photon Server. Public-cloud webhooks can't veto events, so validation needs our own server.
- **Regions:** 16; the low plans run in only three.
- **Pricing:** Dev 20 CCU free; Basic 200 CCU $8; Realtime 500 CCU $95, 1,000 $185, 2,000 $370;
  Premium $0.29 per peak CCU with a $580 minimum; self-hosted server licences from $500 a month.
- **Users:** Stumble Guys, R.E.P.O., Among Us VR; Photon claims over 1.4 billion monthly players.
- Sources: [pricing](https://ai.photonengine.com/pricing.md),
  [SDKs](https://ai.photonengine.com/sdks.md),
  [Realtime Core](https://doc.photonengine.com/realtime-core/v1/realtime-core-intro),
  [matchmaking](https://doc.photonengine.com/realtime/current/lobby-and-matchmaking/matchmaking-and-lobby),
  [plugins](https://doc.photonengine.com/server/current/plugins/manual),
  [webhooks](https://doc.photonengine.com/realtime/current/gameplay/web-extensions/webhooks),
  [regions](https://doc.photonengine.com/realtime/current/connection-and-authentication/regions).

### Unity Gaming Services (Lobby, Relay, Matchmaker)

- **Status:** Multiplay Game Server Hosting was deprecated on 1 April 2026 and its software
  licensed to Rocket Science Group. The Matchmaker is opening up to third-party hosts. Cloud Code
  3.2 added "Cloud Behaviours" for server-authoritative logic, which needs Unity 6.7 or later.
- **Handles:** Matchmaker with rule relaxation at ticket age, Lobby, Relay, Leaderboards,
  Friends, Cloud Save, Vivox chat, Cloud Code (C# or JS), Authentication (Unity Player Accounts
  for Apple and Google; no magic link).
- **SDKs:** no official JS SDK. REST APIs exist for auth, lobby, friends, matchmaker and relay
  allocation, but Relay uses Unity Transport and push-message examples are Unity C# only.
- **Server authority:** per-request Cloud Code; no supported realtime path to React Native or web
  clients.
- **Pricing:** Authentication free; Lobby, Matchmaker, Leaderboards and Friends free under
  fair-use caps; Relay $0.16 per average CCU over 50; Cloud Code $1.50 per million calls after
  1M.
- **Lock-in:** proprietary.
- **Users:** no named case study found for Lobby, Matchmaker or Relay.
- Sources: [pricing](https://unity.com/products/gaming-services/pricing),
  [Multiplay deprecation](https://status.unity.com/info_notices/362941),
  [Matchmaker hosting update](https://discussions.unity.com/t/unity-matchmaker-opens-up-hosting-support/1699494),
  [rule relaxations](https://docs.unity.com/en-us/mps-sdk/matchmaking/rule-relaxations),
  [Cloud Behaviours](https://docs.unity.com/en-us/cloud-code/3.2/cloudbehaviours.md),
  [Relay networking](https://docs.unity.com/en-us/relay/networking).

### Hathora

Hathora wound down its game hosting in 2026 to focus on AI inference. Edgegap's migration guide
says the service "officially shut down their Game Hosting service on May 5th, 2026", and
hathora.dev now redirects to Nitrado's GameFabric. Reports name the buyer as Fireworks AI
(unverified). Sources:
[Nitrado transition](https://www.gamespress.com/Nitrado-and-Hathora-collaborate-on-customer-transition-to-GameFabric),
[Edgegap migration guide](https://docs.edgegap.com/docs/tools-and-integrations/switch-from-hathora).

### Roll-your-own baseline (Node or Go, Postgres, Redis)

- **Handles:** whatever we write. A Node server with `ws` or uWebSockets.js (or Go) holds duel
  rooms in memory, Redis keeps the matchmaking queues and routes players to the right process,
  Postgres stores everything durable.
- **Components:** `glicko2` on npm (MIT, typed, v1.2.4 in October 2026). Open Match v1 last
  released in December 2023 and Open Match 2 is a public preview; both are more than a 1v1 rating
  queue needs, and a Redis sorted set does that job.
- **Capacity:** at 100k DAU we expect about 5,000 peak connections and a few thousand messages a
  second. A June 2026 Evil Martians benchmark on a 32 vCPU machine measured about 5 KB per idle
  uWebSockets.js connection and 2 ms p50 at 10k subscribers. That is their hardware and workload,
  so we'd load-test our own.
- **Pricing:** Fly.io shared-cpu-1x 1 GB $6.70 a month, performance-1x $33, egress $0.02 per GB
  in North America and Europe; Neon Launch $0.106 per CU-hour; Fly Managed Postgres from $38
  (Basic); Upstash Redis fixed 1 GB $20 (pay-as-you-go would cost about $1,500 a month at 100k
  DAU, so a fixed plan or in-process state is needed). Hetzner raised prices twice in 2026 and
  showed its cloud servers as unavailable on the day I checked.
- **Lock-in:** none.
- **Ops:** the highest of the options we'd seriously consider: deploys that drain live duels,
  regional routing, reconnects, scaling, monitoring and on-call.
- Sources: [Fly.io pricing](https://docs.fly.io/about/pricing),
  [Fly Managed Postgres](https://docs.fly.io/mpg), [Neon pricing](https://neon.com/pricing),
  [Upstash pricing](https://upstash.com/pricing/redis), [Render pricing](https://render.com/pricing),
  [Hetzner cost-optimized](https://www.hetzner.com/cloud/cost-optimized),
  [glicko2js](https://github.com/mmai/glicko2js),
  [Open Match 2](https://github.com/googleforgames/open-match2),
  [Evil Martians benchmark](https://evilmartians.com/chronicles/choose-your-fighter-benchmarking-5-websocket-servers-for-nodejs).

## Still unverified

- Whether a Durable Object with a pending alarm can hibernate, which sets the duration cost.
- Heroic Cloud prices, Nakama multi-node limits in open source, and whether `nakama-js` needs a
  base64 polyfill on Expo.
- PlayFab Multiplayer Servers VM rates and regions.
- React Native support for Photon Realtime Core, Rivet and `partysocket`.
- Ably's enterprise per-MAU rates and its fair-use thresholds for message-heavy apps.
- Whether Firebase Auth above 50k MAU is billed without upgrading to Identity Platform.
- The name of Hathora's buyer.
