# Launch QA: surfaces and ticket breakdown

This is the audit behind `launch-qa.md`, read against the code at `595b66c` plus the three lobby and
number fixes made on 21 December 2026. It lists every product surface the code has, says which
ticket owns each one, records what the build's QA rounds left open, and proposes the breakdown that
`launch-qa.md` and Linear use. Ticket names in the Owner column are the ones in `launch-qa.md`.

The plan has 6 milestones and 35 tickets in the order a player meets Rally. Every v1 surface in
`product.md` has exactly one owning ticket. 26 tickets test what's built on this laptop against
the stand-ins; 8 connect production, a vendor or the stores and block the steps that need them; 1 is
the closed beta. Those 8 are the launch blockers:

- **Production on Cloudflare and Neon:** the Worker and its four Durable Object classes, Neon with
  Hyperdrive, R2, the crons, and hosting for the site, the web player and the admin console.
- **Real sign-in through Neon Auth, Google and Apple.**
- **Push through Expo and email through Resend.**
- **Device integrity through App Attest and Play Integrity.**
- **Pro through RevenueCat and the store sandboxes.**
- **Admin console behind Cloudflare Access.**
- **Analytics and crash reports through Sentry.**
- **Store records, signed builds and review:** App Store Connect, Play Console, TestFlight and Play
  internal testing.

The 12 build defaults in `decisions.md` and the name and trademark check aren't tickets. Each is a
"Decision pending" line on the tickets its answer changes, and section 4 lists them together.

**States used below.** Built: works in the code today, on this laptop. Stand-in: built, but the
vendor behind it has only run through a local stand-in (`RALLY_STAND_INS=1`, the fakes on 9509,
Mailpit). Partly built: some of it works, as noted. Not built: written in the docs but not in the
code or the accounts. v1.1: out of scope for launch.

---

## 1. Surface inventory

Paths are relative to the repository root. App screens are in `apps/app/src/`, each with a route
file in `apps/app/app/`; Worker files are in `apps/worker/src/`.

### 1. Getting in

| Surface                                                                     | Where                                                         | State                                              | Owner                                            | Note                                        |
| --------------------------------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------ | ------------------------------------------- |
| Home page, pricing, the policy pages, support, credits, 404                 | `apps/site/src/pages/`                                        | Built                                              | Marketing site                                   |                                             |
| Robots, sitemap, the `.well-known` association files                        | `apps/site`, `associations.ts`                                | Built                                              | Marketing site                                   |                                             |
| Store buttons by platform, the player-down fallback                         | `apps/site`                                                   | Partly built: App Store badge waits on the record  | Marketing site                                   | `PUBLIC_APP_STORE_ID` unset                 |
| Link pages for `/r/CODE`, `/u/name`, `/d/N`                                 | `apps/site/src/link.astro`, `links.ts`                        | Built                                              | Room, profile and daily links                    |                                             |
| Deep links in the app, a link waiting out a duel                            | `deep-link.ts`, `root.tsx`                                    | Built                                              | Room, profile and daily links                    |                                             |
| Universal Links and App Links from the real domain                          | `app.config.ts`, association files                            | Not built: no domain                               | Room, profile and daily links                    | Decision 9                                  |
| Web player guest duel, load, offline, app-only routes                       | Expo web export under `/play`, `web-player.ts`                | Built                                              | A guest duel in the web player                   | Decision 11                                 |
| Web player account page                                                     | `account.tsx`                                                 | Built                                              | A guest duel in the web player                   |                                             |
| Full web player (lobby, rooms, daily on the web)                            | `product.md` 1.2                                              | v1.1                                               | none                                             |                                             |
| Welcome, first ghost duel, keypad hint, Save your rating                    | `welcome.tsx`, `save-rating.tsx`, `queue.ts`                  | Built                                              | First run and a ghost duel without an account    |                                             |
| Guest tokens, guest results, merge into an account                          | `auth.ts`, `account.ts`, `packages/db/src/accounts.ts`        | Built                                              | First run and a ghost duel without an account    |                                             |
| Sign-in sheet, email code, Google and Apple, age gate, username, `/auth`    | `sign-in*.tsx`, `sign-up.tsx`, `auth-landing.tsx`, `signin.ts` | Stand-in                                           | Sign-up and sign-in                              | Decisions 10, 12                            |
| Neon Auth, Google OAuth, Apple Services ID, native Apple                    | `neon.ts`, `apple.ts`, `scripts/neon-smoke.ts`                | Stand-in                                           | Real sign-in through Neon Auth, Google and Apple |                                             |

