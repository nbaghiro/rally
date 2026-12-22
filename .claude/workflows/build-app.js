export const meta = {
  name: 'build-app',
  description: 'Build Rally end to end from plan.md M0 to M7: Expo app on iOS, Android and the web player, Astro site, admin console, Cloudflare Worker with Durable Objects, Neon schema, local fakes, e2e on every v1 surface, design, review and QA gates',
  whenToUse: 'Build or resume the Rally mental-maths duel app; pass {repo, commit}, optionally {start, attempt, think}',
  phases: [
    { title: 'Scaffold', detail: 'workspace, configs, compose, wrangler, fakes, CLAUDE.md, env examples' },
    { title: 'M0 Spikes', detail: 'local spikes in workerd; vendor checks scripted for when env vars exist' },
    { title: 'M1 Rules', detail: 'generators, checker, Reach solver, Glicko-2, matchmaking, progress rules, contract' },
    { title: 'M2 Live duels', detail: 'schema and migrations, Worker, Player, Queue, Duel, ghosts, outbox, bots' },
    { title: 'M3 Accounts', detail: 'Neon Auth proxy with stand-ins, guests and merge, usernames, age gate, deletion' },
    { title: 'M4 App', detail: 'app kit, first run, lobby, matchmaking, duels, results, rematch, web player' },
    { title: 'M5 Progress and social', detail: 'daily, streaks, XP, leagues, leaderboards, friends, rooms, push' },
    { title: 'M6 Safety and money', detail: 'fair play, reports, admin console, Pro through RevenueCat, analytics' },
    { title: 'M7 Launch readiness', detail: 'site with its animations, legal pages, store drafts, local load test' },
    { title: 'Integrate', detail: 'whole product end to end, test plan and surface coverage matrix' },
    { title: 'E2E', detail: 'Playwright, API journeys with two players, Maestro on iOS and Android' },
    { title: 'Design fidelity', detail: 'every page, screen and animation against the Rally scratchpad, then fixes' },
    { title: 'QA gate', detail: 'every suite by platform, surface coverage enforced, fix and commit until green' },
    { title: 'Review', detail: 'independent lenses incl. schema minimalism, fixes, then the gate again' },
    { title: 'Launch docs', detail: 'setup and deploy guide with every env var, launch tracker, store, manual QA' },
    { title: 'Confirm', detail: 'final QA, completeness critic, QA report and build report' },
  ],
}

const A = args || {}
if (!A.repo) throw new Error('missing args: repo')
const R = A.repo

const ORDER = [
  'Scaffold', 'M0 Spikes', 'M1 Rules', 'M2 Live duels', 'M3 Accounts', 'M4 App',
  'M5 Progress and social', 'M6 Safety and money', 'M7 Launch readiness', 'Integrate', 'E2E',
  'Design fidelity', 'QA gate', 'Review', 'Launch docs', 'Confirm',
]
const startAt = A.start ? ORDER.indexOf(A.start) : 0
if (startAt < 0) throw new Error(`unknown start phase: ${A.start}; use one of ${ORDER.join(', ')}`)
const on = (title) => ORDER.indexOf(title) >= startAt
// A new attempt number changes the gate prompts, so a resumed run re-checks instead of replaying cached verdicts.
const TRY = A.attempt ? ` (attempt ${A.attempt})` : ''
// Optional model for the reasoning-heavy stages (rules, live layer, fixes, reviews, critic); omitted means the session model.
const deep = A.think ? { model: A.think } : {}

const COMMIT = A.commit
  ? 'When your part passes `pnpm check`, commit it with git: a single-line plain-sentence message, no body, no co-author or attribution trailer (this overrides any default trailer). Never push. Never commit .env, .dev.vars or any secret.'
  : "Don't commit or push; leave changes in the working tree."

// The v1 surfaces from product.md's inventory (2.7 and 2.12 are v1.1) and the platforms each needs a passing e2e on.
const SURFACES = [
  ['1.1', 'Marketing site', ['site']],
  ['1.2', 'Web player, guest first duel', ['web']],
  ['1.3', 'First run and first duel without an account', ['ios', 'android', 'web']],
  ['1.4', 'Sign-up and sign-in', ['ios', 'android', 'web']],
  ['1.5', 'Invites and deep links', ['ios', 'android', 'web']],
  ['2.1', 'Lobby', ['ios', 'android']],
  ['2.2', 'Matchmaking, ghosts and pace', ['ios', 'android', 'api']],
  ['2.3', 'Live duel shell', ['ios', 'android', 'api']],
  ['2.4', 'Sprint', ['ios', 'android', 'api']],
  ['2.5', 'Reach', ['ios', 'android', 'api']],
  ['2.6', 'Recall', ['ios', 'android', 'api']],
  ['2.8', 'Results', ['ios', 'android', 'api']],
  ['2.9', 'Rematch', ['ios', 'android', 'api']],
  ['2.10', 'Friend duels and rooms', ['ios', 'android', 'api']],
  ['2.11', 'Daily puzzle', ['ios', 'android', 'api']],
  ['2.13', 'Practice and drills (basic)', ['ios', 'android', 'api']],
  ['2.14', 'History', ['ios', 'android', 'api']],
  ['3.1', 'Ratings and divisions', ['ios', 'android', 'api']],
  ['3.2', 'Leagues', ['ios', 'android', 'api']],
  ['3.3', 'Leaderboards', ['ios', 'android', 'api']],
  ['3.4', 'Profile', ['ios', 'android', 'api']],
  ['3.5', 'Streaks and freezes', ['ios', 'android', 'api']],
  ['3.6', 'XP and levels', ['ios', 'android', 'api']],
  ['4.1', 'Friends and blocks', ['ios', 'android', 'api']],
  ['4.2', 'Notifications: push and email', ['ios', 'android', 'api']],
  ['5.1', 'Settings and accessibility', ['ios', 'android']],
  ['5.2', 'Age gate', ['ios', 'android', 'web']],
  ['5.3', 'Reporting and moderation', ['ios', 'android', 'admin']],
  ['5.4', 'Fair play: holds and review', ['api', 'admin', 'ios', 'android']],
  ['5.5', 'Pro and purchases', ['ios', 'android', 'api']],
  ['6.1', 'Store listings', ['store']],
  ['6.2', 'Admin and ops console (v1 minimum)', ['admin']],
  ['6.3', 'Analytics', ['api']],
]
const SURFACE_TABLE = SURFACES.map(([id, name, p]) => `${id} ${name}: ${p.join(', ')}`).join('\n')

