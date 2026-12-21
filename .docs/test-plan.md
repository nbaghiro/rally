# Test plan

This is the list of what gets tested for each v1 surface in `product.md`, on which platform,
and by which test. It covers the states each section names (loading, offline, errors, limits,
the edge cases) as well as the main path. `surface-coverage.md` is the generated view of the e2e
rows alone; this file also lists the unit, object and database tests, which don't count toward
that matrix, and the rows that stay manual.

## How to read it

Platforms are the ones `scripts/coverage.ts` knows (site, web, admin, store, api, ios, android)
plus three layers below the apps:

- **rules**: Vitest in `packages/rules`, pure functions, golden hashes per generator version.
- **objects**: Vitest with the Workers pool, `apps/worker/src/*.workerd.test.ts`, real Durable
  Objects and a throwaway database through Hyperdrive.
- **db**: Vitest against Docker Postgres, `packages/db/src/*.db.test.ts` and
  `scripts/*.db.test.ts` (`pnpm test:db`).

Each row names its test. **Exists** means the file is in the repo and passes today. **Planned**
means the E2E phase writes it under that name; the surface id in the name is the tag it will
carry (`@s2.4` in Playwright and API titles, `tags: [s2.4, ios, android]` in Maestro flows).
**Manual** rows can't be automated without a real vendor, a real device or a person, and say
why.

The e2e suites run against `pnpm stack` (19500 to 19519). Maestro runs on the shared simulator
(`79F65AB7-1C89-46C4-8748-BA64272A6136`) and `Linework_Pixel` against Metro (9503 unless
`METRO_PORT` names another) and the dev Worker on 9501, with a bot from the bots control on
9511 as the second player in every live duel. API journeys (`e2e/api`) drive two scripted players over HTTP and WebSockets.

## 1. Getting in

| Surface | State or behaviour | Platform | Test | Status |
| --- | --- | --- | --- | --- |
| 1.1 | Every page at 390, 768 and 1440 px: no console errors or failed requests, no sideways scroll, axe with nothing serious or critical, a full-page capture in `.docs/design/site` | site | `e2e/site/pages.e2e.ts` | Exists |
| 1.1 | Text contrast at WCAG AA on every page | site | `e2e/site/pages.e2e.ts` "text contrast" | Exists, fails (see gaps) |
| 1.1 | Every scratchpad animation runs on the home page by computed name, and none runs under reduced motion | site | `e2e/site/motion.e2e.ts` | Exists |
| 1.1 | Prices, yearly first and the trial length match `packages/rules` | site | `e2e/site/pricing.e2e.ts` | Exists |
| 1.1 | Every link and anchor resolves; sitemap, robots and the `.well-known` files are served | site | `e2e/site/links.e2e.ts` | Exists |
| 1.1 | Hero duel scores, clock and float update | site | `apps/site/src/hero-duel.test.ts` | Exists (unit) |
| 1.1 | Pricing from `packages/rules` plans, yearly first, 7-day trial | site | `apps/site/src/pricing.test.ts`, `packages/rules/src/plans.test.ts` | Exists (unit) |
| 1.1 | Privacy, terms, community, fair play, support, delete account, credits and 404 pages | site | `e2e/site/pages.e2e.ts` | Exists |
| 1.1 | Sitemap, robots, apple-app-site-association and assetlinks paths match `app.config.ts` | site | `apps/site/src/associations.test.ts`, `site.test.ts` | Exists (unit) |
| 1.1 | Web player down: hero switches to the store buttons | site | `e2e/site/player-down.e2e.ts` | Exists |
| 1.2 | Welcome, guest ghost duel by keyboard, Save your rating | web | `e2e/web/guest-duel.e2e.ts` | Exists |
| 1.2 | First load on fast 4G and slow 4G with 4x CPU, fast 4G under 4 s | web | `e2e/web/load.e2e.ts` (its own `load` project, run after the rest of the web suite) | Exists |
| 1.2 | Socket can't connect: "We couldn't reach the game server" | web | `e2e/web/offline.e2e.ts` "server unreachable @s1.2" | Exists |
| 1.2 | App-only routes show "This part of Rally is in the app" | web | `apps/app/src/web-player.test.ts` | Exists (unit) |
| 1.3 | Welcome screen, both ways in | ios, android | `apps/app/maestro/01-launch.yaml` | Exists |
| 1.3 | First ghost duel, result, Save your rating | ios, android, web | `05-first-duel.yaml`, `e2e/web/guest-duel.e2e.ts` | Exists |
| 1.3 | No beginner ghost: pace line labelled as practice | api | `e2e/api/guest.e2e.ts` "pace line when no ghost @s1.3" | Planned |
| 1.3 | Offline first run: offline notice with Practice | ios, android | `apps/app/maestro/20-offline.yaml` | Exists (android); not on ios, where a flow cannot take the simulator offline |
| 1.3 | Guest ghosts at once, guest results kept by guest id | objects | `queue.workerd.test.ts`, `auth.workerd.test.ts` | Exists |
| 1.4 | Email code sign-up and sign-in, wrong code | ios, android, web | `02-sign-in-email.yaml`, `e2e/web/sign-in.e2e.ts` | Exists |
| 1.4 | Google and Apple through the stand-in | ios, android, web | `03-sign-in-google.yaml`, `04-sign-in-apple.yaml`, `e2e/web/sign-in.e2e.ts` | Exists |
| 1.4 | Username taken with a suggestion, reserved names | rules, objects | `usernames.test.ts`, `signin.workerd.test.ts` | Exists |
| 1.4 | Guest merged into the new account | db | `accounts.db.test.ts` | Exists |
| 1.4 | Real Google, Apple and Neon Auth sign-in | ios, android, web | `pnpm e2e:signin` | Manual (needs env) |
| 1.5 | `/r/CODE`, `/u/name`, `/d/N` without the app: the link page with the code, the store buttons and Play in your browser; links Rally doesn't make are not found | web | `e2e/web/links.e2e.ts` | Exists |
| 1.5 | Link validation | site | `apps/worker/src/links.test.ts` | Exists (unit) |
| 1.5 | Room, profile and daily links open the right screen in the app | ios, android | `apps/app/maestro/21-deep-links.yaml` | Exists (ios, android) |
| 1.5 | Web player on a room, challenge or lobby path: "This part of Rally is in the app" with a ghost duel or the app | web | `e2e/web/links.e2e.ts` | Exists |
| 1.5 | Link tapped mid-duel waits; guest on a room link is asked for an account | ios, android | `21-deep-links.yaml` | Exists (ios, android) |
| 1.5 | Link parsing, push links | ios, android | `apps/app/src/deep-link.test.ts` | Exists (unit) |
| 1.5 | Universal Links and App Links from the real domain | ios, android | none | Manual (needs the deployed domain) |