### 2. Playing

| Surface                                                               | Where                                                        | State                                              | Owner                                            | Note                                  |
| --------------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------- | ------------------------------------------------ | ------------------------------------- |
| Lobby card, mode tiles, switch, daily, league and practice rows       | `lobby.tsx`, `profile.ts`                                    | Built                                              | Lobby                                            | Fixed 21 December, not re-captured    |
| Maintenance, forced update, stale and offline states                  | `lobby.tsx`, `update-required.tsx`, `GET /v1/config`         | Built                                              | Lobby                                            |                                       |
| Matchmaking, ghost and pace offers, widening, pairing                 | `matchmaking.tsx`, `queue.ts`, `rules/matchmaking.ts`        | Built                                              | Matchmaking, ghosts and the pace line            |                                       |
| Search ending 10 s after backgrounding                                | `matchmaking.tsx`                                            | Partly built: ends at once                         | Matchmaking, ghosts and the pace line            | `test-plan.md` gap                    |
| Duel shell, reconnect, forfeit, abort, resign, checkpoint             | `duel.tsx`, `duel.ts`, `game.ts`, `rules/latency.ts`         | Built                                              | The live duel: countdown, reconnects and endings |                                       |
| Sprint                                                                | `sprint.tsx`, `sprint.ts`, `rules/sprint.ts`, `rules/keypad.ts` | Built                                              | Sprint                                           |                                       |
| Reach, Recall                                                         | `reach.tsx`, `recall.tsx`, `reach.ts`, `recall.ts`           | Built                                              | Reach and Recall                                 | Italic fix 21 December                |
| Further modes (Estimate, Endurance, Medley)                           | `product.md` 2.7                                             | v1.1                                               | none                                             |                                       |
| Results, rating maths, drill card, share                              | `results.tsx`                                                | Built                                              | Results and rematch                              |                                       |
| Rematch and the pair limit                                            | `rematch.tsx`, `duel.ts`                                     | Built                                              | Results and rematch                              | Decision 3                            |
| Challenges, rooms, codes, host changes                                | `challenge.tsx`, `rooms.tsx`, `room.tsx`, `join-room.tsx`, `room.ts` | Built                                              | Challenges and rooms                             | Decision 3                            |
| Daily, five a day, share, archive                                     | `daily.tsx`, `five.tsx`, `daily-archive.tsx`, `daily.ts`     | Built                                              | Daily puzzle and five a day                      | Decision 6                            |
| Launch day when no daily is saved                                     | `packages/db/src/daily.ts`                                   | Partly built: see known failures                   | Daily puzzle and five a day                      | Question for Naib                     |
| Weekly events                                                         | `product.md` 2.12                                            | v1.1                                               | none                                             |                                       |
| Practice, drills, pace line race, read aloud                          | `practice.tsx`, `drill.tsx`, `pace.tsx`, `drills.ts`         | Built                                              | Practice, drills and history                     |                                       |
| History with the free and Pro split                                   | `history.tsx`                                                | Built                                              | Practice, drills and history                     | Replays are v1.1                      |

### 3. Progress