const BASE = `You are building Rally, a live mental-maths duel app (two players race through the same seeded questions; Sprint, Reach and Recall; ghosts when the queue is thin; a daily puzzle, weekly leagues, friends and rooms), by GalleoApp, Inc., for real: production code, no draft or placeholder language anywhere a user can see it. Repo: ${R}.

Read first: ${R}/.docs/plan.md (architecture, the 23-table schema, where each derived value is computed, repo layout, ports, testing, milestones M0 to M7 with acceptance checks), ${R}/.docs/product.md (35 surfaces; v1 is everything except 2.7 and 2.12 and the v1.1 parts each section names), ${R}/.docs/concept.md and ${R}/.docs/multiplayer-backends.md (background; plan.md's decisions replace its Supabase recommendation). Once they exist, also ${R}/.docs/decisions.md (Naib's decisions, which override everything else), ${R}/CLAUDE.md, ${R}/.docs/architecture.md, ${R}/.docs/test-plan.md and ${R}/.docs/surface-coverage.md. Rally is our own product: nothing from Matiks (name, mascot, lime-on-black palette, condensed display type, grid background, sticker illustrations, copy).

The approved design is the Rally direction in ${R}/.scratchpad/rally/: index.html (marketing site), app.html (app screens), surfaces.html (every surface), plan.html (build plan), with shared.css and shared.js. It is served at http://localhost:9482/rally/ (a python http.server on ${R}/.scratchpad); if nothing listens on 9482, start python3 -m http.server 9482 there and stop only the server you started. The real site and app must match it, including the animations: the @keyframes in index.html (bob, dash, fl, inl, inr, lp, marker, pop, qs, run, sweep, vsin), app.html (pin, rush, stripemove, sw, widen) and shared.css (blink, flip, hot, segin, shake, zoomin), each rebuilt in CSS on the site and in Reanimated in the app, with reduced-motion behaviour as product.md 5.1 says. Kanit and Manrope, orange for you and hatched ink for them, with the blue alternative. Surfaces with no mock follow surfaces.html and the Rally kit.

Sibling repos whose structure Rally follows (read, never edit): /Users/naib/Documents/code/basilday (Pottage: closest for the workspace, Expo app, scripts, docs set and tests), /Users/naib/Documents/code/linework, /Users/naib/Documents/code/cellwise (Neon Auth proxy, stand-in auth, branches, migrations, deploy docs) and /Users/naib/Documents/code/tondo (Neon user id as primary key). Copy configs rather than inventing new ones. Never read any sibling's .env or .dev.vars.

Rules that always apply:
- Repo rules from plan.md: packages/rules imports nothing from the repo or Cloudflare; contract imports only zod; db imports contract; apps never import each other; one file per concept, no utils/helpers/types/components folders, no barrels, routes only pick a screen; tests beside code; 4 spaces, double quotes, semicolons, width 100, no \`any\`, no console in app code, no \`void\` on floating promises, sparse comments, no phase or milestone numbers in code.
- Minimal schema: exactly the tables plan.md names, single-word names, facts and events only; anything derivable (scores, counts, totals, streaks, ranks, divisions, XP, levels, standings, Pro and hold state) is computed where plan.md's "Where each derived value is computed" table says, never stored. Only the four exceptions plan.md justifies.
- Ports 9500 to 9519 only, test stacks 19500 to 19519, as in plan.md (9500 site, 9501 Worker, 9502 Postgres, 9503 Metro, 9504 web player, 9505 admin, 9506/9507 Mailpit, 9508 Drizzle Studio, 9509 fakes, 9510 inspector, 9511 bots control, rest spare). Every dev server uses strictPort. Don't restart Docker or touch other projects' containers, processes, files or ports; other builds may run on this machine at the same time.
- No paid calls and no real third-party calls in tests or development. Neon Auth, Google and Apple sign-in, Resend, RevenueCat, Expo push, App Attest and Play Integrity, Cloudflare Access and Sentry go through seams with local fakes or stand-ins (RALLY_STAND_INS=1, the fakes server on 9509, Mailpit for email). Real adapters are written to the vendors' documented APIs and only run with real env vars, which don't exist yet. Never sign up for anything, create cloud resources, run wrangler deploy or create Neon branches. Never use another project's keys. If a .env or .dev.vars exists, never print, log, echo, cat or commit it; refer to variables by name. Production builds refuse to start with stand-ins on.
- Every env var the code reads is listed by name in the right .env.example or .dev.vars.example and, from the Launch docs phase, in .docs/setup.md; scripts/env-check.ts in \`pnpm check\` enforces it once it exists.
- iOS: only the simulator "Shared iPhone 17 Pro" (79F65AB7-1C89-46C4-8748-BA64272A6136). Boot it if needed; never create, erase, rename or shut it down; never uninstall or reset another app on it. Android: reuse the existing emulator Linework_Pixel (SDK at ~/Library/Android/sdk; adb and emulator by full path; the host is 10.0.2.2 from inside it); don't create another AVD or uninstall other apps. Maestro runs one at a time per machine: check \`pgrep -fl maestro\` and wait; if you must wait more than 60 minutes, report the suite as not run rather than guessing. Pass --test-output-dir to a folder under ${R}/.tmp/ (gitignored), never ~/.maestro/tests. Target devices by id.
- Headless Chrome / Playwright: use the installed Chrome channel; close browsers when done.
- Copy and docs: read /Users/naib/.claude/writing-voice.md in full before writing any user-facing words or docs. Plain, warm, specific, sentence case, no em dashes, no hype, no invented stats, ratings, testimonials or user counts. Every app string lives in apps/app/src/copy.ts. Keep claims inside the evidence and scope measurements to the machine and workload they came from.
- Resume-friendly: an earlier run may have done part of your task. Read what exists, check it against your task and finish what's missing instead of starting over or duplicating files.
- No git worktrees. ${COMMIT}
- Run \`pnpm check\` before you finish (once it exists) and report honestly what passes and what fails, with the real command output summarised. Never claim something passes that you didn't run.`

const RESULT = {
  type: 'object',
  properties: {
    done: { type: 'array', items: { type: 'string' }, description: 'what was built or fixed, one line each' },
    files: { type: 'array', items: { type: 'string' }, description: 'main files created or changed' },
    checks: { type: 'string', description: 'commands run and their results, summarised honestly' },
    gaps: { type: 'array', items: { type: 'string' }, description: 'what is missing, broken or deferred' },
  },
  required: ['done', 'checks', 'gaps'],
}

const GATE = {
  type: 'object',
  properties: {
    checkPassed: { type: 'boolean', description: 'pnpm check exited 0' },
    checks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          check: { type: 'string' },
          status: { type: 'string', enum: ['pass', 'fail', 'needs env', 'manual'] },
          evidence: { type: 'string', description: 'command and result line, or the variables and script that will run it' },
        },
        required: ['check', 'status', 'evidence'],
      },
    },
  },
  required: ['checkPassed', 'checks'],
}

const QA = {
  type: 'object',
  properties: {
    rows: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          surface: { type: 'string', description: 'product.md surface id such as 2.4, or a test-plan row name for non-surface rows' },
          platform: { type: 'string', enum: ['site', 'web', 'admin', 'store', 'api', 'ios', 'android', 'rules', 'objects', 'db'] },
          kind: { type: 'string', enum: ['e2e', 'unit', 'objects', 'db', 'manual'] },
          status: { type: 'string', enum: ['pass', 'fail', 'manual', 'missing', 'not run'] },
          test: { type: 'string', description: 'test file and case, or flow' },
          evidence: { type: 'string', description: 'command and result line' },
          failure: { type: 'string', description: 'for fail, missing or not run: what broke, with the error, and the likely cause' },
        },
        required: ['surface', 'platform', 'kind', 'status', 'test', 'evidence'],
      },
    },
    commands: { type: 'string', description: 'the exact commands run and their summary output' },
  },
  required: ['rows', 'commands'],
}

const FINDINGS = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          file: { type: 'string' },
          problem: { type: 'string' },
          fix: { type: 'string' },
          severity: { type: 'string', enum: ['blocker', 'major', 'minor'] },
        },
        required: ['file', 'problem', 'fix', 'severity'],
      },
    },
  },
  required: ['findings'],
}

const run = (title, prompt, opts = {}) =>
  agent(`${BASE}\n\n## Your task: ${title}\n\n${prompt}`, { label: title, schema: RESULT, ...opts })

const reports = []
const blocked = []
const keep = (r, title) => {
  if (r) reports.push({ title, done: r.done, checks: r.checks, gaps: r.gaps })
  else log(`${title}: no result (agent skipped or failed)`)
  return r
}
const brief = () => JSON.stringify(reports.slice(-14), null, 1)
const commitStep = (what) =>
  A.commit
    ? agent(`${BASE}\n\n## Your task: commit the ${what} work\n\nRun \`pnpm check\` if it exists. If it passes, stage everything except secrets, .wrangler/ and .tmp/ and commit with one single-line plain-sentence message describing the ${what} work (no body, no trailer). If it fails, fix only trivial format or lint problems, then commit; report anything bigger instead of committing.`, { label: `commit: ${what}`, schema: RESULT, effort: 'low' })
    : Promise.resolve(null)

// Milestone gate: check the acceptance list for real, fix what fails, up to three checks.
const gate = async (key, title, accept) => {
  for (let round = 1; round <= 3; round++) {
    const g = await agent(
      `${BASE}\n\n## Your task: ${key} acceptance gate${TRY}, round ${round}\n\nYou check, you don't build: don't edit tracked files. Start what the checks need (compose, wrangler dev, fakes, bots, Metro, the simulator or emulator), run \`pnpm check\`, then run every acceptance check below for real and report one row per check. "needs env" is only for a check that cannot run without a real vendor account or key (Cloudflare staging, Neon, Apple, Google, RevenueCat sandbox, Expo push, Resend, a VM in India); its evidence names the variables and the script that will run it, and that script must already exist and pass a dry run against the local stand-ins, or the row is "fail". "manual" is only for checks that need a person or a real phone (a closed beta, a real-device push). Everything that can run locally must be run locally.\n\nAcceptance checks:\n${accept}`,
      { label: `gate: ${key} ${round}`, phase: title, schema: GATE },
    )
    if (!g) {
      log(`${key} gate: no result`)
      blocked.push({ milestone: key, failing: 'gate agent returned nothing' })
      return
    }
    const bad = g.checks.filter((c) => c.status === 'fail')
    const env = g.checks.filter((c) => c.status === 'needs env').length
    if (g.checkPassed && !bad.length) {
      log(`${key} accepted; ${env} checks wait on real env vars`)
      reports.push({ title: `${key} gate`, done: g.checks.map((c) => `${c.status}: ${c.check}`), checks: 'acceptance gate', gaps: [] })
      return
    }
    log(`${key} gate round ${round}: pnpm check ${g.checkPassed ? 'green' : 'red'}, ${bad.length} failing`)
    if (round === 3) {
      blocked.push({ milestone: key, checkPassed: g.checkPassed, failing: bad })
      return
    }
    keep(
      await run(
        `Fix ${key} gate failures, round ${round}`,
        `Fix every failing acceptance check below at its cause (no skips, retries or loosened assertions), and make \`pnpm check\` green${g.checkPassed ? '' : ' (it is failing now)'}. Re-run each check you fixed.\n${JSON.stringify(bad, null, 1)}`,
        { phase: title, ...deep },
      ),
      `${key} fixes ${round}`,
    )
  }
}

