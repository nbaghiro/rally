# Launch QA

The launch QA plan for Rally: a pass across the iPhone and Android app, the web player, the site,
the admin console and the Worker, as 6 milestones and 35 tickets in the order a player meets them.
The automated build has finished. Every v1 surface in `product.md` is built and runs on one laptop
against local stand-ins for every vendor, and every required surface and platform has at least one
tagged end-to-end test (`surface-coverage.md`, 88 of 88). So for most tickets the work is to run
the steps on a simulator, an emulator and a real phone, fix what comes up and move on.

Three kinds of work are still open, and the tickets say which is which:

- **Nothing is deployed and no vendor has been called.** Neon, Neon Auth, Google and Apple
  sign-in, Resend, RevenueCat, Expo push, App Attest, Play Integrity, Cloudflare Access and
  Sentry have only run through the stand-ins (`RALLY_STAND_INS=1`, the fakes on 9509 and
  Mailpit). The tickets that connect each one carry a "**Not built yet:**" line and block the
  steps that need them.
- **The build's last device QA rounds were skipped.** Round 3 finished on the site, web player,
  admin console, store check, API, rules, objects and database (no failures), and on iOS with one
  real failure. The Android run stopped part-way twice, so Android is treated as not run. Each
  open row is on the ticket that owns the flow, under "**Open from the build's QA:**", with the
  error and the command to reproduce it.
- **Naib's decisions.** `decisions.md` holds 12 build defaults that wait on Naib, plus the name
  and trademark check. The build follows each default. A ticket the answer changes names it in a
  "**Decision pending:**" line; `launch-qa-surfaces.md`, section 4, lists them together.

The breakdown follows the audit in `launch-qa-surfaces.md` (21 December 2026), which gives every
surface one owning ticket. The facts behind the tickets are in `product.md` (every surface and its
rules), `plan.md` (architecture, schema, milestones), `architecture.md` (what is built, ports,
scripts, dev links), `test-plan.md` (every test by surface), `test-accounts.md` (how to run
everything and the accounts) and `decisions.md`. Where this file and one of those disagree about
how something works, that document wins and this file is corrected.

This file is the Linear ticket plan. Linear tracks status in the `galleo` workspace (GalleoApp):
the Rally team's one project, Rally launch QA, with one milestone per area and one issue per
ticket, whose description is the ticket's text below, with each dependency as a `blocks` relation.
The Rally launch board is the one place to work from: its columns are the dev flow, its rows the
milestones in the order below. `linear-setup.md` says how the board is made and kept in step with
this file. The issues aren't created yet, so the Linear column reads "Not created" until
`scripts/linear-setup.ts --apply` writes the IDs in.

## How tickets work

- **This file and Linear are the plan.** Don't create a ticket for every piece of work. Work on a
  capability belongs to the ticket that already covers it: update that ticket's steps, Automated
  by or To automate lines rather than opening a new one.
- **A new ticket is a new player outcome** that no ticket covers and that can be tested on its
  own in one QA session. Small fixes, follow-ups and new Maestro flows are not tickets; they go on
  the ticket they serve. Agree a new ticket with Naib before creating it.
- **A ticket moves through the dev flow.** Selected for dev, then In progress (run its steps
  locally and fix what comes up), Ready for review (the fixes' commit or pull request), In
  production (merged and deployed; run its production steps) and Done once they pass there. A
  ticket whose Where to test has no production steps goes to Done once its fixes are merged, and
  a ticket with nothing to fix skips Ready for review. Until production exists, record the
  blocker and keep the production steps open.
- **A failure stays on its ticket.** Record what failed on the ticket and move it back to In
  progress. Only open a separate issue for a bug that blocks other tickets.
- **A milestone is done when its tickets are Done and its walk passes.** Each milestone below
  starts with its outcome and a walk: one pass through the area as a real player would use it.
  Run it once its tickets are Done, then mark the Linear milestone done. A failure goes back on
  the ticket that covers it.
- **This file comes first.** Change a ticket's text here, then follow `linear-setup.md` so the
  two match word for word. Status lives only in Linear: Backlog, Selected for dev, In progress,
  Ready for review, In production and Done (and Not doing for anything dropped).
- **Dependencies are rare.** QA runs on the seeded demo accounts, which already hold 60 days of
  rated duels, ratings in every division, ghosts, leagues, friends, a held player, Pro and a
  trial, so a ticket depends on another only when it needs something that ticket sets up, which
  is mostly production and the vendors. Everything else can be tested in any order.
- **Keep the regression checks green.** The pre-commit hook runs `pnpm check`: coverage, format,
  lint, type checks, unit and object tests, and the ports, env and schema checks. Run the e2e
  suite for the platform you changed (`pnpm e2e:site`, `e2e:web`, `e2e:admin`, `e2e:store`,
  `e2e:api`, `e2e:ios`, `e2e:android`) and `pnpm test:db` for database changes. The admin suite
  and `e2e:api` share the test stack on 19501, so run them one after the other.
- **Every ticket uses one layout:** Covers, Before you start, Where to test (one line each for
  local and production), QA steps (each with its expected result), Done when, By hand only (when
  needed), Automated by, To automate and Depends on. Each carries an Automation label, in the
  table below and in Linear, that follows from those lists: Automated when its tests cover every
  step and it has no By hand only or To automate lines, Partly automated when it has a test and
  still has one of those lines, and Manual when it has no test yet.
- **Linear changes go through its API:** `linear --workspace galleo api '<query>'
  --variables-json '<json>'`, or the setup script. A dependency is `issueRelationCreate` with type
  `blocks`, from the prerequisite (`issueId`) to the ticket that waits on it
  (`relatedIssueId`). Priority isn't used.
- **One simulator, one emulator.** Use "Shared iPhone 17 Pro" and the existing `Linework_Pixel`
  emulator; never create, erase, rename or shut down another simulator, and never uninstall
  another project's app. One Maestro run at a time: check `pgrep -fl maestro` first. Rally's
  ports are 9500 to 9519, and 19500 to 19519 for test stacks.
- **Some steps need a real phone.** The simulator has no push from Expo, no App Attest, no store
  sandbox and no Universal Links from a real domain, and a Maestro flow can't take the iOS
  simulator offline. Those steps say so; run them on a development build on a phone, as
  `test-accounts.md` describes.

| Area                         | Ticket                                                   | Linear      | Automation       |
| ---------------------------- | -------------------------------------------------------- | ----------- | ---------------- |
| 1. Getting in                | Marketing site                                           | Not created | Partly automated |
| 1. Getting in                | Room, profile and daily links                            | Not created | Partly automated |
| 1. Getting in                | A guest duel in the web player                           | Not created | Partly automated |
| 1. Getting in                | First run and a ghost duel without an account            | Not created | Partly automated |
| 1. Getting in                | Sign-up and sign-in                                      | Not created | Partly automated |
| 1. Getting in                | Real sign-in through Neon Auth, Google and Apple         | Not created | Partly automated |
| 2. Playing                   | Lobby                                                    | Not created | Partly automated |
| 2. Playing                   | Matchmaking, ghosts and the pace line                    | Not created | Partly automated |
| 2. Playing                   | The live duel: countdown, reconnects and endings         | Not created | Partly automated |
| 2. Playing                   | Sprint                                                   | Not created | Partly automated |
| 2. Playing                   | Reach and Recall                                         | Not created | Partly automated |
| 2. Playing                   | Results and rematch                                      | Not created | Partly automated |
| 2. Playing                   | Challenges and rooms                                     | Not created | Partly automated |
| 2. Playing                   | Daily puzzle and five a day                              | Not created | Partly automated |
| 2. Playing                   | Practice, drills and history                             | Not created | Partly automated |
| 3. Progress                  | Ratings and divisions                                    | Not created | Partly automated |
| 3. Progress                  | Weekly leagues                                           | Not created | Partly automated |
| 3. Progress                  | Leaderboards and profiles                                | Not created | Partly automated |
| 3. Progress                  | Streaks, freezes, XP and levels                          | Not created | Partly automated |
| 4. Friends and messages      | Friends and blocking                                     | Not created | Partly automated |
| 4. Friends and messages      | Push and email notifications                             | Not created | Partly automated |
| 4. Friends and messages      | Push through Expo and email through Resend               | Not created | Partly automated |
| 5. Account, safety and money | Settings, accessibility, data export and deletion        | Not created | Partly automated |
| 5. Account, safety and money | Age rules                                                | Not created | Partly automated |
| 5. Account, safety and money | Reporting and moderation                                 | Not created | Partly automated |
| 5. Account, safety and money | Fair play: holds, review and voids                       | Not created | Partly automated |
| 5. Account, safety and money | Device integrity through App Attest and Play Integrity   | Not created | Partly automated |
| 5. Account, safety and money | Pro and the free trial                                   | Not created | Partly automated |
| 5. Account, safety and money | Pro through RevenueCat and the store sandboxes           | Not created | Partly automated |
| 6. Launch                    | Production on Cloudflare and Neon                        | Not created | Partly automated |
| 6. Launch                    | Admin console behind Cloudflare Access                   | Not created | Partly automated |
| 6. Launch                    | Analytics and crash reports through Sentry               | Not created | Partly automated |
| 6. Launch                    | Store records, signed builds and review                  | Not created | Partly automated |
| 6. Launch                    | Load test at 1,000 duels and latency from India          | Not created | Partly automated |
| 6. Launch                    | Closed beta                                              | Not created | Manual           |

---

## 1. Getting in

A new player finds Rally on the site or a shared link, plays a duel in the browser or the app
without an account, and saves their rating with an account in a few taps.

**Walk:** On a phone browser, open the site, play the browser duel and read Save your rating.
Then on the simulator, start with a fresh install, play the first ghost duel, save the rating with
a new email, and open a room link and a profile link from Notes. Finish by signing out and back in
with Google and Apple through the stand-ins.

### Marketing site

**Covers:** `apps/site` served by the Worker: the home page with the hero duel, the three steps,
the modes, ratings and leagues, fair play, pricing from `packages/rules` and the download section;
the privacy, terms, community, fair play, support, delete account and credits pages; the 404;
robots, the sitemap and the `.well-known` association files; the store buttons and the
"browser duel is unavailable" fallback; reduced motion
**Before you start:** Nothing. The site has no accounts.

**Where to test**

- **Local:** `pnpm services:up`, `pnpm db:migrate`, then `pnpm dev`. The Astro dev server is on
  `http://localhost:9500`; `pnpm build:assets` then `http://localhost:9501` serves the built site
  through the Worker, as deployed.
- **Production:** Nothing is deployed (checked 21 December 2026). Once the production ticket
  puts the Worker on the domain, run every step against it from a phone and a desktop.

**QA steps**

1. Open the home page at 390, 768 and 1440 px.
   **Expect:** the Rally design from `.scratchpad/rally/` with every animation running; nothing
   scrolls sideways; the nav keeps each label on one line at tablet widths.
2. Turn on reduced motion in the browser or the system and reload.
   **Expect:** the demo duel and the marquee band stop, sections show at once, and the step two
   race holds at 13 to 11.
3. Read the pricing section.
   **Expect:** yearly first, the 7-day trial, and the prices `packages/rules/src/plans.ts` holds.
4. Click every footer and nav link, then open `/sitemap.xml`, `/robots.txt`,
   `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json`.
   **Expect:** each page answers; the association files are JSON with the bundle id and package
   in `app.config.ts`.
5. Visit from an iPhone, an Android phone and a desktop.
   **Expect:** the store button for the platform comes first, and the desktop shows both with a
   QR code.
6. Stop the web player (or follow `e2e/site/player-down.e2e.ts`) and reload.
   **Expect:** the hero button becomes the store buttons with "The browser duel is unavailable
   right now. You can play in the app."
7. Open `/nothing-here`.
   **Expect:** the 404 page in the design, with a way home.

**Done when:** Every page reads well at every width, in both motion settings, with every link
resolving and text contrast at WCAG AA, and the download section sends each platform to the right
store.

**Not built yet:** the App Store button. The CTA names iPhone, but only the Google Play badge
shows until `PUBLIC_APP_STORE_ID` is set, which needs the App Store record. Region prices on the
site wait on the pricing decision.

**Decision pending:** 5 (pricing) and 9 (name and domain) in `decisions.md`. The prices and the
site address are placeholders until Naib confirms them.

**Open from the build's QA:**

- Round 3 (site, `pnpm e2e:site`, 61 passed) noted that the home captures are 41 px wider than the
  viewport because the tilted ticker band bleeds past the edge. The page doesn't scroll sideways,
  so it passed; check it on a real phone.

**By hand only**

- How the hero duel and the reveals feel on a real phone, and the store button order on each
  platform.

**Automated by**

- `site: e2e/site/pages.e2e.ts` (every page at three widths, axe, WCAG AA contrast, captures in
  `.docs/design/site`)
- `site: e2e/site/motion.e2e.ts` (every design animation by name, none under reduced motion)
- `site: e2e/site/pricing.e2e.ts` (prices from the rules package, yearly first)
- `site: e2e/site/links.e2e.ts` (links, anchors, sitemap, robots, association files)
- `site: e2e/site/player-down.e2e.ts` (store buttons while the web player is down)
- `unit: apps/site/src/hero-duel.test.ts`, `pricing.test.ts`, `associations.test.ts`,
  `site.test.ts`, `motion.test.ts`

**To automate**

- A check of the store button order by user agent.

**Depends on:** Production on Cloudflare and Neon

### Room, profile and daily links

**Covers:** `rally.app/r/CODE`, `/u/name` and `/d/N`: the link page the Worker fills in with
`HTMLRewriter` when the app isn't installed (`apps/site/src/link.astro`,
`apps/worker/src/links.ts`), the 404 for links Rally doesn't make, the web player's "This part of
Rally is in the app" on room, challenge and lobby paths; in the app, `apps/app/src/deep-link.ts`
opening rooms, profiles and dailies, a link tapped mid-duel waiting for the end, a guest on a room
link asked for an account, push links; Universal Links and App Links from the real domain
**Before you start:** amara and priya from `test-accounts.md`; a room code from a room Amara makes