| Surface                                                        | Where                                                    | State                                         | Owner                           | Note           |
| -------------------------------------------------------------- | -------------------------------------------------------- | --------------------------------------------- | ------------------------------- | -------------- |
| Ratings, provisional, divisions, overall                       | `ratings.tsx`, `rules/glicko.ts`, `ratings.ts`, `divisions.ts` | Built                                         | Ratings and divisions           | Decisions 1, 2 |
| `pnpm db:rebuild-ratings`                                      | `scripts/rebuild-ratings.ts`                             | Built                                         | Ratings and divisions           |                |
| League screen, small groups, join, settling, settled           | `league.tsx`, `league.ts`, `rules/leagues.ts`            | Built                                         | Weekly leagues                  | Decision 1     |
| Hourly settlement across nine bands                            | `jobs.ts`, `cron.ts`, `league.ts`                        | Built                                         | Weekly leagues                  |                |
| Seasons                                                        | `product.md` 3.2                                         | v1.1                                          | none                            |                |
| Leaderboards by mode and scope                                 | `leaderboards.tsx`, `boards.ts`                          | Built                                         | Leaderboards and profiles       |                |
| Your profile, another player's, head to head                   | `profile.tsx`, `player.tsx`                              | Built                                         | Leaderboards and profiles       |                |
| Streaks, freezes, outages                                      | `streak.tsx`, `rules/streaks.ts`, `calendar.ts`          | Built                                         | Streaks, freezes, XP and levels | Decision 6     |
| Travel days                                                    | `rules/streaks.ts`, `days` table                         | Partly built: current timezone only           | Streaks, freezes, XP and levels |                |
| XP and levels                                                  | `level.tsx`, `rules/xp.ts`                               | Built                                         | Streaks, freezes, XP and levels |                |
| Achievements                                                   | `product.md` 3.6                                         | v1.1                                          | none                            |                |

### 4. Friends and messages

| Surface                                                       | Where                                                                  | State    | Owner                                      | Note         |
| ------------------------------------------------------------- | ---------------------------------------------------------------------- | -------- | ------------------------------------------ | ------------ |
| Friends, requests, add by username, link or QR, block, unblock | `friends.tsx`, `friend-requests.tsx`, `add-friend.tsx`, `blocked.tsx`, `friends.ts` | Built    | Friends and blocking                       |              |
| Follow and activity                                           | `product.md` 4.1                                                       | v1.1     | none                                       |              |
| Push categories, permission moments, the daily cap            | `push.ts` (app and Worker), `settings-notifications.tsx`               | Stand-in | Push and email notifications               |              |
| Account and fair-play emails                                  | `email.ts`                                                             | Stand-in | Push and email notifications               |              |
| Expo push to real phones                                      | `push.ts`, `EXPO_ACCESS_TOKEN`                                         | Stand-in | Push through Expo and email through Resend |              |
| Resend, the sending domain, the sign-in code email            | `email.ts`, `RESEND_API_KEY`, `EMAIL_FROM`                             | Stand-in | Push through Expo and email through Resend | Decision 9   |

### 5. Account, safety and money

| Surface                                                          | Where                                                                   | State                                  | Owner                                                  | Note                        |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------ | --------------------------- |
| Gameplay and accessibility settings, palettes, reduced motion    | `settings-gameplay.tsx`, `motion.tsx`, `ui.tsx`                         | Built                                  | Settings, accessibility, data export and deletion      | Decision 8                  |
| Privacy, notifications, account, help, legal rows                | `settings*.tsx`, `help.tsx`                                             | Built                                  | Settings, accessibility, data export and deletion      |                             |
| Data export by email, account deletion with the 30-day window    | `export-data.tsx`, `delete-account.tsx`, `account.ts`                   | Built                                  | Settings, accessibility, data export and deletion      | Export copy says 72 hours   |
| Signed-in devices list                                           | `product.md` 1.4                                                        | v1.1                                   | none                                                   |                             |
| Age gate, teen defaults                                          | `sign-up.tsx`, `rules/age.ts`                                           | Built                                  | Age rules                                              | Decision 4                  |
| School accounts                                                  | `product.md` 5.2                                                        | Later                                  | none                                                   |                             |
| Report sheet, report queue, sanctions, appeals                   | `report.tsx`, `safety.ts`, `apps/admin`                                 | Built                                  | Reporting and moderation                               |                             |
| Holds, inspector, refunds, fair play screen                      | `inspector.ts`, `rules/suspicion.ts`, `fair-play.tsx`                   | Built                                  | Fair play: holds, review and voids                     |                             |
| App Attest and Play Integrity verdicts                           | `integrity.ts` (app and Worker)                                         | Stand-in                               | Device integrity through App Attest and Play Integrity |                             |
| Pro cards, Subscription, the dev stub, the webhook               | `subscription.tsx`, `pro-card.tsx`, `purchase.ts`, `purchases.ts`       | Stand-in                               | Pro and the free trial                                 | Decision 5                  |
| RevenueCat, store products, sandbox purchases                    | `purchase.ts`, `scripts/store-purchase.ts`                              | Stand-in                               | Pro through RevenueCat and the store sandboxes         |                             |
| Web subscriptions through Stripe                                 | `product.md` 5.5                                                        | v1.1                                   | none                                                   |                             |

