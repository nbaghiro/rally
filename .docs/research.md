# Matiks research

Researched 18 December 2026. Each finding is marked **Verified** (with the source I read) or
**Inferred** (my reading of screenshots, store copy or the shape of the product, not confirmed
by Matiks). I did not sign in to the app or the web player, so nothing below comes from using
the product past its public pages.

## Summary

Matiks is a mobile and web brain-games app from Bengaluru that started as a 1v1 mental-maths
duel and has grown into four categories: Math, Memory, Puzzle and a "Classical" or Logic
category. Duels are rated with an Elo-style rating kept separately per game type, and there
are daily challenges, weekly contests, streaks, XP, ranks, a soft currency called Pies, friends
and group chat. Revenue comes from a Pro subscription and Pi bundles.

Growth has been fast in 2026: 2.2 million monthly users in September and over 5 million Play
Store downloads. The most visible weakness is onboarding: since the subscription launched in
October, recent store reviews say new players hit a paywall after a short scripted test and
cannot try the game for free.

## Company

| Fact | Status | Source |
| --- | --- | --- |
| Operated by Matiks Mental Arithmetic Private Limited, Bengaluru | Verified | [User Agreement](https://matiks.com/legal/user-agreement) |
| Founded 2024 by Sudhanshu Bhatia, Mohan Kumar and Sushant Timmapur, college friends; Bhatia has a competitive mental-maths background | Verified | [TechCrunch, 26 Oct 2026](https://techcrunch.com/2026/10/26/matiks-raises-10m-to-expand-its-math-and-puzzle-gaming-platform/) |
| "World champion mental calculator" founder claim | Unverified, one secondary source and Matiks' own store copy | search summaries |
| $3.1M pre-Series A (Aug 2025, Tanglin) then $10M pre-Series A led by General Catalyst (Oct 2026), over $13.5M total | Verified | TechCrunch; [Entrackr](https://entrackr.com/snippets/matiks-raises-31-mn-in-pre-series-a-round-led-by-tanglin-ventures-9757041) |
| 41 full-time staff | Verified | TechCrunch |
| Daily users rose from 22,000 early in 2026 to over 300,000 by September; 2.2M MAU in September | Verified (company figures quoted by TechCrunch) | TechCrunch |
| Most players in India; traction in the US, South Korea and Japan; Korean and Japanese localisation planned | Verified | TechCrunch |
| Sister apps: Snac (daily brain workout) and Jelo (make and play AI games) | Verified | [App Store listing](https://apps.apple.com/app/id6738620563) |

## Platforms and store numbers

| Fact | Status | Source |
| --- | --- | --- |
| iOS and iPadOS (16.4+), Android, Windows, and a browser player ("Play on Desktop", "Play on browser") | Verified | App Store, [Google Play](https://play.google.com/store/apps/details?id=com.matiks.app), matiks.com |
| App Store: 4.6 from 581 ratings, 13+ age rating, 224.9 MB, English only | Verified | App Store |
| Google Play: 4.5 from about 61K reviews, 5M+ downloads, updated 15 Dec 2026 | Verified | Google Play (viewed in Chrome) |
| Android first released 19 Aug 2024; about 8M installs, about 541K MAU, about $50K+/month revenue, 100% IAP | Third-party estimates, not verified | [AppGoblin](https://appgoblin.info/apps/com.matiks.app) |
| Ships roughly weekly: 25 iOS versions between 22 Jul and 16 Dec 2026, notes like "Polished League screens and smoother matchmaking" (1.33.0, 8 Aug) | Verified | App Store version history |
| SDKs: Firebase, Amplitude, CleverTap, AppsFlyer, RevenueCat, WebEngage, Sentry, RazorPay, Shopify; Google, Meta and Snap ad SDKs present though no ads are shown | Third-party scan, not verified | AppGoblin |

## How it works

### Categories and modes

- **Four categories: Math, Memory, Puzzle, Classical.** The site says each mode targets "Math,
  Memory, Puzzle and Strategy"; the Fair Play policy names the categories Math, Memory, Puzzle
  and Classical; TechCrunch says Math, Puzzle, Memory and Logic. Verified
  ([matiks.com](https://matiks.com), [Fair Play](https://matiks.com/legal/fair-play)).
- **Formats: 1v1 Duels, Daily Challenges and Weekly Contests.** Named contests are "80 in 8",
  "Survival Saturday" and "Sumday Showdown". Verified (User Agreement §1, Fair Play).
  "80 in 8" very likely mirrors the trading-firm screening test of 80 arithmetic questions in 8
  minutes. Inferred from the name.
- **Named game types seen in reviews and screenshots:** Sprint Duels, Mind Snap duels, Flash
  Anzan (abacus-style flashed number sums), cross-maths puzzles, and a duel called Dots.
  Verified as names; rules inferred.
- **Bots for practice, then real players.** Verified (TechCrunch).

### The duels

- **Sprint-style arithmetic duel.** A Play Store screenshot shows a stacked addition problem
  (30 + 42 + 44), a number pad and an "Enter answer" field, with both players' avatars at the
  top. Inferred mechanics: both players get the same stream of questions; first correct answer
  or most correct answers in a fixed time wins.
- **"Dots" path duel (the one in the website hero).** A 3x3 grid alternates numbers and
  operators. One tile is marked START and another END, and a TARGET GOAL (6 in the hero) sits
  above. The player traces a path from start to end so the expression equals the target, with
  CLEAR, undo and redo below and a running score for each player. Grid and labels verified
  from the hero image; rules inferred.
- **Ratings are Elo-style and kept per game type** ("Elo-style or per-puzzle skill rating").
  Verified (User Agreement §1). A profile screenshot shows four separate ratings (around 1300
  to 2500) and a rank title ("MASTER"). One App Store reviewer complains that a rating in one
  game (Mind Snap) does not mean the same strength in another (Flash Anzan). Verified (App Store
  review by jaspermpb).
- **Matchmaking** is skill-based; "matchmaking" is listed as a use of rating data. Verified
  ([Privacy Policy](https://matiks.com/legal/privacy-policy) §2). The exact window and wait
  times are not published.
- **Leagues exist** ("Polished League screens", v1.33.0). Verified as a feature; structure
  (weekly tiers, promotion and relegation) is not published. Inferred to be weekly XP or rating
  leagues similar to Duolingo.
- **Anti-cheat:** server-side plausibility checks on solve times, statistical analysis for
  automation and collusion, device signals for multi-accounting, player reports, human review
  for bans, and appeals. Banned: calculators, solvers, sandbagging, boosting. Verified (Fair
  Play §5).

### Progression and retention

- **Streaks, XP, Ranks and Pies** are core terms. Verified (User Agreement §1). The site frames
  streaks as "consistency in play" rather than reminders. Verified (matiks.com).
- **Pies are earned** from streak milestones, rank achievements, quests, contests and referrals,
  and can be bought. Pies can be spent to skip challenges, protect a streak and boost XP.
  Verified (User Agreement §5, TechCrunch). No loot boxes. Verified.
- **Quests and challenges** earn points and unlock new games. Verified (TechCrunch).
- **Home-screen widgets** for iOS. Verified (v1.54.0 note).
- **Physical prizes** in events: one reviewer says a World Cup event jersey never arrived.
  Verified as a review claim only.

### Social

- Friends, groups, feed posts, messages and group chat. Verified (User Agreement §1 and
  Privacy Policy §2). Profile screenshots show "Add more friends".
- Challenge a friend or play random players worldwide; invite links. Verified (Play listing,
  Play review mentioning an invite link).

### Monetisation

- **Matiks Pro** subscription, tested from October 2026: game analysis, post-duel review, tips
  and tricks, practice, streak tools. Verified (TechCrunch, Launchbase).
- **App Store prices (US):** Pro monthly $19.99, quarterly $50.00, yearly $47.99 to $59.99
  (several SKUs, likely price tests); Pi bundles $2, $5, $10, $15. Verified (App Store IAP list).
  A Play reviewer reports being asked for about $7 after one minute. Verified as a review claim.
- **Paywall on onboarding.** Three Play reviews dated 16 and 17 December 2026 and one App Store
  review say that after a short "brain rot" test they are shown subscription plans with no free
  way in. The developer replies by asking them to email support. Verified (store reviews). This
  is a recent change, so ratings may fall; worth watching.
- **No ads shown.** Verified (TechCrunch reviewer; AppGoblin shows 0% ad revenue).

### Onboarding

- Sign-up, onboarding questions, a short scored test with a "brain rot score", then plan
  selection. Verified from reviews; I did not go through it.
- Privacy Policy mentions an "18+ gate" while the User Agreement sets a minimum age of 13 with
  parental consent for minors. Verified; the two documents disagree.

### Data they collect

Username, email, date of birth, display name, avatar, friends and groups, ratings, solve times,
duel history, streaks, Pies, device identifiers, IP, analytics events, and purchase records.
Device permissions: network, wake lock, optional biometrics, camera, microphone and photos.
Play's data-safety label says location may be shared with third parties. Verified (Privacy
Policy §2 and §8, Play data safety).

## Marketing

- **matiks.com** is one scrolling page: the hero ("Turn screen time into smart time"), four
  short sections (thinking is a sport, streaks, progress, game modes), a live total-users counter,
  and a download CTA with "Play on browser". Illustrations are thick-outlined stickers (trophy
  with a #1 foam finger, isometric mode blocks). Verified (viewed in Chrome).
- **Blog** at blogs.matiks.com: ten posts from Sept to Oct 2025, mostly on doomscrolling, digital
  detox and why mental maths helps in daily life. The positioning is "healthy screen time".
  Verified.
- **Store copy** leans on "e-sport for your brain", "smart use of screen time" and helping people
  with maths anxiety. Verified (Play description).

## Review themes

1. Positive: sharpens speed and focus, useful for quant-interview and aptitude test practice,
   competitive play is more engaging than solo brain games.
2. Negative, recent: forced subscription after onboarding, no free trial, "brain rot score"
   read as a scare tactic.
3. Negative: ratings across game types are not comparable.
4. Negative: event prizes not delivered; a phishing email sent to a user's account address
   (Matiks says it did not send it).

I found no Reddit threads or YouTube reviews through search. That may be a gap in my search
rather than an absence of coverage.

## Competitors

| Product | What it is | Relevance |
| --- | --- | --- |
| [Lumosity](https://apps.apple.com/app/id577232024), Elevate, Peak | Solo brain-training subscriptions with daily workouts | The category Matiks positions against ("most brain training apps make you train alone"). Large, mature, no live play. |
| Zetamac (web) | Free 120-second arithmetic drill, a standard for quant-interview prep | The habit Matiks' "80 in 8" contest targets. Not verified in this session. |
| [Moshe: Brain Duels](https://apps.apple.com/app/moshe/id6764676530) | iOS, real-time 1v1, Elo per skill mode | Closest clone of the Matiks model. |
| [Math Duel](https://play.google.com/store/apps/details?id=com.mathduel.app) / QuickMaths / MathsArena | Small indie 1v1 maths apps with Elo and leaderboards, most released in 2026 | Shows the format is being copied quickly; none appear to have scale. |
| Crossmath and NYT Games | Daily solo puzzles | Listed by Play as similar; the daily-puzzle habit Matiks also chases. |

## What I could not verify

- Exact duel rules: question count, time limits, scoring, tie-breaks and how "Dots" is scored.
- League structure, rank thresholds and rating starting values.
- What is free versus Pro inside the app today, and the trial terms.
- Reddit and YouTube sentiment.
- The "world champion" claim about the founder.
- Web player behaviour (requires sign-in, which I did not do).