// ---------------------------------------------------------------- Scaffold
if (on('Scaffold')) {
  phase('Scaffold')
  keep(
    await run(
      'Scaffold the repo',
      `Create the pnpm workspace plan.md's Repo layout describes in ${R}, keeping .docs/, .scratchpad/ and .claude/. Copy and adapt from basilday: package.json scripts (format, lint, typecheck, test, check, services:up, db:migrate, dev, app, bots, plus test:db, e2e:site, e2e:web, e2e:admin, e2e:store, e2e:api, e2e:ios, e2e:android, e2e:all), pnpm-workspace.yaml with the same Expo catalogue, eslint.config.js, prettier.config.json, tsconfig.base.json, .githooks, .github/workflows/ci.yml, and a .gitignore (node_modules, .env, .dev.vars, .wrangler/, .tmp/, build outputs, Expo and native folders). docker-compose.yml with postgres:18 on 9502 and Mailpit on 9506/9507. Empty packages/rules, contract, db and brand; apps/worker (Hono, wrangler.jsonc with the four Durable Object classes and their migrations, Hyperdrive binding with localConnectionString to 9502, R2 bucket, Cron Triggers, static assets for the site, /play and admin; \`wrangler dev\` on 9501 with the inspector on 9510; /v1/health), apps/app (Expo Router, app.config.ts with the bundle id and Android package from one config value defaulting to app.rally.duels, scheme rally, SITE_URL defaulting to https://rally.app, both noted as pending open decision 9; Metro on 9503, web on 9504; phones only; Kanit and Manrope embedded), apps/site (Astro on 9500), apps/admin (Vite and React on 9505), a fakes server (9509) as plan.md's Local development lists, and scripts/ports.ts with \`check:ports\`. packages/brand: Rally tokens and the mark from the scratchpad as SVG, and a render script for iOS and Android adaptive icons, splash, favicons and a 1200x630 OG image. Write .env.example files (root, apps/app) and apps/worker/.dev.vars.example with every variable name and safe local values only, and scripts/env-check.ts (every env var read in code appears in an example file) wired into \`pnpm check\`. Write local.yaml with rally, api.rally, admin.rally and mail.rally names and run \`node ~/Documents/code/dev-proxy/sync.mjs\`. Write CLAUDE.md like basilday's and .docs/architecture.md (folder map, rules, versions, ports, brand). Create .docs/decisions.md with Naib's three decisions of 18 December 2026 from plan.md, and a "Build defaults" section that takes plan.md's recommendation for each open decision, each marked as a default pending Naib's confirmation. Install with pnpm. Done when pnpm install, pnpm check, services:up, /v1/health through wrangler dev, the site and admin dev servers, and \`npx expo export --platform ios\`, \`--platform android\` and \`--platform web\` all succeed.`,
      { phase: 'Scaffold' },
    ),
    'Scaffold',
  )
  await commitStep('scaffold')
}

// ---------------------------------------------------------------- M0
if (on('M0 Spikes')) {
  phase('M0 Spikes')
  keep(
    await run(
      'Run the M0 spikes locally and script the vendor ones',
      `Answer plan.md's M0 questions as far as a laptop can, and leave scripts that answer the rest the moment real env vars exist. Locally in workerd through wrangler dev: a throwaway Duel with two bot sockets running many short duels, recording whether a pending end alarm keeps the object from hibernating (Miniflare's behaviour, labelled as local, not billing); Hyperdrive's local binding used from inside a Durable Object for a transaction with \`on conflict do nothing\`, timed; whether @neon/auth/server imports and runs under nodejs_compat in workerd (if not, the proxy uses Neon Auth's HTTP endpoints with fetch, as plan.md's fallback says); jose verifying EdDSA JWTs against a local JWKS with key rotation. Write scripts/spike-hibernation.ts (staging duels for billed GB-seconds), scripts/neon-smoke.ts (Neon Auth on the dev branch: get-session returning set-auth-jwt, JWKS verification, OTP sign-in creating users, session length, native Apple signIn.social with an idToken, and Hyperdrive from an object against Neon), and the India latency run's bot script, each with a dry-run mode against the stand-ins that passes now. Choose the fallbacks plan.md names wherever a check can't be settled without a vendor: Apple sign-in by web redirect with the handoff as the default and native idToken behind a config flag; a database seam that supports both Hyperdrive with pg and @neondatabase/serverless over HTTP. Write each answer with its numbers, scoped to this machine, as a dated entry in .docs/decisions.md, and list the vendor checks still waiting with the command that runs each.`,
      { phase: 'M0 Spikes', ...deep },
    ),
    'M0 Spikes',
  )
  await gate('M0', 'M0 Spikes', `- Each M0 spike in plan.md has a written answer in .docs/decisions.md with numbers from this machine, or a "needs env" entry naming the script and variables.
- scripts/spike-hibernation.ts, scripts/neon-smoke.ts and the latency script pass their dry runs against the stand-ins.
- The fallbacks for Apple sign-in, the auth SDK on Workers and Hyperdrive inside objects are chosen and recorded.`)
  await commitStep('M0 spikes')
}

// ---------------------------------------------------------------- M1
if (on('M1 Rules')) {
  phase('M1 Rules')
  const rules = await parallel([
    () =>
      run(
        'Build the mode rules',
        `Implement in packages/rules, with Vitest tests beside each file, as plan.md and product.md 2.3 to 2.6 and 2.11 specify: the seeded PRNG; the Sprint, Reach and Recall generators with version 1 frozen and selected by generator version (old versions never change), with committed golden hashes of each stream for fixed seeds; band constraints and exclusions over many seeds; the answer checker and the keypad's submit-on-correct rule; the Reach solver checked against brute force and the daily puzzle pool builder (single best solution); the Recall sequence and timing rules; scoring per mode (first to 20, 90 seconds, best of five, closest answer, sudden death), the one-second wrong-answer lock and the latency rule for close finishes; the five-a-day set; and suspicion scoring from answer times against per-template floors, rhythm, first-keystroke times and performance jumps. Own only these files; another agent is writing ratings, matchmaking and progress rules in the same package at the same time. Don't commit.`,
        { phase: 'M1 Rules', ...deep },
      ),
    () =>
      run(
        'Build the rating and progress rules',
        `Implement in packages/rules, with Vitest tests beside each file: Glicko-2 checked against Glickman's worked example, provisional "?" ratings, displayed deviation over idle days, ghost duels at half weight that never change the recorded player, the overall 50/30/20 rating; the matchmaking window table and pairing policy from product.md 2.2 (widening, mutual windows, blocked pairs, the rated pair limit, held players only with held players or ghosts, ghost offer at 8 seconds, pace lines, region preference, abort cooldown); divisions with the 25-point demotion margin; XP per activity with daily caps and pair-limit exclusions, and levels; streaks with freezes earned by playing, outages and timezone changes on local dates; league grouping of up to 30, points, settlement, moves and tiers with the names decisions.md settles; Pro and trial state from purchase events; the abort count. Pure functions over facts, as plan.md's derived-values table says. Own only these files; another agent is writing the mode rules in the same package at the same time. Don't commit.`,
        { phase: 'M1 Rules', ...deep },
      ),
  ])
  rules.forEach((r, i) => keep(r, ['Mode rules', 'Rating and progress rules'][i]))
  keep(
    await run(
      'Write the contract and cross-runtime smoke tests',
      `Write packages/contract: zod schemas for every HTTP body in plan.md's Worker section and every WebSocket message for Player, Queue, Duel and Room, versioned by protocol (rally.v1), with error codes. Make packages/rules and contract pass \`pnpm check\` together, fixing whatever the two parallel rules agents left inconsistent (read their reports below). Add the shared smoke test plan.md's M1 asks for: the same rules functions run in Node (Vitest), in workerd (@cloudflare/vitest-pool-workers) and in the app (a Jest or Expo test), with identical outputs for fixed seeds.\n\nReports so far:\n${brief()}`,
      { phase: 'M1 Rules', ...deep },
    ),
    'Contract',
  )
  await gate('M1', 'M1 Rules', `- Every rules test in plan.md's Testing table passes: golden hashes per generator version, band constraints and exclusions, Reach solver against brute force, Glicko-2 against Glickman's example, the window table and pairing rule, the latency rule, scoring per mode, divisions with the demotion margin, XP caps, streaks with freezes, outages and timezone changes, league settlement and tiers.
- Golden hashes are committed and changing a v1 generator fails a test.
- The same functions run in Node, workerd and the app with identical outputs.
- packages/rules imports nothing from the repo or Cloudflare; contract imports only zod.`)
  await commitStep('rules and contract')
}