## 2. Playing

| Surface | State or behaviour | Platform | Test | Status |
| --- | --- | --- | --- | --- |
| 2.1 | Lobby with rating card, mode tiles, queue switch, daily and league rows | ios, android | `apps/app/maestro/10-lobby.yaml` | Exists (ios, android) |
| 2.1 | Offline, cached values with "Updated", maintenance, forced update | ios, android | `10-lobby.yaml`, `25-lobby-states.yaml` (`POST /v1/dev/config`) | Partly: maintenance and forced update on both; offline on android only, since a flow can't take the simulator offline |
| 2.1 | Lobby data | objects | `profile.workerd.test.ts` | Exists |
| 2.2 | Search, match found, cancel | ios, android | `06-live-bot.yaml` | Exists |
| 2.2 | Ghost offer at 8 s, pace line offer | ios, android, api | `11-ghost-pace.yaml`, `e2e/api/matchmaking.e2e.ts` | Exists (apps), planned (api) |
| 2.2 | Window widening, pairing, blocked and held players, socket closed drops the search | rules, objects | `matchmaking.test.ts`, `queue.workerd.test.ts` | Exists |
| 2.2 | Search ends after 10 s in the background, lost connection | ios, android | `11-ghost-pace.yaml` | Exists, but the search ends as soon as the app is backgrounded, not after 10 s (see gaps) |
| 2.3 | Countdown, plates, scoreboard, home screen mid-duel and back | ios, android | `06-live-bot.yaml`, `07-duel-shell.yaml` | Exists (ios, android) |
| 2.3 | Reconnect strip, forfeit after 20 s, abort, resign, server error | api | `e2e/api/duel-shell.e2e.ts` | Planned |
| 2.3 | Wrong-answer lock, snapshot on reconnect, restart from checkpoint, one result row | objects | `duel.workerd.test.ts` | Exists |
| 2.3 | Latency rule | rules | `latency.test.ts` | Exists |
| 2.4 | Sprint to 20, and the 90 s end | ios, android, api | `06-live-bot.yaml`, `e2e/api/sprint.e2e.ts` | Exists (apps), planned (api) |
| 2.4 | Generator streams, bands, scoring | rules | `sprint.test.ts`, `keypad.test.ts` | Exists |
| 2.5 | Reach rounds, tie replay, best of 3 | ios, android, api | `06-live-bot.yaml`, `e2e/api/reach.e2e.ts` | Exists (apps), planned (api) |
| 2.5 | Solver against brute force | rules | `reach.test.ts` | Exists |
| 2.6 | Recall levels and standing | ios, android, api | `06-live-bot.yaml`, `e2e/api/recall.e2e.ts` | Exists (apps), planned (api) |
| 2.6 | Recall generator and scoring | rules | `recall.test.ts` | Exists |
| 2.8 | Result with rating change, ghost tag, report and block | ios, android | `05-first-duel.yaml`, `06-live-bot.yaml` | Exists |
| 2.8 | Rating placeholder over 1 s, voided match, fair-play adjustment later | api | `e2e/api/results.e2e.ts` | Planned |
| 2.8 | Outcome and rating updates | rules, objects | `outcome.test.ts`, `glicko.test.ts`, `duel.workerd.test.ts` | Exists |
| 2.9 | Rematch both ways, declined, timed out, rated pair limit | ios, android, api | `06-live-bot.yaml`, `e2e/api/rematch.e2e.ts` | Exists (apps), planned (api) |
| 2.10 | Challenge a friend: accept, decline, expire, busy | ios, android, api | `12-friends-rooms.yaml`, `26-challenge-expire.yaml`, `e2e/api/challenge.e2e.ts` | Partly: accept, decline and expire (apps); busy not driven on a device; api planned |
| 2.10 | Room: make, join by code, ready, start, results board, close | ios, android, api | `12-friends-rooms.yaml`, `e2e/api/rooms.e2e.ts` | Exists (apps), planned (api) |
| 2.10 | Room not found, full (4 players), closed, playing | api, objects | `e2e/api/rooms.e2e.ts`, `room.workerd.test.ts` | Planned, exists |
| 2.10 | Codes, host change, 7-day reuse, room of 8 with Pro | objects | `room.workerd.test.ts`, `social.workerd.test.ts` | Exists |
| 2.11 | Play the daily, already played, share grid, five a day | ios, android, api | `13-daily.yaml`, `e2e/api/daily.e2e.ts` | Exists (apps), planned (api) |
| 2.11 | Offline start refused, drop after starting submits within 10 min | ios, android | `13-daily.yaml` | Partly: offline start refused on android; drop after starting not covered; neither on iOS, since a flow can't take the simulator offline |
| 2.11 | Daily pool, percentile against today's players | rules, db, objects | `daily.test.ts`, `social.db.test.ts`, `progress.workerd.test.ts` | Exists |
| 2.13 | Drills by topic, suggested drill, pace line race, untimed read aloud | ios, android | `14-practice.yaml` | Exists (ios, android) |
| 2.13 | Drill results sync when back online | api | `e2e/api/drills.e2e.ts` | Planned |
| 2.13 | Under 15 answers: balanced mixed drill suggested | ios, android | `14-practice.yaml` | Exists (ios, android) |
| 2.14 | History by mode and rated filter, entries open the result | ios, android, api | `15-history.yaml`, `e2e/api/history.e2e.ts` | Exists (apps), planned (api) |
| 2.14 | Pro card on history trends for free players | ios, android | `15-history.yaml` | Exists (ios, android) |

