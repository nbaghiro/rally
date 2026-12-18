# Rally

Rally is a live mental-maths duel app by GalleoApp, Inc. Two players race through the same seeded
questions in Sprint, Reach and Recall, with ghosts when the queue is thin, a daily puzzle, weekly
leagues, friends and rooms. This repo holds the Expo app (iOS, Android and the web player), the
Cloudflare Worker with its Durable Objects, the Astro site, the admin console and the shared
packages. The repo is scaffolded; the plan's milestones build the rest.

- `.docs/architecture.md`: the folder map, rules, versions, ports and brand.
- `.docs/plan.md`: the build plan on Cloudflare Durable Objects with Neon Postgres and Neon Auth,
  the schema, local development, testing and milestones.
- `.docs/product.md`: every product surface, with rules, states and data.
- `.docs/decisions.md`: Naib's decisions and the build defaults pending his confirmation.
- `.docs/concept.md`, `.docs/research.md` and `.docs/multiplayer-backends.md`: the background.
- `.scratchpad/rally/`: the approved design (site, app screens, surfaces and plan pages).

## Running it locally

Needs Node 26, pnpm 10.33 and Docker.

```sh
pnpm install
pnpm services:up       # Postgres 18 on 9502 and Mailpit on 9506
pnpm db:migrate
pnpm dev               # Worker on 9501, site on 9500, admin on 9505, fakes on 9509
pnpm app               # Metro on 9503
```

`pnpm check` runs formatting, lint, type checks, unit tests and the ports and env checks.

To view the design pages, serve the scratchpad:

```sh
cd .scratchpad && python3 -m http.server 9482 --bind 127.0.0.1
```

Then open http://127.0.0.1:9482/rally/.