### 6. Launch

| Surface                                                                  | Where                                                          | State                              | Owner                                           | Note                            |
| ------------------------------------------------------------------------ | -------------------------------------------------------------- | ---------------------------------- | ----------------------------------------------- | ------------------------------- |
| Worker, objects, crons, static assets, settings refusals, health         | `apps/worker`, `wrangler.jsonc`, `env.ts`                      | Built, not deployed                | Production on Cloudflare and Neon               |                                 |
| Neon, Hyperdrive, R2 `rally-logs`, DNS, secrets                          | `wrangler.jsonc`, `.env.example`, `.dev.vars.example`          | Not built                          | Production on Cloudflare and Neon               | Decision 7                      |
| `setup.md` and `deployment.md`                                           | referenced by `wrangler.jsonc`                                 | Not built                          | Production on Cloudflare and Neon               | Launch docs phase didn't run    |
| Review account sign-in in production                                     | `store/README.md`                                              | Not built                          | Production on Cloudflare and Neon               |                                 |
| Git remote and CI                                                        | `.github/workflows/ci.yml`                                     | Public repo with GitHub Actions     | Production on Cloudflare and Neon              | Raul's access pending Naib      |
| Admin console, roles, actions, schedule, config, queue health            | `apps/admin`, `admin.ts`, `access.ts`                          | Stand-in                           | Admin console behind Cloudflare Access          |                                 |
| First-party analytics                                                    | `analytics.ts`, `POST /v1/events`                              | Built                              | Analytics and crash reports through Sentry      |                                 |
| Sentry in the Worker, app and console                                    | `sentry.ts`, `crash.ts`, `@rally/contract/scrub`               | Stand-in (no-op without a DSN)     | Analytics and crash reports through Sentry      |                                 |
| Listings, privacy answers, the listing check                             | `.docs/store/`, `e2e/store/listing.e2e.ts`                     | Built                              | Store records, signed builds and review         |                                 |
| Records, signing, TestFlight, Play internal testing, screenshots, video  | `eas.json`, `.docs/store/screenshots.md`                       | Not built                          | Store records, signed builds and review         | Decisions 4, 5, 9               |
| Load test, hibernation and latency spikes                                | `scripts/load.ts`, `load-accounts.ts`, `spike-*.ts`            | Built, run locally only            | Load test at 1,000 duels and latency from India |                                 |
| Closed beta                                                              | `plan.md` M7                                                   | Not built                          | Closed beta                                     |                                 |

### What the code doesn't have

These were checked and are empty, so no ticket needs them:

- **Third-party analytics, attribution or ad SDKs.** Analytics are first-party; RevenueCat and
  Sentry are the only data-collecting SDKs, and the listing check classifies them.
- **Chat, photo uploads or free text** other than the report note. Moderation covers usernames and
  behaviour only.
- **Deferred deep linking.** The welcome screen has "Have a room code?" instead.
- **Accounts specific to QA in the code.** The demo accounts are ordinary rows made by
  `pnpm db:seed`; the dev links and `/v1/dev` routes answer only with stand-ins on, and store
  builds have no `/dev` route.

---

## 2. What the build's QA left open

The build workflow ran four QA agents per round, one per platform group, and fixed and committed
between rounds. Round 3 is the latest. Naib chose to skip the remaining device rounds, so each
open row below is on the ticket that owns the flow, with its error and the command to reproduce it.
Everything ran on this laptop against the local stand-ins.

