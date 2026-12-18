# Shared brief for direction pages (internal)

Each direction lives in .scratchpad/<slug>/ with two files:
- index.html: marketing site. Sections: nav, hero, how it works (3 steps: duel, see what changed, daily + league), modes (Sprint, Reach, Recall, Daily, Friend rooms), a fairness/free block (try before signing up, no paywall, nothing rated is for sale, ghosts are labelled), social proof placeholder with a visible "Sample quotes for layout, not real reviews" label, download CTA (App Store / Google Play badges drawn in HTML, plus "Play a duel in your browser"), footer (product, company, legal, © 2026).
- app.html: 7 phone frames (~375x812, rounded, status bar 9:41) on a styled canvas with captions: 1 Home/lobby, 2 Matchmaking (searching + ghost offer after 8s), 3 Live duel (Sprint: question, keypad, both progress bars, timer; or Reach), 4 Result (win/loss, rating 1412 -> 1427 style maths, per-question timing bars), 5 Daily (Reach puzzle: target + 5 tiles, share grid), 6 League (weekly league of 30, promotion zone, division name), 7 Profile/streak (streak calendar, ratings per mode Sprint/Reach/Recall + overall weighted, recent duels).
- Small top bar on both pages: "← All directions" link to ../index.html, and a toggle Site | App screens.
- Self-contained: inline CSS and inline SVG only. Google Fonts <link> allowed. No external images, no JS frameworks (tiny vanilla JS ok).
- All illustrations/mascots drawn as inline SVG by you.
- Content follows concept.md: Sprint (first to 20, 90s, wrong answer = 1s lock), Reach (target + 5 tiles, best of 5, 40s rounds), Recall (flashed numbers, sudden death), Glicko-2 per mode starting 1200, divisions Copper/Bronze/Silver/Gold/Platinum/Diamond, weekly league of 30 with top 7 promoted, ghost duels labelled and half rating change, Pro $5.99/mo or $39.99/yr.
- Copy follows ~/.claude/writing-voice.md: plain, warm, concise, no em dashes, no slogans/punchlines/rhetorical questions, no superlatives. Interface copy says what happened and what to do next.
- Must NOT resemble Matiks: no lime-on-black, no condensed bold all-caps display type, no grid backgrounds, no purple blocky mascot, no thick-outlined sticker art.
- Believable content: varied realistic usernames, plausible numbers, real-looking arithmetic that is correct.