**Where to test**

- **Local:** `pnpm dev`, `pnpm bots`, `pnpm app`, then the app on the shared simulator and
  `Linework_Pixel`. Open links with `xcrun simctl openurl booted "rally:///r/KQ7M2P"` or
  `adb shell am start -d "rally:///u/priya.v"`, and the link pages at
  `http://localhost:9501/r/KQ7M2P` after `pnpm build:assets`.
- **Production:** Universal Links and App Links need the deployed domain, the association files
  and a signed build. Run steps 5 and 6 on TestFlight and Play internal testing once both exist.

**QA steps**

1. In a desktop browser, open `/r/KQ7M2P`, `/u/amara_o` and `/d/214`.
   **Expect:** one link page each with the code, username or daily number in large type, the
   store buttons and Play in your browser.
2. Open `/r/KQ7M20`, `/u/x` and `/d/abc`.
   **Expect:** the 404 page, since none is a valid code, username or daily number.
3. Open `/play/r/KQ7M2P` in the browser.
   **Expect:** "This part of Rally is in the app" with a ghost duel or the app.
4. In the app as amara, open a room link, a profile link and a daily link, then open a room link
   during a duel.
   **Expect:** each opens its screen; the one tapped mid-duel waits until the result.
5. As a guest, open a room link.
   **Expect:** the app asks for an account, because rooms need one.
6. On a real iPhone and Android phone with the app installed, tap a `rally.app` link in Notes or
   Messages.
   **Expect:** the app opens on the right screen, not the browser.

**Done when:** Every link Rally makes opens the right place with or without the app, and links
it doesn't make are not found.

**Not built yet:** the real domain. Universal Links and App Links have never run.

**Decision pending:** 9 (name and domain). `rally.app` and `app.rally.duels` are working values in
`SITE_URL`, `PUBLIC_SITE_URL`, `EXPO_PUBLIC_SITE_URL` and `RALLY_APP_ID`.

**Open from the build's QA:**

- iOS round 3: 1.5 Universal Links from the real domain is a manual row, not run (needs the
  deployed domain).
- Android round 3: not run. Reproduce with `pnpm e2e:android 21-deep-links.yaml`. Round 2 passed
  it, and App Links from the real domain stay manual.

**By hand only**

- Universal Links and App Links from the deployed domain on real phones.

**Automated by**

- `web: e2e/web/links.e2e.ts` (link pages, not found, the web player on app paths)
- `ios, android: apps/app/maestro/21-deep-links.yaml` (room, profile and daily links, mid-duel
  wait, guest asked for an account)
- `unit: apps/worker/src/links.test.ts`, `apps/app/src/deep-link.test.ts`

**To automate**

- A smoke check on the deployed domain that the association files and link pages answer.

**Depends on:** Production on Cloudflare and Neon, Store records, signed builds and review

### A guest duel in the web player

**Covers:** The Expo web export under `/play`: the welcome screen, a Sprint ghost duel by keyboard
(digits, backspace, minus; paste blocked) and by the on-screen keypad, the result with Save your
rating (QR on desktop, store links on mobile, or an account on the web), "We couldn't reach the
game server", the app-only routes, first load on fast and slow 4G, the signed-in account page
(`account.tsx`)
**Before you start:** A desktop browser and a phone browser. No account.

**Where to test**

- **Local:** `pnpm dev`, then `pnpm web` (Expo web on 9504) or `pnpm build:assets` and
  `http://localhost:9501/play` for the built export as deployed.
- **Production:** `https://rally.app/play` once deployed. Repeat step 6 on a real mid-range
  Android phone on 4G.

**QA steps**

1. Open `/play` on a desktop and tap Play a duel.
   **Expect:** a Sprint duel against a ghost labelled as a ghost; the keyboard types answers and
   pasting into the answer does nothing.
2. Finish the duel.
   **Expect:** the result with Save your rating, a QR code for the app and a way to make an
   account on the web.
3. Make an account from the result with an email and the stand-in code.
   **Expect:** the account page shows the new username; the ghost duel counts as the first rated
   Sprint game at half weight.
4. Open `/play` on a phone browser and play with the on-screen keypad.
   **Expect:** the same duel with store links rather than a QR code.
5. Stop the Worker and reload `/play`.
   **Expect:** "We couldn't reach the game server. Check your connection and try again."
6. Measure the first load with `pnpm e2e:web` (the `load` project) or by hand on fast 4G with 4x
   CPU slowdown.
   **Expect:** Play a duel usable within 4 seconds on fast 4G.

**Done when:** A visitor with no account plays a full ghost duel in any modern browser and can
save the result, and every failure says what to do next.

**Decision pending:** 11 (web player technology). The default is the Expo web export, measured at
2.5 s on 19 December and 3.8 s in round 3 on this laptop.

**Open from the build's QA:**

- Round 3, `pnpm e2e:web`: 15 passed, and the load project 2 passed (fast 4G with 4x CPU: Play a
  duel at 3,820 ms, first paint 3,368 ms; slow 4G 12,364 ms; 2,099 KB). Measured on this Mac
  against the local stack only.

**By hand only**

- First load on a real mid-range phone on a mobile network.

**Automated by**