| Platform group                    | Round 3 result                                                                                       | Open rows and their tickets                                                                                                                                                                                                  |
| --------------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Site, web player, admin and store | 25 passed, 3 manual, no failures (`e2e:site` 61, `e2e:web` 15 and load 2, `e2e:admin` 19, `e2e:store` 10) | Manual: real sign-in (Real sign-in), store submission (Store records), real Access (Admin console). Notes: home capture width (Marketing site), the save-rating QR line (First run).                                          |
| API, rules, objects and database  | 62 passed, 2 manual, 1 not run (`pnpm check`, `test:db` 62 and 7, `e2e:api` 58)                       | Not run: `pnpm e2e:purchase --dry-run`, port 19501 in use (Pro and the free trial). Manual: push on a device (Push through Expo), sandbox purchases (Pro through RevenueCat).                                                  |
| iOS                               | 67 passed, 2 failed, 2 missing, 4 manual (23 of 25 flows, then a rerun)                                | Fail: `27-league-states` at `hideKeyboard`, one flow reported on two 3.2 rows (Weekly leagues). Missing: offline first run (First run), daily offline and drop (Daily). Manual: four rows on the vendor tickets.     |
| Android                           | Not run. The round 3 agent stopped part-way twice (21 December, 10:38 and 16:59)                      | Every Android flow is open on its ticket with `pnpm e2e:android <flow>`. The round 2 failures, changed by `595b66c` and not re-run on Android, are on First run, Sign-up and sign-in, Results and rematch, Ratings, Weekly leagues, and Leaderboards and profiles. |

Round 2's other failures were fixed and passed in round 3: the welcome slab crossing the headline
in a wide browser, the missing Android capture for store screenshot 01, the Recall leg of
`06-live-bot` searching the Sprint queue, and the iOS flows cut off when another project's Maestro
run took the shared simulator.

The workflow's later phases didn't run either: the six-lens review (correctness, security and
privacy, fair play and realtime, schema, store and money rules, copy and accessibility), the launch
docs (`setup.md`, `deployment.md`, the launch tracker, `qa-report.md`, `build-report.md`) and the
final confirmation run. Their work falls to the tickets above, mostly Production on Cloudflare and
Neon and Store records.

### Fixes from `pending-fixes.md`

Three fixes were queued while the build workflow had the repo, and were made in code on 21
December with no re-captures. Each is described on its ticket:

1. Italic Kanit clipping its overhang on display numbers: Reach and Recall (the fix touched
   `ui.tsx` and eleven screens, so the gallery re-capture is noted there and on Sprint).
2. The lobby card's fixed height cutting off a wrapped chip row: Lobby.
3. The lobby sparkline's scale and missing labels, decided by Naib on 20 December: Lobby.

---

## 3. Proposed breakdown

35 tickets in 6 milestones. Automation follows `launch-qa.md`: Partly automated when a test exists
and a By hand only or To automate line remains, Manual when no test exists. No ticket is fully
automated, because each has a step that needs a real phone, a vendor or a person.

### 1. Getting in

| Ticket                                           | Outcome                                                                         | Depends on                                                   | Automation |
| ------------------------------------------------ | ------------------------------------------------------------------------------- | ------------------------------------------------------------ | ---------- |
| Marketing site                                   | Every page reads well at every width and sends each platform to its store.      | Production                                                   | Partly     |
| Room, profile and daily links                    | Every link Rally makes opens the right place with or without the app.           | Production, Store records                                    | Partly     |
| A guest duel in the web player                   | A visitor plays a full ghost duel in a browser and can save it.                 | Nothing                                                      | Partly     |
| First run and a ghost duel without an account    | A new player is in a duel within 15 seconds and keeps what they played.         | Nothing                                                      | Partly     |
| Sign-up and sign-in                              | Every method makes an account or signs in first time, on every platform.        | Nothing                                                      | Partly     |
| Real sign-in through Neon Auth, Google and Apple | The same, against the real providers.                                           | Production, Push through Expo and email through Resend, Store records | Partly     |

### 2. Playing