## 3. Progress

| Surface | State or behaviour | Platform | Test | Status |
| --- | --- | --- | --- | --- |
| 3.1 | Ratings screen, divisions, provisional "?" for a new account | ios, android | `16-progress.yaml` | Exists (ios, android) |
| 3.1 | Ratings and divisions in the profile reply | api | `e2e/api/progress.e2e.ts` | Planned |
| 3.1 | Glicko-2, demotion margin, overall weights | rules | `glicko.test.ts`, `divisions.test.ts`, `ratings.test.ts` | Exists |
| 3.1 | `rebuild-ratings` matches `ratings` | db | `ratings.db.test.ts` | Exists |
| 3.2 | League table, promotion and relegation lines (or, early in the week, the note that a small group is all in the promotion places), countdown, not joined, settling | ios, android | `16-progress.yaml`, `27-league-states.yaml` | Exists. The settled banner itself isn't asserted: it compares the week's end with the phone's clock, which the dev clock doesn't move. Run between Sunday 21:00 and the next week's start, 27 moves the dev clock into the next week first, since XP in that gap joins no league |
| 3.2 | Settlement across timezone bands with the dev clock and the cron | api, objects | `e2e/api/leagues.e2e.ts`, `progress.workerd.test.ts` | Planned, exists |
| 3.2 | Tiers and settlement | rules | `leagues.test.ts` | Exists |
| 3.3 | Boards by mode and scope, your place, not eligible reasons (holds never shown) | ios, android, api | `16-progress.yaml`, `e2e/api/leaderboards.e2e.ts` | Exists (apps), planned (api) |
| 3.3 | Boards view | db | `views.db.test.ts` | Exists |
| 3.4 | Your profile and another player's, head to head | ios, android, api | `16-progress.yaml`, `e2e/api/profile.e2e.ts` | Exists (apps), planned (api) |
| 3.5 | Streak with freezes, outage and travel days, freeze_used and streak_lost | ios, android, api | `16-progress.yaml`, `e2e/api/streaks.e2e.ts` | Partly: streak and freezes shown (apps); outage and travel days not driven on a device; api planned |
| 3.5 | Streak rules | rules | `streaks.test.ts`, `calendar.test.ts` | Exists |
| 3.6 | Level and XP screen, XP caps | ios, android, api | `16-progress.yaml`, `e2e/api/xp.e2e.ts` | Exists (apps), planned (api) |
| 3.6 | XP rules | rules | `xp.test.ts` | Exists |

