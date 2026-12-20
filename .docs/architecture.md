# Architecture

Rally is a live mental-maths duel app by GalleoApp, Inc. Two players race through the same seeded
questions in Sprint, Reach and Recall, with ghosts when the queue is thin, a daily puzzle, weekly
leagues, friends and rooms. One Expo app runs on iPhone and Android phones and exports the web
player; an Astro site and a small admin console sit beside it, and all of them talk to one
Cloudflare Worker with four Durable Object classes, backed by Neon Postgres and Neon Auth.

`.docs/plan.md` is the build plan (architecture, schema, where each derived value is computed,
milestones), `.docs/product.md` is every surface, and `.docs/decisions.md` holds Naib's
decisions, which override both. This file is the map, and it's kept up to date as each part is
built.

## What is built

- The monorepo and its tooling: the pnpm workspace with the Expo catalogue shared with Pottage
  and Linework; Prettier, ESLint and TypeScript configs; Docker Compose for Postgres 18 and
  Mailpit; CI; the pre-commit hook; the dev-proxy names in `local.yaml`; `check:ports` and
  `check:env` in `pnpm check`.
- `packages/rules`: the three modes (`modes.ts`), seeded randomness (`random.ts`), the Sprint,
  Reach and Recall generators with version 1 frozen and golden hashes committed (`sprint.ts`,
  `reach.ts` with the solver, `recall.ts`), the keypad and answer checker (`keypad.ts`), the
  latency rule (`latency.ts`), results from places and endings (`outcome.ts`), the daily and five
  a day (`daily.ts`), Glicko-2 (`glicko.ts`), provisional and overall ratings (`ratings.ts`),
  divisions, matchmaking windows, pairing and ghosts, aborts, local dates (`calendar.ts`),
  streaks, XP and levels, leagues, Pro state from purchases, suspicion scoring, the age gate
  (`age.ts`) and the username rules with the word filter (`usernames.ts`).
  `smoke.ts` runs the rules over fixed seeds, and `smoke.json` is its committed output; the same
  comparison runs on Node (`smoke.test.ts`), in workerd (`apps/worker/src/rules.workerd.test.ts`)
  and under the app's Jest preset (`apps/app/src/rules.jest.test.ts`).
- `packages/contract`: the protocol (`rally.v1`, the bearer subprotocol, socket frame parsing,
  ping and pong), error codes with their HTTP statuses and socket close codes, shared fields
  (`primitives.ts`), the HTTP bodies (`auth`, `account`, `profile`, `history`, `daily`, `league`,
  `leaderboard`, `friends`, `reports`, `devices`, `drills`, `events`, `purchases`, `config`,
  `health`), the socket messages for `Player` (`player.ts`), `Queue` (`queue.ts`), `Duel`
  (`duel.ts`) and `Room` (`room.ts`), and `routes.ts`, which lists every `/v1` route with its
  query, body, reply and who may call it. `scrub.ts` is what a crash report may carry: the Worker,
  the app and the admin console pass every Sentry event and breadcrumb through it.
