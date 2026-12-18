# duels-tmp

Exploration for a live mental-maths duel app, a product in the space Matiks occupies. Nothing here is built yet beyond research, a concept and design directions.

- `.docs/research.md`: how Matiks works, with sources, marked verified or inferred.
- `.docs/concept.md`: who our version is for, the core loop, what we do differently, monetisation and v1 scope.
- `.docs/product.md`: every product surface of the chosen direction, Rally, with rules, states, data, release, the data model, realtime needs and open decisions. The visual summary is `.scratchpad/rally/surfaces.html`.
- `.docs/plan.md`: the build plan: architecture on Cloudflare Durable Objects with Neon Postgres and Neon Auth, the schema, repo layout, local development, testing, milestones and risks. The visual summary is `.scratchpad/rally/plan.html`.
- `.docs/multiplayer-backends.md`: the backend comparison that led to Durable Objects.
- `.scratchpad/`: design directions (round 2: Twosum, Tenfold, Sumu; round 1 in `archive/round1/`), name options and a research summary as static pages.

To view the pages, serve the scratchpad on port 9480:

```sh
cd .scratchpad && python3 -m http.server 9480 --bind 127.0.0.1
```

Then open http://127.0.0.1:9480/.