## 4. Social

| Surface | State or behaviour | Platform | Test | Status |
| --- | --- | --- | --- | --- |
| 4.1 | Friends list, requests, add by username, profile code, remove, block, unblock | ios, android | `12-friends-rooms.yaml` | Exists (ios, android) |
| 4.1 | Request limits, blocked players refused, friend limit | api, db | `e2e/api/friends.e2e.ts`, `social.db.test.ts` | Planned, exists |
| 4.2 | Push for a challenge arrives in the fake sink within 5 s and opens the right screen | ios, android, api | `17-push.yaml`, `e2e/api/push.e2e.ts` | Exists (apps; on android Maestro grants the permission, so the prompt is not seen), planned (api) |
| 4.2 | Two reminders a day cap, quiet categories, preferences | api, objects | `e2e/api/push.e2e.ts`, `social.workerd.test.ts` | Planned, exists |
| 4.2 | Account emails through Mailpit: welcome, data export with its JSON file, deletion | api, objects | `e2e/api/email.e2e.ts`, `email.workerd.test.ts` | Exists |
| 4.2 | Push on a real device through Expo | ios, android | none | Manual (needs env and a device) |

## 5. Safety, settings and money

| Surface | State or behaviour | Platform | Test | Status |
| --- | --- | --- | --- | --- |
| 5.1 | Gameplay and accessibility, keypad hand and order, large keys, palette | ios, android | `18-settings.yaml` | Exists (ios, android) |
| 5.1 | Reduced motion removes slides, blurs and flips | ios, android | `18-settings.yaml` | Exists (ios, android) |
| 5.1 | Privacy, notifications, account, export, delete, help | ios, android | `18-settings.yaml`, `24-account.yaml` | Exists (ios, android) |
| 5.1 | Deletion and export | db, objects, api | `accounts.db.test.ts`, `account.workerd.test.ts`, `e2e/api/account.e2e.ts` "exporting my data emails a JSON file" | Exists |
| 5.2 | Under 13 refused at sign-up, 13 to 15 get friends-only defaults | ios, android | `19-age.yaml` | Exists (ios, android) |
| 5.2 | Under 13 refused at sign-up and still refused on this device after a reload | web | `e2e/web/age.e2e.ts` | Exists |
| 5.2 | Age rules | rules | `age.test.ts` | Exists |
| 5.3 | Report sheet, ten a day, also block | ios, android | `22-report.yaml` | Exists (ios, android) |
| 5.3 | Report queue: take, close with an outcome and a reason; a forced rename upholds a username report | admin | `e2e/admin/reports.e2e.ts` | Exists |
| 5.3 | Appeals closed by a second reviewer | admin | `admin.workerd.test.ts` | Exists (objects) |
| 5.3 | Reports and sanctions | db, objects | `safety.db.test.ts`, `admin.workerd.test.ts` | Exists |
| 5.4 | Nightly holds, held players paired only with held players and ghosts | api | `e2e/api/fair-play.e2e.ts` | Planned |
| 5.4 | Inspector replay from the seed, void with a reason, fair-play queue take and clear, a console hold taking the player off the boards untold | admin | `e2e/admin/fair-play.e2e.ts` | Exists |
| 5.4 | Fair play screen: decisions and appeal, holds never shown | ios, android | `22-report.yaml` | Exists (ios, android) |
| 5.4 | Suspicion signals | rules, objects | `suspicion.test.ts`, `queue.workerd.test.ts` | Exists |
| 5.5 | Subscription, trial terms, buy through the stub and fakes, restore | ios, android | `23-pro.yaml` | Exists (ios, android) |
| 5.5 | Webhook: trial, renewal, cancel, refund, billing issue, grace | api, objects | `e2e/api/purchases.e2e.ts`, `purchases.workerd.test.ts` | Planned, exists |
| 5.5 | Fake purchase and refund turn Pro on and off | api | `pnpm e2e:purchase --dry-run` | Exists (script) |
| 5.5 | Sandbox purchase and refund on App Store and Google Play | ios, android | `pnpm e2e:purchase --store …` | Manual (needs env and sandbox testers) |