// ---------------------------------------------------------------- M2
if (on('M2 Live duels')) {
  phase('M2 Live duels')
  keep(
    await run(
      'Build the database package',
      `Implement packages/db: the Drizzle schema with exactly the v1 tables plan.md's Schema section lists (players, names, devices, matches, seats, answers, ratings, puzzles, plays, drills, days, outages, leagues, members, friends, blocks, purchases, pushes, reports, sanctions, staff, audits, events) and their columns, enums and indexes, uuidv7 match ids, cascades, monthly partitions for answers and events; SQL migrations generated with Drizzle Kit; every view in plan.md's derived-values table (scores, ghosts and floors as materialized views, leaderboards with rank(), head-to-head, "your usual", Pro, holds, abort count) and the queries the Worker needs; the guest-to-account merge and account deletion; scripts/rebuild-ratings.ts; seed.ts with demo players across every division, a ghost pool of recorded seats for every mode and band, scheduled puzzles for the next 60 days, leagues in several timezone bands, friends, a held player, a Pro player, a trialling player, staff in each role, and the demo accounts product.md implies. Write scripts/schema-check.ts and wire it into \`pnpm check\`: it fails if a table is not in plan.md's list, a table name is not a single lowercase word, or a column stores a value plan.md says is derived (score, total, count, streak, rank, division, xp, level, points, place, pro, held and similar), apart from plan.md's four justified exceptions. Database tests against Docker Postgres (\`pnpm test:db\`): migrations from empty, every view against fixtures, merge, deletion, rebuild-ratings matching ratings.`,
      { phase: 'M2 Live duels', ...deep },
    ),
    'Database',
  )
  keep(
    await run(
      'Build the Worker and the live layer',
      `Implement apps/worker as plan.md describes: Hono routes under /v1 with contract schemas; the WebSocket upgrades with the bearer subprotocol; JWT verification for Neon-issued and guest tokens with the stand-in JWKS locally; POST /v1/auth/guest; the Player object (presence fan-out, one live duel per player, active match id on reconnect, challenges), the Queue object (tickets, 500 ms alarm, widening and pairing from packages/rules, blocked and held players, ghost offers at 8 seconds, pace-line offers, abort cooldown), the Duel object (seed and stream, clock sync and start time, next three questions, answer re-check with server receive time, the lock, progress to both sockets, ghost seats played from recorded answers, ends at 20 correct, 90 seconds by alarm, resign, forfeit after 20 s disconnected, abort and void, the latency rule, checkpoint on every accepted answer and rebuild on restart, the outbox and the idempotent result transaction with ratings computed for update inside it, R2 match logs at logs/<match id>.json.gz, the 15-second rematch window, storage deleted at the end, protocol checks and suspicion scoring) and the Room object (codes with the 7-day reuse rule, host, ready flags, settings, starting Duels; rooms of three or more write no rating columns). Hibernation API throughout. Write scripts/bots.ts (\`pnpm bots\`): scripted players over WebSocket at a chosen rating, speed and accuracy, including a cheater (sub-floor times), a disconnector and a resigner, with an HTTP control server on 9511 so tests, Maestro flows and people can start a bot that queues, accepts a challenge from a username, or joins a room code. Add a dev-only clock override and a route that triggers each cron job, both refused unless stand-ins are on. Object tests with @cloudflare/vitest-pool-workers for everything in plan.md's Objects row.\n\nReports so far:\n${brief()}`,
      { phase: 'M2 Live duels', ...deep },
    ),
    'Worker and live layer',
  )
  await gate('M2', 'M2 Live duels', `- Two bots and one scripted human client play rated Sprint, Reach and Recall locally through wrangler dev, and the results, seats, answers and ratings land in Postgres.
- A ghost duel is offered after 8 seconds with an empty queue, plays from recorded answers at half weight, and leaves the recorded player's rating unchanged.
- The object tests pass (every case in plan.md's Objects row).
- Stopping Postgres mid-match still saves the result exactly once after it returns (the outbox); a duplicated write leaves one row.
- Restarting the Duel object mid-match resumes from the checkpoint.
- scripts/rebuild-ratings.ts reproduces the ratings table.
- pnpm test:db passes and scripts/schema-check.ts passes in pnpm check.`)
  await commitStep('live duels')
}

// ---------------------------------------------------------------- M3
if (on('M3 Accounts')) {
  phase('M3 Accounts')
  keep(
    await run(
      'Build accounts',
      `Implement plan.md's Sign-in with Neon Auth and product.md 1.4 and 5.2 in the Worker and db: the Neon Auth proxy (email code with the send.otp webhook and its Ed25519 signature check, the email sent through an email seam that uses Resend's API in production and Mailpit locally, with the six-digit code and the rally.app/auth link; Google by redirect with the one-time handoff; Apple by the method M0 chose, with the native idToken path behind its flag and the refresh token kept for revocation), refresh returning a new 15-minute JWT, sign-out; a stand-in that serves the same HTTP endpoints and JWKS the proxy calls, so the proxy and verification code are the production code, with any email accepted and the code 000000, and fake Google and Apple pages on 9509; the production startup refusal with stand-ins on; usernames with the names table, the 30-day hold and change limit and a word filter; the age gate (under 13 blocked, teen defaults for 13 to 17); guest merge on sign-up in one transaction so the guest's ghost duel becomes the account's first rated game; account deletion as product.md 5.1 and plan.md describe (deactivate at once, delete after 30 days, our rows first then Neon's delete-user, Apple token revocation); devices with App Attest and Play Integrity verdicts through a seam with a fixed fake verdict. Integration tests against Docker Postgres and the stand-ins for every flow. Make scripts/neon-smoke.ts cover every method against the dev branch once env vars exist.`,
      { phase: 'M3 Accounts', ...deep },
    ),
    'Accounts',
  )
  await gate('M3', 'M3 Accounts', `- Email code (read from Mailpit), Google and Apple sign in through the stand-ins over HTTP, and the same tokens open the Player socket; expired, wrong-issuer, unknown-kid and guest tokens are refused where they should be.
- A guest's ghost duel becomes the account's first rated game after sign-up.
- Deleting an account removes our rows and calls the user-deletion endpoint on the stand-in.
- The Worker refuses to start in production mode with stand-ins on.
- Each method on iOS, Android and the web against Neon's dev branch, and neon-smoke.ts against it: "needs env" with the variables named.`)
  await commitStep('accounts')
}

// ---------------------------------------------------------------- M4
const KIT_NOTE = 'Use only the kit in ui.tsx, the motion in motion.tsx, copy in copy.ts (add your strings in your own section) and the client in api.ts and socket.ts. Edit only your own screen files plus your section of copy.ts; don\'t change package.json, routes or the kit (report kit gaps instead). Match the Rally screens in app.html and surfaces.html, including their animations. Check your screens on the shared iOS simulator and the web through the dev links (wait if Maestro or another agent is using the simulator; don\'t start a second Metro on the same port). Other agents are building other screens at the same time and you must not commit; if pnpm check fails only in files you don\'t own, say so instead of fixing them.'

if (on('M4 App')) {
  phase('M4 App')
  keep(
    await run(
      'Build the app kit and shell',
      `Build the app foundation in apps/app/src as plan.md describes, matching the Rally screens for tokens, type, buttons, cards, the keypad (right and left-handed, 1-2-3 or 7-8-9 on top, standard and large), progress bars with the hatched opponent, the you-vs-them palette with the blue alternative, labels for live, ghost and pace opponents, haptics and sounds: ui.tsx (tokens and primitives), motion.tsx (every animation from the scratchpad rebuilt in Reanimated, with reduced motion following the system setting and the override), copy.ts, api.ts (typed client from contract, the session token in expo-secure-store or localStorage on the web, the in-memory JWT and refresh), socket.ts (partysocket with the subprotocol, reconnect and snapshots), session.ts, purchase.ts (react-native-purchases with a development stub that calls the fakes server, which posts RevenueCat webhook events to the Worker), push.ts (expo-notifications, permission asked only at the moments product.md 4.2 names), integrity.ts, analytics.ts (batched first-party events, off when the player turns analytics off), root.tsx, and dev.tsx with rally:///dev links (sign in as each seeded account, open each state, start a bot opponent through the bots control on 9511, move the dev clock, trigger a cron job) only in development builds. Create every route in app/ for every v1 surface in product.md, including the tab bar Play, Daily, League, Friends, You, each picking a placeholder screen file in src/ named as plan.md lists, so screen agents only fill their own files. Install now every dependency later screens need so later agents don't edit package.json. Set up the web export for the web player under /play with the guest duel only enabled in v1. Done when the shell runs on the shared iOS simulator (expo run:ios), on Linework_Pixel (expo run:android) and on the web on 9504, and pnpm check passes.`,
      { phase: 'M4 App' },
    ),
    'App kit',
  )
  const M4_AREAS = [
    {
      title: 'First run, sign-in, deep links and settings screens',
      files: 'the first-run, save-your-rating, sign-in, age gate, username, invite and deep-link handling, settings (gameplay and accessibility, privacy, account, export, delete account) screen files plan.md lists',
      note: 'First launch goes straight to a ghost duel with no account and no paywall (product.md 1.3), the first question within 15 seconds; the save-your-rating prompt after it; email code, Google and Apple; the age gate; invite, challenge, room and auth links (Universal Links and App Links config, with a web fallback); every setting in 5.1 working, including left-handed and large keypads, the blue palette, reduced motion override, haptics and sounds, Dynamic Type and font scale on menus, VoiceOver and TalkBack labels on menus, and the untimed read-aloud practice note.',
    },
    {
      title: 'Lobby, matchmaking, duel and results screens',
      files: 'the lobby, matchmaking, duel shell, Sprint, Reach, Recall, results and rematch screen files plan.md lists',
      note: 'Lobby with ratings and divisions per mode; matchmaking with the widening window, the ghost offer and the pace line, cancel and cooldown; the duel shell (countdown, clock, both progress bars with labels, the lock, disconnect and reconnect banners, resign) and each mode\'s board exactly as the Rally screens animate them; results with per-question timing for both players, the exact rating maths, slowest templates, one suggested drill and "Saving your rating" while the outbox retries; the 15-second rematch. The same duel and result screens run in the web player for the guest ghost duel, driven by keyboard.',
    },
  ]
  const m4 = await parallel(
    M4_AREAS.map((a) => () =>
      run(a.title, `Build these screens in apps/app/src, replacing the placeholders: ${a.files}. ${a.note} ${KIT_NOTE}`, { phase: 'M4 App' }),
    ),
  )
  m4.forEach((r, i) => keep(r, M4_AREAS[i].title))
  await gate('M4', 'M4 App', `- A first launch reaches a ghost duel and its result on the shared iOS simulator, Linework_Pixel and the web player, and Save your rating signs up with the stand-in; a live duel against a bot from the bots control runs on iOS and Android in all three modes, with rematch, and reconnects after backgrounding.
- The web player's guest duel passes when driven by keyboard in Playwright.
- Time from first launch to the first question on Linework_Pixel is measured and under 15 seconds (scoped to the emulator; a mid-range real phone is "manual").
- The web player's first load is measured (bundle size and time under Playwright's throttling) and recorded in decisions.md with a recommendation on the fallback renderer.
- Push permission is never asked at first launch.`)
  await commitStep('app core screens')
}