- `packages/db`: the 23 tables in `schema.ts` with their enums, indexes and cascades, the
  migrations (`0001_tables.sql` from Drizzle Kit with `answers` and `events` partitioned by
  month, `0002_views.sql` with the partition functions and the views `scores`, `games`,
  `rivals`, `usuals`, `pro`, `holds`, `aborts`, `boards` and the materialized views `ghosts` and
  `floors`), and the queries the Worker needs, one file per concept: `matches.ts` (the
  idempotent match write, history, match records, head-to-head, pair limit, aborts),
  `ratings.ts` (reads, resets and the rebuild), `players.ts`, `accounts.ts` (guest merge and
  deletion), `ghosts.ts`, `boards.ts`, `friends.ts`, `daily.ts`, `progress.ts`, `leagues.ts`,
  `money.ts`, `safety.ts` (reports and their queue, sanctions, holds, notices, appeals, refunds,
  staff and audits), `ops.ts` (queue health and player search for the admin) and `events.ts`. `rows.ts` reads driver rows the same way for both
  drivers, `demo.ts` lists the demo accounts and `fixtures.ts` makes throwaway test databases.
  The database seam (`driver.ts`: Hyperdrive with `pg`, or Neon's serverless driver over HTTP)
  and a local stand-in for Neon's HTTP endpoint (`neon-http-stand-in.ts`).
- `packages/brand`: the colour and type tokens, the mark, the product identity (name, scheme,
  bundle id, site address and the settings that override them), the fonts and the renderer.
- `apps/worker`: Hono routes under `/v1` (`index.ts`): health, `POST /v1/auth/guest`,
  `POST /v1/rooms`, and the socket upgrades `/v1/live`, `/v1/duels/:id` and `/v1/rooms/:code`
  with the token in the `bearer.` subprotocol. `api.ts` checks callers and bodies against the
  contract's routes table. Accounts: `signin.ts` (the Neon Auth proxy: email codes, Google and
  Apple by redirect with the one-time handoff, native Apple behind `APPLE_SIGN_IN`, refresh,
  sign-out and the signed `send.otp` webhook), `neon.ts` (Neon Auth's endpoints over fetch and
  the webhook signature check), `email.ts` (Resend deployed, Mailpit locally, and the sign-in
  email), `account.ts` (sign-up with the age gate, the guest merge and the first rated duel,
  `/v1/me`, usernames, deletion and the nightly part of it), `apple.ts` (code exchange and token
  revocation), `devices.ts` and `integrity.ts` (App Attest and Play Integrity verdicts).
  `auth.ts` verifies Neon-issued tokens against the JWKS and signs guest tokens; `fakes.ts` is the
  Neon Auth stand-in, serving the same endpoints when stand-ins are on. The objects use
  the Hibernation API: `player.ts` (presence, the one live duel, challenges, the queue relay, and
  the player's short-lived sign-in secrets), `queue.ts` (tickets and the 500 ms pairing alarm,
  ghost and pace-line offers), `duel.ts` (the
  match: clock sync, answer checks, disconnects, the checkpoint, the outbox and the idempotent
  result write, R2 logs, rematch) with one engine per mode in `sprint.ts`, `reach.ts` and
  `recall.ts` behind `game.ts`, and `room.ts` (codes, host, ready flags, starting matches, the
  room's leaderboard). Progress and social routes: `daily.ts` (the daily and five a day, the
  archive with Pro, share text), `drills.ts`, `league.ts` (joining a group on the first XP of
  the week, the league screen, the hourly settlement and the league-ending reminder),
  `boards.ts` (leaderboards through the Cache API), `friends.ts` (friends and blocks) and
  `profile.ts` (lobby and profiles). `push.ts` is the Expo push seam with the categories, the
  two-a-day cap and the hourly reminders; `email.ts` holds the sign-in, account and fair-play
  emails; `cron.ts` gives the cron jobs their bindings. Safety and money: `safety.ts` (reports,
  the fair-play notices and appeals, and the check that keeps restricted and banned players out
  of friend requests, challenges and rooms), `purchases.ts` (RevenueCat's webhook, checked by its
  Authorization header and stored once per event id), `access.ts` (Cloudflare Access tokens and
  the staff row behind them), `admin.ts` (the admin API under `/v1/admin`, every action audited
  with its reason), `inspector.ts` (a match rebuilt from the database and its R2 log) and
  `sentry.ts` (error reports scrubbed through `@rally/contract/scrub`, off locally).
  `matches.ts` starts a match from the queue, a challenge, a ghost or a room. `dev.ts` holds the
  routes refused unless stand-ins are on: test players with a token, the dev clock
  (`clock.ts`) and a trigger for each cron job in `jobs.ts`. The object tests
  (`*.workerd.test.ts`) run in workerd against a throwaway database made by
  `vitest.objects.ts`, with the fakes on 19519 and Mailpit. The settings check refuses stand-ins,
  local addresses and missing email settings when deployed.
- `apps/fakes`: the sign-in code reader over Mailpit (`mail.ts`), the Apple and Google stand-in pages (with Apple's token exchange and revoke
  endpoints), the RevenueCat webhook sender (purchase, trial, renewal, cancellation, refund and
  billing issue), the Cloudflare Access issuer (`access.ts`: certs and tokens for any address)
  and the Expo push sink on 9509.
