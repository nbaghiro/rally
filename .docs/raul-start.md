# Starting on Rally

Rally is a live mental-maths duel app. Two players race through the same seeded questions in
three modes (Sprint, Reach and Recall), with ghosts of real players' runs when the queue is thin,
a daily puzzle, weekly leagues, friends and rooms. One Expo app runs on iPhone and Android and
exports the web player; an Astro site and a small admin console sit beside it, and all of them talk
to one Cloudflare Worker with four Durable Object classes, backed by Neon Postgres and Neon Auth.

An automated build wrote all of it from `plan.md` and `product.md` between 18 and 21 December
2026. Everything runs on one laptop against local stand-ins for every vendor. Nothing is deployed
and no vendor account exists yet.

## Running it

You need macOS with Xcode 26, Android Studio with an emulator, Node 26, pnpm 10.33, Docker Desktop
and Maestro. `test-accounts.md` has the details.

```sh
pnpm install
pnpm services:up         # Postgres on 9502, Mailpit on 9506
pnpm db:migrate
pnpm db:seed             # the demo accounts with 60 days of duels
pnpm dev                 # the Worker on 9501, the site on 9500, the admin on 9505, the fakes on 9509
pnpm bots                # in another terminal: bot opponents on 9511
pnpm app                 # Metro on 9503
pnpm --filter app ios    # or android: builds and installs the development build
```

Sign in with `amara@rally.test` (the account in the design), `new@rally.test` (provisional),
`pro@rally.test`, `held@rally.test` or any of the others in `test-accounts.md`, each with the code
`000000`. The admin console signs in as `admin@rally.test` or another staff address. Dev links
such as `rally:///dev?as=amara&bot=queue&open=/search` set up a state in one step. Run
`pnpm check` before every commit and the e2e suite for the platform you changed.

Clone [Rally](https://github.com/nbaghiro/rally) and accept the GitHub invitation for write access.

## The work

The launch QA plan in `launch-qa.md` is 35 tickets in 6 milestones, in the order a player meets
Rally. Most of it is built and tested locally, so a ticket is usually: run its steps on the
simulator, the emulator and a real phone, fix what fails, move on.

1. **Getting in:** the site, links, the web player's guest duel, the first run without an account,
   sign-up and sign-in, and real sign-in through Neon Auth, Google and Apple.
2. **Playing:** the lobby, matchmaking with ghosts and the pace line, the live duel, Sprint, Reach
   and Recall, results and rematch, challenges and rooms, the daily, practice and history.
3. **Progress:** ratings and divisions, weekly leagues, leaderboards and profiles, streaks and XP.
4. **Friends and messages:** friends and blocking, push and email, and real push and email through
   Expo and Resend.
5. **Account, safety and money:** settings and accessibility, age rules, reporting, fair play,
   device integrity, Pro, and real purchases through RevenueCat.
6. **Launch:** production on Cloudflare and Neon, the console behind Cloudflare Access, analytics
   and Sentry, the store records and signed builds, the load test, and the closed beta.

Eight tickets connect something that has only run on a stand-in: production, the sign-in
providers, Expo and Resend, App Attest and Play Integrity, RevenueCat and the stores, Cloudflare
Access, Sentry, and the store records with TestFlight and Play internal testing. Each says so in a
"Not built yet" line, and the tickets that need it list it under "Depends on".

The build's own QA ran three rounds. In round 3 the site, web player, console, store check, API,
rules, objects and database passed, and iOS passed 23 of 25 flows with one real failure (the
league states flow can't hide the keyboard on sign-up). Android didn't finish round 3, so it
counts as not run. Every open row is on the ticket that owns the flow under "Open from the build's
QA", with the error and the command to reproduce it. Three small fixes (italic numbers clipping,
the lobby card's height and its sparkline) were made in code on 21 December and still need their
screens re-captured on a device.

## The board

The Rally launch board in the Galleo Linear workspace has a column per status and a row per
milestone. Naib creates it with `scripts/linear-setup.ts --apply`; `linear-setup.md` says what it
makes and how to keep it in step with the plan.

Work from the top row first. A ticket moves from Backlog to Selected for dev, then In progress
while you run its steps and fix what comes up, then Ready for review with the fixes in a commit or
pull request. In production is for tickets with production steps, once the change is deployed.
Done is when every step has passed. A failure stays on its ticket, and new Maestro flows and small
fixes go on the ticket they serve rather than becoming new tickets. `launch-qa.md` comes first:
change a ticket's text there, then sync it as `linear-setup.md` describes.

## Where the facts live

- `architecture.md`: what's built, the folder map, the rules, the ports, the scripts and the dev
  links.
- `plan.md`: the architecture, the schema (23 tables, facts only), where each derived value is
  computed, the milestones and risks.
- `product.md`: every surface and its rules, states and edge cases.
- `decisions.md`: what Naib decided and when, the build defaults waiting on him, and the spike and
  load results with what each needs to run against a real vendor.
- `test-plan.md` and `surface-coverage.md`: every test by surface, and the manual rows.
- `test-accounts.md`: running everything, the accounts, the dev links and the suites.
- `store/`: the App Store and Google Play listings, screenshots and preview video plan.
- `launch-qa-surfaces.md`: the audit behind the tickets and the questions for Naib.
- The repository's `CLAUDE.md`: the code style, the rules for ports, devices and secrets.

There's no `setup.md` or `deployment.md` yet: the build stopped before writing its launch docs, so
the production ticket writes them. `.env.example` and `apps/worker/.dev.vars.example` name every
variable.

## Open questions that change what gets built

Naib's 12 build defaults are in `decisions.md`, and `launch-qa-surfaces.md`, section 4, lists
each with the tickets it changes. The build follows every default, so none blocks local QA. The
ones that decide what you'd set up first:

- **Name (9).** Rally, `rally.app` and `app.rally.duels` are working values pending a trademark
  and store-name check. They block the store records, the domain, Apple and Google sign-in, and
  the sending domain for email.
- **Launch region (7).** Where Neon lives, which depends on whether launch marketing starts in
  India.
- **Pricing (5).** $5.99 and $39.99 are working prices; the store products wait on the real ones.
- **Apple sign-in method (10).** The web redirect is on; native waits on a run against Neon.

## A first week

Start with the one real failure: Weekly leagues, where `27-league-states` can't hide the iOS
keyboard on the sign-up screen. It's a contained fix in the flow or the sign-up screen, and it
takes you through the app, the Maestro setup and the dev clock.

Then run the Android pass the build didn't finish, starting with the flows that failed in round 2
(First run, Sign-up and sign-in, Results and rematch, and the progress flows), and re-capture the
lobby and the duel screens after the 21 December fixes. After that, Playing is the core of the
product and runs entirely on your machine.

In parallel, ask Naib for the repository, and for the go-ahead on Cloudflare, Neon, the Apple
Developer team and Play Console, since Production on Cloudflare and Neon and Store records, signed
builds and review block every vendor ticket.