// ---------------------------------------------------------------- M5
if (on('M5 Progress and social')) {
  phase('M5 Progress and social')
  keep(
    await run(
      'Build progress and social on the server',
      `Implement in the Worker, objects and db, with integration and object tests: the daily (the scheduled Reach puzzle with its server-stamped start, five a day, solved, steps, time, percentile, share text with the grid), drills and pace lines uploaded when online, streaks and freezes from days and outages on local dates, XP and levels, weekly leagues (grouping, points, the hourly settlement by timezone band writing members.move, tiers), leaderboards (global per mode and region, friends, your position, hide-me, cached 60 s in the Cache API), profile and history reads with Pro limits, friends (requests, accept, remove, find by username respecting privacy), blocks, challenges through the Player object with 60-second expiry and the rated pair limit, rooms up to 4 free and 8 for Pro with host settings and a room leaderboard, presence, push through an Expo push seam (the fake sink on 9509 locally) with every category in product.md 4.2, preferences, the 2-a-day non-transactional cap via pushes, deep links in every push, the streak-at-risk, daily-ready and league-ending schedules from the hourly cron by local hour, and the emails 4.2 lists through the email seam. Every cron job runs locally through the dev trigger.`,
      { phase: 'M5 Progress and social', ...deep },
    ),
    'Progress and social server',
  )
  const M5_AREAS = [
    {
      title: 'Daily, practice, history and profile screens',
      files: 'the daily, five a day, share, practice and drills, pace line, history, profile, streak and XP screen files plan.md lists',
      note: 'Daily No. as in the Rally screen with the share grid and time; drills that work offline and sync later; history with Pro cards where Pro adds depth; profile with ratings per mode, the overall weighting explained, divisions, streak with freezes, XP and level.',
    },
    {
      title: 'League, leaderboards, friends, rooms and notifications screens',
      files: 'the league, leaderboards, friends, friend requests, challenge, room lobby, room play and notification preferences screen files plan.md lists',
      note: 'League table as in the Rally screen with move-up and move-down lines and the countdown; leaderboards with friends and global; friends with presence, challenge, remove and block; challenge sent and received with expiry; rooms by code or link with host controls, ready flags and up to 8; notification preferences per category, with the permission asked after turning on a streak reminder or the first challenge.',
    },
  ]
  const m5 = await parallel(
    M5_AREAS.map((a) => () =>
      run(a.title, `Build these screens in apps/app/src, replacing the placeholders: ${a.files}. ${a.note} ${KIT_NOTE}`, { phase: 'M5 Progress and social' }),
    ),
  )
  m5.forEach((r, i) => keep(r, M5_AREAS[i].title))
  await gate('M5', 'M5 Progress and social', `- The database view tests pass.
- A league week settles correctly with bots across at least three timezone bands, using the dev clock and the cron trigger.
- A room of 8 (bots and the simulator) plays Sprint, and a room of 5 is refused without Pro.
- A challenge from a bot reaches the push sink within 5 seconds locally and opens the right screen from its deep link on the simulator; a real device: "manual".
- Streaks with a freeze and an outage, the daily percentile and the 2-a-day push cap behave as product.md says.`)
  await commitStep('progress and social')
}

// ---------------------------------------------------------------- M6
if (on('M6 Safety and money')) {
  phase('M6 Safety and money')
  const m6 = await parallel([
    () =>
      run(
        'Build safety, money and analytics on the server',
        `Implement in the Worker, objects and db, with tests: the nightly job summing suspicion into hold sanctions, Queue pairing held players only with each other or ghosts, the fair-play notice and appeal path, reports (players, matches, usernames) with outcomes and the report-outcome push, sanctions (warn, rename, hold, restrict, ban), the admin API behind Cloudflare Access (verify Cf-Access-Jwt-Assertion against the team's certs in production and against a stand-in Access issuer on 9509 locally, refused in production) and the staff table with roles (support, moderator, fair-play reviewer, admin, emails visible only where the role needs them), every staff action with a reason written to audits, the match inspector data (answers, floors, the R2 log, questions rebuilt from the seed), queue health, the daily schedule with swap, config (maintenance banner, minimum app version, feature flags); RevenueCat's webhook with the authorization header and event-id idempotency, Pro and trial computed from purchases, refunds ending Pro at once, the grace period banner, grant Pro from admin; POST /v1/events into the events table with every event product.md 6.3 lists and the analytics opt-out; Sentry through a seam with personal data scrubbed, a no-op locally. Write the fake RevenueCat sender on 9509 (purchase, trial, renewal, cancellation, refund, billing issue). Own the Worker and db files only; another agent is building the admin console at the same time. Don't commit.`,
        { phase: 'M6 Safety and money', ...deep },
      ),
    () =>
      run(
        'Build the admin console',
        `Build apps/admin (Vite and React on 9505) for product.md 6.2's v1 minimum, using the Rally tokens from packages/brand in a quiet internal style: sign-in through the Access stand-in locally; player lookup by username, email (role permitting) or id with profile, ratings, history, reports, sanctions, entitlements and devices; the match inspector with both answer logs, times against the floors, the keystroke timeline from the R2 log, signals and a replay rebuilt from the seed with packages/rules; the fair-play queue and report queue with assignment and status; actions (warn, force rename, hold, ban, unban, reset a mode's rating, refund rating to opponents, void a match, grant Pro), each needing a reason; the daily schedule for the next 60 days with shortest solution, difficulty, swap and preview; queue health; config. Build against the admin API contract in packages/contract; the server agent is implementing it at the same time, so agree on the contract by reading its files as they appear, and don't edit Worker files. Don't commit.`,
        { phase: 'M6 Safety and money' },
      ),
  ])
  m6.forEach((r, i) => keep(r, ['Safety, money and analytics server', 'Admin console'][i]))
  keep(
    await run(
      'Build the Pro, report and fair-play screens',
      `Build these app screens, replacing the placeholders: the Pro inline cards on every Pro feature ("Try Pro free for 7 days"), the subscription screen in Settings with prices from the store offering (placeholders from product.md 5.5 in the stub), trial terms and charge date before purchase, purchase and restore through purchase.ts, terms and privacy links, the grace-period banner; the report sheets for players, matches and usernames, block from a profile or result; the fair-play hold notice and appeal. Pro never appears in onboarding, after a duel as an interstitial, or in the first 3 days unless the player opens a Pro feature. Then wire the admin console to the server API end to end and fix whatever the two parallel agents left inconsistent (read their reports below). ${KIT_NOTE.replace('Other agents are building other screens at the same time and you must not commit; if pnpm check fails only in files you don\'t own, say so instead of fixing them.', 'No other agent is running now, so fix pnpm check wherever it fails.')}\n\nReports so far:\n${brief()}`,
      { phase: 'M6 Safety and money' },
    ),
    'Pro, report and fair-play screens',
  )
  await gate('M6', 'M6 Safety and money', `- A seeded cheating bot is held within one nightly run (dev trigger) and from then on is paired only with held players and ghosts.
- Every admin action writes an audits row with a reason; non-staff and the wrong role are refused.
- A fake RevenueCat purchase turns Pro on in the app and a fake refund turns it off; a sandbox purchase on a real store account: "needs env".
- Every analytics event in product.md 6.3 arrives in the events table from a scripted session, and none arrive with analytics turned off.
- Sentry stays a no-op without its DSN and scrubs personal data in a unit test.`)
  await commitStep('safety, money and admin')
}