| Ticket                                           | Outcome                                                                     | Depends on | Automation |
| ------------------------------------------------ | --------------------------------------------------------------------------- | ---------- | ---------- |
| Lobby                                            | The lobby shows each player's standing for every mode and state.            | Nothing    | Partly     |
| Matchmaking, ghosts and the pace line            | A player is matched or offered a ghost, and always told what happened.      | Nothing    | Partly     |
| The live duel: countdown, reconnects and endings | A duel always ends with one correct result, whatever the connection does.   | Nothing    | Partly     |
| Sprint                                           | Every Sprint duel ends with the result the rules give.                      | Nothing    | Partly     |
| Reach and Recall                                 | Reach and Recall play to the rules with every number readable.              | Nothing    | Partly     |
| Results and rematch                              | Every result says truthfully how the rating moved; rematches follow limits. | Nothing    | Partly     |
| Challenges and rooms                             | Friends reach each other by challenge or code; only pairs are rated.        | Nothing    | Partly     |
| Daily puzzle and five a day                      | One puzzle per date for everyone, one scored attempt each.                  | Nothing    | Partly     |
| Practice, drills and history                     | Practice works offline and never touches a rating; history is complete.     | Nothing    | Partly     |

### 3. Progress

| Ticket                          | Outcome                                                                | Depends on | Automation |
| ------------------------------- | ---------------------------------------------------------------------- | ---------- | ---------- |
| Ratings and divisions           | Every rating and division matches the rules and can be rebuilt.        | Nothing    | Partly     |
| Weekly leagues                  | Every group sees the right table, and every week settles on time.      | Nothing    | Partly     |
| Leaderboards and profiles       | Boards show the right players; profiles show a true record.            | Nothing    | Partly     |
| Streaks, freezes, XP and levels | Streaks, freezes, XP and levels match the rules on every day boundary. | Nothing    | Partly     |

### 4. Friends and messages

| Ticket                                     | Outcome                                                                  | Depends on                 | Automation |
| ------------------------------------------ | ------------------------------------------------------------------------ | -------------------------- | ---------- |
| Friends and blocking                       | Players reach each other only as the rules allow; blocking always holds. | Nothing                    | Partly     |
| Push and email notifications               | Every push and email is one the player asked for and opens the right place. | Nothing                 | Partly     |
| Push through Expo and email through Resend | Pushes reach real phones within 5 s and every email lands in the inbox.  | Production, Store records  | Partly     |

### 5. Account, safety and money

| Ticket                                                 | Outcome                                                                      | Depends on                | Automation |
| ------------------------------------------------------ | ---------------------------------------------------------------------------- | ------------------------- | ---------- |
| Settings, accessibility, data export and deletion      | Every setting applies at once; a player can take out or delete their data.   | Nothing                   | Partly     |
| Age rules                                              | No one under 13 makes an account; teens get protective defaults.             | Nothing                   | Partly     |
| Reporting and moderation                               | Every report reaches the right queue and every action is audited.            | Nothing                   | Partly     |
| Fair play: holds, review and voids                     | A seeded cheater is held within one night and kept away from honest players. | Nothing                   | Partly     |
| Device integrity through App Attest and Play Integrity | Every phone sends a real verdict that the fair-play signals use.             | Production, Store records | Partly     |
| Pro and the free trial                                 | Every purchase event turns Pro on or off as the rules say.                   | Nothing                   | Partly     |
| Pro through RevenueCat and the store sandboxes         | A sandbox purchase and refund work on both stores through the real webhook.  | Production, Store records | Partly     |

### 6. Launch

| Ticket                                          | Outcome                                                                  | Depends on                                                    | Automation |
| ----------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------- | ---------- |
| Production on Cloudflare and Neon               | Staging and production serve everything on the domain and can roll back. | Nothing                                                       | Partly     |
| Admin console behind Cloudflare Access          | Only staff reach the console, each role sees only its part.              | Production                                                    | Partly     |
| Analytics and crash reports through Sentry      | Every event arrives, and crashes reach Sentry scrubbed.                  | Production                                                    | Partly     |
| Store records, signed builds and review         | Signed builds are in testing and both listings pass review.              | Production                                                    | Partly     |
| Load test at 1,000 duels and latency from India | Staging carries 1,000 concurrent duels within budget.                    | Production, Push through Expo and email through Resend        | Partly     |
| Closed beta                                     | Queue, crash and fair-play numbers meet the M7 targets.                  | Store records, Real sign-in, Pro through RevenueCat, Load test | Manual     |

