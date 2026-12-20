# Working on Rally

Read `.docs/architecture.md` before changing anything. It holds the folder map, the rules, the
versions, the ports and the brand. `.docs/plan.md` is the build plan (architecture, the schema,
where each derived value is computed, testing and milestones), `.docs/product.md` is every
surface, and `.docs/decisions.md` holds Naib's decisions, which override both.

- Simplicity first: one file per concept, no `utils`, `helpers`, `types` or `components` folders,
  no barrel files, routes only pick a screen from `src/`.
- `packages/rules` imports nothing from the repo, Cloudflare or npm. `contract` imports only zod.
  `db` imports only `contract`. Apps never import each other. ESLint enforces these.
- The schema is exactly the tables `plan.md` names, with single-word names, facts and events
  only. Scores, counts, totals, streaks, ranks, divisions, XP, levels, standings, Pro and hold
  state are computed where `plan.md` says, never stored, apart from the four exceptions it
  justifies.
- Tests sit beside the code they test. Run `pnpm check` before calling something done.
- Style: 4 spaces, double quotes, semicolons, width 100, no `any`, no `console` in app code, no
  `void` on floating promises, comments only for a non-obvious reason, no phase or milestone
  numbers in code.
- Local ports are 9500 to 9519 only, and 19500 to 19519 for test stacks. `pnpm services:up`
  starts Postgres and Mailpit; `pnpm dev` starts the Worker (9501), the site (9500), the admin
  (9505) and the fakes (9509). Every dev server uses a strict port. Don't restart Docker or touch
  other projects' containers, processes, files or ports; other builds run on this machine.
- No paid or real third-party calls in tests or development. Neon Auth, Google and Apple sign-in,
  Resend, RevenueCat, Expo push, App Attest, Play Integrity, Cloudflare Access and Sentry go
  through seams with stand-ins (`RALLY_STAND_INS=1`, the fakes on 9509, Mailpit). Never sign up
  for anything, create cloud resources, run `wrangler deploy` or create Neon branches.
- Never print, log, echo, cat or commit `.env` or `.dev.vars`; refer to variables by name. Every
  variable the code reads goes in an example file, which `pnpm check:env` enforces.
- The design is the Rally direction in `.scratchpad/rally/` (`pnpm design` serves it at
  `http://127.0.0.1:9516/rally/`): Kanit and Manrope, orange for you and hatched ink for them,
  with the blue alternative. The site and app match it, animations included, rebuilt in CSS and
  Reanimated with reduced motion as `product.md` 5.1 says. Nothing from Matiks ships.
- The iOS simulator is "Shared iPhone 17 Pro" (`79F65AB7-1C89-46C4-8748-BA64272A6136`) and the
  Android emulator is the existing `Linework_Pixel`. Never create, erase, rename or shut down the
  simulator or uninstall another app. Maestro runs one at a time (check `pgrep -fl maestro`),
  with `--test-output-dir` under `.tmp/`.
- User-facing copy is plain, warm and precise, in sentence case, with no em dashes. Follow
  `~/.claude/writing-voice.md`. Every app string lives in `apps/app/src/copy.ts`.
- Commits are single-line plain sentences with no co-author or attribution trailer. Never push.
  Never commit `.env`, `.dev.vars` or any secret.
- Decisions that change the plan get a dated entry in `.docs/decisions.md`.