// ---------------------------------------------------------------- M7
if (on('M7 Launch readiness')) {
  phase('M7 Launch readiness')
  const m7 = await parallel([
    () =>
      run(
        'Build the marketing site',
        `Build apps/site in Astro from index.html in the Rally scratchpad and product.md 1.1: every section and every animation of the scratchpad site rebuilt in CSS (bob, dash, fl, inl, inr, lp, marker, pop, qs, run, sweep, vsin and the shared ones it uses), with reduced motion; the hero demo as the only JavaScript, with a link to the web player at /play; pricing from packages/rules with what's free and what Pro adds; FAQ; privacy, terms, fair play, support, delete account, credits (fonts, icons) and 404 pages that state plainly what data is kept, that there are no ad or attribution SDKs, the 13+ age rule, the trial terms and deletion; store badges from one config value and SITE_URL from one config; fonts self-hosted, images optimised, OG image from packages/brand, sitemap and robots; the apple-app-site-association and assetlinks.json files for Universal Links and App Links from the app config. Phone images are real app screenshots once they exist, otherwise the scratchpad's phone compositions rebuilt in the site's own markup. No word that reads as draft, demo, prototype, placeholder or working name (grep). Compare at 390, 768 and 1440 with Playwright screenshots against the scratchpad page and fix differences. Own apps/site only. Don't commit.`,
        { phase: 'M7 Launch readiness' },
      ),
    () =>
      run(
        'Write the local load test',
        `Write scripts/load.ts as plan.md's Testing table describes: bot pairs ramped to a target number of concurrent duels against a base URL, recording relay latency p50 and p95, answer acknowledgement p95, result write time, Postgres connections and errors, and printing a table against product.md's realtime budgets. Run it locally against wrangler dev at the largest scale this laptop handles cleanly (find it by ramping), and record the numbers in .docs/decisions.md scoped to this machine and wrangler dev, saying plainly that it says nothing about Cloudflare's network. The 1,000-concurrent run against staging is "needs env": make the script ready for it with the command in its header. Own scripts/load.ts and decisions.md entries only. Don't commit.`,
        { phase: 'M7 Launch readiness', ...deep },
      ),
    () =>
      run(
        'Write the store listing drafts',
        `Write .docs/store/ from product.md 6.1: App Store (name per locale, subtitle, keywords, description, promotional text, category, age rating answers, privacy label matching what the code collects, in-app purchases with the introductory offer, review notes with a review account from the seed) and Google Play (title, short and full description, data safety answers, IARC answers, target audience 13+, not designed for children), the screenshot plan from the Rally screens, and the preview video storyboard. Respect every character limit. Write e2e/store.spec.ts (\`pnpm e2e:store\`, tagged @s6.1) that checks the limits, required fields, that the privacy answers match the events and data the code collects, and that the screenshot set exists once the gallery has run. Own .docs/store/ and that test only. Don't commit.`,
        { phase: 'M7 Launch readiness' },
      ),
  ])
  m7.forEach((r, i) => keep(r, ['Site', 'Load test', 'Store drafts'][i]))
  await gate('M7', 'M7 Launch readiness', `- The site builds, every page renders at 390, 768 and 1440 with no console errors, and its animations run and stop under reduced motion.
- The local load test ran and its numbers are in decisions.md, scoped to this machine; the 1,000-concurrent staging run: "needs env".
- Store drafts exist and pnpm e2e:store passes (screenshots may be pending the gallery).
- TestFlight, Play internal testing, the closed beta, crash-free sessions and the beta's queue wait and ghost share: "manual" or "needs env".
- Every open decision in plan.md is either settled in decisions.md by Naib or listed as a build default awaiting him.`)
  await commitStep('launch readiness')
}

// ---------------------------------------------------------------- Integrate
if (on('Integrate')) {
  phase('Integrate')
  keep(
    await run(
      'Integrate the whole product',
      `Make the whole product work end to end against the local stack (compose, wrangler dev with stand-ins, fakes, bots, Metro, the web player, site and admin) with the seeded accounts, fixing whatever the milestones left inconsistent (read the reports and blocked milestones below first). Walk every v1 surface in product.md yourself on the shared iOS simulator, Linework_Pixel, the web player, the site and the admin console as a real player or staff member would, with a bot as the second player for live play. Then write:
- .docs/test-plan.md: every surface and its states by platform (site, web, admin, store, api, ios, android, rules, objects, db), each row naming the test that will cover it, and which rows stay manual (real purchases, real sign-in, real push on a device, store submission, the beta, vendor checks waiting on env vars).
- .docs/surface-coverage.md: the matrix of every v1 surface in product.md against the e2e tests that cover it on each required platform, generated from the tags below, with v1.1 surfaces listed as out of scope.
- scripts/coverage.ts as \`pnpm check:coverage\`: parses product.md's inventory, takes the v1 surfaces and the required platforms below, finds the e2e tests tagged for each (Playwright and API test titles carry @s<id>, for example @s2.4; Maestro flows carry tags: [s2.4] plus a platform tag ios or android, or both), fails listing every surface and platform with no tagged e2e test, and regenerates surface-coverage.md. Unit, object and db tests don't count toward it.

Required e2e platforms per v1 surface:
${SURFACE_TABLE}

pnpm check passes (check:coverage is expected to fail until the E2E phase).

Reports so far:
${brief()}
Blocked milestones:
${JSON.stringify(blocked, null, 1)}`,
      { phase: 'Integrate', ...deep },
    ),
    'Integrate',
  )
  await commitStep('integration and test plan')
}

// ---------------------------------------------------------------- E2E
const TAGS = 'Tag every test with the surface ids it covers as .docs/surface-coverage.md and scripts/coverage.ts define, and only tag a surface the test really exercises as a user would (a screen merely rendering is not coverage of a surface that promises behaviour).'

if (on('E2E')) {
  phase('E2E')
  const SUITES = [
    {
      title: 'Web, admin and site e2e (Playwright)',
      prompt: `Write Playwright suites in e2e/ against the test stack on 19500 to 19519: the site (every page at 390, 768 and 1440, no console errors, every link and anchor resolves, no horizontal scroll, axe with no serious or critical violations, the scratchpad animations present by computed animation name and stopped under reduced motion, pricing matching packages/rules, the association files served, a full-page screenshot per page into .docs/design/site/); the web player (a guest's first duel against a ghost driven by keyboard to the result, Save your rating with the email code read from Mailpit, the age gate refusing under 13, invite, challenge and room links landing on the right page with the app-or-web choice, screenshots into .docs/design/web/); the admin console (Access stand-in sign-in for each role, player lookup, the match inspector replaying a seeded match from its seed, the fair-play and report queues, every action needing a reason and writing an audit, a hold placed in admin reaching the player, the daily schedule swap, queue health, the maintenance banner reaching the app's API, non-staff and wrong roles refused). Wire \`pnpm e2e:site\`, \`pnpm e2e:web\` and \`pnpm e2e:admin\`.`,
    },
    {
      title: 'API journeys e2e with two players',
      prompt: `Write e2e/api (\`pnpm e2e:api\`, part of e2e:all): journeys that go through every v1 surface over HTTP and WebSockets exactly as two real clients would, using the contract and two simulated players (a scripted client plus a bot from the bots control, or two scripted clients): guest first duel against a ghost then sign-up and merge; matchmaking pairing two live players, the widening window, the ghost offer at 8 seconds and the pace line, cancel and the abort cooldown; full Sprint, Reach and Recall duels with wrong-answer locks, the latency rule, resign, forfeit after disconnect, reconnect with a snapshot; results with rating maths matching packages/rules and ratings matching rebuild-ratings; rematch both accepting and one declining; a friend request, challenge with expiry and the rated pair limit, a room of 8 with host changes and the 7-day code rule; the daily and five a day with percentile and share text; drills synced after offline; history and Pro limits; divisions, leagues settled across timezone bands with the dev clock, leaderboards with hide-me and friends boards; profile, streaks with a freeze and an outage, XP caps and levels; blocks hiding players and refusing pairing; every push category landing in the fake sink with its deep link, the daily cap, and the emails in Mailpit; settings and privacy rules enforced server-side; reports with outcomes; a cheating bot held after the nightly job and then paired only with held players and ghosts; Pro on through a fake RevenueCat purchase, off after a refund, the grace period; every analytics event in product.md 6.3 and the opt-out; export and account deletion leaving no rows. Add contract tests that the real Neon Auth, Resend, Expo push, RevenueCat and Play Integrity adapters build valid requests for their documented APIs without sending them.`,
    },
    {
      title: 'iOS and Android e2e (Maestro)',
      prompt: `Write Maestro flows in apps/app/maestro for every ios and android row in test-plan.md using the rally:///dev links and the bots control on 9511 (through Maestro's runScript http calls) for the second player: first launch to a ghost duel to Save your rating with the email code; sign-in by email code, Google and Apple stand-ins; the age gate; invite, challenge and room deep links; the lobby; matchmaking with a live bot, the ghost offer and the pace line; a full duel in each mode with the lock, resign and reconnect after backgrounding; results and rematch; a friend request, challenge and a room with bots; the daily and share; a drill offline; history and profile with streak, XP and divisions; league and leaderboards; push permission at the right moment and a push opening its screen (iOS: deliver the sink's payload with \`xcrun simctl push\` to the shared simulator; Android: open the push's deep link with adb); every setting including left-handed and large keypads, the blue palette and reduced motion; report and block; the fair-play hold notice; Pro through the fake purchase, restore and the refund turning it off; export and delete account. Run them on the shared iOS simulator, then on Linework_Pixel (sequentially, never two Maestro runs at once, and wait for other builds' runs). Add flows/gallery.yaml that captures every screen into .docs/design/ios/ and .docs/design/android/, and record short screen recordings of each animated screen (matchmaking, duel, results, daily, league) into .tmp/motion/ for the design review. Wire \`pnpm e2e:ios\` and \`pnpm e2e:android\`.`,
    },
  ]
  const e2e = await parallel(
    SUITES.map((s) => () =>
      run(
        s.title,
        `${s.prompt}\n\n${TAGS}\n\nRun your suite and get it passing. Fix test code freely. For a real product bug, make the smallest correct fix in the product code, and say exactly which product files you changed, because other suites are being written at the same time; if a failure is in code another suite is clearly fixing, note it instead. Don't commit.`,
        { phase: 'E2E' },
      ),
    ),
  )
  e2e.forEach((r, i) => keep(r, SUITES[i].title))
  await commitStep('end-to-end suites')
}