Production on Cloudflare and Neon blocks ten tickets and Store records six, so they're the two to
start early, in parallel with the local QA. Store records starts with creating the App Store
Connect and Play Console records, which the vendor tickets need long before review.

### Size check

Each ticket should fit one QA session of 1 to 3 hours by hand, not counting waits on a vendor or a
review. The largest are Production on Cloudflare and Neon (eight steps, most of them first-time
setup) and Store records, signed builds and review; both are mostly setup rather than testing and
stay whole because their steps depend on each other. Sprint and Reach and Recall were kept apart
because Recall's synced start needs two real phones. Age rules and Device integrity are the
smallest, at under an hour each; each is an outcome with its own legal or fair-play reason, so
they stay.

### Drift found while reading

None of these changes the breakdown, but each is worth fixing on the ticket that owns it:

- `test-plan.md` still marks many api rows "Planned" (1.3, 2.2 to 2.14, 3.1 to 3.6, 4.1, 4.2,
  5.4, 5.5, 6.3) though the tests exist and pass, names api files that don't exist (drills,
  history, xp, streaks, leaderboards, profile and analytics `.e2e.ts`; those cases live in
  `progress.e2e.ts` and `account.e2e.ts`), and says the site contrast test fails, though it passes.
- `workflow.md` still says the build workflow "has not been run yet".
- `wrangler.jsonc` points at `.docs/setup.md`, which doesn't exist.
- The site's download CTA names iPhone while only the Google Play badge shows.
- The admin suite and `pnpm e2e:api` both use the test stack on 19501 and can't run at the same
  time; `pnpm e2e:purchase --dry-run` refuses to start while any stack is on 19501.

---

## 4. Open questions for Naib

The 12 build defaults from `decisions.md` come first, with the tickets each one changes. The build
follows every default until Naib confirms or changes it there.

1. **League tiers and rating divisions.** Metals for divisions, Club to Champions for leagues.
   Ratings and divisions; Weekly leagues.
2. **Overall rating.** Fixed 50/30/20. Ratings and divisions.
3. **Rated friend duels.** Allowed, 3 rated games per pair per day. Results and rematch;
   Challenges and rooms.
4. **Under-13 players.** Blocked at launch. Age rules; Store records (age rating).
5. **Pricing.** Regional prices, yearly first, the 7-day trial; $5.99 and $39.99 are working
   prices. Marketing site; Pro and the free trial; Pro through RevenueCat; Store records.
6. **Day boundaries.** Local midnight. Daily puzzle; Streaks, freezes, XP and levels.
7. **Launch region.** Neon in AWS us-east-2 unless the launch markets India first. Production;
   Load test and latency from India.
8. **Orange as brand and "you".** Kept, with the blue alternative. Lobby; Settings.
9. **Name.** Rally, `rally.app`, `app.rally.duels` and the scheme `rally`, pending the trademark
   and store-name check. Marketing site; Room, profile and daily links; Real sign-in; Push and
   Resend; Device integrity; Pro through RevenueCat; Production; Store records.
10. **Apple sign-in method.** The web redirect until native passes against Neon. Sign-up and
    sign-in; Real sign-in.
11. **Web player technology.** The Expo web export. A guest duel in the web player.
12. **Email code wording.** Follow Neon's expiry and attempts. Sign-up and sign-in; Real sign-in.

Then the questions the build raised that aren't in that list:

13. **The launch day.** Should the first daily's date be stored, so swapping a day ahead in the
    console can't move it (Daily puzzle)?
14. **Later defaults pending confirmation.** JetBrains Mono as the third face, the deeper orange
    tones for small text (and whether the app's orange buttons follow), and the league tier names
    (`decisions.md`, 18 and 20 December).
15. **The export copy.** The app promises the data export within 72 hours and sends it at once.
    Keep the promise as a margin, or say it's on its way?
16. **The review that didn't run.** Should someone run the build workflow's six-lens review before
    the beta, or is the QA in these tickets enough?
17. **Access and accounts.** Confirm Raul's write access to the [repository](https://github.com/nbaghiro/rally)
    and get Naib's go-ahead for each cloud and store account.
