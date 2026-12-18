# Decisions

Naib's decisions override `plan.md`, `product.md` and everything else in the repo. Each entry is
dated. Build defaults are the plan's recommendations, used so the build can go ahead; each one
stays a default until Naib confirms or changes it here.

## 18 December 2026: architecture

1. **The live layer runs on Cloudflare Durable Objects:** one object per duel, room, matchmaking
   queue and player, with server-authoritative question generation and answer checking, and
   plain WebSockets to the clients.
2. **Data and sign-in use Neon Postgres and Neon Auth,** set up the way Cellwise, Tondo and
   Linework do it. Supabase, which `multiplayer-backends.md` recommended, is no longer part of
   the plan.
3. **The data model is minimal:** single-word table names, facts and events stored, and anything
   that can be computed from them left out of the tables.

## Build defaults, pending Naib's confirmation

These are the recommendations from `plan.md`'s open decisions. The build follows them until Naib
decides otherwise.

1. **League tiers and rating divisions** (default, pending confirmation). The metals stay with
   rating divisions, and weekly leagues get their own names. The design's "Gold league" copy
   changes to match.
2. **Overall rating** (default, pending confirmation). The fixed 50/30/20 weighting. It is
   computed, not stored, so changing the weights later costs nothing.
3. **Rated friend duels** (default, pending confirmation). Allowed, with a limit of 3 rated games
   per pair per day, enforced by a query over `seats`.
4. **Under-13 players** (default, pending confirmation). Blocked at launch. School accounts come
   later with their own legal work.
5. **Pricing** (default, pending confirmation). Regional prices from day one through the store
   tiers, the yearly plan shown first, and the 7-day trial. The $5.99 and $39.99 figures in
   `product.md` stay working prices until set.
6. **Day boundaries** (default, pending confirmation). Local midnight for the daily and streaks;
   `days` stores the player's local date.
7. **Launch region** (default, pending confirmation). Neon in AWS us-east-2, as in Cellwise and
   Linework, unless the launch markets India first.
8. **Orange as brand and "you"** (default, pending confirmation). Kept, with the blue
   alternative in Settings. The colour tokens in `packages/brand/src/tokens.ts` follow this.
9. **Name** (default, pending confirmation). Rally, with `rally.app` as the site address, the
   bundle id and Android package `app.rally.duels`, and the scheme `rally`. Each is one setting
   (`SITE_URL`, `PUBLIC_SITE_URL`, `EXPO_PUBLIC_SITE_URL` and `RALLY_APP_ID`), so the trademark
   and store-name check can change them without code changes.
10. **Apple sign-in method** (default, pending confirmation). Native if the M0 prototype passes;
    otherwise the web redirect with the handoff, as for Google.
11. **Web player technology** (default, pending confirmation). The Expo web export under `/play`,
    with a small renderer over the rules package as the fallback if the bundle is too heavy.
12. **Email code wording** (default, pending confirmation). The copy follows whatever expiry and
    attempt limits Neon enforces, rather than Rally running its own codes.

## 18 December 2026: build notes from the scaffold

These are choices made while setting up the repo. They don't change the plan.

- **The fakes server is its own app,** `apps/fakes`, a small Hono server on Node at 9509. It
  holds the Apple and Google stand-in pages, the RevenueCat webhook sender and the Expo push
  sink. Keeping it out of the Worker keeps it out of the deployed bundle. The Worker's stand-in
  Neon Auth (`/fake/neon`) stays inside the Worker, as `plan.md` describes.
- **Docker uses its default bridge network.** On this machine Docker's address pools are used up
  by other projects' networks, so Compose couldn't create a `rally_default` network. Both
  services use `network_mode: bridge` and are reached only through their published ports.
- **`local.yaml`'s project label is `duels-tmp`,** the folder's name, because the dev proxy's
  scoped sync needs it to match. The hostnames are still `rally`, `api.rally`, `admin.rally` and
  `mail.rally`. A full sync currently stops on a conflict between two other repos
  (`parley` and `parley-cleanup`), so this repo was synced with `--project duels-tmp`.
- **The Worker's Hyperdrive id in `wrangler.jsonc` is all zeros.** `wrangler dev` uses the
  `localConnectionString` instead; the real id is set at deploy and goes into `setup.md`.
- **The blue alternative is `#1F5BFF`** (deep `#1546D6`, tint `#DDE6FF`). Neither the design nor
  `product.md` gives a value. It keeps at least 3:1 against white for large type and stays apart
  from the hatched ink in lightness, which `tokens.test.ts` checks for both palettes.
- **Fonts are committed as static TTFs** in `packages/brand/fonts`: Kanit's five italic weights
  from Google Fonts, and Manrope cut at 400 to 800 from the variable font by
  `instance-fonts.py`. `pnpm brand` copies them to the app and the site. JetBrains Mono, which the
  design uses for small labels, isn't embedded yet.
- **Wrangler's usage metrics are off** (`send_metrics: false`), so local development sends
  nothing to Cloudflare.
- **The site's dev script passes `--ignore-lock`.** Astro 7 moves `astro dev` into the background
  when it detects an agent, which would make `pnpm dev` think the site had stopped. With the flag
  it stays in the foreground; `strictPort` still refuses a second server on 9500.