// ---------------------------------------------------------------- Design fidelity
if (on('Design fidelity')) {
  phase('Design fidelity')
  const LOOKS = [
    ['site', 'the built site at 390, 768 and 1440 (screenshots in .docs/design/site/ and live on the test stack) against index.html in the Rally scratchpad: layout, type, colour, spacing, illustrations, and every @keyframes animation with its timing and easing, and reduced motion'],
    ['play screens', 'the lobby, matchmaking, duel (Sprint, Reach, Recall), results and rematch on iOS, Android and the web player (.docs/design/ and .tmp/motion/) against app.html: the keypad, progress bars, the hatch, labels for live, ghost and pace, the clock, the lock shake, the widen, rush, pin and stripemove animations, the results maths layout'],
    ['other screens', 'the daily, league, friends, profile, settings, rooms, Pro, report, first run and sign-in screens and the admin console against app.html where a mock exists and surfaces.html and the Rally kit where none does; small and large phones, Dynamic Type and font scale, the blue palette, empty, loading, error and offline states; and that .docs/motion.md maps every scratchpad animation to its implementation (write it if missing as part of your findings)'],
  ]
  for (let round = 1; round <= 2; round++) {
    const found = (
      await parallel(
        LOOKS.map(([area, focus]) => () =>
          agent(
            `${BASE}\n\n## Your task: design fidelity review of the ${area} (round ${round}${TRY})\n\nCompare ${focus}. Open the scratchpad pages in headless Chrome and the real app on the devices or its screenshots side by side. Don't edit files (except .docs/motion.md if it is missing). Report only real differences with a concrete fix, ranked by severity: a missing or wrong animation is major, a wrong token or font is major.`,
            { label: `fidelity: ${area} ${round}`, phase: 'Design fidelity', schema: FINDINGS },
          ),
        ),
      )
    )
      .filter(Boolean)
      .flatMap((r) => r.findings)
    const serious = found.filter((f) => f.severity !== 'minor')
    log(`design fidelity round ${round}: ${found.length} findings, ${serious.length} blocker or major`)
    if (!found.length) break
    keep(
      await run(
        `Fix design fidelity findings, round ${round}`,
        `Fix these design differences (every blocker and major, and the minors that are quick), re-capture the affected screenshots and recordings, and re-run the e2e suites the changes touch.\n${JSON.stringify(found, null, 1)}`,
        { phase: 'Design fidelity' },
      ),
      `Design fixes ${round}`,
    )
    await commitStep(`design fidelity fixes round ${round}`)
    if (!serious.length) break
  }
}

// ---------------------------------------------------------------- QA gate
const sid = (s) => (String(s).match(/\d+\.\d+/) || [''])[0]
const isBad = (r) => r.status === 'fail' || r.status === 'missing' || r.status === 'not run'
// A surface and platform with no e2e row at all, or only a "missing" one: the coverage hole the QA phase must not pass.
const uncovered = (rows) =>
  SURFACES.flatMap(([id, name, plats]) =>
    plats
      .filter((p) => !rows.some((r) => sid(r.surface) === id && r.platform === p && r.kind === 'e2e' && r.status !== 'missing'))
      .map((p) => ({ surface: id, name, platform: p })),
  )
const unpassed = (rows) =>
  SURFACES.flatMap(([id, name, plats]) =>
    plats
      .filter((p) => !rows.some((r) => sid(r.surface) === id && r.platform === p && r.kind === 'e2e' && r.status === 'pass'))
      .map((p) => ({ surface: id, name, platform: p })),
  )

// iOS and Android run one after the other so only one device is busy at a time.
const runGate = async (label) => {
  const one = ([what, cmd]) =>
    agent(
      `${BASE}\n\n## Your task: QA run (${label}${TRY}) for ${what}\n\nYou are QA, not a developer: don't edit any file. Make sure the services the suite needs are running (compose, wrangler dev with stand-ins, fakes, bots control, Metro, the simulator or emulator), then run ${cmd}. Maestro runs must not overlap with any other Maestro run on this machine: if one is active, wait for it (up to 60 minutes; if the device is still busy, mark those rows "not run" with the reason, which is no verdict on the app). Report one row per test-plan.md row for your platform(s), and for every v1 surface below that your platform must cover, one row with kind "e2e" and surface set to its id: pass, fail (with the error and likely cause), missing (no tagged e2e test exists for it), not run, or manual (only for rows test-plan.md marks manual). Use kind unit, objects or db for those test layers. Also open the screenshots the suite wrote and fail any screen that is visibly broken (clipped, overlapping, unreadable, placeholder text, wrong colours, type or animation against the Rally scratchpad).\n\nRequired e2e platforms per v1 surface:\n${SURFACE_TABLE}`,
      { label: `QA ${label}: ${what}`, phase: 'QA gate', schema: QA },
    )
  const [web, api, devices] = await parallel([
    () => one(['site, web player, admin and store', 'pnpm e2e:site, pnpm e2e:web, pnpm e2e:admin and pnpm e2e:store']),
    () => one(['api, rules, objects and db', 'pnpm check, pnpm test:db, pnpm e2e:api and pnpm check:coverage']),
    async () => {
      const ios = await one(['ios', 'pnpm e2e:ios']).catch(() => null)
      const android = await one(['android', 'pnpm e2e:android']).catch(() => null)
      return [ios, android]
    },
  ])
  return [web, api, ...(devices || [])].filter(Boolean).flatMap((r) => r.rows)
}

let gateRows = []
const qaLoop = async (label, rounds) => {
  for (let round = 1; round <= rounds; round++) {
    gateRows = await runGate(`${label} ${round}`)
    const bad = gateRows.filter(isBad)
    const holes = unpassed(gateRows)
    log(`QA ${label} ${round}: ${gateRows.length} rows, ${bad.length} failing, missing or not run; ${holes.length} surface-platform pairs without a passing e2e`)
    if (!bad.length && !holes.length) return
    if (round === rounds) return
    keep(
      await run(
        `Fix QA failures, ${label} ${round}`,
        `Fix every failing, missing or not-run row and every v1 surface without a passing e2e below: fix the product for real failures, write the missing e2e tests (tagged as scripts/coverage.ts expects, exercising the surface as a real user would), and fix flaky tests at their cause (no retries, skips or loosened assertions to hide them). For rows not run because a device was busy, run those suites yourself once it is free. Re-run the affected suites until they pass, then pnpm check; once pnpm check:coverage passes, make it part of pnpm check.\nRows:\n${JSON.stringify(bad, null, 1)}\nSurfaces without a passing e2e:\n${JSON.stringify(holes, null, 1)}`,
        { phase: 'QA gate', ...deep },
      ),
      `QA fixes ${label} ${round}`,
    )
    await commitStep(`QA fixes ${label} round ${round}`)
  }
}
const failOnHoles = (label) => {
  const holes = uncovered(gateRows)
  if (holes.length) {
    throw new Error(
      `QA gate failed (${label}): ${holes.length} v1 surface-platform pairs have no e2e test: ${holes.map((h) => `${h.surface} ${h.name} on ${h.platform}`).join('; ')}. Fix them, then resume with {start: 'QA gate', attempt: <next number>}.`,
    )
  }
}

if (on('QA gate')) {
  phase('QA gate')
  await qaLoop('round', 5)
  failOnHoles('after the first QA rounds')
}