- `web: e2e/web/guest-duel.e2e.ts` (a guest's first duel by keyboard, then Save your rating)
- `web: e2e/web/load.e2e.ts` (first load on fast and slow 4G with 4x CPU)
- `web: e2e/web/offline.e2e.ts` (server unreachable)
- `web: e2e/web/sign-in.e2e.ts` (each sign-in method in the web player)
- `unit: apps/app/src/web-player.test.ts` (app-only routes)

**To automate**

- "Rally is open in another tab" with two tabs, and the private-window note.

**Depends on:** Nothing

### First run and a ghost duel without an account

**Covers:** The welcome screen (Play a duel, I have an account, Have a room code), the keypad
hint, the guest's Sprint ghost duel in the beginner band, the pace line labelled as practice when
no ghost fits, the guest result with Save your rating and Not now, the offline first run with
Practice, guest results kept by guest id and merged into the new account
(`welcome.tsx`, `save-rating.tsx`, `queue.ts`, `accounts.ts`)
**Before you start:** A fresh install, or a guest made with `rally:///dev?as=guest`

**Where to test**

- **Local:** `pnpm services:up`, `pnpm db:migrate`, `pnpm db:seed`, `pnpm dev`, `pnpm app`, then
  `pnpm --filter app ios` on the shared simulator and `pnpm --filter app android` on
  `Linework_Pixel`.
- **Production:** No staging. Once production and the signed builds exist, run steps 1 to 4 on
  TestFlight and Play internal testing with a fresh install.

**QA steps**

1. Open the app for the first time.
   **Expect:** one welcome screen with Play a duel and I have an account; no questions, quiz or
   paywall.
2. Tap Play a duel.
   **Expect:** a ghost duel starts at once, the ghost labelled on the plate and the scoreboard,
   with "Type the answer. It submits when it's right." over the keypad for three seconds.
3. Finish the duel.
   **Expect:** the result with Save your rating and Not now, and "Your results stay on this device
   until you save them".
4. Tap Not now, then play another duel from the lobby.
   **Expect:** another unrated ghost duel; live, rated, friends and leagues ask for an account.
5. Tap Save your rating and make an account with an email and the stand-in code.
   **Expect:** the first duel becomes the first rated Sprint game at half the rating change.
6. Turn on airplane mode on Android (or flight mode on a real iPhone) and open the app fresh.
   **Expect:** "You're offline. You can practise until you're connected again." with Practice.
7. On a stack with no beginner ghost, play the first duel.
   **Expect:** a pace line labelled as practice.

**Done when:** A new player is in a duel within 15 seconds of first launch on a mid-range phone,
the result says what saving does, and nothing they played is lost when they make an account.

**Open from the build's QA:**

- iOS round 3: missing. `20-offline.yaml` is tagged Android only and passes on iOS in 60 ms
  without doing anything, because a flow can't take the simulator offline. Step 6 needs a real
  iPhone.
- Android round 3: not run. In round 2, `05-first-duel` failed with "Assertion is false: id:
  results-screen is visible": after two answers the guest ghost duel was back on the guest lobby
  and never showed a result. `595b66c` changed how the app returns to the lobby after a result,
  but no Android run has checked it since. Reproduce with `pnpm e2e:android 05-first-duel.yaml`.
- Round 3 web review: on `save-rating.png` the line under the QR code is cut where the scroll area
  meets the pinned button, and the button is wider than the content column.
- First question on Android: 6.1 s median over three runs of `pnpm measure:first-question` on
  `Linework_Pixel` on this Mac (19 December), against the 15 s budget. Not measured on a phone.

**By hand only**

- The offline first run on a real iPhone, and the time to the first question on a real mid-range
  Android phone.

**Automated by**

- `ios, android: apps/app/maestro/01-launch.yaml`, `05-first-duel.yaml`, `20-offline.yaml`
  (Android)
- `web: e2e/web/guest-duel.e2e.ts`
- `api: e2e/api/guest.e2e.ts`
- `objects: queue.workerd.test.ts`, `auth.workerd.test.ts`
- `db: accounts.db.test.ts` (guest merge)
- `script: pnpm measure:first-question`

**To automate**

- The pace line when no ghost fits, in a device flow.

**Depends on:** Nothing

### Sign-up and sign-in

**Covers:** The method sheet (Apple on iPhone and the web, Google, email), email with the code and
Change email, the age gate (month and year) and the username with a suggestion, reserved and taken
names, the Apple and Google stand-in pages on 9509, the redirect landing at `/auth`, the guest
merge, sign-out from Settings, the refresh and 15-minute token, everything through the Worker's
Neon Auth proxy with the stand-in on (`sign-in.tsx`, `sign-in-email.tsx`, `sign-up.tsx`,
`auth-landing.tsx`, `apps/worker/src/signin.ts`)
**Before you start:** Any new email (the stand-in code is `000000`, and the email itself arrives in
Mailpit at `http://localhost:9506`), and amara for signing in to an existing account

**Where to test**

- **Local:** `pnpm services:up`, `pnpm dev`, `pnpm app`, then the app on both devices and the web
  player. Codes are in Mailpit.
- **Production:** Covered by the next ticket, which swaps the stand-in for Neon Auth.

**QA steps**

1. As a guest, tap Save your rating, then Continue with email, and enter an address.
   **Expect:** the code screen with Change email; the email in Mailpit holds the code.
2. Enter a wrong code, then `000000`.
   **Expect:** the wrong code says what to do; the right one moves on to the date of birth.
3. Pick a month and year that make the player 20, then try `admin` and `amara_o` as usernames.
   **Expect:** a suggested username is filled in; reserved and taken names are refused with a
   suggestion such as "Try amara_o2 or choose another."
4. Create the account.
   **Expect:** the lobby, signed in, with the guest's results merged.
5. Sign out from You, Settings, Account, then sign in with Google and then Apple through the
   stand-in pages.
   **Expect:** each lands on Set up your account or the lobby, with no error toast over it.
6. Turn on airplane mode and open the sign-in sheet.
   **Expect:** the sheet explains that signing in needs a connection and the guest result is kept.

**Done when:** Every method makes an account or signs in on the first try on iOS, Android and the
web, every wrong path says what to do next, and a guest's results always follow them in.

**Decision pending:** 10 (Apple sign-in method; the build uses the web redirect, with native behind
`APPLE_SIGN_IN=native`) and 12 (email code wording, which follows Neon's expiry and attempts).

**Open from the build's QA:**

- Android round 3: not run. In round 2, `03-sign-in-google` and `04-sign-in-apple` passed their
  assertions, but the screenshots showed a red LogBox toast, "The action 'POP_TO_TOP' was not
  handled by a...", over Set up your account and the lobby. `595b66c` made the app go home from the
  focused screen only; check the captures again with
  `pnpm e2e:android 03-sign-in-google.yaml 04-sign-in-apple.yaml`.

**By hand only**

- Nothing beyond the next ticket.

**Automated by**

- `ios, android: apps/app/maestro/02-sign-in-email.yaml`, `03-sign-in-google.yaml`,
  `04-sign-in-apple.yaml`
- `web: e2e/web/sign-in.e2e.ts`
- `objects: signin.workerd.test.ts`, `auth.workerd.test.ts`
- `rules: usernames.test.ts`
- `db: accounts.db.test.ts`
- `script: pnpm e2e:signin --dry-run`

**To automate**

- The offline sign-in sheet on Android.

**Depends on:** Nothing

### Real sign-in through Neon Auth, Google and Apple

**Covers:** The Neon project and its Auth on the `dev` branch and production, the email OTP with
the signed `send.otp` webhook, Google with the one-time handoff, Apple by web redirect and natively
(`APPLE_SIGN_IN=native`), JWKS verification with jose through a key rotation, session length and
the JWT's lifetime, `delete-user`, Apple token revocation, `pnpm spike:neon` and `pnpm e2e:signin`
without `--dry-run`
**Before you start:** A Neon project with Auth, the Google OAuth client, an Apple Developer team
with the Services ID and key, the bundle id from the store records ticket, and a development build
on a real iPhone. None of these exist yet.

**Where to test**

- **Local:** The local Worker pointed at the Neon `dev` branch's Auth URL instead of the stand-in,
  with the variables `.env.example` lists (`NEON_AUTH_BASE_URL`, `APPLE_*`, the smoke variables).
- **Production:** The production Worker, once deployed, from TestFlight, Play internal testing and
  the web player.

**QA steps**

1. Run `NEON_AUTH_BASE_URL=… NEON_SMOKE_EMAIL=… NEON_SMOKE_ORIGIN=… SPIKE_URL=… pnpm spike:neon`.
   **Expect:** it reports that a code creates the user, `set-auth-jwt` on `get-session`, JWKS
   verification, the session length and JWT lifetime, both database paths from an object, and
   `delete-user` working. Record the numbers in `decisions.md`.
2. Run the same with `APPLE_ID_TOKEN` and `APPLE_ID_NONCE` from Sign in with Apple in a development
   build.
   **Expect:** native Apple passes, which settles decision 10; otherwise keep the redirect.
3. Run `pnpm e2e:signin` against Neon on iOS, Android and the web.
   **Expect:** every method signs in; a person finishes the Google and Apple pages.
4. Delete a test account in the app.
   **Expect:** our rows go, the Neon user goes, and Apple's refresh token is revoked.
5. Sign in, wait past the JWT's lifetime, and keep playing.
   **Expect:** the refresh is silent; a Neon Auth outage reads as an error, not as signed out.

**Done when:** Each method signs in on iOS, Android and the web against Neon, and deleting an
account removes the Neon user.

**Not built yet:** every vendor piece. Neon Auth, Google and Apple have only run through the
stand-ins (`apps/worker/src/fakes.ts` and the fakes on 9509).

**Decision pending:** 10 (Apple sign-in method), 12 (email code wording) and 9 (the bundle id and
domain Apple and Google are set up with).

**Open from the build's QA:**

- Manual rows in round 3 on web, iOS and Android: "1.4 real Google, Apple and Neon Auth sign-in",
  not run (needs env vars, which don't exist yet). Reproduce with `pnpm e2e:signin`.

**By hand only**

- The provider pages and the native Apple sheet on a real iPhone.

**Automated by**

- `script: pnpm spike:neon --dry-run`, `pnpm e2e:signin --dry-run` (against the stand-ins)
- `objects: signin.workerd.test.ts`, `auth.workerd.test.ts` (key rotation, unknown `kid`)

**To automate**

- A scheduled smoke run of `pnpm spike:neon` against the `dev` branch.

**Depends on:** Production on Cloudflare and Neon, Push through Expo and email through Resend,
Store records, signed builds and review

---

## 2. Playing

A signed-in player starts a rated duel in one tap, plays Sprint, Reach and Recall against a live
player, a ghost or a pace line, reads exactly how their rating moved, and plays friends, rooms,
the daily and practice.

**Walk:** As amara, start a rated Sprint duel against a bot from the lobby, win it, rematch, then
play Reach and Recall from the mode tiles. Challenge priya, make a room and play it with a bot,
play today's daily and five a day, run the suggested drill, and open the last duel from history.

### Lobby

**Covers:** The lobby card (the selected mode's rating, week and league tier, the last change,
the league place and the sparkline), the three mode tiles with rating and division, the Rated,
Unrated and Friend switch, Play, the daily, league and practice rows, the challenge, maintenance
and stale banners, loading skeletons, offline, the forced update (`lobby.tsx`,
`update-required.tsx`, `profile.ts`)
**Before you start:** amara (Gold in Sprint, a league and a streak) and new_player (provisional
everywhere)

**Where to test**

- **Local:** `pnpm dev`, `pnpm bots`, `pnpm app`, then the app on both devices. Maintenance and the
  minimum protocol are set with `POST /v1/dev/config` or the admin console's Config page.
- **Production:** Once deployed, open the lobby on TestFlight and Play internal testing, and set
  maintenance from the production console.

**QA steps**

1. Open the lobby as amara on the narrowest phone you have (or the smallest simulator width).
   **Expect:** the card shows "Sprint rating", the week and tier, the rating, and chips for the
   division, the last change and the league place; nothing is clipped, and chips that wrap make
   the card taller.
2. Look at the sparkline under the rating.
   **Expect:** it shows only with 5 or more rated games in the mode, with "Last N duels" under it
   and a dot on the latest point; a drop of a few dozen points stays a gentle slope.
3. Tap Reach, then Recall.
   **Expect:** the card, sparkline and Play button follow the mode; the last mode played is
   selected next launch.
4. Sign in as new_player.
   **Expect:** "1200?" and "0 of 10 placement games" with no sparkline and no clipped chip.
5. Turn on maintenance with an end time, then set the minimum protocol above the app's.
   **Expect:** Play disabled with the expected end time, then the full-screen "Update Rally to keep
   playing" with a store button.
6. Turn on airplane mode on Android, then make the lobby request fail while online.
   **Expect:** "You're offline. Practice works offline." in place of Play; on the failure, cached
   values with "Updated N minutes ago".

**Done when:** The lobby shows each player's standing correctly for every mode and state, on the
narrowest and largest phones, and Play always does what the switch says.

**Decision pending:** 8 (orange as brand and "you"), since the card is the main brand moment.

**Open from the build's QA:**

- Fixed in code on 21 December, from `pending-fixes.md`: the card had a fixed height of 210, so a
  long chip ("2 of 10 placement games") pushed "11th of 24" to a second row that the card's bottom
  edge cut off. The card now has a minimum height of 210 and grows; the loading skeleton keeps 210.
  Check it with provisional, last duel and league place all showing, on the narrowest width.
- Fixed in code on 21 December, decided by Naib on 20 December: the sparkline had no labels or
  time span and scaled to the points' own range, so a 67-point drop over 3 games looked like a
  crash. It now hides until 5 rated games, spans at least 100 points, has the caption "Last N
  duels" and marks the latest point.
- The lobby captures need re-capturing after both fixes: `pnpm e2e:ios gallery` and
  `pnpm e2e:android gallery` (`.docs/design/ios`, `.docs/design/android`), and `pnpm e2e:web` for
  `.docs/design/web`. Neither fix has run on a device yet.
- iOS round 3: `10-lobby` and `25-lobby-states` passed. Offline on iOS is missing by design (a
  flow can't take the simulator offline).
- Android round 3: not run. Reproduce with `pnpm e2e:android 10-lobby.yaml 25-lobby-states.yaml`.

**By hand only**

- The offline lobby on a real iPhone.

**Automated by**

- `ios, android: apps/app/maestro/10-lobby.yaml`, `25-lobby-states.yaml` (`POST /v1/dev/config`)
- `objects: profile.workerd.test.ts`

**To automate**

- A flow that checks the card with all three chips at the narrowest width, and the sparkline's
  five-game rule.

**Depends on:** Nothing

### Matchmaking, ghosts and the pace line

**Covers:** The matchmaking screen (your plate, the striped side, the timer, the widening range
bar), Cancel search, match found with both plates for 3 seconds, the ghost offer at 8 seconds
("Counts for half the rating change"), the pace line offer, window widening and pairing, blocked
and held players kept apart, the pair limit, a lost connection, backgrounding during a search
(`matchmaking.tsx`, `apps/worker/src/queue.ts`, `packages/rules` matchmaking)
**Before you start:** amara, and a bot from `pnpm bots` (or a dev link such as
`rally:///dev?as=amara&bot=queue&mode=sprint&open=/search`)

**Where to test**

- **Local:** `pnpm dev`, `pnpm bots`, `pnpm app`, then the app on both devices.
- **Production:** Once deployed, search from two real phones on different networks and from a
  phone and the simulator, and watch queue health in the console.

**QA steps**

1. Search rated Sprint with a bot already in the queue.
   **Expect:** match found within half a second, both plates filled for 3 seconds, then the
   countdown.
2. Search with no bot.
   **Expect:** the range bar widens; at 8 seconds the ghost card names a real player's recorded run
   and its rating, and says it counts for half.
3. Accept the ghost, then on another search take the pace line.
   **Expect:** each duel is labelled ghost or pace line on every screen.
4. Search, then Cancel search.
   **Expect:** back on the lobby with nothing queued.
5. Search, then send the app to the home screen for 15 seconds.
   **Expect:** the search ends after 10 seconds in the background, not at once.
6. Search, then cut the connection.
   **Expect:** the lobby says "You lost connection, so the search stopped."
7. Search Recall right after a Reach duel.
   **Expect:** the matchmaking screen says Recall and pairs with a Recall bot.

**Done when:** A player is matched, offered a ghost or told what happened in every case, the
opponent type is always labelled, and blocked or held players never meet the wrong opponents.

**Not built yet:** the 10-second background grace. The search ends as soon as the app goes to the
background (`test-plan.md`, gaps).

**Open from the build's QA:**

- iOS round 3: `06-live-bot` (8 min 9 s) and `11-ghost-pace` passed. In round 2 the Recall leg of
  `06-live-bot` searched the Sprint queue after a Reach duel; round 3 passed it, so step 7 checks it
  by hand.
- Android round 3: not run. Reproduce with `pnpm e2e:android 06-live-bot.yaml 11-ghost-pace.yaml`.

**By hand only**

- Matching across real networks, and the background timing on a real phone.

**Automated by**

- `ios, android: apps/app/maestro/06-live-bot.yaml`, `11-ghost-pace.yaml`
- `api: e2e/api/matchmaking.e2e.ts`
- `rules: matchmaking.test.ts`
- `objects: queue.workerd.test.ts`

**To automate**

- The 10-second background grace once it's built.

**Depends on:** Nothing

### The live duel: countdown, reconnects and endings

**Covers:** The duel shell (mode and rated label, timer, Resign, the time bar, the split
scoreboard with names and ratings, the lanes, the combo pill), Connecting, the reconnect strip with
input disabled, the snapshot on reconnect, forfeit after 20 seconds away, abort, resign, the
cancelled-by-us message, a restart from the checkpoint, the home screen mid-duel and back, the
latency rule for close finishes, one result row per match (`duel.tsx`,
`apps/worker/src/duel.ts`, `rules/latency.ts`)
**Before you start:** amara and a bot

**Where to test**

- **Local:** `pnpm dev`, `pnpm bots`, `pnpm app`. Bot behaviours (`disconnector`, `resigner`) come
  from the bots control or dev links.
- **Production:** Once deployed, play two real phones against each other and switch one between
  Wi-Fi and mobile data mid-duel.

**QA steps**

1. Start a rated Sprint duel against a bot.
   **Expect:** Connecting with the plates, a countdown, then the shell as designed.
2. Go to the home screen for 5 seconds and come back.
   **Expect:** the reconnect strip, then the duel where it is now, with the score from the server.
3. Leave for more than 20 seconds.
   **Expect:** a forfeit, shown on the result.
4. Play against a disconnector bot, then a resigner.
   **Expect:** the strip shows for their drop; a resign ends the duel with the right result.
5. Abort three duels within 24 hours.
   **Expect:** the third counts as a loss and holds the player out of the queue for 5 minutes.
6. Stop the Worker mid-duel and start it again.
   **Expect:** the duel resumes from its checkpoint, or reads "This match was cancelled because of
   a problem on our side. Your rating hasn't changed."

**Done when:** A duel always ends with one correct result, whatever either player's connection
does, and the player always knows what's happening.

**Open from the build's QA:**

- iOS round 3: `06-live-bot` and `07-duel-shell` passed.
- Android round 3: not run. Reproduce with `pnpm e2e:android 07-duel-shell.yaml`.

**By hand only**

- Switching networks mid-duel on real phones.

**Automated by**

- `ios, android: apps/app/maestro/06-live-bot.yaml`, `07-duel-shell.yaml`
- `api: e2e/api/duel-shell.e2e.ts`
- `objects: duel.workerd.test.ts` (wrong-answer lock, snapshot, checkpoint restart, one result
  row)
- `rules: latency.test.ts`

**To automate**

- A device flow for the abort hold.

**Depends on:** Nothing

### Sprint

**Covers:** Sprint to 20 in 90 seconds, the same seeded stream for both players, the 1-second
wrong-answer lock and the answer shown after three misses, the end at 20 and at 90 seconds, ties by
who got there first, draws, the bands by rating, a refused answer putting the client back on the
server's question (`sprint.tsx`, `apps/worker/src/sprint.ts`, `rules/sprint.ts`,
`rules/keypad.ts`)
**Before you start:** amara, and bots at a few speeds and accuracies

**Where to test**

- **Local:** `pnpm dev`, `pnpm bots`, `pnpm app`.
- **Production:** Once deployed, play a few Sprint duels between two real phones.

**QA steps**

1. Play a Sprint duel and get one answer wrong.
   **Expect:** the keypad locks for 1 second and the question stays; three misses show the answer
   for 1 second and move on.
2. Win by reaching 20.
   **Expect:** the duel ends at once, even if the bot is locked.
3. Play against a slow bot and let the clock run out.
   **Expect:** the higher count wins; equal counts go to whoever got there first; 0 to 0 is a draw.
4. Type an answer the moment the countdown ends.
   **Expect:** it counts or is put back on the right question; the duel never runs out with the
   client waiting.
5. Turn on large keys and the left-hand layout, then play.
   **Expect:** question type and keys grow; the function keys move left.

**Done when:** Every Sprint duel ends with the result the rules give, and both players always see
their own place in the stream.

**Open from the build's QA:**

- iOS round 3: passed in `06-live-bot`. Android round 3: not run (`pnpm e2e:android
  06-live-bot.yaml`).
- The italic number fix below (Reach and Recall) also touched the Sprint question and the
  scoreboard numbers; re-capture the duel screens with the gallery.

**By hand only**

- How the duel feels at speed on a real phone, with haptics and sounds.

**Automated by**

- `ios, android: apps/app/maestro/06-live-bot.yaml`
- `api: e2e/api/sprint.e2e.ts`
- `rules: sprint.test.ts`, `keypad.test.ts` (golden hashes per generator version)

**To automate**

- A device flow for the three-miss reveal.

**Depends on:** Nothing

### Reach and Recall

**Covers:** Reach (best of five, 40-second rounds, tiles and operators with Undo and Reset, the
opponent's distance, the 3-second pause showing both paths, tie replays) and Recall (numbers
flashed in sync, one try, the 8-second answer window, longer and faster rounds, survival markers,
flashes kept under reduced motion), the result screens for each (`reach.tsx`, `recall.tsx`,
`rules/reach.ts` with the solver, `rules/recall.ts`)
**Before you start:** amara, and bots in each mode

**Where to test**

- **Local:** `pnpm dev`, `pnpm bots`, `pnpm app`.
- **Production:** Once deployed, a Recall duel between two real phones on different networks, to
  judge the synced start.

**QA steps**

1. Play a Reach duel to three round wins.
   **Expect:** each round's path for both players shows in the pause; the target card, the tiles
   and the "?" before a result aren't clipped.
2. Use Undo and Reset in a round, and make the target with the first step.
   **Expect:** both work; a first-step target is a fast win.
3. Play a Recall duel through several rounds.
   **Expect:** both players see each number at the same moment; each round is longer and faster.
4. Let the answer window run out in Recall.
   **Expect:** a miss; if the bot was right, it wins the match.
5. Turn on reduced motion and play Recall.
   **Expect:** the flashes stay; the slides and blur go.

**Done when:** Reach and Recall play to the rules with every number readable, and Recall's
sequence starts within 50 ms for both players.

**Open from the build's QA:**

- Fixed in code on 21 December, from `pending-fixes.md`: italic Kanit clipped its own overhang,
  up to 8% of the size past the advance plus the tight letter spacing, seen on Reach's "?" and
  "192". `overhang()` in `apps/app/src/ui.tsx` now adds right padding with a matching negative
  margin to `Num`, the display text styles, the plate names, the scoreboard, the answer box, and
  the large numbers on the Sprint, Recall, drill, welcome, save-rating, subscription, player,
  pace, daily, account and Pro card screens. Re-capture the screens with
  `pnpm e2e:ios gallery`, `pnpm e2e:android gallery` and `pnpm e2e:web`, and look at centred
  numbers (the duel question, the Recall flash) for a shift of a pixel or two.
- iOS round 3: passed in `06-live-bot`. Android round 3: not run (`pnpm e2e:android
  06-live-bot.yaml`).

**By hand only**

- Recall's synced start across real networks.

**Automated by**

- `ios, android: apps/app/maestro/06-live-bot.yaml`
- `api: e2e/api/reach.e2e.ts`, `e2e/api/recall.e2e.ts`
- `rules: reach.test.ts` (solver against brute force), `recall.test.ts`

**To automate**

- A visual check that display numbers aren't clipped in the gallery captures.

**Depends on:** Nothing

### Results and rematch

**Covers:** The result (won or lost, the score, the rating change with before and after,
Opponent, Expected, Result and Deviation, "How this was calculated", "Half change: ghost duel",
seconds per question, accuracy, average, best combo, the slowest-template drill card, XP and league
points, share), the rating placeholder over 1 second, voided matches, a later fair-play adjustment,
Report and Block from the result, Rematch for 15 seconds, the rated pair limit turning a rematch
unrated, New opponent (`results.tsx`, `rematch.tsx`)
**Before you start:** amara and a bot set to accept rematches

**Where to test**

- **Local:** `pnpm dev`, `pnpm bots`, `pnpm app`.
- **Production:** Once deployed, two real phones, one tapping Rematch late.

**QA steps**

1. Finish a rated Sprint duel.
   **Expect:** the rating change arrives within a second with before and after; the row of
   Opponent, Expected, Result and Deviation matches "How this was calculated".
2. Scroll the whole result on the smallest phone and on Android with gesture navigation.
   **Expect:** Report and Block sit above the gesture handle; nothing runs under it.
3. Tap Rematch, with the bot accepting.
   **Expect:** "wants a rematch" on the other side, then a new duel in the same mode and setting.
4. Play the same opponent rated three times, then rematch.
   **Expect:** "Rated rematches with … are paused until tomorrow." and an unrated rematch.
5. Finish a ghost duel.
   **Expect:** "Half change: ghost duel", Play again in place of Rematch.
6. Void a match from the console after it ends.
   **Expect:** the history entry reads "This match was cancelled. Your rating hasn't changed."

**Done when:** Every result says truthfully how the rating moved and why, and rematches follow the
pair limit.

**Decision pending:** 3 (rated friend duels and the limit of 3 per pair per day).

**Open from the build's QA:**

- Android round 3: not run. In round 2, on the Sprint results in `06-live-bot` the Report and Block
  links ran under the Android gesture handle, which crossed "Block", likely from a missing bottom
  safe-area inset. `results.tsx` changed in `595b66c`; check step 2 by hand and with
  `pnpm e2e:android 05-first-duel.yaml 06-live-bot.yaml`.
- iOS round 3: `05-first-duel` and `06-live-bot` passed.

**By hand only**

- Share on a real phone, and the gesture handle on a real Android phone.

**Automated by**

- `ios, android: apps/app/maestro/05-first-duel.yaml`, `06-live-bot.yaml`
- `api: e2e/api/results.e2e.ts`, `e2e/api/rematch.e2e.ts`
- `rules: outcome.test.ts`, `glicko.test.ts`
- `objects: duel.workerd.test.ts`

**To automate**

- A device flow for the rated pair limit on rematch.

**Depends on:** Nothing

### Challenges and rooms

**Covers:** Challenging a friend (accept, decline, the 60-second expiry, one outgoing challenge,
busy, who may challenge me), rooms (make, the code in large type, share, join by code, ready
markers, host settings, start, the results board, Play again, host change, close, the 30-minute
expiry), not found, full at 4 (8 with Pro), closed and playing, rated only with 2, the 7-day code
reuse (`challenge.tsx`, `rooms.tsx`, `room.tsx`, `join-room.tsx`, `apps/worker/src/room.ts`)
**Before you start:** amara and priya (friends), and lena.m (Pro) for a room of 8

**Where to test**

- **Local:** `pnpm dev`, `pnpm bots`, `pnpm app`. Bots join rooms with `bot=room` and answer
  challenges with `bot=accept`, or leave them with `bot=idle`.
- **Production:** Once deployed, a room with four real phones, and a challenge by push between two.

**QA steps**

1. As amara, challenge priya's bot, then one that declines, then an idle one.
   **Expect:** accept opens the duel at once; decline says so; the idle one expires after 60
   seconds.
2. Make a room, share the code, and let three bots join and ready.
   **Expect:** the code reads as six letters from the alphabet with no 0, O, 1, I or L; ready
   markers show within half a second; start runs one match for everyone.
3. Join with a wrong code, and a fifth player on a Free host's room.
   **Expect:** "No room with that code. Check the letters or ask the host for a new one." and
   "This room is full (4 players)."
4. Leave as host.
   **Expect:** the longest-present player becomes host.
5. As lena.m, make a room of 8 with custom settings.
   **Expect:** 8 seats and the Pro settings.

**Done when:** Friends can always reach each other by challenge or code, every room state says what
to do, and only two-player rooms are rated.

**Decision pending:** 3 (rated friend duels).

**Open from the build's QA:**

- iOS round 3: `12-friends-rooms` passed on a rerun (the first run stopped for 8 hours when the
  laptop's battery ran out mid-flow) and `26-challenge-expire` passed. A busy friend isn't driven
  on a device.
- Android round 3: not run. Reproduce with
  `pnpm e2e:android 12-friends-rooms.yaml 26-challenge-expire.yaml`.

**By hand only**

- A room with several real phones, and a challenge arriving by push.

**Automated by**

- `ios, android: apps/app/maestro/12-friends-rooms.yaml`, `26-challenge-expire.yaml`
- `api: e2e/api/challenge.e2e.ts`, `e2e/api/rooms.e2e.ts`
- `objects: room.workerd.test.ts`, `social.workerd.test.ts`

**To automate**

- A busy friend refusing a challenge, on a device.

**Depends on:** Nothing

### Daily puzzle and five a day

**Covers:** The daily (Daily No. N, the date, the server timer, the target, steps, tiles and
operators, give up), five a day, already played with a countdown, the percentile among today's
players, friends' results, the share text and squares, the offline refusal, a drop after starting
submitted within 10 minutes, the archive with Pro, the daily schedule (`daily.tsx`, `five.tsx`,
`daily-archive.tsx`, `apps/worker/src/daily.ts`, `rules/daily.ts`)
**Before you start:** amara (who hasn't played today after `pnpm db:seed --reset`) and lena.m for
the archive

**Where to test**

- **Local:** `pnpm dev`, `pnpm app`. The dev clock (`clock=+1d`) moves to the next day.
- **Production:** Once deployed, play the daily on two phones in different timezones.

**QA steps**

1. Open the daily and solve it.
   **Expect:** the result, then five a day, then the percentile, friends' results and Share.
2. Share the result.
   **Expect:** "Rally Daily N · value in N steps · time" with one square per step and a row of five.
3. Open the daily again.
   **Expect:** the result with a countdown to the next one.
4. Turn on airplane mode before opening the daily.
   **Expect:** "The daily needs a connection to start. You can practise meanwhile."
5. Start the daily, go offline, finish it and reconnect within 10 minutes.
   **Expect:** the attempt is submitted; after 10 minutes it's recorded as unsolved.
6. As lena.m, open the archive.
   **Expect:** past dailies, unscored.

**Done when:** Everyone gets the same puzzle on the same date, one scored attempt each, and every
state says what to do next.

**Decision pending:** 6 (day boundaries at local midnight).

**Not built yet:** saving the launch day. The launch day is the earliest row in `puzzles`; on a
database with no saved days, swapping a day ahead in the console makes it the launch day, and the
daily refuses today as before launch (`test-plan.md`, known failures). Whether the launch day
should be stored is a product question for Naib.

**Open from the build's QA:**

- iOS round 3: missing. A flow can't take the simulator offline, so the offline refusal and a
  drop after starting aren't covered on iOS, and a drop after starting isn't covered on any
  platform. `13-daily` itself passed.
- Android round 3: not run. Reproduce with `pnpm e2e:android 13-daily.yaml`.

**By hand only**

- Steps 4 and 5 on a real iPhone.

**Automated by**

- `ios, android: apps/app/maestro/13-daily.yaml`
- `api: e2e/api/daily.e2e.ts`
- `admin: e2e/admin/operations.e2e.ts` (the schedule swap)
- `rules: daily.test.ts`; `db: social.db.test.ts`; `objects: progress.workerd.test.ts`

**To automate**

- A drop after starting, submitted on reconnect.

**Depends on:** Nothing

### Practice, drills and history

**Covers:** Practice (the suggested drill from the last result, drills by topic, racing a pace line
at a chosen rating, the untimed read-aloud mode, the balanced mixed drill under 15 answers,
offline practice synced later) and history (every match by mode and rated filter, entries opening
the result, 20 for free and all with Pro, the Pro card on trends) (`practice.tsx`, `drill.tsx`,
`pace.tsx`, `history.tsx`, `apps/worker/src/drills.ts`)
**Before you start:** amara (with 60 days of duels) and new_player (no data)

**Where to test**

- **Local:** `pnpm dev`, `pnpm app`.
- **Production:** Once deployed, practise offline on a real phone and reconnect.

**QA steps**

1. As amara, open Practice.
   **Expect:** the suggested drill names the slowest template; drills are listed by topic.
2. Run a 2-minute drill, then race a pace line.
   **Expect:** no rating change; the pace line is labelled.
3. Turn on the untimed mode with a screen reader.
   **Expect:** questions are read aloud with no clock.
4. As new_player, open Practice.
   **Expect:** a balanced mixed drill and "suggestions appear after a few duels".
5. Practise offline, then reconnect.
   **Expect:** the drill results sync.
6. Open History, filter by mode and rated, and open an entry older than 20 duels as a free player.
   **Expect:** the list is complete; the old entry shows the Pro card.

**Done when:** Practice works offline and never touches a rating, and history lists every match
with the right free and Pro access.

**Open from the build's QA:**

- iOS round 3: `14-practice` and `15-history` passed.
- Android round 3: not run. Reproduce with `pnpm e2e:android 14-practice.yaml 15-history.yaml`.

**By hand only**

- The read-aloud mode with VoiceOver and TalkBack.

**Automated by**

- `ios, android: apps/app/maestro/14-practice.yaml`, `15-history.yaml`, `20-offline.yaml`
  (Android)
- `api: e2e/api/progress.e2e.ts` (drills and history cases)

**To automate**

- Drill results syncing after an offline run, on a device.

**Depends on:** Nothing

---

## 3. Progress

A player follows a trustworthy rating per mode, climbs a weekly league, finds themselves on the
boards and keeps a streak, with every number computed from what they played.

**Walk:** As amara, open the ratings screen and the overall rating, then the league table, the
leaderboards in each scope, your own profile and priya's, the streak and the level. Sign in as
new_player and check every "?" and placement line. Move the dev clock past Sunday 21:00 and check
the league settles.

### Ratings and divisions

**Covers:** The ratings screen, Glicko-2 per mode with the deviation, provisional "?" for the first
10 rated games and above deviation 110, divisions from Copper to Diamond with the 25-point
demotion margin, the overall rating at 50, 30 and 20 with provisional modes left out, progress to
the next division, `pnpm db:rebuild-ratings` matching `ratings` (`ratings.tsx`, `rules/glicko.ts`,
`rules/ratings.ts`, `rules/divisions.ts`)
**Before you start:** amara and new_player

**Where to test**

- **Local:** `pnpm dev`, `pnpm app`. `pnpm db:rebuild-ratings` compares the stored ratings with
  `seats` and `audits`.
- **Production:** Once deployed, run `pnpm db:rebuild-ratings` (read only, no `--write`) against
  production after the beta's first week.

**QA steps**

1. As amara, open Ratings.
   **Expect:** three modes with rating, deviation and division; the overall rating says it's a
   weighted average and shows the weights.
2. As new_player, open Ratings and the profile.
   **Expect:** "?" on every mode with "Play 10 rated duels to place in each mode."; no division.
3. Play a rated game that crosses a division line, then lose back by less than 25.
   **Expect:** promoted at the threshold, kept until 25 below it.
4. Run `pnpm db:rebuild-ratings`.
   **Expect:** no differences.

**Done when:** Every rating, deviation, division and "?" matches the rules, and the stored ratings
can be rebuilt from the facts.

**Decision pending:** 2 (overall rating weights) and 1 (league tiers and rating divisions keep
separate names).

**Open from the build's QA:**

- iOS round 3: `16-progress` passed.
- Android round 3: not run. In round 2, `16-progress` stopped at the league step, so the
  new-account provisional ratings check (`ratings-new`) never ran on Android. Reproduce with
  `pnpm e2e:android 16-progress.yaml`.

**By hand only**

- Reading "How this was calculated" for sense with someone who doesn't know Glicko-2.

**Automated by**

- `ios, android: apps/app/maestro/16-progress.yaml`
- `api: e2e/api/progress.e2e.ts`
- `rules: glicko.test.ts` (Glickman's worked example), `divisions.test.ts`, `ratings.test.ts`
- `db: ratings.db.test.ts` (rebuild matches)

**To automate**

- A flow that crosses a division line and back.

**Depends on:** Nothing

### Weekly leagues

**Covers:** The league screen (tier and week, your place, points above or below the promotion
line, time left, the table with dashed promotion and relegation lines), the note for small groups,
"Play a rated duel or the daily to join this week's league.", "This week's league is being
settled.", the settled banner, joining on the first XP, the nine timezone bands, the hourly
settlement and the league-ending push (`league.tsx`, `apps/worker/src/league.ts`,
`rules/leagues.ts`)
**Before you start:** amara (in a league group) and a new account with no XP this week

**Where to test**

- **Local:** `pnpm dev`, `pnpm app`. `clock=+1d` moves the dev clock and `job=hourly` runs the
  settlement now.
- **Production:** Once deployed, check a real Sunday 21:00 settlement in two bands.

**QA steps**

1. As amara, open League.
   **Expect:** the tier and week, your place, the table, and the dashed lines where the group is
   big enough; in a small group early in the week, the note that everyone is in the promotion
   places, with no contradictory "top 7 move up and bottom 5 move down" over a short table.
2. As the new account, open League, then play a rated duel.
   **Expect:** the join message, then a place in a group in your band within 5 seconds.
3. Move the clock to Sunday 21:05 in amara's band.
   **Expect:** "This week's league is being settled.", gone as soon as the hourly job writes the
   moves.
4. Open the app after settlement.
   **Expect:** "You moved up to …" or the right outcome for the place.

**Done when:** Every player in a group sees the right table and lines, every week settles on time
in every band, and every state reads correctly.

**Decision pending:** 1 (league tier names Club, County, Regional, National, Masters and Champions,
apart from the rating metals; the design's "Gold league" copy follows the answer).

**Open from the build's QA:**

- iOS round 3: **fail.** `27-league-states` failed twice (full run and rerun) at step 77,
  `hideKeyboard` on the sign-up username field, before any league assertion: "Couldn't hide the
  keyboard. This can happen if the app uses a custom input or doesn't expose a standard dismiss
  action." The capture shows the iOS keyboard (return key, no Done) over the field after "That
  username is free.". Likely cause: the sign-up `ScrollView` in `ui.tsx` sets
  `keyboardShouldPersistTaps="handled"` with no `keyboardDismissMode`, and the field has no
  dismissing return key; `shared/profile.yaml` does the same sign-up without `hideKeyboard` and
  passes. Fix it in the flow (tap static text such as "Set up your account", or drop the step) or
  in the app (`keyboardDismissMode`, or `returnKeyType="done"` with `blurOnSubmit`). Until then the
  not joined, settling and settled states are unverified on iOS. Reproduce with
  `pnpm e2e:ios 27-league-states.yaml`.
- The settled banner isn't asserted by any flow: it compares the week's end with the phone's
  clock, which the dev clock doesn't move.
- Android round 3: not run. In round 2, `16-progress` failed ("Promotion to .*" not visible: a
  group of 2, both moving up, with the "top 7 … bottom 5" line) and `27-league-states` failed
  because the keyboard covered "That username is free." and Create account. `595b66c` added the
  small-group note and kept focused fields above the Android keyboard; neither has run on Android
  since. Reproduce with `pnpm e2e:android 16-progress.yaml 27-league-states.yaml`.

**By hand only**

- A real Sunday settlement in production, and the settled banner.

**Automated by**

- `ios, android: apps/app/maestro/16-progress.yaml`, `27-league-states.yaml`
- `api: e2e/api/leagues.e2e.ts`
- `rules: leagues.test.ts`; `objects: progress.workerd.test.ts`

**To automate**

- The settled banner, once the app reads the dev clock.

**Depends on:** Nothing

### Leaderboards and profiles

**Covers:** Boards per mode in global, country and friends scopes, your place ("#4,212 · top 8%"),
the not eligible reasons with holds never shown, the one-minute cache; your profile (avatar tile,
"Playing since", the 30-day streak card, the three ratings, overall, progress, recent duels with
ghost tags, level and XP) and another player's (head to head, Challenge, Add friend, Block and
Report) (`leaderboards.tsx`, `profile.tsx`, `player.tsx`, `apps/worker/src/boards.ts`)
**Before you start:** amara, priya and quickfingers (held)

**Where to test**

- **Local:** `pnpm dev`, `pnpm app`.
- **Production:** Once deployed, check the country board's default from a real store region.

**QA steps**

1. As amara, open Leaderboards in each mode and scope.
   **Expect:** the top 100 with your place; the friends board shows every friend.
2. As new_player and as quickfingers, open the boards.
   **Expect:** new_player sees why they aren't on it; quickfingers sees the boards as usual and no
   word about a hold.
3. Open your profile, then priya's.
   **Expect:** your streak card with freeze days outlined; priya's shows head to head, Challenge,
   Add friend and the menu, and her streak length without the calendar.
4. Turn on "hide me from public leaderboards".
   **Expect:** gone from global and country, still on friends.

**Done when:** Every board shows the right players and your place, and every profile shows a true
record.

**Open from the build's QA:**

- iOS round 3: `16-progress` passed, as did `12-friends-rooms` and `22-report` for these screens.
- Android round 3: not run. In round 2 the leaderboard and other-player profile steps in
  `16-progress` never ran because the flow failed at the league step. Reproduce with
  `pnpm e2e:android 16-progress.yaml`.

**By hand only**

- Nothing.

**Automated by**

- `ios, android: apps/app/maestro/16-progress.yaml`, `12-friends-rooms.yaml`
- `api: e2e/api/progress.e2e.ts`
- `db: views.db.test.ts`

**To automate**

- An api case for the other player's profile (round 3 noted 3.4 has one api case).

**Depends on:** Nothing

### Streaks, freezes, XP and levels

**Covers:** The streak screen, days counted by a rated duel or the daily at local midnight,
freezes earned at 7, 14 and 30 days and held up to 3, used automatically, `freeze_used` and
`streak_lost`, outage days, travel days; XP per activity with the daily caps, levels, the level
screen (`streak.tsx`, `level.tsx`, `rules/streaks.ts`, `rules/xp.ts`, `rules/calendar.ts`)
**Before you start:** amara (a long streak with freezes)

**Where to test**

- **Local:** `pnpm dev`, `pnpm app`. The dev clock moves days; `job=nightly` runs the nightly
  jobs.
- **Production:** Once deployed, keep a streak across a real midnight and a timezone change.

**QA steps**

1. As amara, open the streak and the level.
   **Expect:** the streak, freezes held, the 30-day bars with freeze days outlined, and the XP to
   the next level.
2. Move the clock a day without playing.
   **Expect:** a freeze is used and shown outlined.
3. Move another two days with no freezes left.
   **Expect:** the streak ends; the longest streak stays on the profile.
4. Play unrated duels past 50 XP in a day, and drills past 30.
   **Expect:** XP stops at each cap.
5. Record a server outage of over an hour on a day.
   **Expect:** every streak is kept for that day.

**Done when:** Streaks, freezes, XP and levels match the rules on every day boundary, and nothing
can be bought to change them.

**Not built yet:** the travel rule. `days` doesn't store the timezone each day was played in, so
the player's current timezone is used and only the outage and freeze rules apply (`decisions.md`,
18 December, rating and progress rules).

**Decision pending:** 6 (day boundaries).

**Open from the build's QA:**

- iOS round 3: `16-progress` passed. Outage and travel days aren't driven on a device.
- Android round 3: not run (`pnpm e2e:android 16-progress.yaml`).

**By hand only**

- A real midnight and a timezone change on a phone.

**Automated by**

- `ios, android: apps/app/maestro/16-progress.yaml`
- `api: e2e/api/progress.e2e.ts`
- `rules: streaks.test.ts`, `calendar.test.ts`, `xp.test.ts`

**To automate**

- Outage days on a device.

**Depends on:** Nothing

---

## 4. Friends and messages

A player adds friends, blocks anyone they don't want to hear from, and gets the pushes and emails
they asked for and no more.

**Walk:** As amara, add a friend by username and by profile code, accept a request, block and
unblock someone, turn on the streak reminder and watch the permission prompt, send a challenge
that arrives by push, and request the data export and read the email.

### Friends and blocking

**Covers:** The Friends tab (online status, streak, Challenge), requests, add by username, profile
link and QR code, accept, remove, block (removes the friendship, untold, unfindable, never
matched), unblock and the blocked list, the request limits, the 500-friend limit
(`friends.tsx`, `friend-requests.tsx`, `add-friend.tsx`, `blocked.tsx`,
`apps/worker/src/friends.ts`)
**Before you start:** amara and priya, and sam_okafor (15, not findable by username)

**Where to test**

- **Local:** `pnpm dev`, `pnpm bots`, `pnpm app`.
- **Production:** Once deployed, add a friend between two real phones by QR code.

**QA steps**

1. As amara, add a friend by exact username, then scan a profile QR code from another device.
   **Expect:** a request is sent each way; the other side accepts from requests.
2. Search for sam_okafor.
   **Expect:** not found; his code and link still work.
3. Block priya, then try to challenge, request and find amara from priya's account.
   **Expect:** none works, and priya isn't told.
4. Unblock from Settings, Privacy, Blocked.
   **Expect:** priya can send a request again.

**Done when:** Players reach each other only in the ways the rules allow, and blocking always
holds.

**Open from the build's QA:**

- iOS round 3: `12-friends-rooms` passed on the rerun.
- Android round 3: not run (`pnpm e2e:android 12-friends-rooms.yaml`).

**By hand only**

- Scanning a QR code with a real camera.

**Automated by**

- `ios, android: apps/app/maestro/12-friends-rooms.yaml`
- `api: e2e/api/friends.e2e.ts`
- `db: social.db.test.ts`

**To automate**

- The friend limit, in an api case.

**Depends on:** Nothing

### Push and email notifications

**Covers:** Push categories and their switches (challenge, friend request and accepted, streak at
risk, daily ready, league ending and result, report outcome, trial ending), the permission asked
at the streak reminder or the first challenge and never at first launch, two non-transactional
pushes a day, every push opening its screen; account emails through Mailpit (sign-in code, welcome,
the data export with its JSON file, deletion, fair-play decisions) (`push.ts` in the app and the
Worker, `apps/worker/src/email.ts`, `settings-notifications.tsx`)
**Before you start:** amara, the fake push sink on 9509 and Mailpit on 9506

**Where to test**

- **Local:** `pnpm dev`, `pnpm bots`, `pnpm app`. The Maestro runs use the device relay on 9515 to
  deliver the sink's last message to the simulator with `xcrun simctl push`.
- **Production:** Covered by the next ticket, which sends through Expo and Resend.

**QA steps**

1. Install fresh, sign up and play a few duels.
   **Expect:** no push permission prompt.
2. Turn on the streak reminder.
   **Expect:** the prompt now, with the reason clear from the moment.
3. Have priya's bot challenge amara.
   **Expect:** the push reaches the sink within 5 seconds and opens the challenge.
4. Queue three non-transactional pushes for one day with the dev clock.
   **Expect:** two arrive; challenges and requests aren't capped.
5. Turn each category off in Settings, Notifications.
   **Expect:** that category stops.
6. Request a data export.
   **Expect:** an email in Mailpit with the JSON file attached.

**Done when:** Every push and email is one the player asked for, arrives in time and opens the
right place.

**Open from the build's QA:**

- iOS round 3: `17-push` passed. On Android Maestro grants the permission, so the prompt isn't
  seen in a flow.
- Android round 3: not run (`pnpm e2e:android 17-push.yaml`).

**By hand only**

- The permission prompt on Android.

**Automated by**

- `ios, android: apps/app/maestro/17-push.yaml`
- `api: e2e/api/push.e2e.ts`, `e2e/api/email.e2e.ts`
- `objects: social.workerd.test.ts`, `email.workerd.test.ts`

**To automate**

- The trial-ending push, with the dev clock.

**Depends on:** Nothing

### Push through Expo and email through Resend

**Covers:** Expo push with `EXPO_ACCESS_TOKEN`, APNs and FCM credentials in EAS, push to a real
iPhone and Android phone and tapping it, receipts and stale tokens; Resend with
`RESEND_API_KEY`, the sending domain's SPF, DKIM and DMARC, `EMAIL_FROM`, the sign-in code
email from Neon Auth's `send.otp` webhook, the account and fair-play emails, deliverability
**Before you start:** An Expo account and project, APNs key and FCM credentials, a Resend account
and the domain (decision 9). None of these exist yet.

**Where to test**

- **Local:** Not possible against the real services without a deployed webhook; the stand-ins
  cover the code paths.
- **Production:** The production Worker and signed builds on real phones.

**QA steps**

1. Challenge a real iPhone and a real Android phone from another account.
   **Expect:** the push arrives within 5 seconds and opens the challenge.
2. Uninstall the app on one phone and send again.
   **Expect:** the stale token is dropped after Expo's receipt.
3. Sign up with a real address at Gmail and Outlook.
   **Expect:** the code arrives within a minute from Rally's domain, not in spam.
4. Request a data export and delete a test account.
   **Expect:** both emails arrive, the export with its JSON file.

**Done when:** Pushes reach real phones within 5 seconds and every account email lands in the
inbox.

**Not built yet:** every vendor piece. Expo push and Resend have only run through the fake push
sink and Mailpit.

**Decision pending:** 9 (the sending domain).

**Open from the build's QA:**

- Manual rows in round 3 on api, iOS and Android: "4.2 push on a real device through Expo", not run
  (needs env and a device).

**By hand only**

- Delivery to real phones and real inboxes.

**Automated by**

- `api: e2e/api/push.e2e.ts`, `e2e/api/email.e2e.ts` (through the stand-ins)

**To automate**

- A post-deploy check that a test email and a test push are accepted by Resend and Expo.

**Depends on:** Production on Cloudflare and Neon, Store records, signed builds and review

---

## 5. Account, safety and money

A player sets the app up the way they play, controls their data, is protected by the age rules,
reports, and fair play, and can buy Pro knowing it never touches a rating.

**Walk:** As amara, go through Settings top to bottom in the orange and blue palettes with reduced
motion on, request the export, and report a player. Sign up as a 12-year-old and as a 15-year-old.
As quickfingers, play a duel and check nothing says a hold. As tomasz.r, open Subscription, then
buy Pro on a free account through the stub and restore it.

### Settings, accessibility, data export and deletion

**Covers:** Gameplay and accessibility (keypad hand and order, large keys, reduced motion with the
system and an override, the orange and blue palettes, haptics, sounds, Dynamic Type in menus up to
1.6 times, VoiceOver and TalkBack in menus), Privacy (who can challenge me, who can find me, hide
from public boards, analytics off), Account (username change every 30 days, email, country), export
my data, delete my account (deactivated at once, deleted after 30 days unless the player signs
back in, a link to cancel the store subscription), Help, the legal rows and the app version, the
web player's account page (`settings*.tsx`, `export-data.tsx`, `delete-account.tsx`, `help.tsx`,
`prefs.ts`, `apps/worker/src/account.ts`)
**Before you start:** amara, and olek (asked to delete 10 days ago)

**Where to test**

- **Local:** `pnpm dev`, `pnpm app`. Emails land in Mailpit.
- **Production:** Once deployed, run the export and a deletion on a disposable account and check
  the rows are gone after the 30 days (or with `job=nightly` on staging).

**QA steps**

1. Go through each Settings screen, in orange and then in blue.
   **Expect:** every row works or says what it does; in blue every accent follows, and the logo
   stays orange.
2. Switch to the left hand, 7-8-9 on top and large keys, then play a duel.
   **Expect:** the keypad follows; the duel's timing is unchanged.
3. Turn on reduced motion in the system, then the override off.
   **Expect:** slides, blurs, rushing lines and score flips go and come back.
4. Set the largest text size and open the menus with VoiceOver and TalkBack.
   **Expect:** menus scale and read in order; the duel keeps its fixed sizes.
5. Request the data export.
   **Expect:** an email with the JSON file of the player's own rows, sent straight away.
6. Delete a new account.
   **Expect:** signed out at once; signing back in within 30 days cancels it, as olek shows.

**Done when:** Every setting applies at once and syncs, the app can be used with large text and a
screen reader outside timed duels, and a player can take their data out or delete it from the app.

**Decision pending:** 8 (orange as brand and "you", with the blue alternative). Also two later
build defaults pending Naib in `decisions.md`, 20 December: JetBrains Mono embedded as the third
face, and the deeper orange tones for small text, which the app's own orange buttons don't use yet.

**Open from the build's QA:**

- iOS round 3: `18-settings` and `24-account` passed.
- Android round 3: not run (`pnpm e2e:android 18-settings.yaml 24-account.yaml`).
- The export screen promises 72 hours while the export is sent at once, which leaves room to
  resend by hand (`decisions.md`, 20 December). Confirm the copy with Naib.

**By hand only**

- VoiceOver and TalkBack on real phones, and the largest Dynamic Type.

**Automated by**

- `ios, android: apps/app/maestro/18-settings.yaml`, `24-account.yaml`
- `api: e2e/api/account.e2e.ts` (exporting my data emails a JSON file)
- `db: accounts.db.test.ts`; `objects: account.workerd.test.ts`
- `app: crash.jest.test.ts`, the app's Vitest suite

**To automate**

- A screen reader pass over the menus, if the tooling allows it.

**Depends on:** Nothing

### Age rules

**Covers:** The age gate at sign-up (month and year, no default adult year), under 13 refused and
kept from retrying on that device, 13 to 15 with friends-only challenges and no username search,
the change at 16, no marketing email under 18, under-13 guests with no analytics id
(`sign-up.tsx`, `rules/age.ts`)
**Before you start:** New emails, and sam_okafor (15)

**Where to test**

- **Local:** `pnpm dev`, `pnpm app` and the web player.
- **Production:** Once deployed, repeat steps 1 and 2 on a release build.

**QA steps**

1. Sign up with a birth month and year that make the player 12.
   **Expect:** refused with a plain message; guest play continues.
2. Reload the app or the web player and try again.
   **Expect:** still refused on this device.
3. Sign up as 15.
   **Expect:** challenges from friends only and not findable by username, both locked until 16.
4. Sign in as sam_okafor and open Privacy.
   **Expect:** the same defaults.

**Done when:** No one under 13 can make an account, and 13 to 15-year-olds get the protective
defaults.

**Decision pending:** 4 (under-13 players blocked at launch, school accounts later).

**Open from the build's QA:**

- iOS round 3: `19-age` passed; web `e2e/web/age.e2e.ts` passed.
- Android round 3: not run (`pnpm e2e:android 19-age.yaml`).

**By hand only**

- Nothing.

**Automated by**

- `ios, android: apps/app/maestro/19-age.yaml`
- `web: e2e/web/age.e2e.ts`
- `rules: age.test.ts`

**To automate**

- The change at 16, with the dev clock.

**Depends on:** Nothing

### Reporting and moderation

**Covers:** The report sheet from a profile, a result or a room (cheating, offensive username,
harassment, something else with a note), ten a day, also block, cheating reports opening a
fair-play case, the report queue in the console (take, close with an outcome and a reason, a forced
rename upholding a username report), the reporter told when it closes, appeals closed by a second
reviewer, sanctions (`report.tsx`, `apps/worker/src/safety.ts`, `apps/admin`)
**Before you start:** amara, quickfingers (with an open report), and moderator@rally.test through
the Access stand-in

**Where to test**

- **Local:** `pnpm dev`, `pnpm app`, and the console at `http://localhost:9505`.
- **Production:** Once the console is behind Cloudflare Access, close a real report from it.

**QA steps**

1. As amara, report quickfingers from a result for an offensive username, and block too.
   **Expect:** the report is sent and the block applies.
2. Send ten more reports in a day.
   **Expect:** the eleventh is refused with a plain message.
3. In the console as the moderator, take the report and uphold it with a reason.
   **Expect:** quickfingers is renamed to a generated name; an audit row is written; amara gets
   the report outcome push.
4. Close an appeal as the same reviewer, then as a different one.
   **Expect:** only the second reviewer can close it.

**Done when:** Every report reaches the right queue, every action needs a reason and is audited,
and the reporter hears when it closes.

**Open from the build's QA:**

- iOS round 3: `22-report` passed; admin round 3: `reports.e2e.ts` passed.
- Android round 3: not run (`pnpm e2e:android 22-report.yaml`).

**By hand only**

- Nothing.

**Automated by**

- `ios, android: apps/app/maestro/22-report.yaml`
- `admin: e2e/admin/reports.e2e.ts`
- `objects: admin.workerd.test.ts`; `db: safety.db.test.ts`

**To automate**

- The ten-a-day limit on a device.

**Depends on:** Nothing

### Fair play: holds, review and voids

**Covers:** Protocol checks voiding a match, suspicion scores per match and per player, the nightly
hold, held players paired only with held players and ghosts and left off the boards untold, the
fair-play queue in the console (take, clear, warn, reset, ban), the inspector's replay from the
seed and the R2 log, rating refunds to opponents, the fair play screen with decisions and appeal
(`apps/worker/src/inspector.ts`, `rules/suspicion.ts`, `fair-play.tsx`, the bots' `cheater`
behaviour)
**Before you start:** quickfingers (held), reviewer@rally.test through the Access stand-in, and a
`cheater` bot

**Where to test**

- **Local:** `pnpm dev`, `pnpm bots`, `pnpm app`, the console on 9505. `job=nightly` runs the hold
  job now.
- **Production:** Once deployed, review the first real holds from the beta in the console.

**QA steps**

1. Play a cheater bot through several duels, then run the nightly job.
   **Expect:** the bot is held within one nightly run.
2. Search with the held bot and with amara.
   **Expect:** the held one meets only held players and ghosts; amara never meets it.
3. In the console, open one of its matches in the inspector.
   **Expect:** the replay from the seed, answer times against the human floor, and the signals.
4. Confirm the cheat with a reason.
   **Expect:** opponents' rating changes are refunded and they're told; the audit is written.
5. As quickfingers, open Fair play in the app.
   **Expect:** decisions and appeal, and no word about a hold.

**Done when:** A seeded cheater is held within one nightly run and paired only with held players
and ghosts, and every decision is reviewed, reasoned and audited.

**Open from the build's QA:**

- Admin round 3: `fair-play.e2e.ts` passed when run alone. Its first run failed with a 401 from
  `/v1/leaderboards` because another session's `e2e:api` moved the shared stack's dev clock; run
  the admin suite and `e2e:api` one after the other.
- iOS round 3: `22-report` passed. Android round 3: not run (`pnpm e2e:android 22-report.yaml`).

**By hand only**

- Judging real beta holds in the console.

**Automated by**

- `admin: e2e/admin/fair-play.e2e.ts`
- `api: e2e/api/fair-play.e2e.ts`
- `ios, android: apps/app/maestro/22-report.yaml`
- `rules: suspicion.test.ts`; `objects: queue.workerd.test.ts`, `admin.workerd.test.ts`

**To automate**

- Nothing further.

**Depends on:** Nothing

### Device integrity through App Attest and Play Integrity

**Covers:** `PUT /v1/devices/:id` with App Attest on iPhone and Play Integrity on Android
(`apps/app/src/integrity.ts`, `apps/worker/src/integrity.ts`), the verdicts feeding the
suspicion score, rooted or jailbroken devices weighted but not banned, the web's stricter
thresholds, `APP_ATTEST_ENVIRONMENT`, `PLAY_INTEGRITY_CLIENT_EMAIL` and the key,
`ANDROID_CERT_SHA`
**Before you start:** The Apple team and bundle id, a Google Cloud project with Play Integrity and
the app in Play Console, signed builds. None of these exist yet.

**Where to test**

- **Local:** Not possible with real verdicts; the stand-in gives a fixed verdict.
- **Production:** TestFlight and Play internal testing against the production Worker.

**QA steps**

1. Install TestFlight and the Play internal build and sign in.
   **Expect:** each device registers with a real verdict stored against it.
2. Run the Android build on an emulator or a rooted phone.
   **Expect:** a weaker verdict that raises the weight, with play unaffected.
3. Play a rated duel in the web player.
   **Expect:** the stricter web thresholds apply.

**Done when:** Every phone sends a real verdict and the fair-play signals use it.

**Not built yet:** every vendor piece. App Attest and Play Integrity have only run through a fixed
stand-in verdict.

**Decision pending:** 9 (the bundle id and package).

**Open from the build's QA:**

- Not part of any QA round: the verdict needs real services.

**By hand only**

- Verdicts on real phones.

**Automated by**

- `objects: integrity.workerd.test.ts`

**To automate**

- Nothing further until real verdicts exist.

**Depends on:** Production on Cloudflare and Neon, Store records, signed builds and review

### Pro and the free trial

**Covers:** Pro cards on Pro features ("Try Pro free for 7 days"), Settings, Subscription with the
trial terms, buying through the stub and the fakes' RevenueCat, restore, the webhook (trial,
renewal, cancellation, refund, billing issue with the grace banner, expiry), Pro state computed
from purchases, Pro never in onboarding or in the first 3 days, Pro-only data kept when Pro ends
(`subscription.tsx`, `pro-card.tsx`, `purchase.ts`, `apps/worker/src/purchases.ts`,
`rules/plans.ts`)
**Before you start:** lena.m (Pro yearly), tomasz.r (trial, three days in) and amara (free)

**Where to test**

- **Local:** `pnpm dev`, `pnpm app`. Dev links send RevenueCat events: `pro=trial`, `buy`,
  `renew`, `cancel`, `billing`, `expire`, `refund`.
- **Production:** Covered by the next ticket.

**QA steps**

1. As amara, open a Pro feature (the daily archive, history past 20, a room of 8).
   **Expect:** an inline card with what it does and the trial; no full-screen interstitial.
2. Start the trial through the stub.
   **Expect:** Pro at once; Subscription shows the terms and when the trial ends.
3. Send `pro=billing`, then `pro=expire`.
   **Expect:** a banner to update payment during grace, then Pro ends and the Pro data is kept.
4. Send `pro=refund` on lena.m.
   **Expect:** Pro ends at once.
5. Restore on tomasz.r.
   **Expect:** the trial is still there.

**Done when:** Every purchase event turns Pro on or off as the rules say, and Pro never changes a
rating, matchmaking, XP or streaks.

**Decision pending:** 5 (pricing, the trial and yearly first).

**Open from the build's QA:**

- API round 3: `pnpm e2e:purchase --dry-run` not run: "Port 19501 (worker) is in use." Another
  session's test stack was on 19501, and the script starts its own stack. The same flow passed in
  `e2e/api/purchases.e2e.ts`. Reproduce with no other stack running:
  `pnpm e2e:purchase --dry-run`.
- iOS round 3: `23-pro` passed. Android round 3: not run (`pnpm e2e:android 23-pro.yaml`).

**By hand only**

- Nothing beyond the next ticket.

**Automated by**

- `ios, android: apps/app/maestro/23-pro.yaml`
- `api: e2e/api/purchases.e2e.ts`
- `objects: purchases.workerd.test.ts`; `rules: plans.test.ts`
- `script: pnpm e2e:purchase --dry-run`

**To automate**

- Nothing further.

**Depends on:** Nothing

### Pro through RevenueCat and the store sandboxes

**Covers:** The RevenueCat project with the iOS and Android keys
(`EXPO_PUBLIC_REVENUECAT_IOS_KEY`, `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`), the Pro monthly and
yearly products with the 7-day trial in App Store Connect and Play Console, regional prices, the
webhook with `REVENUECAT_WEBHOOK_AUTH`, entitlement shared across platforms, sandbox purchase,
renewal, cancellation and refund on each store
**Before you start:** The store records and products, sandbox testers in App Store Connect and Play
Console, a RevenueCat project. None of these exist yet.

**Where to test**

- **Local:** A development build on a real phone with the RevenueCat key, against a Worker with
  stand-ins off.
- **Production:** The production Worker with the webhook pointed at it, from TestFlight and Play
  internal testing.

**QA steps**

1. Run `PURCHASE_WORKER_URL=… PURCHASE_EMAIL=… pnpm e2e:purchase --store app_store`, buy Pro
   with the sandbox tester, then refund it.
   **Expect:** `GET /v1/pro` turns on after the purchase and off after the refund.
2. Repeat with `--store play_store`.
   **Expect:** the same.
3. Buy on iPhone and sign in on Android.
   **Expect:** Pro on both.
4. Let a sandbox subscription renew, then cancel it.
   **Expect:** renewal keeps Pro; cancellation ends it at the period's end.
5. Open Subscription with a store account in India.
   **Expect:** the regional price.

**Done when:** A sandbox purchase turns Pro on and a refund turns it off on both stores, through
the real webhook.

**Not built yet:** every vendor piece. RevenueCat and both stores have only run through the fakes'
webhook sender.

**Decision pending:** 5 (pricing) and 9 (product ids and bundle id follow the name).

**Open from the build's QA:**

- Manual rows in round 3 on api, iOS and Android: "5.5 sandbox purchase and refund on App Store and
  Google Play", not run (needs env and sandbox testers).

**By hand only**

- Store sandbox sheets on real phones.

**Automated by**

- `script: pnpm e2e:purchase --dry-run` (against the stand-ins)
- `objects: purchases.workerd.test.ts`

**To automate**

- Nothing further.

**Depends on:** Production on Cloudflare and Neon, Store records, signed builds and review

---

## 6. Launch

Rally runs on Cloudflare and Neon with every vendor connected, the console is behind Cloudflare
Access, signed builds pass store review, the load test meets its budgets, and a closed beta fills
the ghost pool.

**Walk:** On the production domain, open the site from a phone, install the TestFlight and Play
internal builds, sign in with a real email, Google and Apple, play rated duels across two real
phones, buy and refund Pro in the sandbox, report a player and close it in the console behind
Access, then check Sentry, the analytics events and queue health at the end of the day.

### Production on Cloudflare and Neon

**Covers:** The Worker on Cloudflare (`wrangler.jsonc` with staging and production environments,
the four Durable Object classes and their migrations, the cron triggers, the static assets from
`pnpm build:assets`: the site, the web player under `/play` and the console on the `admin.` host),
routes and DNS for the site, the API and the admin host, Neon Postgres with a `dev` branch and
production, Hyperdrive in front of it, `pnpm db:migrate` against Neon, the R2 bucket `rally-logs`
for match logs, the Worker's secrets, the settings check that refuses stand-ins, local addresses
and missing email settings when deployed, `/v1/health`, the review account in production, a
rollback, a git remote and CI
**Before you start:** A Cloudflare account and zone for the domain, a Neon project, and Naib's
go-ahead for each, since nothing in the repo has signed up for or created a cloud resource. Confirm
write access to the [repository](https://github.com/nbaghiro/rally).

**Where to test**

- **Local:** `pnpm check:env` and the Worker started with `RALLY_ENV=production` and stand-ins on,
  to check the settings refusals.
- **Production:** Staging first (the vendor scripts expect it), then production on the domain.

**QA steps**

1. Start the Worker locally as production with `RALLY_STAND_INS=1`, then with a local database
   address, then without the email settings.
   **Expect:** each refuses to start and names the setting.
2. Create the Neon project in the launch region with a `dev` branch, run `pnpm db:migrate`
   against each, and run `pnpm test:db` against a throwaway branch.
   **Expect:** the 23 tables, the views and the partitions; `pnpm check:schema` passes.
3. Create Hyperdrive on the direct connection string, put its id in the staging and production
   environments, set the secrets with `wrangler secret put`, then `pnpm build:assets` and
   `pnpm exec wrangler deploy --env staging`.
   **Expect:** `/v1/health` answers with `standIns` false; the site, `/play` and the admin host
   load.
4. Play a rated duel between two phones on staging, then read the match in Neon and its log in R2.
   **Expect:** one result row, the ratings updated, the log stored.
5. Wait for each cron (hourly, ten minutes, nightly, monthly) or trigger them from the dashboard.
   **Expect:** settlement, the ghosts view, the nightly holds and next month's partitions all run.
6. Sign in with the review account on production.
   **Expect:** a fixed code that isn't in the repo, no email sent, and the account seeded like the
   demo one.
7. Roll back to the previous deploy.
   **Expect:** the Worker returns on the old version; migrations stay additive.
8. Verify that GitHub Actions passes on the exact main commit being deployed.
   **Expect:** `.github/workflows/ci.yml` runs `pnpm check`, the database tests, `build:assets` and
   both app exports green.

**Done when:** Staging and production serve the site, the web player, the console and the API on
the domain, matches are written to Neon and logged in R2, the crons run, and a deploy can be rolled
back.

**Not built yet:** production itself, and its runbook. No Cloudflare account, zone, Worker,
Hyperdrive config, R2 bucket or Neon project exists. `wrangler.jsonc` refers to `.docs/setup.md`
for the deployed Hyperdrive id, routes and secrets, but the build's launch docs phase didn't run,
so `setup.md` and a `deployment.md` don't exist yet; `.env.example` and
`apps/worker/.dev.vars.example` name every variable. The review account has no production sign-in
path (`store/README.md`, Before submitting).

**Decision pending:** 7 (launch region: Neon in AWS us-east-2 unless the launch markets India
first) and 9 (the name, the domain and the trademark check).

**Open from the build's QA:**

- Round 3 ran on this laptop only, against the stand-ins. Nothing deployed has been tested.

**By hand only**

- Creating the accounts and resources, DNS, the deploy and the rollback.

**Automated by**

- `script: pnpm check:env`, `pnpm check:schema`, `pnpm check:ports` (in `pnpm check`)
- `db: migrate.db.test.ts`, `driver.db.test.ts`
- `script: pnpm spike:hibernation --dry-run`, `pnpm spike:neon --dry-run`
- `ci: .github/workflows/ci.yml`

**To automate**

- A post-deploy smoke script: `/v1/health`, a review-account sign-in, a bot duel and a match row.
- A deploy job in CI once the target environment is approved.

**Depends on:** Nothing

### Admin console behind Cloudflare Access

**Covers:** The console on the `admin.` host behind Cloudflare Access with SSO and two-factor
authentication (`ACCESS_AUD`, `ACCESS_TEAM_DOMAIN`), the staff rows and roles (support, moderator,
reviewer, admin), pages by role, player lookup, queue health, every action with a reason and an
audit, the daily schedule, maintenance and the minimum version reaching `GET /v1/config`, the
session ended screen, the API down state (`apps/admin`, `apps/worker/src/access.ts`,
`apps/worker/src/admin.ts`)
**Before you start:** The Access application and policy for the admin host, and staff rows for the
people who'll use it

**Where to test**

- **Local:** `pnpm dev` with the Access stand-in on the fakes; sign in as support@, moderator@,
  reviewer@ and admin@rally.test (see `test-accounts.md`).
- **Production:** The admin host behind real Access.

**QA steps**

1. Sign in as each role with the stand-in.
   **Expect:** each sees only its pages; someone not on staff is refused by the console and the
   API.
2. As admin, warn, restrict, lift, grant Pro and reset a rating, each with a reason.
   **Expect:** every action writes an audit row; an action with no reason is refused.
3. Swap a future daily and turn on maintenance.
   **Expect:** the schedule changes; `GET /v1/config` carries the banner within a minute.
4. On production, open the admin host signed out, then sign in through Access.
   **Expect:** Access asks for SSO and two-factor; the console opens with the staff role.
5. Let the Access session end.
   **Expect:** the console says the session ended and how to sign in again.

**Done when:** Only staff reach the console, each role sees and does only what it should, and
every action is audited.

**Not built yet:** the Access application and policy. The console has only run against the
fakes' Access issuer.

**Open from the build's QA:**

- Admin round 3: 19 passed when run alone. Manual row "6.2 Access session ended, and real
  Cloudflare Access", not run (needs Cloudflare Access env).

**By hand only**

- Real Access with SSO and two-factor, and the session ending.

**Automated by**

- `admin: e2e/admin/console.e2e.ts`, `actions.e2e.ts`, `operations.e2e.ts`
- `unit: apps/admin/src/*.test.ts`; `objects: admin.workerd.test.ts`

**To automate**

- Nothing further.

**Depends on:** Production on Cloudflare and Neon

### Analytics and crash reports through Sentry

**Covers:** First-party analytics (`POST /v1/events`, every event in `product.md` 6.3 with a
sender, off with the privacy switch or the age block), Sentry in the Worker, the app
(`@sentry/react-native`) and the console (`@sentry/browser`), every event scrubbed through
`@rally/contract/scrub`, no user, device name or screenshots, source maps, `SENTRY_DSN`,
`EXPO_PUBLIC_SENTRY_DSN` and `VITE_SENTRY_DSN`
**Before you start:** A Sentry organisation with projects for the Worker, the app and the console.
None exists yet.

**Where to test**

- **Local:** `pnpm dev`, `pnpm app`. Events land in the `events` table; Sentry is a no-op without a
  DSN.
- **Production:** The production Worker and signed builds with the DSNs set.

**QA steps**

1. Play through a first duel, sign-up, a daily, a drill and a room, then read `events`.
   **Expect:** every event in 6.3 with its fields; none for an under-13 guest.
2. Turn analytics off in Privacy and repeat.
   **Expect:** no new events; gameplay records are unaffected.
3. With the DSNs set on staging, throw a test error in the Worker, the app and the console.
   **Expect:** each reaches Sentry scrubbed, with readable stack traces from the source maps.

**Done when:** Every listed event arrives from a real session, none when analytics are off, and
crashes reach Sentry with no personal data.

**Not built yet:** Sentry delivery and source maps. Sentry has only run as a no-op without a DSN.

**Open from the build's QA:**

- API round 3: the analytics cases passed. Sentry delivery wasn't part of any round (needs env).

**By hand only**

- Reading a real crash in Sentry.

**Automated by**

- `api: e2e/api` cases tagged `@s6.3`
- `unit: scripts/analytics-senders.test.ts` (every event has a sender)
- `unit: sentry.test.ts`, `scrub.test.ts`, `crash.jest.test.ts`

**To automate**

- A post-deploy check that a test event reaches Sentry.

**Depends on:** Production on Cloudflare and Neon

### Store records, signed builds and review

**Covers:** The Apple Developer team, the App Store Connect record, the Play Console app, the
bundle id and package (`RALLY_APP_ID`), signing through EAS (`eas.json`), TestFlight and Play
internal testing, the listings in `.docs/store/` (name, subtitle, keywords, descriptions, age
rating and IARC, the privacy label and data safety, subscriptions, review notes), the six
screenshots and the preview video from the screen gallery, `PUBLIC_APP_STORE_ID`, the contact
email, the 13+ age override, review and release
**Before you start:** Naib's go-ahead for the Apple and Google accounts, and the name check

**Where to test**

- **Local:** `pnpm e2e:store` checks the listing files against the code and the store limits.
- **Production:** App Store Connect, Play Console, TestFlight and Play internal testing.

**QA steps**

1. Run `pnpm e2e:store`.
   **Expect:** every field within its limit, the privacy answers matching the schema, events and
   SDKs, and the screenshot set at exact sizes once the gallery has run.
2. Create the records with the final name and ids, and build with `eas build --profile production`
   for both platforms.
   **Expect:** signed builds; TestFlight and Play internal testing install them.
3. Paste the listings, answer the age and IARC questionnaires and set 13+ and the target audience.
   **Expect:** each console accepts them as written.
4. Run the gallery on both platforms and frame the six screenshots and the video.
   **Expect:** the sets `screenshots.md` names, at the sizes each store wants.
5. Submit for review with the review account.
   **Expect:** approval, or a rejection recorded on this ticket with its reason.

**Done when:** Signed builds are on TestFlight and Play internal testing, and both listings pass
review.

**Not built yet:** every record. No Apple or Google record, signing key or build exists. The
screenshots, framed store images, feature graphic and video don't exist; the review account has no
production sign-in path.

**Decision pending:** 9 (name and trademark check, the domain, bundle id and package), 5 (prices),
4 (the age rating follows the under-13 rule).

**Open from the build's QA:**

- Round 3, `pnpm e2e:store`: 10 passed. Manual row "6.1 store submission and review", not run.
- The screen gallery must be run again for the italic number and lobby fixes before the store
  screenshots are framed (see Lobby, and Reach and Recall).

**By hand only**

- The records, signing, submission and review.

**Automated by**

- `store: e2e/store/listing.e2e.ts`
- `ios, android: apps/app/maestro/run.sh ios|android gallery` (the captures)

**To automate**

- Building and submitting through EAS from CI.

**Depends on:** Production on Cloudflare and Neon

### Load test at 1,000 duels and latency from India

**Covers:** `scripts/load.ts` against staging (ramping to 1,000 concurrent Sprint duels with 2,000
accounts from `scripts/load-accounts.ts`), the realtime budgets in `product.md` (relay 150 ms
median and 300 ms p95, answer ack 250 ms p95, the result within 1 s, match found within 500 ms),
Neon connections and CPU, Durable Object GB-seconds from Cloudflare's analytics, the hibernation
cost spike, and `pnpm spike:latency` from a machine in India
**Before you start:** The staging Worker, Neon's direct connection string, a Cloudflare API token
with Account Analytics read, an inbox domain that accepts 2,000 messages and a Resend plan that
allows them, and a machine in India

**Where to test**

- **Local:** `node scripts/load.ts --steps 100,150,200,300,400 --ramp 20 --hold 60` on one laptop,
  which says how the code behaves under load and nothing about Cloudflare or Neon.
- **Production:** Staging only. Never run the load test against production.

**QA steps**

1. Make and refresh the 2,000 staging accounts with `scripts/load-accounts.ts make` and `refresh`.
   **Expect:** `.tmp/load/accounts.jsonl` with fresh JWTs.
2. Run the load test command from `scripts/load.ts`'s header with `--steps 250,500,1000`.
   **Expect:** every step within the budgets; Neon connections under its limit.
3. Read GB-seconds and CPU for `Duel`, `Queue` and `Player` five minutes later, and run
   `pnpm spike:hibernation` against staging.
   **Expect:** the numbers recorded in `decisions.md`, and the alarm question answered on
   Cloudflare.
4. On a machine in India, run `pnpm spike:latency --url "$SPIKE_URL" --duels 50`.
   **Expect:** round trips and colos written to `.tmp/spike/`, for decision 7.

**Done when:** Staging carries 1,000 concurrent duels within every budget, and the latency from
India is measured.

**Not built yet:** the staging run. The load test has only run locally (19 December: 100 duels
with relay p50 0.5 ms and p95 9.6 ms on this laptop). The database code reader in
`load-accounts.ts` hasn't run against Neon.

**Decision pending:** 7 (launch region).

**Open from the build's QA:**

- Manual row "the 1,000-duel staging load run", waiting on env (`test-plan.md`, manual rows).

**By hand only**

- Reading Neon's CPU from its console for the same window.

**Automated by**

- `script: scripts/load.ts`, `scripts/load-accounts.ts --dry-run`, `pnpm spike:latency --dry-run`
- `unit: scripts/load-accounts.test.ts`, `scripts/cloudflare-analytics.test.ts`

**To automate**

- Splitting the bots across machines if one process's event loop is the bottleneck.

**Depends on:** Production on Cloudflare and Neon, Push through Expo and email through Resend

### Closed beta

**Covers:** A closed beta of a few hundred players on TestFlight and Play closed testing, which
also fills the ghost pool before launch; the targets: median queue wait and ghost share per mode
and band, crash-free sessions above 99.5%, time to first question under 15 seconds, the fair-play
hold rate; the milestone walks on production
**Before you start:** Every other ticket in milestone 6 done or with its blockers recorded

**Where to test**

- **Local:** Nothing.
- **Production:** TestFlight, Play closed testing and the production Worker.

**QA steps**

1. Invite the beta and watch queue health in the console for a week.
   **Expect:** median waits and ghost share within the targets in each mode and band.
2. Read crash-free sessions in Sentry.
   **Expect:** above 99.5%.
3. Review every fair-play hold within 72 hours.
   **Expect:** each decided, reasoned and audited.
4. Run every milestone's walk on production.
   **Expect:** each passes, or its failure is on the owning ticket.

**Done when:** The beta's queue, crash and fair-play numbers meet the targets in `plan.md` (M7),
and the open decisions are settled.

**By hand only**

- All of it.

**Automated by**

- None

**To automate**

- Nothing.

**Depends on:** Store records, signed builds and review, Real sign-in through Neon Auth, Google and
Apple, Pro through RevenueCat and the store sandboxes, Load test at 1,000 duels and latency from
India