## 6. Operations

| Surface | State or behaviour | Platform | Test | Status |
| --- | --- | --- | --- | --- |
| 6.1 | Listing fields, limits, privacy label against the code, review account | store | `e2e/store/listing.e2e.ts` | Exists |
| 6.1 | Screenshot set at exact sizes | store | `e2e/store/listing.e2e.ts` (skips until the gallery runs) | Exists |
| 6.1 | Store submission and review | store | none | Manual |
| 6.2 | Sign in with the Access stand-in for each role, not staff, wrong role refused by the console and the API, API down | admin | `e2e/admin/console.e2e.ts` | Exists |
| 6.2 | Access session ended (shown only with stand-ins off) | admin | none | Manual (needs Cloudflare Access) |
| 6.2 | Pages by role, player lookup, queue health | admin | `e2e/admin/console.e2e.ts` | Exists |
| 6.2 | Every action needs a reason and writes an audit, by role | admin | `e2e/admin/actions.e2e.ts` | Exists |
| 6.2 | Daily schedule swap and the maintenance banner reaching `GET /v1/config` | admin | `e2e/admin/operations.e2e.ts` | Exists |
| 6.2 | Contract, roles and audits | admin, objects | `apps/admin/src/*.test.ts`, `admin.workerd.test.ts` | Exists |
| 6.2 | Real Cloudflare Access | admin | none | Manual (needs env) |
| 6.3 | Every event in 6.3 arrives from a scripted session; none with analytics off | api | `e2e/api/analytics.e2e.ts` | Planned |
| 6.3 | Every event name has a sender | api | `scripts/analytics-senders.test.ts` | Exists (unit) |
| 6.3 | Sentry no-op without a DSN, scrubbing | api | `sentry.test.ts`, `scrub.test.ts`, `crash.jest.test.ts` | Exists |

## Manual rows

These need a person, a real device or a vendor account, so `pnpm check:coverage` doesn't count
them and no e2e test stands in for them:

- Real purchases and refunds through the App Store and Google Play sandboxes (5.5).
- Real sign-in through Neon Auth, Google and Apple (1.4).
- Real push to a phone through Expo, and tapping it (4.2).
- Universal Links and App Links from the deployed domain (1.5).
- Store submission, review and the listing screenshots on the stores (6.1).
- TestFlight, Play internal testing and the closed beta, with its crash-free and queue targets.
- Vendor checks waiting on env vars: Cloudflare Access, RevenueCat production events, Sentry
  delivery and source maps, Resend, App Attest and Play Integrity, and the 1,000-duel staging
  load run.

## Known failures

- **Launch day with no saved dailies (2.11, 6.2).** The launch day is the earliest row in
  `puzzles`, and a day is saved when a player first opens it or when the console swaps it. On a
  database with no saved days, swapping a day ahead makes that day the launch day: the console
  numbers earlier days 0 and below, and the daily route refuses today as before launch.
  `e2e/admin/operations.e2e.ts` saves today's daily first, as a live game has. Saving the days
  from today to the swapped day in the same batch would fix it, but whether launch day should be
  stored is a product question.

## Out of scope for v1

2.7 Further modes and 2.12 Weekly events ship in v1.1, as do the v1.1 parts of 1.2 (the full
web player), 2.13 (plans), 2.14 (replays), 3.2 (seasons), 3.6 (achievements), 4.1 (follow and
activity) and 6.2 (the rest of the console).