// ---------------------------------------------------------------- Review
if (on('Review')) {
  phase('Review')
  const LENSES = [
    ['correctness', 'The duel engine (clock sync, start time, the lock, ends at 20, 90 s, resign, forfeit, abort and void, the latency rule, checkpoint and restart), the outbox and the idempotent result transaction, ratings computed for update inside it, ghosts at half weight, rematch and rooms, the daily and its percentile, streaks across timezones and outages, league settlement by band, XP caps, guest merge, deletion and the 30-day window, push scheduling by local hour and the cap.'],
    ['security and privacy', 'JWT verification (issuer, audience, algorithms, kid refetch), guest tokens refused on account routes, the objects trusting only the Worker-set player id, stand-ins and fakes unreachable in production and the startup refusal, Cloudflare Access and the staff roles on every admin route, email visibility by role, webhook signatures (Neon send.otp Ed25519, RevenueCat authorization), rate limits and message limits, secrets never in the app, site or admin bundles or logs, no ad or attribution SDKs, the analytics opt-out, Sentry scrubbing, deletion completeness, under-13 blocking and teen defaults, data collected versus the privacy page and store answers.'],
    ['fair play and realtime', 'Server authority on every live surface, protocol checks, suspicion scoring and floors, holds and pairing, boosting through the rated pair limit, sandbagging signals, device verdict weighting and the web\'s stricter thresholds, reconnect snapshots, hibernation and alarms, and the local load test numbers against product.md\'s realtime budgets.'],
    ['schema minimalism', 'The Drizzle schema and migrations against plan.md: exactly the 23 v1 tables, single-word lowercase names, no column storing a derived value (scores, counts, totals, streaks, ranks, divisions, XP, levels, points, places, Pro or hold state) apart from the four exceptions plan.md justifies, every derived value computed where plan.md\'s table says (rules, SQL view or materialized view), no rooms or ghosts tables, migrations safe with the previous Worker still serving, generator versions frozen with golden hashes, and that scripts/schema-check.ts is in pnpm check and would catch each of these.'],
    ['store and money rules', 'App Store and Google Play: Pro through in-app purchase only, restore, trial terms and charge date before purchase, terms and privacy on the subscription screen, Pro never in onboarding, as a post-duel interstitial or in the first 3 days, nothing that affects a rating, streak or XP for sale, account deletion started in the app, Sign in with Apple alongside Google, the 13+ age gate and Play\'s target audience, push permission timing, the privacy label and data safety matching the code, 4.3 distinctness from GalleoApp\'s other apps, the review account and notes.'],
    ['copy, accessibility and setup', 'Every string in copy.ts, the site, legal pages, emails, pushes and store drafts against writing-voice.md (no em dashes, no hype, no draft words, errors say what happened and what to do); VoiceOver and TalkBack on menus, Dynamic Type and font scale, colour never the only cue, the blue palette, left-handed and large keypads, haptics and sounds off, reduced motion; every env var the code reads present in the example files and the setup docs, local defaults working with no real keys, and nothing in the repo that would stop Naib from plugging in real values and deploying.'],
  ]
  for (let round = 1; round <= 2; round++) {
    const found = (
      await parallel(
        LENSES.map(([lens, focus]) => () =>
          agent(
            `${BASE}\n\n## Your task: independent review of the built product through the ${lens} lens (round ${round}${TRY}).\n${focus}\nYou did not build this; read the code and run things to check, and don't take the docs' word for what the code does. Don't edit files. Report only real problems with a concrete fix, ranked by severity.`,
            { label: `review: ${lens} ${round}`, phase: 'Review', schema: FINDINGS, ...deep },
          ),
        ),
      )
    )
      .filter(Boolean)
      .flatMap((r) => r.findings)
    const serious = found.filter((f) => f.severity !== 'minor')
    log(`review round ${round}: ${found.length} findings, ${serious.length} blocker or major`)
    if (!found.length) break
    keep(
      await run(
        `Fix review findings, round ${round}`,
        `Fix these review findings (every blocker and major, and the minors that are quick), then re-run every e2e suite affected and pnpm check.\n${JSON.stringify(found, null, 1)}`,
        { phase: 'Review', ...deep },
      ),
      `Review fixes round ${round}`,
    )
    await commitStep(`review fixes round ${round}`)
    if (!serious.length) break
  }

  phase('QA gate')
  await qaLoop('after review', 3)
  failOnHoles('after review')
}

// ---------------------------------------------------------------- Launch docs
if (on('Launch docs')) {
  phase('Launch docs')
  keep(
    await run(
      'Write the setup, deploy and launch docs',
      `Write what Naib needs to go from this repo to a running product by adding real env vars:
- .docs/setup.md: every environment variable and secret the code reads, grouped by where it is set (wrangler secrets and vars for the Worker, Hyperdrive and R2 config in wrangler.jsonc, EAS environment and EXPO_PUBLIC_ values for the app, the site and admin builds, CI secrets), each with what it does, the exact place to get it (Neon console: project, branches, direct and pooled connection strings, Neon Auth URL, the send.otp webhook key, Google and Apple provider settings; Cloudflare: account id, API token scopes, Hyperdrive, R2 bucket and its 12-month lifecycle rule, Access application and AUD, custom domains; Apple: team, Services ID, Sign in with Apple key, App Attest; Google: OAuth client, Play Integrity; RevenueCat: project, app keys, entitlement and products, webhook authorization; Expo: project id and access token for push, APNs and FCM credentials through EAS; Resend: API key and the verified sending domain; Sentry DSNs and auth token), its local stand-in value, and whether it is required for launch. Generate the variable list from the code with scripts/env-check.ts and make env-check also verify setup.md lists every one.
- .docs/deployment.md: the order from nothing to production (Neon project and branches, Neon Auth with providers, migrations with pnpm db:migrate against the direct string, Hyperdrive, R2, wrangler secrets, wrangler deploy for staging then production, Access for admin, DNS and the association files, RevenueCat products, EAS builds, TestFlight and Play internal testing, store submission), then the checks that wait on real env vars in the order to run them (scripts/neon-smoke.ts, spike-hibernation.ts, the India latency run, load.ts at 1,000 concurrent duels on staging, sandbox purchases), each with its command and what passing looks like.
- .docs/launch-review.md: the living launch tracker in LingerCam's format (ids, checkboxes, a stage table, a change log), leading with the external blockers: the name, trademark and domain (open decision 9), the Apple developer team, the vendor accounts above, the open decisions still on build defaults, the closed beta that fills the ghost pool, and every "needs env" or "manual" acceptance check from the milestone gates.
- .docs/qa.md: a short manual QA script for a real iPhone and Android phone (real sign-in with each method, sandbox purchases with the trial, restore, real pushes and their deep links, two phones dueling live over a mobile network, a room across devices, the daily, offline drills, account deletion).
- .docs/design/index.html: the gallery of every screen on the site, web player, admin, iOS and Android.
- Dated entries in .docs/decisions.md for decisions made during the build; update CLAUDE.md and .docs/architecture.md to match what was built.

Reports so far:
${brief()}
Blocked milestones:
${JSON.stringify(blocked, null, 1)}`,
      { phase: 'Launch docs' },
    ),
    'Launch docs',
  )
  await commitStep('setup, deploy and launch docs')
}

// ---------------------------------------------------------------- Confirm
phase('Confirm')
const finalRows = await runGate('final')
const critic = await agent(
  `${BASE}\n\n## Your task: completeness check${TRY}, no edits\n\nCompare every v1 surface and state in product.md, every milestone and acceptance check in plan.md, decisions.md, and plan.md's Testing table with ${R}/.docs/test-plan.md, ${R}/.docs/surface-coverage.md and the test files that exist. List every surface, state, edge case or platform combination with no real automated test; any e2e test that only checks a screen renders where the surface promises behaviour; any live-duel path not exercised with two players; any derived value stored in a table; any env var the code reads that setup.md doesn't explain; any vendor adapter with no contract test; any scratchpad animation with no implementation; and any placeholder or draft language left in the site, admin or app (grep the built site and the app bundles).`,
  { label: 'completeness critic', phase: 'Confirm', schema: FINDINGS, ...deep },
)
const gaps = (critic && critic.findings) || []
const failing = finalRows.filter(isBad)
const finalHoles = unpassed(finalRows)
if (failing.length || finalHoles.length || gaps.some((g) => g.severity !== 'minor')) {
  keep(
    await run(
      'Close the last gaps',
      `Fix these final failing rows, surfaces without a passing e2e and completeness gaps, then re-run every suite and pnpm check.\nFailing rows:\n${JSON.stringify(failing, null, 1)}\nSurfaces without a passing e2e:\n${JSON.stringify(finalHoles, null, 1)}\nGaps:\n${JSON.stringify(gaps, null, 1)}`,
      { phase: 'Confirm', ...deep },
    ),
    'Last gaps',
  )
  await commitStep('final gaps')
  gateRows = await runGate('confirmation')
} else {
  gateRows = finalRows
}
const stillUncovered = unpassed(gateRows)
keep(
  await run(
    'Write the QA report and the build report',
    `Write two documents.
.docs/qa-report.md from the QA rows below: a summary line (how many rows pass, fail, missing, not run, manual), the surface coverage table (every v1 surface by required platform with its e2e test and status), then a table per platform (surface, test, status, evidence), the exact commands and how to re-run them, and the manual list pointing at .docs/qa.md. Say plainly that every vendor (Neon Auth, Google and Apple sign-in, Resend, RevenueCat, Expo push, App Attest, Play Integrity, Cloudflare Access, Sentry) ran through local stand-ins and fakes, and that performance numbers come from this laptop and wrangler dev. Be exact: don't round failures away.
.docs/build-report.md: the final report for Naib: what was built per milestone M0 to M7 with each acceptance check's status (pass, needs env, manual, or still failing from the blocked list), the surface coverage result, the review and design-fidelity outcomes, what he must provide (point at setup.md's variable list, grouped by vendor), the first commands to run after adding them (from deployment.md), the open decisions still on build defaults, and known gaps. Plain and short; link to the other docs rather than repeating them.
Surface-platform pairs still without a passing e2e: ${JSON.stringify(stillUncovered)}
Blocked milestones: ${JSON.stringify(blocked)}
QA rows:
${JSON.stringify(gateRows, null, 1)}`,
    { phase: 'Confirm', effort: 'low' },
  ),
  'QA and build reports',
)
await commitStep('QA and build reports')

const tally = (rows) => rows.reduce((t, r) => ({ ...t, [r.status]: (t[r.status] || 0) + 1 }), {})
return {
  tally: tally(gateRows),
  failing: gateRows.filter((r) => r.status !== 'pass' && r.status !== 'manual'),
  uncovered: stillUncovered,
  blocked,
  reports,
}