- `apps/app`: Expo Router on iOS, Android and the web player, phones only, the fonts embedded,
  the icons and splash, and the not-found screen. Sign-in (product.md 1.4): `welcome.tsx`, the
  method sheet (`sign-in.tsx`: Apple on iPhone and the web, Google, email), email with the code
  and "Change email" (`sign-in-email.tsx`), the age gate and username (`sign-up.tsx`), the
  landing for redirects and the email link (`auth-landing.tsx` at `/auth`) and the web player's
  signed-in account (`account.tsx`). The kit and shell:
  - `ui.tsx`: tokens, type, haptics and sounds (`feedback`), and every primitive: buttons,
    fields, notices, segmented controls, toggles, rows, cards, panels, banners, skeletons, tags,
    the hatch and stripes (`Stripes`), the opponent labels (`OpponentTag`, `OpponentBadge`: live
    on the hatch, ghost dashed, pace outlined), avatars, plates, the scoreboard, lanes, the time
    bar, progress bars (theirs hatched), the combo pill, the answer box and the keypad (1-2-3 or
    7-8-9 on top, right or left hand, standard or large, touch-down, hardware keys on the web).
    `useYou()` gives the orange or blue palette. Screens build from these.
  - `motion.tsx`: every animation in the design as a Reanimated CSS animation (`Motion`,
    `useAnimation`, `useTransition`), with reduced motion from the system or the Settings override.
  - `api.ts` (typed client, session token in the secure store or localStorage, JWT in memory,
    guest JWT, server config and the forced update), `session.ts`, `prefs.ts` (settings, local
    first, synced to `PATCH /v1/me`), `device.ts` (storage keys, the install id), `socket.ts`
    (partysocket with the subprotocols, backoff, pings for the clock offset, close codes, the
    latest message of each type; `connectLive` for `/v1/live`, `openDuel`, `openRoom`),
    `analytics.ts` (batched first-party events, off with the privacy switch or the age block),
    `crash.ts` (`@sentry/react-native` with no user, device name, screenshots or console
    breadcrumbs, every event scrubbed; off without `EXPO_PUBLIC_SENTRY_DSN` or with the fakes),
    `push.ts` (asks only at the moments in product.md 4.2), `integrity.ts` (App Attest, Play
    Integrity and `PUT /v1/devices/:id`), `purchase.ts` (RevenueCat, the dev stub through the
    fakes, or unavailable; `usePro` reads `GET /v1/pro`).
  - `root.tsx` (fonts, boot, the player socket while in the foreground with `activeMatch`
    returning to the duel, push routes, device registration, the forced update and the web gate
    in `web-player.ts`), `start.tsx`, `tabs.tsx` (the design's tab bar), `app-only.tsx`,
    `update-required.tsx`, `pro-card.tsx`.
  - `dev.tsx` and `dev-link.ts`: `rally:///dev?as=amara&open=/daily` and friends, in development
    builds only (see "Dev links" below).
  - One screen file per route, each owned by its screen's builder: `lobby`, `daily`, `league`,
    `friends`, `profile` (the tabs), `save-rating`, `join-room`, `matchmaking`, `duel`,
    `results`, `pace`, `practice`, `drill`, `five`, `daily-archive`, `history`, `ratings`,
    `leaderboards`, `streak`, `level`, `player`, `friend-requests`, `add-friend`, `challenge`,
    `rooms`, `room`, `report`, `fair-play`, `settings`, `settings-gameplay`, `settings-privacy`,
    `blocked`, `settings-notifications`, `settings-account`, `export-data`, `delete-account`,
    `subscription`, `help`. A mode's board or the rematch panel goes in its own file beside them
    (`sprint.tsx`, `reach.tsx`, `recall.tsx`, `rematch.tsx`).
  Maestro flows for launch and each sign-in method sit in `maestro/`, with shared steps in
  `maestro/shared/` (`sign-out.yaml` goes You, Settings, Account).
- `e2e/web/sign-in.e2e.ts`: each sign-in method in the web player against the test stack.
  `scripts/stack.ts` (`pnpm stack`) starts that stack: a fresh database, the fakes on 19509 and
  the Worker on 19501. `scripts/signin-e2e.ts` (`pnpm e2e:signin`) runs the sign-in suites on
  iOS, Android and the web, with `--dry-run` against the stand-ins or, without it, against Neon.
- `e2e/site`, `e2e/web` and `e2e/admin` (`pnpm e2e:site`, `e2e:web`, `e2e:admin`): Playwright
  against the test stack. `playwright.config.ts` starts `pnpm stack` when nothing answers on
  19501, and for the admin suite the console's Vite server on 19505 with its `/v1` and `/access`
  proxies pointed at the stack (`RALLY_API_URL`, `FAKES_URL`). The Worker serves the site, so the
  site suite sees the link pages and headers as deployed. The admin suites seed their players,
  matches, holds and reports into the stack's database, which `pnpm stack` names in
  `.tmp/stack/database-url`. Site and web captures go to `.docs/design/site` and
  `.docs/design/web`.
- `apps/site`: Astro on 9500: the home page, the policy and support pages, the 404 and the
  link page (`link.astro`) that the Worker fills in for `/r/CODE`, `/u/name` and `/d/N` when
  the app isn't installed (`apps/worker/src/links.ts`).
- `apps/admin`: Vite and React on 9505 with the API status. `crash.ts` reports errors through
  `@sentry/browser`, scrubbed the same way, when the build has `VITE_SENTRY_DSN`.
- `scripts/`: `ports.ts`, `env-check.ts`, `schema-check.ts`, `dev.ts`, `bot.ts` (one scripted
  player over the real sockets: rating, speed, accuracy, and the cheater, disconnector and
  resigner behaviours), `bots.ts` (the control server on 9511, and `pnpm bots duel` for a quick
  bot match), `assemble.ts`, `seed.ts` and `rebuild-ratings.ts`.
- `apps/spike`: a throwaway Worker for the spikes recorded in `decisions.md` (bot duels with and
  without an end alarm, the match write from an object over both drivers, the Neon Auth SDK under
  workerd, jose key rotation, a Neon Auth stand-in), and `scripts/spike-hibernation.ts`,
  `spike-latency.ts`, `neon-smoke.ts` (every sign-in method against the `dev` branch, and through a
  Worker set up against it), `spike-bots.ts` and `cloudflare-analytics.ts`, each with a
  `--dry-run` against the stand-ins.

Nothing is deployed, and no vendor is called. Everything else in `plan.md` is still to come.

## Folder map

| Path                   | What it holds                                                                                                                                 |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/app`             | The Expo app: SDK 58, Expo Router. Routes in `app/` only pick a screen from `src/`.                                                           |
| `apps/app/src`         | Screens and concepts, one file each: the kit in `ui.tsx` and `motion.tsx`, the shell, one screen per route, and `copy.ts` with every string.  |
| `apps/app/assets`      | The fonts, icons and splash, rendered by `pnpm brand`. Not edited by hand.                                                                    |
| `apps/app/maestro`     | Maestro flows and `run.sh`, which runs them one platform at a time with output in `.tmp/maestro`.                                             |
| `apps/worker`          | The Cloudflare Worker: `src/index.ts` (routes), `config.ts`, `env.ts`, `jobs.ts`, and `player.ts`, `queue.ts`, `duel.ts`, `room.ts`.          |
| `apps/worker/public`   | The assembled static builds (`pnpm build:assets`). Ignored by git.                                                                            |
| `apps/fakes`           | Local stand-ins on 9509. Never runs in production.                                                                                           |
| `apps/spike`           | The throwaway spike Worker on 9512. Never part of the real Worker; deployed to staging once only for the vendor checks in `decisions.md`.    |
| `apps/site`            | The Astro site, static. Pages in `src/pages`, the layout and styles beside them.                                                              |
| `apps/admin`           | The Vite and React console, served on the admin host behind Cloudflare Access.                                                                |
| `packages/rules`       | Pure TypeScript with no imports outside itself: generators, checker, solver, ratings, matchmaking, scoring and progress rules.               |
| `packages/contract`    | zod schemas for HTTP bodies and WebSocket messages. Imports only zod.                                                                         |
| `packages/db`          | Drizzle schema, migrations, queries and views. Imports only `contract` from the repo. Runs on Node and on Workers.                            |
| `packages/brand`       | Tokens, the mark, product identity, fonts (`fonts/`), the rendered SVGs (`svg/`), `render.ts` and `instance-fonts.py`.                        |
| `e2e/`                 | Playwright, one project per suite: `site`, `web`, `admin`, `store`, `api`. Tests are `*.e2e.ts`.                                              |
| `scripts/`             | Repo tools: ports, env and schema checks, dev runner, bots control, assets assembly, the seed and `rebuild-ratings.ts`. The spike scripts and `neon-smoke.ts`. Later `load.ts`.|
| `docker/`              | The Postgres init script that creates `rally_test`.                                                                                           |
| `.docs/`               | Product, plan, decisions, this map, and later the test plan, surface coverage, setup and deployment.                                          |
| `.scratchpad/rally/`   | The approved design: `index.html`, `app.html`, `surfaces.html`, `plan.html`, `shared.css`, `shared.js`.                                       |
| `.claude/workflows`    | `build-app.js`, the workflow that builds Rally from the plan.                                                                                 |
| `.tmp/`                | Local scratch output (exports, Maestro and Playwright results). Ignored by git.                                                               |

Workspace packages are imported by subpath, one per file (`@rally/brand/tokens`,
`@rally/contract/duel`). Each package's `exports` lists them.

## Rules

- `packages/rules` imports nothing from the repo, Cloudflare or npm; its tests may import vitest
  and Node built-ins. It is the part that would move to a Node server if Durable Object costs ever
  call for it.
- `contract` imports only zod. `db` imports only `contract` from the repo. Apps never import each
  other. ESLint enforces all of these.
- One file per concept, longer files rather than many small ones. No `utils`, `helpers`, `types`
  or `components` folders, no barrel files. Routes only pick a screen.
- Tests sit beside the code they test. Database tests are `*.db.test.ts` and run with
  `pnpm test:db` against Docker Postgres. In the Worker, `*.workerd.test.ts` runs inside workerd
  through `@cloudflare/vitest-plugin` with the Worker's own `wrangler.jsonc`; the rest run on
  Node. In the app, `*.jest.test.ts` runs under `jest-expo` and the rest under Vitest.
- Live messages carry server-clock times as epoch milliseconds; HTTP bodies carry ISO 8601
  times. Every socket offers `rally.v1` and the JWT as `bearer.<jwt>`.
- 4 spaces, double quotes, semicolons, width 100. No `any`, no `console` in app code, no `void`
  on floating promises. Comments only for a non-obvious reason, and no phase or milestone numbers
  in code.
- The schema is the 23 tables `plan.md` names, with single-word names. Anything derivable is
  computed where `plan.md`'s table says, never stored, apart from the four exceptions it
  justifies.
- No paid or real third-party calls in tests or development. Vendors sit behind seams with local
  stand-ins (`RALLY_STAND_INS=1`, the fakes on 9509, Mailpit). Staging and production refuse to
  start with the stand-ins on (`apps/worker/src/config.ts`).
- Every environment variable the code reads is listed in `.env.example`,
  `apps/app/.env.example` or `apps/worker/.dev.vars.example`, with safe local values only.
  `pnpm check:env` enforces it, and also checks `.docs/setup.md` once that file exists.
- `pnpm check` runs Prettier, ESLint, the type checks, the unit tests, `check:ports`,
  `check:env` and `check:schema`, and must pass before anything is called done. The pre-commit hook runs it too.

## Dev links

Development builds open `rally:///dev` (on the web, `/dev` on the Expo server on 9504). The
steps run in this order, then the screen in `open` opens and the status reads "Ready":

- `as=amara` (any key of `DEMO_ACCOUNTS`): signs out, then in through the email flow with the
  stand-in code `000000`. `as=guest` makes a new guest; `as=out` signs out.
- `motion`, `palette`, `hand`, `layout`, `size`: reduced motion, the you colour and the keypad.
- `clock=reset`, `clock=+1d` (or `+2h`, `+30m`), `clock=<iso time>`: the Worker's dev clock.
- `job=hourly` (or `ghosts`, `nightly`, `monthly`): runs that cron job now.
- `pro=trial` (or `buy`, `renew`, `cancel`, `billing`, `expire`, `refund`): sends that
  RevenueCat event through the fakes for the signed-in player.
- `bot=queue` (or `accept`, `challenge`, `room`, `idle`) with `mode`, `rated`, `rating`, `speed`,
  `accuracy`, `behaviour`, `ghost`, `rematch`, `games`, `to`, `from`, `code`: starts a bot through
  the bots control on 9511 (`EXPO_PUBLIC_BOTS_URL`).
- `open=/daily`: the screen to finish on.

For example `rally:///dev?as=amara&bot=queue&mode=sprint&open=/search` puts Amara in the Sprint
queue with a bot already searching. Unknown keys are listed on the screen. Store builds have no
`/dev` route.

## Scripts

| Command              | What it does                                                                                  |
| -------------------- | --------------------------------------------------------------------------------------------- |
| `pnpm check`         | Format check, lint, type checks, unit tests, the ports, env and schema checks                 |
| `pnpm check:schema`  | Fails on a table outside plan.md's 23 or a column that stores a derived value                 |
| `pnpm services:up`   | Postgres 18 on 9502 and Mailpit on 9506/9507 in Docker, waiting until healthy                 |
| `pnpm db:migrate`    | Applies the migrations in `packages/db/migrations` to `DATABASE_URL` (Docker by default)      |
| `pnpm db:seed`       | Demo data in the local database (`--reset` replaces what's there)                             |
| `pnpm db:rebuild-ratings` | Compares `ratings` with `seats` and `audits`; `--write` replaces it with the rebuilt rows |
| `pnpm db:studio`     | Drizzle Studio on 9508                                                                         |
| `pnpm test:db`       | The database and seed tests, each in a throwaway database on the `rally_test` server          |
| `pnpm rules:smoke`   | Rewrites `packages/rules/src/smoke.json` after a deliberate rules change; review the diff     |
| `pnpm dev`           | The Worker on 9501 (inspector 9510), the site on 9500, the admin on 9505 and the fakes on 9509 |
| `pnpm worker`        | Only the Worker. Copies `.dev.vars.example` to `.dev.vars` on the first run                   |
| `pnpm build:assets`  | Builds the site, the admin console and the web player into `apps/worker/public`               |
| `pnpm app`           | Metro on 9503 for the iOS and Android development builds                                       |
| `pnpm web`           | The web player in Expo's dev server on 9504                                                    |
| `pnpm bots`          | The bots control server on 9511                                                                |
| `pnpm spike`         | The spike Worker on 9512 (inspector 9513)                                                      |
| `pnpm design`        | Serves the design pages in `.scratchpad` on 9516                                               |
| `pnpm spike:hibernation`, `spike:latency`, `spike:neon` | The spike scripts; `--dry-run` runs each locally against the stand-ins |
| `pnpm brand`         | Renders the icons, splash, favicons and social image, and copies the fonts                    |
| `pnpm e2e:site` and the other `e2e:*` scripts | Playwright projects (`site`, `web`, `admin`, `store`, `api`) and Maestro (`ios`, `android`); `e2e:all` runs every suite |
| `pnpm check:coverage` | Fails for every v1 surface and required platform with no tagged e2e test, and regenerates `.docs/surface-coverage.md`; `.docs/test-plan.md` lists every test by surface |

To re-cut the fonts: `python3 packages/brand/instance-fonts.py <Manrope[wght].ttf> <folder with
Kanit-*.ttf> <JetBrainsMono[wght].ttf>` with fontTools installed, then `pnpm brand` and
`pnpm --filter site fonts`.

## Versions

Pinned in `pnpm-workspace.yaml`, copied from `../basilday` and kept in step with `../linework`:
Expo SDK 58, React Native 0.88, React 19.3, Reanimated 4.7, TypeScript 6.0, zod 4, Vitest 5,
Node 26, pnpm 10.33. The Worker uses Hono 4 and Wrangler 4 with `nodejs_compat` and compatibility
date 2026-12-01, and `@cloudflare/vitest-plugin` 1.13 for tests in workerd; the app's Jest tests
use Jest 30 with `jest-expo` 58; the fakes Hono 4 and jose 6; the site Astro 7; the admin Vite 8 and React 19.3;
the database Drizzle ORM 0.45, Drizzle Kit 0.31 and `pg` 8 on Postgres 18. iOS 26.0 minimum on
iPhone, Android API 29 minimum.

## Ports

| Port          | What                                                                         | Local name              |
| ------------- | ---------------------------------------------------------------------------- | ----------------------- |
| 9500          | Site (Astro)                                                                 | rally.localhost         |
| 9501          | Worker and Durable Objects (`wrangler dev`)                                  | api.rally.localhost     |
| 9502          | Postgres (`rally`, `rally_test`)                                             |                         |
| 9503          | Metro (Expo)                                                                 |                         |
| 9504          | Web player (Expo web)                                                        |                         |
| 9505          | Admin (Vite)                                                                 | admin.rally.localhost   |
| 9506 / 9507   | Mailpit web / SMTP                                                           | mail.rally.localhost    |
| 9508          | Drizzle Studio                                                               |                         |
| 9509          | Fakes: Apple and Google sign-in pages, RevenueCat sender, Expo push sink     |                         |
| 9510          | Wrangler inspector                                                           |                         |
| 9511          | Bots control                                                                 |                         |
| 9512 / 9513   | Spike Worker / its inspector                                                 |                         |
| 9514          | Sign-in code relay for `pnpm e2e:signin`                                     |                         |
| 9515          | Device relay for the Maestro runs (push delivery, recordings, offline)       |                         |
| 9516          | Design pages (`pnpm design`, the scratchpad over `python3 -m http.server`)   |                         |
| 9517 to 9519  | Spare                                                                        |                         |
| 19500 to 19518 | Test stacks for the e2e suites                                              |                         |
| 19519         | The fakes for the Worker's object tests, apart from the e2e stack's 19509     |                         |

Nothing outside these blocks; `pnpm check:ports` fails on any address or port setting outside
them. Every dev server uses a strict port and stops rather than moving. Don't restart Docker or
touch other projects' containers, processes or ports; other builds run on this machine at the
same time. The names come from `local.yaml`; after changing it, run
`node ~/Documents/code/dev-proxy/sync.mjs --project duels-tmp`.

The iOS simulator is "Shared iPhone 17 Pro" (`79F65AB7-1C89-46C4-8748-BA64272A6136`), shared by
every project. The Android emulator is the existing `Linework_Pixel`; from inside it this Mac is
`10.0.2.2`, and `run.sh` sets up `adb reverse` for the ports the app uses. Never create, erase,
rename or shut down the simulator, never uninstall another app, and run Maestro one run at a
time.

## Brand

- **Name:** Rally, published by GalleoApp, Inc. Bundle id and Android package `app.rally.duels`,
  scheme `rally`, site `https://rally.app`. All three are pending the name check (open decision
  9) and come from `packages/brand/src/product.ts` with environment overrides.
- **Colour:** white `#FFFFFF` pages, wash `#F2F2F2` and `#E2E2E2`, ink `#111111` and `#3A3A3A`,
  muted `#7A7A7A`, line `#E3E3E3`. Orange `#FF4A1A` (deep `#E0360A`, tint `#FFE3D9`) is the brand
  and "you". The opponent is hatched ink: `#111111` and `#2A2A2A` stripes at -62 degrees, never a
  colour. The blue alternative for "you" is `#1F5BFF`. Colour is never the only cue: every score
  has a name label and the opponent always keeps the hatch.
- **Type:** Kanit in italic (500 to 900) for display and numbers, Manrope (400 to 800) for
  text, and JetBrains Mono (400 and 500) for the small labels and figures, all under the OFL. The app embeds static TTFs named by PostScript name
  (`FONT` in `packages/brand/src/tokens.ts`); the web player loads the same files at start.
- **Mark:** two slanted plates on a 34 by 24 grid, the other player behind on the left in ink
  (white on ink) and you in front on the right in orange, beside RALLY in Kanit Black italic.
  The app icon is the mark on ink. `pnpm brand` renders everything from
  `packages/brand/render.ts`.
- **Motion:** the keyframes in `.scratchpad/rally/` are rebuilt in CSS on the site and in
  Reanimated in the app. Reduced motion follows the system with an override, and removes slides,
  blurs, rushing lines and score flips while duels keep their timing (`product.md` 5.1).
- Nothing from Matiks ships: not its name, mascot, lime-on-black palette, condensed display
  type, grid background, sticker illustrations or copy.
