# Build workflow

`.claude/workflows/build-app.js` builds Rally end to end from `plan.md` and `product.md`: the
Expo app on iOS, Android and the web player, the Astro site, the admin console, the Cloudflare
Worker with its four Durable Objects, and the Neon schema. It runs every vendor through local
stand-ins and fakes, so nothing paid is called and no account is needed. At the end the only
step left is adding real env vars and deploying. It is modelled on the Pottage, Spareful and
Takeroom build workflows and keeps their rules for commits, devices, ports and secrets.

It has not been run yet.

## Phases

| Phase | What happens |
| --- | --- |
| Scaffold | pnpm workspace, configs, Docker Postgres and Mailpit, `wrangler.jsonc`, fakes server, brand, `CLAUDE.md`, `.env.example` files, `decisions.md` with build defaults for the open decisions |
| M0 Spikes | The plan's spikes run locally in workerd. The ones that need Cloudflare staging, Neon or Apple become scripts with dry runs, and the plan's fallbacks are chosen |
| M1 Rules | Two agents write the mode rules and the rating and progress rules in parallel, then one writes the contract and the cross-runtime smoke test |
| M2 Live duels | Database package (23 tables, views, seed, `schema-check.ts`), then the Worker, `Player`, `Queue`, `Duel`, `Room` and the bots |
| M3 Accounts | Neon Auth proxy with a stand-in on the same HTTP endpoints, guests and merge, usernames, age gate, deletion, device verdicts |
| M4 App | App kit and shell, then first run, sign-in and settings alongside lobby, matchmaking, duels, results and rematch; the web player guest duel |
| M5 Progress and social | Server side for daily, streaks, XP, leagues, leaderboards, friends, rooms and push, then two screen agents in parallel |
| M6 Safety and money | Fair play, reports, admin API, RevenueCat webhook and analytics, in parallel with the admin console; then the Pro, report and hold screens |
| M7 Launch readiness | The site with every scratchpad animation, the local load test and the store drafts, in parallel |
| Integrate | One agent walks every surface on every platform, then writes `test-plan.md`, `surface-coverage.md` and `pnpm check:coverage` |
| E2E | Playwright (site, web player, admin), API journeys with two simulated players, and Maestro on the shared simulator and then `Linework_Pixel` |
| Design fidelity | Three reviewers compare the site, the play screens and the other screens with `.scratchpad/rally/`, animations included. Then fixes, for up to two rounds |
| QA gate | Four QA agents by platform. Fix and commit rounds run until clean, up to five |
| Review | Six independent lenses: correctness, security and privacy, fair play and realtime, schema minimalism, store and money rules, copy, accessibility and setup. Then fixes, and the QA gate again |
| Launch docs | `setup.md` with every env var, `deployment.md`, the launch tracker, the manual QA script and the screen gallery |
| Confirm | A final QA run, a completeness critic, a last fix round, then `qa-report.md` and `build-report.md` |

Every milestone ends with an acceptance gate built from the plan's "Accepted when" lines. The
gate runs `pnpm check` and each check for real. A check that can only pass against a real vendor
(Neon's dev branch, Cloudflare staging, a sandbox purchase, a VM in India) is marked "needs env",
and the script that will run it must already exist and pass a dry run. A failing gate gets up
to two fix rounds. If it still fails, the milestone goes on the blocked list in the final report
and the build continues.

### How e2e covers every surface

The script holds the 33 v1 surfaces from `product.md` and the platforms each must be covered
on. Every e2e test is tagged with the surface ids it covers (`@s2.4` in Playwright and API
tests, `tags: [s2.4]` in Maestro flows). `pnpm check:coverage` fails if any v1 surface has no
tagged test on a required platform. The QA agents also report one e2e row per surface and
platform, and the script checks those rows itself. If a surface still has no e2e test after the
QA rounds, the workflow stops with the list instead of carrying on to review.

Live duels always have two players: a scripted client and a bot from the bots control server
on 9511. Maestro flows start bots over HTTP. Pushes are checked in the fake sink, then
delivered to the simulator with `xcrun simctl push` or opened by deep link on Android.

## Starting and resuming

Start it from a Claude Code session in this repo:

```
Workflow({ scriptPath: "/Users/naib/Documents/code/duels-tmp/.claude/workflows/build-app.js",
           args: { repo: "/Users/naib/Documents/code/duels-tmp", commit: true } })
```

- `commit: true` makes it commit after each step with a single-line message and no trailer. It
  never pushes. Without it, changes stay in the working tree.
- **Resume after a pause or crash:** relaunch with the same args and
  `resumeFromRunId: "<run id>"`. Finished agent calls return from cache, and the build continues
  from the first one that didn't finish.
- **Resume from a phase in a new session:** add `start: "M5 Progress and social"` (any phase
  title). Earlier phases are skipped and each agent picks up what already exists.
- **Re-run gates after fixing something by hand:** add `attempt: 2` (then 3 and so on). The
  number goes into the gate and QA prompts, so they run again instead of replaying cached
  verdicts. This is how to continue after the QA gate stops on a coverage hole:
  `{ start: "QA gate", attempt: 2 }`.
- `think: "<model>"` sets a model for the reasoning-heavy stages (rules, live layer, fixes,
  reviews, the critic). Leave it out to use the session model.

It uses the shared simulator "Shared iPhone 17 Pro", the existing `Linework_Pixel` emulator and
ports 9500 to 9519 (tests on 19500 to 19519). It waits for any other Maestro run, and it leaves
other projects' ports, containers and apps alone. The design pages are read from the
scratchpad server that `pnpm design` starts on 9516.

## Size and cost

These are estimates from the script's structure, not measurements.

- **Agents:** 69 if every gate and review passes the first time (counted with a dry run of the
  script). A typical run with a few fix rounds will be around 100 to 130. The ceiling with every
  loop at its limit is about 160.
- **Concurrency:** at most 12 agents at once, and most phases run one to four.
- **Time:** expect a long run, likely more than a day of wall-clock time. The build agents and
  the Maestro suites are the slowest parts, and Maestro runs are serialised with any other
  build on this machine.
- **Tokens:** a lot, comparable to the Pottage build plus about a third more, because there are
  eight milestone gates and a separate design-fidelity phase. I don't have a measured figure
  for either run.

## What I add at the end

`.docs/setup.md` will hold the exact list, generated from the code and checked by
`scripts/env-check.ts`. It should cover these groups:

- **Neon:** the direct and pooled connection strings for `production`, `staging` and `dev`,
  the Neon Auth URL per branch, the `send.otp` webhook key, and the Google and Apple provider
  settings inside Neon Auth.
- **Cloudflare:** account id, an API token for deploys, the Hyperdrive config id, the R2 bucket
  with its 12-month lifecycle rule, the Access application's team domain and AUD for admin, and
  custom domains.
- **Apple:** team id, bundle id, Services ID and a Sign in with Apple key (also used to revoke
  tokens on deletion), and App Attest.
- **Google:** OAuth client for sign-in, and Play Integrity (Cloud project number and service
  account).
- **RevenueCat:** iOS and Android public app keys, the entitlement and products, and the
  webhook authorization value.
- **Push:** the Expo project id and access token, with APNs and FCM credentials uploaded
  through EAS.
- **Email:** a Resend API key and a verified sending domain.
- **Monitoring:** Sentry DSNs for the Worker and the app, and an auth token for source maps.
- **Config:** the site URL and API URL once the name and domain are settled (open decision 9).

After adding them, `deployment.md` lists the checks to run in order: `neon-smoke.ts`, the
hibernation spike, the India latency run, the 1,000-duel load test on staging and a sandbox
purchase.
