# Rally: product surfaces

This document lists every surface in the final version of Rally and describes how each one
works, so the build can be planned from it. It builds on `research.md` (how Matiks works) and
`concept.md` (who we're building for and why), and it follows the Rally design on the
scratchpad: the marketing site and seven app screens in `.scratchpad/rally/`. A visual
summary is in `.scratchpad/rally/surfaces.html`.

Rally is the working name taken from the chosen design direction. Nothing here is built yet.

## How to read this

Each surface has a release and a source label.

- **v1** is the launch on iOS, Android and the web first duel. **v1.1** follows within a few
  months of launch. **Later** is planned but not scheduled.
- **Matiks, verified** marks a fact taken from `research.md`, where it has a source.
  **Matiks, inferred** marks my reading of screenshots or store copy. **Ours** marks a design
  decision made for Rally. Most rules below are ours: Matiks does not publish its duel rules,
  timings or league structure, so none of the numbers here are copied from it.

For each surface I cover the purpose, what the player sees, the rules, the states (empty,
loading, error, offline), the data it needs and the edge cases. Short surfaces combine some of
these.

## Principles that apply everywhere

These come from `concept.md` and settle many smaller questions below.

1. **The server owns the game.** It holds the clock, the question stream, scores, results and
   ratings. The client renders, takes input and checks answers locally only to give instant
   feedback. Every claim the client sends is checked.
2. **Nothing that affects a rating is for sale**, and neither are streak freezes, boosts or
   skips. Pro sells history, analysis, practice plans, the daily archive, bigger rooms and
   themes.
3. **Opponents are always labelled.** A live player, a ghost (a recorded run by a real player)
   and a pace line (a synthetic practice opponent) look different on every screen.
4. **Play first.** The first duel needs no account and no payment, on the web or in the app.
   There is no paywall in onboarding.
5. **Colour is never the only cue.** Orange is you and hatched ink is them, but every "you vs them"
   element also has a label, position or pattern.

## Surface inventory

35 surfaces in six groups. The release column is the target for the surface as a whole; some
surfaces ship a basic version in v1 and more in v1.1, which the section explains.

| # | Surface | Platforms | Release |
| --- | --- | --- | --- |
| 1.1 | Marketing site | Web | v1 |
| 1.2 | Web player | Web | v1 (guest first duel), v1.1 (full) |
| 1.3 | First run and first duel without an account | iOS, Android, web | v1 |
| 1.4 | Sign-up and sign-in | iOS, Android, web | v1 |
| 1.5 | Invites and deep links | All | v1 |
| 2.1 | Lobby | iOS, Android, web v1.1 | v1 |
| 2.2 | Matchmaking, ghosts and pace | All apps | v1 |
| 2.3 | Live duel shell | All apps | v1 |
| 2.4 | Sprint | All apps | v1 |
| 2.5 | Reach | All apps | v1 |
| 2.6 | Recall | All apps | v1 |
| 2.7 | Further modes: Estimate, Endurance, Medley | All apps | v1.1 and later |
| 2.8 | Results | All apps | v1 |
| 2.9 | Rematch | All apps | v1 |
| 2.10 | Friend duels and rooms | All apps | v1 |
| 2.11 | Daily puzzle | All apps | v1 |
| 2.12 | Weekly events | All apps | v1.1 |
| 2.13 | Practice and drills | All apps | v1 (basic), v1.1 (plans) |
| 2.14 | History and replays | All apps | v1 (history), v1.1 (replays) |
| 3.1 | Ratings and divisions | All apps | v1 |
| 3.2 | Leagues and seasons | All apps | v1 (leagues), v1.1 (seasons) |
| 3.3 | Leaderboards | All apps | v1 |
| 3.4 | Profile | All apps | v1 |
| 3.5 | Streaks and freezes | All apps | v1 |
| 3.6 | XP, levels and achievements | All apps | v1 (XP, levels), v1.1 (achievements) |
| 4.1 | Friends, follow and activity | All apps | v1 (friends, block), v1.1 (follow, activity) |
| 4.2 | Notifications: push and email | iOS, Android, email | v1 |
| 5.1 | Settings and accessibility | All apps | v1 |
| 5.2 | Age rules and parental controls | All apps | v1 (age gate), later (school accounts) |
| 5.3 | Reporting and moderation | All apps, admin | v1 |
| 5.4 | Fair play: anti-cheat and review | Server, admin | v1 |
| 5.5 | Pro and purchases | iOS, Android, web later | v1 |
| 6.1 | Store listings | App Store, Google Play | v1 |
| 6.2 | Admin and ops console | Internal web | v1 (minimum), v1.1 |
| 6.3 | Analytics | Server, all clients | v1 |

The app's tab bar, as in the Rally screens, is **Play, Daily, League, Friends, You**. Practice
and history are reached from Play and You.

---

## 1. Getting in

### 1.1 Marketing site · v1

**Purpose.** Explain the game in one screen, let people play a duel in the browser, and send
them to the stores.

**What the visitor sees.** The Rally page as designed: the hero with a live demo duel and
"Play a duel in your browser", how it works in three steps, the three modes, ratings and
leagues, fair play, pricing (Free and Pro), the download section and a footer with About, Fair
play policy, Contact, Terms, Privacy and Community rules.

**Rules.**
- The hero demo is a scripted animation, not a real match, and the footer says players and
  results on the page are examples (already in the design).
- "Play a duel in your browser" opens the web player (1.2) at `/play`.
- Store buttons use the platform: on iPhone the App Store badge comes first, on Android Google
  Play, on desktop both plus a QR code.
- Pricing shows the store price for the visitor's region when we have one, and otherwise USD.
- Legal pages (Terms, Privacy, Community rules, Fair play policy) are real pages that must exist
  before store submission. The Matiks Privacy Policy and User Agreement disagree on minimum age
  (Matiks, verified); ours state one rule in both (5.2).
- No third-party trackers or cookies. Page analytics are first-party (6.3), so no cookie banner
  is needed for analytics.

**States.** Static and cached at the edge. If the web player is down, the hero button changes
to the store buttons with "The browser duel is unavailable right now. You can play in the app."

**Data.** Prices per region (static config), store links, a build-time list of modes.

**Edge cases.** Reduced motion stops the demo duel and the marquee band (already handled in the
design). The site must work without JavaScript apart from the demo and the web player link.

**Source.** Matiks, verified: matiks.com is one scrolling page with a download CTA and "Play on
browser", and a blog about screen time. Ours: everything else. A blog is later.

### 1.2 Web player · v1 guest duel, v1.1 full

**Purpose.** In v1, let a visitor play one complete ghost duel in the browser with no account.
In v1.1, let signed-in players use most of the app on the web, which also serves classrooms on
laptops.

**What the player sees (v1).** The duel screen at desktop and mobile web sizes, keyboard input
(digits, backspace, minus) as well as the on-screen keypad, then the result screen with "Save
your rating", which offers the app (QR on desktop, store links on mobile) or creating an
account on the web.

**Rules (v1).**
- One Sprint ghost duel per visit is the default path. After it, the visitor can play another
  unrated ghost duel or practice, but live and rated play need an account and, in v1, the app.
- The web build shares the game code with the apps, either through React Native for Web or a
  shared TypeScript core with its own web renderer. That choice belongs to the build plan.
- Paste is blocked in the answer field and only digit, minus and backspace keys are read.

**Rules (v1.1).** Signed-in players get Lobby, Matchmaking, Duel, Results, Daily, League,
Profile and Rooms on the web. Rated play on the web uses the same checks as the apps plus
stricter timing thresholds, because a browser cannot attest to an unmodified client (5.4).

**States.** Loading shows the keypad skeleton. If the socket cannot connect, "We couldn't reach
the game server. Check your connection and try again." Offline: practice still runs, because
questions are generated on the device (2.13).

**Data.** A guest ID stored in local storage, the guest's results (uploaded with the guest ID so
they can be merged into an account), ghost runs.

**Edge cases.** Private browsing loses the guest ID when the window closes, so the result is
lost unless the visitor creates an account first. Several tabs open: only the most recent tab
can play; older tabs show "Rally is open in another tab."

**Source.** Matiks, verified: a browser player exists and requires sign-in (I did not use it).
Ours: no sign-in for the first duel.

### 1.3 First run and first duel without an account · v1

**Purpose.** Get a new player into a real duel within a few seconds of opening the app, then
offer an account once they have something to save.

**What the player sees.**
1. One welcome screen: the logo, "Race a real player through the same sums", **Play a duel**,
   and a quieter "I have an account".
2. A three-second hint over the keypad on the first question: "Type the answer. It submits when
   it's right."
3. A Sprint ghost duel, labelled as a ghost on the matchmaking plate and the scoreboard.
4. The result screen, with **Save your rating** (opens 1.4) and **Not now**.

**Rules.**
- No questions, quiz, scored test or paywall before the first duel. Matiks shows a short scored
  test and then subscription plans with no free way in (Matiks, verified from store reviews,
  December 2026). We don't do either.
- The first duel uses a fixed beginner question mix (the band below 1200, see 2.4) and a ghost
  from a player rated 1000 to 1150, so a new player has a fair chance of winning.
- If the player creates an account, the first duel counts as their first rated Sprint game at
  ghost weight (half the rating change, 3.1). This gives the result screen something true to
  say: "Save your rating."
- A guest can keep playing unrated ghost duels and practice. Live opponents, rated play,
  friends, rooms, leagues and streaks need an account. The Save prompt appears on every guest
  result screen but never blocks play.
- Push permission is not requested here (4.2).

**States.** If no ghost is available for the beginner band (only possible before launch data
exists), use a pace line (2.2) and label it as practice. Offline: "You're offline. You can
practise until you're connected again." with a Practice button.

**Data.** Guest ID on the device, the ghost pool, the beginner question bands.

**Edge cases.** The app is deleted and reinstalled before an account is made: guest data is
gone, which the Save prompt says ("Your results stay on this device until you save them").
Under-13 players are not asked their age until account creation (5.2).

**Source.** Matiks, verified: sign-up, onboarding questions, a scored test and then plan
selection. Ours: everything above.

### 1.4 Sign-up and sign-in · v1

**Purpose.** Create an account with as little typing as possible, and sign in on a new device.

**What the player sees.** A sheet with Sign in with Apple (iOS and web), Sign in with Google,
and Continue with email. Then date of birth (month and year), then a username with a suggestion
already filled in.

**Rules.**
- Email sign-in sends a magic link and a six-digit code in the same email, because links often
  open in the wrong browser or app. Codes expire after 15 minutes, five attempts per code.
- Usernames: 3 to 20 characters, lower-case letters, digits, dot and underscore, unique without
  regard to case, checked against a blocklist and reserved words (rally, admin, support and
  similar). One change every 30 days; an old name is held for 30 days before anyone else can
  take it.
- Date of birth is asked in a neutral way (month and year pickers, no default to an adult year).
  Under 13 cannot create an account (5.2). The answer is stored as year and month only.
- A guest's unrated results, XP and practice stats merge into the new account. If the guest
  signs in to an existing account instead, XP and practice stats merge, but the guest's first
  duel does not change that account's rating.
- Several sign-in methods can be linked to one account in Settings. Sign in with Apple's private
  relay email is accepted as the account email.
- Sessions use a short-lived access token and a per-device refresh token. Settings lists signed
  in devices (v1.1) and can sign out of all of them.

**States.** Errors say what happened and what to do: "That code has expired. We've sent a new
one." "That username is taken. Try amara_o2 or choose another." Offline: the sheet explains
that signing in needs a connection and the guest result is kept on the device.

**Data.** Player, auth identities, birth year and month, country (from the store region or IP
at sign-up, editable later, 3.3), sessions.

**Edge cases.** The same Apple or Google identity already belongs to another account: offer to
sign in to it instead. Email typo: the code screen has "Change email". A player who fails the age
gate cannot retry on that device; a flag is kept on the device to stop immediate re-entry.

**Source.** Matiks, verified: collects username, email, date of birth, display name and avatar.
Ours: sign-in methods and rules.

### 1.5 Invites and deep links · v1

**Purpose.** Let a link or code take someone straight into a room, a friend request or a
challenge, on any device.

**Link formats.** `rally.app` stands in for the real domain, which depends on the name check
(open decision 9).

- `rally.app/r/KQ7M2P`: join room KQ7M2P (2.10).
- `rally.app/u/amara_o`: profile, with Add friend and Challenge.
- `rally.app/d/214`: daily number 214 (share links from 2.11).
- `rally.app/play`: web player.

**Rules.**
- iOS Universal Links and Android App Links open the app when installed. Otherwise the link
  opens a small web page with the room code in large type, the store buttons and, from v1.1,
  "Join in the browser".
- No deferred deep linking and no attribution SDK (concept decision). After installing, the
  first-run screen has "Have a room code?" so the player can type it. This costs a few taps and
  keeps fingerprinting out of the product.
- Room codes use 6 characters from a 31-character alphabet without 0, O, 1, I and L, which gives
  about 890 million codes. Codes are reused only after 7 days.
- A link to a room that has ended shows "This room has closed. Ask the host for a new code."

**Edge cases.** The player is in a duel when they tap a link: the link waits until the duel
ends. The player is a guest: room links prompt for an account, because rooms need one.

**Source.** Matiks, verified: challenge a friend, invite links. Ours: formats and rules.

---

## 2. Playing

### 2.1 Lobby · v1

**Purpose.** Show where you stand and start a duel in one tap.

**What the player sees.** As in the Rally Lobby screen: the selected mode's rating on an orange
card with the week, league tier, last change and league position; three mode tiles (Sprint,
Reach, Recall) each with its rating and division; a Rated, Unrated, Friend switch; **Play
Sprint**; the daily row underneath; then a Practice row. Banners above the card when relevant:
an incoming challenge, a running event, maintenance.

**Rules.**
- The last mode played is selected on launch.
- Rated starts matchmaking (2.2). Unrated also matches live players, in a separate queue, with no
  rating change. Friend opens the friend picker and room creation (2.10).
- Provisional ratings show "?" after the number (3.1).

**States.** Loading: card and tiles as skeletons, Play disabled. Offline: Play is replaced by
"You're offline. Practice works offline." Error loading ratings: cached values with "Updated 3
hours ago". Maintenance: Play disabled with the expected end time. Forced update: when the
server's minimum protocol version is above the client's, a full-screen "Update Rally to keep
playing" with a store button.

**Data.** Ratings per mode, league tier and position, last rating change, daily status, pending
challenges, server config (maintenance, minimum version, events).

**Source.** Ours.

### 2.2 Matchmaking, ghosts and pace · v1

**Purpose.** Find a fair opponent within a few seconds, and when there isn't one, offer a
clearly labelled alternative instead of a disguised bot.

**What the player sees.** As in the Rally Matchmaking screen: your plate slides in, the other
side stays striped, a timer counts up, and a bar shows the rating range widening. At 8 seconds a
ghost card appears ("Play priya.v's ghost. A recorded run at 1409. Counts for half the rating
change.") while the search continues. **Cancel search** at the bottom. When a match is found,
both plates are filled for 3 seconds before the countdown.

**Queues.** One queue per mode and per rated or unrated. Friend duels and rooms skip the queue.

**Range widening (ours).**

| Time searching | Range around your rating |
| --- | --- |
| 0 s | ±40 (±150 while provisional) |
| 0 to 8 s | widens by 5 per second, to ±80 |
| 8 to 26 s | widens by 15 per second, to the cap of ±350 |
| 8 s | ghost card offered; search continues |
| 30 s | if no ghost exists in range, a pace line is offered |
| 90 s | search stops: "Not many players are searching right now. Try a ghost or practise." |

Two players match when each is inside the other's current range, so a player who just joined
cannot be pulled far from their rating by someone who has waited a long time. Among candidates,
the server picks the closest rating, then the longest wait, then the same region (lowest
expected round-trip time).

**Pairing exclusions.** Blocked pairs never match. The same pair cannot meet in rated play more
than 3 times in 24 hours, counting rematches and friend duels (anti-boosting, 5.4). Players on a
fair-play hold are matched only with each other or with ghosts (5.4).

**Ghosts (ours).** A ghost is a recorded run by a real player in the same mode, played back
answer by answer on the same question stream it was recorded on.
- Eligible runs: from accounts with at least 10 rated games in that mode, not provisional, no
  open fair-play case, a normally finished match, recorded in the last 90 days.
- A run is served at most 50 times, never to the player who recorded it, never to their friends,
  and never twice to the same player.
- Selection: the eligible run nearest your rating within ±100, preferring recent runs. The
  ghost's rating is the recorded player's rating at the time.
- A rated ghost duel applies half the normal rating change to you and nothing to the recorded
  player (3.1). It earns half XP.
- Ghosts are labelled "Ghost" on the plate, the scoreboard, the result screen, history and the
  profile's recent list (the Rally screens show the dashed GHOST tag).
- Runs from a player later confirmed as cheating are removed from the pool, and the rating
  changes from duels against them are reversed (5.4).

**Pace line (ours).** For when no ghost is in range, mainly before launch and at the far ends of
the rating range. A pace line is synthetic: each answer time is drawn from the median and spread
of verified answer times for that question type at your rating. It is labelled "Pace", is always
unrated and gives practice XP only.

**Cancel.** Cancel is free while searching. Leaving during the 3-second reveal after a match is
found counts as an abort (2.3).

**States.** Connection lost while searching: the search ends and the lobby says "You lost
connection, so the search stopped." The app goes to the background: the search ends after 10
seconds, because the player cannot answer a match-found prompt reliably.

**Data.** Queue entries in memory (Redis): player, mode, rated flag, rating, deviation, joined
at, region, blocked list. Ghost pool index by mode and rating.

**Realtime.** Match found must reach both players within 500 ms. The search timer is local; the
range shown is computed locally from the same rule.

**Source.** Matiks, verified: skill-based matchmaking, and bots for practice before real
players. Ours: everything above, including using labelled ghosts and pace lines in place of
unlabelled bots.

### 2.3 Live duel shell · v1

**Purpose.** The parts every duel mode shares: the countdown, the scoreboard, input, the clock,
disconnects, resign and the fair-play signals collected during play.

**What the player sees.** As in the Rally Live duel screen: mode and rated label, timer and
Resign at the top; a time bar; the split scoreboard, orange for you on the left and hatched ink for
them on the right, with names and ratings; two lanes of 20 slanted bars (Sprint); a combo pill and
your last answer with its time; the question; the answer field; the keypad.

**Countdown and clock.** The server sends a start time 3 seconds ahead. Clients sync their
clocks to the server (a few pings at connect, keeping the median offset) and show 3, 2, 1
against that start time, so both players start within about 30 ms of each other. The server
ends the match; the client's timer is a display.

**Input.**
- A custom keypad, not the system keyboard: digits, minus (shown only in modes and bands where
  negative answers occur) and backspace. Keys respond on touch-down with a short haptic.
- There is no enter key in Sprint and Recall. The answer submits as soon as it is right.
- **How auto-submit works.** The client receives each question with its answer, checks the
  typed digits locally and submits as soon as they match. This gives instant feedback without
  waiting for the network. Sending the answer costs nothing in fairness: any program can solve
  47 × 6 instantly, so a hidden answer would not stop a cheating client. Fair play relies on
  timing checks on the server (5.4), which re-checks every submitted answer.
- **When an answer is wrong.** An answer is wrong when the typed number has as many digits as
  the correct answer (and the same sign) but a different value. Backspace is allowed until then.
  This tells the player the length of the answer, which we accept as a small hint.
- Hardware keyboards (web, iPad) can type digits, minus and backspace. Paste is ignored.

**Wrong-answer lock.** A wrong answer clears the field, resets the combo and locks the keypad
for 1 second, shown as "Locked for 1 second" under the field (as designed).

**Combos.** The pill counts correct answers in a row. Combos never change the score or the
winner. They feed the "best combo" stat and some achievements.

**Disconnects (ours).**
- Clients send a heartbeat every second. The server marks a player disconnected after 3 seconds
  of silence and tells the opponent ("maya_k is reconnecting").
- The match clock keeps running. A disconnected player's score is frozen; the connected player
  keeps playing.
- On reconnect, the server sends a full snapshot (scores, current question index, time left)
  and play resumes.
- More than 20 seconds disconnected in total forfeits the match: it counts as a loss for the
  disconnected player and a win for the other.
- If the server loses both players, or a match server fails, the match is void and no rating
  changes.
- Backgrounding the app on iOS or Android is treated as a disconnect, because the OS may close
  the socket. A phone call is treated the same way. The opponent's view is the same.

**Aborts.** Leaving during the reveal or the countdown, or disconnecting before your first
answer and not returning within 10 seconds, aborts the match with no rating change for either
player. Each player can abort twice in 24 hours with no penalty; the third abort counts as a
loss, and repeated aborts add a 5-minute queue cooldown. This stops players dodging stronger
opponents after seeing them on the reveal.

**Resign.** Resign asks for a hold of 1 second on the button to confirm. It counts as a loss
with the full rating change, and the opponent sees "maya_k resigned".

**Fair-play signals collected (ours).** Per answer: client elapsed time from the question
appearing, server receive time, inter-key intervals, wrong attempts. Per match: focus and
background events, round-trip times, app version, device integrity verdict (App Attest on iOS,
Play Integrity on Android; none on the web). These feed 5.4. The client does not capture the
screen or any other app's data.

**Latency rule for races.** Where the first to finish wins (reaching 20 in Sprint, first exact
answer in Reach), the server uses its own receive time. When two finishes arrive within 250 ms
of each other, the server compares client-reported elapsed times instead, accepting a client
time only if it is consistent with the server's view of that player (no earlier than the server
receive time minus the measured round-trip time and 50 ms). This limits the advantage of a
faster connection without trusting the client blindly.

**States.** Before the countdown: "Connecting" with the plates. Reconnecting: a strip above the
scoreboard, input disabled. Server error mid-match: "This match was cancelled because of a
problem on our side. Your rating hasn't changed."

**Data.** Match state in memory on the match server: seed, generator version, both players'
question index, score, lock state, timestamps. At the end, the match record and an append-only
log of answers and keystrokes (6.3, 5.4).

**Realtime.** WebSocket per player to the match server. Opponent progress relayed within 150 ms
median and 300 ms p95. Answer acknowledgement within 250 ms p95 (feedback is already shown
locally). Clock offset within 30 ms.

**Source.** Matiks, inferred: both players get the same questions and see each other's progress.
Matiks, verified: server-side plausibility checks on solve times. Ours: everything else.

### 2.4 Sprint · v1

**Purpose.** The main mode: a speed race through the same arithmetic questions.

**Rules (ours).**
- 90 seconds. The first player to 20 correct answers wins.
- If time runs out, the higher count wins. Equal counts: the player who reached that count first
  wins. Both on zero: a draw (scored 0.5 each).
- Both players get the same question stream in the same order and move through it
  independently, so a player who is ahead sees later questions.
- A wrong answer locks the keypad for 1 second and the question stays. After three wrong
  answers on one question, the correct answer is shown for 1 second and the next question
  appears; the question counts as missed.
- The score is the number of correct answers. Accuracy, average time and best combo are shown
  but do not decide the result.

**Question generation (ours).**
- A seeded generator produces the stream. The seed and the generator version are stored with
  the match, so the stream can be rebuilt for results, replays and ghosts. The generator lives
  in a shared TypeScript package used by the server and the clients (clients use it for practice
  and replays).
- Each question comes from a **template**, such as `add 2d+2d carry`, `mul 2d×1d` or
  `div 3d÷1d exact`. Templates are the unit for difficulty, drills and weak-spot stats (2.13).
- The mix per question is 30% addition, 25% subtraction, 25% multiplication and 20% division,
  with a template chosen from the band below.
- The band comes from the mean of the two players' ratings:

| Band | Addition and subtraction | Multiplication | Division |
| --- | --- | --- | --- |
| Below 1000 | 2d ± 1d, 2d ± 2d, mostly without carrying | tables to 10 × 10 | inverse of tables to 10 |
| 1000 to 1399 | 2d ± 2d with carrying, 3d ± 2d | tables to 12, 2d × 1d | 2d or 3d ÷ 1d, exact |
| 1400 to 1799 | 3d ± 3d | 2d × 1d, 2d × 2d up to 25, squares to 25 | 3d or 4d ÷ 1d, exact |
| 1800 and up | 3d ± 3d, 4d − 3d, negative results | 2d × 2d, 3d × 1d, squares to 30 | 4d ÷ 2d, exact |

- The first 4 questions come from one band lower as a warm-up, for both players.
- Exclusions: no × 0, × 1, + 0, ÷ 1, no repeated question in a stream, divisors from 2 up,
  subtraction results stay non-negative below 1800.
- The stream is 40 questions long, more than anyone needs in 90 seconds.

**Delivery.** The server sends the next 3 questions ahead so the next one appears without a
network wait, and sends more as the player advances.

**Edge cases.** A player reaches 20 while the other is locked: the match ends immediately.
Both reach 20 within 250 ms: decided by the latency rule in 2.3.

**Source.** Matiks, verified: a sprint-style arithmetic duel with a number pad and an answer
field, named Sprint Duels in reviews. Matiks, inferred: same stream, first or most correct wins.
Ours: all numbers and rules.

### 2.5 Reach · v1

**Purpose.** A planning mode: combine numbers to hit a target exactly.

**What the player sees.** The target in a dark card, a list of steps made so far, the number
tiles, an operator row (+, −, ×, ÷, Undo), the round score (best of five) and the opponent's
current distance from the target, as in the Rally Daily screen but with the scoreboard on top.

**Rules (ours).**
- Best of five rounds; the first to win three takes the match. Each round lasts 40 seconds,
  with a 3-second pause between rounds that shows both players' paths.
- Each round has a target and a set of tiles. Pick a tile, an operator and a second tile to
  make a new tile that replaces both. Each tile is used at most once. Undo reverses the last
  step; a Reset control clears the round.
- Results must be positive whole numbers: subtraction that would give zero or less is not
  offered, and division is only offered when it is exact.
- The round submits automatically as soon as any tile equals the target. The first exact
  answer wins the round, decided by the latency rule in 2.3.
- If nobody is exact at 40 seconds, the player whose best tile (any tile on the board at any
  point in the round, including the starting tiles) was closest to the target wins the round.
  Equal distance: whoever reached it first. Equal and simultaneous: the round is replayed with a
  new puzzle, once; after that it is a shared point.
- The opponent's current distance ("8 away") is shown live. Their tiles and path are not shown
  until the round ends.
- The match result (win or loss) is what the rating sees, not the round margin.

**Puzzle generation (ours).**
- Tiles come from a small pool (1 to 10) and a large pool (12, 15, 20, 25, 50, 75, 100).
- A solver enumerates every value reachable from the tiles (five tiles is a small search), and
  records for each value the fewest steps needed and the number of distinct solutions.
- The target is drawn from reachable values in the band's range. Difficulty rises with the
  number of steps needed and falls with the number of solutions.

| Band | Tiles | Target | Steps needed | Solutions |
| --- | --- | --- | --- | --- |
| Below 1200 | 4 small | 10 to 99 | 2 | many |
| 1200 to 1599 | 4 small, 1 large | 100 to 499 | 2 or 3 | at least 5 |
| 1600 and up | 3 small, 2 large | 100 to 999 | 3 or 4 | 1 to 5 |

- Puzzles are generated offline into a pool tagged by band and difficulty, so the server never
  searches during a match. Every puzzle in the pool is checked solvable.

**Edge cases.** A player makes the target with their very first step at round start: allowed, it
is a fast win. A player disconnects mid-round: their best tile so far still counts at timeout.

**Source.** Matiks, verified: a "Dots" path duel to a target goal, and cross-maths puzzles.
Our Reach is a different, public-domain number-puzzle format (Countdown, 24) with our own
presentation and rules, as the concept says.

### 2.6 Recall · v1

**Purpose.** A memory mode: hold a running sum while numbers flash past.

**What the player sees.** A large number area where numbers appear one at a time, the round
number, both players' survival markers, then the answer field and keypad after the last number.

**Rules (ours).**
- Each round shows a sequence of numbers one at a time. After the last one, both players type
  the sum. The answer submits when correct, and is wrong when it reaches the right number of
  digits with a different value (as in 2.3). There is one try per round.
- Both players see the same sequence at the same moment.
- The answer window is 8 seconds after the last number. No answer is a miss.
- One player right and the other wrong or out of time: the right player wins the match.
- Both right: next round, one number longer and 8% faster per number.
- Both wrong: the round is replayed at the same length with a new sequence. Two double misses in
  a row end the match, and the player with the lower total answer time across rounds both
  answered correctly wins. If that is equal, it is a draw.
- After 20 rounds the match ends on total answer time the same way.

**Sequence generation (ours).**

| Band | Starting length | Numbers | First flash time | Floor |
| --- | --- | --- | --- | --- |
| Below 1100 | 3 | 1 to 9 | 900 ms | 400 ms |
| 1100 to 1499 | 4 | 1 to 9 and 10 to 30 | 800 ms | 330 ms |
| 1500 to 1799 | 4 | 10 to 99 | 750 ms | 280 ms |
| 1800 and up | 5 | 10 to 99, some 100 to 199 | 700 ms | 250 ms |

Each number is followed by a 100 ms blank, so repeated numbers are visible as two flashes. Two
identical numbers in a row are allowed but rare.

**Delivery.** The whole sequence is sent before the round with a server start time, and the
client schedules the flashes against its synced clock. Sending numbers one by one would let
network jitter change flash timing, and would not stop a modified client from summing anyway.

**Realtime.** Flash start within ±50 ms between the two players.

**Edge cases.** Reduced motion keeps the flashes (they are the game) but drops the slide and blur
effects. A player who backgrounds the app during a sequence misses that round.

**Source.** Matiks, verified: a Flash Anzan game type (abacus-style flashed sums). Ours: the
sudden-death format and all numbers.

### 2.7 Further modes · v1.1 and later

These are worth having after launch. Each is defined well enough to estimate.

**Estimate · v1.1, own rating.** For quant and consulting interview practice. Ten questions such
as 38 × 47, 15% of 640 or 7,350 ÷ 29, 6 seconds each, typed with an enter key (exact answers
are not expected). Points per question: 3 within 2% of the true value, 2 within 5%, 1 within
10%. Higher total wins; equal totals go to the lower total time. Same seeded generator approach
as Sprint, with templates for multiplication, division, percentages and square roots.

**Endurance · v1.1, unrated.** A solo timed set of 80 questions in 8 minutes, the format some
trading firms use to screen candidates. Skip is allowed (with a 2-second cost). Scored as
correct answers and shown as a percentile among players of a similar rating. Used in practice
and as a weekly event format (2.12). Not a duel, so it has no Glicko rating.

**Medley · later, events only.** One round each of Sprint (first to 7), Reach (one round) and
Recall (to the first miss). Two of three wins. Used for events and rooms, unrated.

**Not planned:** grid path puzzles like Matiks' Dots, logic and strategy games. They would take
the product away from arithmetic speed, which is the core of the concept.

**Source.** Matiks, verified: "80 in 8" is a named contest. Ours: Endurance is our own version of
a public interview format; the rules above are ours.

### 2.8 Results · v1

**Purpose.** Show who won, exactly how the rating changed and why, and where your time went.

**What the player sees.** As in the Rally Result screen: "You won" or "You lost", the score
(20–16), the rating change in large type with before and after, a row with Opponent, Expected,
Result and Deviation before and after; a chart of seconds per question for both players with
slow questions marked; Accuracy, Average and Best combo; one drill card for the slowest
question type ("Slowest: two-digit × one-digit, 2.6s against your usual 1.8s. 2 min drill");
**Rematch** and **New opponent**. Below the fold: XP and league points earned, streak status,
and share.

**Mode-specific content.** Reach shows the five rounds with both players' paths and times. Recall
shows the round reached, the sequence for each round and both players' answer times.

**Rules (ours).**
- Ratings are computed on the server when the match ends and arrive with the result.
- Tapping the rating row opens "How this was calculated": your rating and deviation, the
  opponent's, the expected score, the result, the change, and a plain explanation of Glicko-2
  (3.1). Ghost duels show "Half change: ghost duel".
- "Your usual" for a template is your median time over the last 50 answers of that template in
  rated duels. The slowest-template card needs at least 15 earlier answers for that template; it
  is hidden otherwise.
- Free players see the full result screen for every duel. Pro adds a trend link from each stat
  into history (2.14).
- Share creates an image card (result, score, rating change, mode) with no opponent username
  unless the opponent is a friend.

**States.** Waiting for the rating (rare, over 1 second): the change shows a placeholder.
Voided match: "This match was cancelled. Your rating hasn't changed." Fair-play adjustment later:
the history entry is updated and the player gets a notification (5.4).

**Data.** Match record, both players' answer logs, rating changes, template stats for the
player.

**Source.** Matiks, verified: Pro includes post-duel review and game analysis. Ours: the free
result screen with timing and rating maths.

### 2.9 Rematch · v1

**Rules (ours).**
- Rematch is available for 15 seconds after the result appears. When one player taps it, the
  other sees "maya_k wants a rematch" on their button. When both have tapped, a new match starts
  in the same mode and rated setting, with a new seed.
- The 3-games-in-24-hours limit for rated play between a pair (2.2) applies. When it is reached,
  the rematch is offered as unrated with a note: "Rated rematches with maya_k are paused until
  tomorrow."
- If the other player leaves the result screen, Rematch changes to New opponent.
- No rematch for ghost or pace duels; "Play again" starts a new search.

**Realtime.** Rematch state is relayed within 500 ms over the match socket, which stays open for
the 15 seconds.

### 2.10 Friend duels and rooms · v1

**Purpose.** Play people you know: one friend directly, or a group in a room with a code.

**What the player sees.** From Friend in the lobby or a friend's profile: pick a mode and send a
challenge. For a room: a room screen with the code in large type (K Q 7 M 2 P), a share button,
the player list with ready markers, and the host's settings.

**Challenges.** A challenge is delivered in the app and by push (4.2) and expires after 60
seconds. Accepting opens the match directly. A player can have one outgoing challenge at a
time. Players can choose who may challenge them: everyone, friends, or nobody (5.1).

**Rooms (ours).**
- The host picks the mode, length (Sprint: first to 10, 20 or 30, or 60, 90 or 120 seconds;
  Reach: best of 3, 5 or 7; Recall: standard), difficulty (automatic from the players' mean
  rating, or a fixed band), and rated or unrated.
- Size: up to 4 players when the host is on Free, up to 8 when the host has Pro. Custom
  question types (for example multiplication tables only) are a Pro setting.
- Rated is only allowed with exactly 2 players in v1, and counts toward the pair limit. Rooms of
  3 to 8 are unrated. Rating multi-player matches (as weighted pairwise games) is later.
- Multi-player Sprint: everyone on the same stream, one lane per player, first to the target
  wins, the rest ranked by count. Reach: the first exact answer takes the round point. Recall:
  elimination, last player standing.
- The room stays open after a match for "Play again". It closes after 30 minutes with no match,
  or when the host closes it. If the host leaves, the longest-present player becomes host.
- Persistent rooms with a leaderboard across sessions (for a class or an office) are later, as
  part of the Teams plan.

**States.** Code not found: "No room with that code. Check the letters or ask the host for a new
one." Room full: "This room is full (4 players)." Offline: the room screen shows the code but
cannot start.

**Data.** Room: code, host, settings, members, state, expiry.

**Realtime.** Room presence and ready state within 500 ms. Matches use the same match servers as
public duels.

**Source.** Matiks, verified: challenge a friend, invite links, groups. Ours: the room rules.

### 2.11 Daily puzzle · v1

**Purpose.** One shared puzzle a day, which gives a reason to open the app and something to
share.

**What the player sees.** As in the Rally Daily screen: "Daily No. 214", the date, a timer, the
target in a hatched ink card, the steps so far, the tiles and operators. After solving: the result,
the five-a-day Sprint set, a percentile among today's players, friends' results and Share.

**Rules (ours).**
- The daily is one Reach puzzle with a unique shortest solution, plus "five a day": five
  Sprint questions, timed, the same for everyone.
- The day changes at local midnight. Daily number N is the same puzzle for everyone on the same
  calendar date. The server only serves dates between UTC−12 and UTC+14 of the current time, so
  changing the device clock cannot reveal tomorrow's puzzle.
- One attempt. The timer starts on the server when the puzzle opens. The player can give up;
  the result is then their closest value.
- Scoring: solved or not, number of steps (shortest is best), then time. Five a day: correct
  answers, then total time.
- Share text: "Rally Daily 214 · 467 in 3 steps · 0:31" followed by one square per step
  coloured by operator, and a row of five squares for five a day. The squares show the path's
  shape without the numbers.
- Completing the daily counts for the streak (3.5) and earns XP (3.6).
- The archive of past dailies is Pro. Archive attempts are unscored.

**States.** Already played today: the result screen with a countdown to the next one. Offline:
"The daily needs a connection to start. You can practise meanwhile." A connection drop after
starting: the attempt continues on the device and is submitted when the connection returns,
within 10 minutes; after that it is recorded as unsolved.

**Data.** Daily puzzles scheduled ahead (6.2), daily results per player.

**Source.** Matiks, verified: daily challenges exist. Ours: the format, scoring and share grid.

### 2.12 Weekly events · v1.1

**Purpose.** A weekend goal for players who want more than ladder duels, with a leaderboard
that resets each week.

**Rules (ours).**
- One event each weekend, open from Saturday 00:00 UTC to Monday 00:00 UTC so every timezone has
  a full weekend day.
- The format rotates: Endurance (80 questions in 8 minutes), a Reach ladder (ten puzzles of
  rising difficulty, total time), a Recall ladder (the longest sequence reached, two lives).
- One scored attempt. A practice attempt on a different seed is available before it.
- Leaderboards: global, country and friends. Badges for the top 1%, 10% and 25%.
- Results are provisional for 24 hours while the top 100 are checked (5.4), then final.
- No prizes. Matiks has had complaints about event prizes not arriving (Matiks, verified as a
  review claim), and prizes raise legal questions about contests in some countries.
- Live scheduled events where everyone starts at the same moment are later.

**Source.** Matiks, verified: weekly contests named "80 in 8", "Survival Saturday" and "Sumday
Showdown". Ours: the formats and rules above; the names are our own and the formats are generic.

### 2.13 Practice and drills · v1 basic, v1.1 plans

**Purpose.** Let players improve a specific weakness without affecting their rating.

**What the player sees.** A Practice screen with: the suggested drill (from the last result),
a list of drills by topic, and race a pace line at a chosen rating. Pro adds a weekly practice
plan with progress per template.

**Rules (ours).**
- A drill is 2 minutes of one template (for example "two-digit × one-digit" or "÷ by 7, 8 and
  9"), solo, with a pace target from players at your rating. Reach and Recall drills use short
  puzzles and fixed sequence lengths.
- **Weak-spot detection.** For each player and template, the server keeps the count, accuracy
  and a moving average of answer time from rated duels. A template's weakness score is your
  median time divided by the median for players within ±100 of your rating, adjusted for
  accuracy. The slowest template with at least 15 answers is suggested.
- Practice runs offline, because the generator is on the device. Results sync when online.
- Practice never changes a rating and its answers do not feed weak-spot stats, so drilling
  cannot hide a weakness. Practice earns limited XP (3.6).
- Free: every drill and the pace line. Pro: practice plans (five drills a week built from your
  three weakest templates, with a trend chart) and custom drills.

**States.** No data yet (under 15 answers in any template): the screen suggests a balanced mixed
drill and says suggestions appear after a few duels.

**Source.** Matiks, verified: practice and "tips and tricks" are part of Pro. Ours: the drill
rules and the free and Pro split.

### 2.14 History and replays · v1 history, v1.1 replays

**Purpose.** Look back at past duels and watch them again.

**Rules (ours).**
- History lists every match with mode, opponent (or ghost or pace), score, result and rating
  change, filterable by mode and rated or unrated. The list itself is free and complete.
- Free players can open the full result screen for their last 20 duels. Pro opens any duel and
  adds trend charts per mode and per template.
- A replay (v1.1) rebuilds the match from its seed, generator version and answer log and plays
  both lanes back at 1×, 2× or 4×, question by question. Free for the last 20 duels, Pro for all.
- Answer logs are kept for 12 months for fair play and replays, then reduced to per-question
  times, which keeps history and stats but not replays.

**Data.** Match records, match logs in object storage.

---

## 3. Progress

### 3.1 Ratings and divisions · v1

**Purpose.** A rating per mode that players can trust and follow.

**Choice of system (ours).** Glicko-2 for every rated duel mode: Sprint, Reach, Recall, and
Estimate later. Glicko-2 tracks a deviation (how sure we are of the rating) as well as the rating
itself, which matters here because many players play one mode a lot and the others rarely. A
mode you rarely play keeps a high deviation and moves faster when you return. Plain Elo would
treat both cases the same. Endurance and events are scored by percentile and have no Glicko
rating. Rooms of more than 2 are unrated in v1.

**Parameters (ours).**
- Start: rating 1200, deviation 350, volatility 0.06, system constant τ 0.5.
- Ratings update after every match. Each day without a game in a mode counts as an empty rating
  period, which raises the deviation through the volatility. The deviation has a floor of 45 and
  a ceiling of 350.
- Ghost duels use the normal update with the rating change and the deviation change halved, and
  do not change the recorded player.
- Draws score 0.5.
- **Provisional:** a rating shows "?" for the first 10 rated games in a mode and whenever the
  deviation is above 110 (after a long break). Provisional players match with a wider range and
  are not on leaderboards.

**Overall rating (ours, as designed).** A weighted average of the three mode ratings, 50% Sprint,
30% Reach and 20% Recall, shown on the profile with the weights. Provisional modes are left out
and the weights rescaled. It is labelled as a weighted average and is never used for
matchmaking. This answers the Matiks review that ratings across game types are not comparable
(Matiks, verified), by keeping them separate and showing how the overall number is made.

**Divisions per mode (ours, as designed).**

| Division | Rating |
| --- | --- |
| Copper | below 1000 |
| Bronze | 1000 to 1199 |
| Silver | 1200 to 1399 |
| Gold | 1400 to 1599 |
| Platinum | 1600 to 1799 |
| Diamond | 1800 and up |

Promotion happens on crossing the threshold. Demotion needs a drop of 25 below it (Gold is kept
until 1375), so a player near a line does not flip back and forth. No division is shown while
provisional. Above Diamond there is a top-100 table per mode and region (3.3).

**Source.** Matiks, verified: Elo-style ratings per game type, rank titles such as MASTER.
Ours: Glicko-2, all parameters and the division table.

### 3.2 Leagues and seasons · v1 leagues, v1.1 seasons

**Purpose.** A weekly competition among 30 players at a similar level, based on activity, so
players who will never be top-100 still have something to climb.

**What the player sees.** As in the Rally League screen: the tier and week, your place of 30,
points above or below the promotion line, time left, the table with promotion and relegation
lines dashed above and below the cut.

**Rules (ours).**
- The week runs from Monday 00:00 to Sunday 21:00 in the group's reference timezone (shown in
  the player's local time).
- League points are the XP earned that week (3.6). One number, used in both places.
- Groups are formed when a player earns their first XP of the week. The player joins an open
  group in their tier and timezone band (each band spans about 3 hours), and a group closes to
  new members at 30. Players who don't play that week are not in a group.
- At the end of the week the top 7 move up a tier and the bottom 5 move down. Ties go to the
  player who reached the score first. The top tier has no promotion; its top 3 get a weekly
  badge. The bottom tier has no relegation.
- New players start in the tier matching their Sprint division once it is no longer
  provisional, and the bottom tier before that.
- Rollover is a batch job: it locks the week, computes outcomes, writes them, and the result
  appears on next open ("You moved up to Platinum").

**Seasons (v1.1).** Thirteen weeks, four a year. At a season's end each player gets a summary
card (peak rating per mode, best league finish, longest streak) and league tiers drop by one.
Ratings never reset, because they are a measurement and resetting them would mismatch every
pairing for weeks.

**Open naming question.** The design uses the same metal names for rating divisions (Gold =
1400 to 1599 in Sprint) and weekly league tiers ("Gold league, promotion to Platinum"). Those are
two different ladders, so a player could be in the Gold league while Silver in Sprint. See open
decision 1.

**States.** Before the first XP of the week: "Play a rated duel or the daily to join this week's
league." During rollover (a few minutes after 21:00): "This week's league is being settled."

**Data.** League weeks, groups and members, the XP ledger.

**Realtime.** Your own points update within 5 seconds of a match ending. The table refreshes on
open and every 30 seconds while visible.

**Source.** Matiks, verified: leagues exist. Matiks, inferred: weekly tiers like Duolingo.
Ours: every rule.

### 3.3 Leaderboards · v1

**Purpose.** See where you stand beyond your league: globally, in your country and among
friends.

**Rules (ours).**
- One board per mode, by rating. Scopes: global, country and friends. Daily and event boards are
  separate (2.11, 2.12).
- Eligible players: not provisional, a rated game in that mode in the last 30 days, no open
  fair-play hold, and not hidden by their privacy setting (5.1).
- Global and country boards show the top 100, plus your own position ("#4,212 · top 8%").
  Friends boards show everyone.
- Country defaults from the store region or IP at sign-up. Players can change it once every 30
  days.
- Global and country positions refresh every minute; friends boards update immediately.

**Data.** Sorted sets per mode and country in Redis, rebuilt nightly from Postgres.

### 3.4 Profile · v1

**Purpose.** Your record in one place, and a way to see and challenge someone else.

**What the player sees.** As in the Rally Profile screen: avatar tile, username, "Playing since
March 2026 · 412 duels"; the streak card with one bar per day for 30 days (outlined bars are
freeze days) and freezes held; the three mode ratings with divisions; the overall weighted
rating; progress to the next division; recent duels with ghost tags. Then level and XP, and
achievements from v1.1.

**Another player's profile** adds: head-to-head record with you, Challenge, Add friend, and a
menu with Block and Report. Their streak length is shown; their streak calendar is not.

**Rules (ours).**
- Avatars are a coloured tile with an initial in v1. Photo uploads are out, which removes image
  moderation. Pro adds profile themes (colours and tile styles only).
- Display names are not used; the username is the name.

**States.** New account: ratings show "?" with "Play 10 rated duels to place in each mode."

### 3.5 Streaks and freezes · v1

**Rules (ours).**
- A day counts when you finish one rated duel (ghost duels included) or the daily puzzle.
  Unrated duels, rooms and practice do not count.
- Days end at local midnight, using the timezone stored with the day's first activity.
- **Freezes are earned, never sold.** You earn one at streak lengths 7, 14 and 30, then every 30
  days after. You hold at most 3. A freeze is used automatically on a day with no qualifying
  play, shown as an outlined bar.
- A day missed with no freeze ends the streak. There is no paid repair. (A free repair, such as
  three rated duels within 24 hours, is a possible later addition.)
- The longest streak is kept on the profile.

**Edge cases.** Travelling across timezones: a day is never counted twice and a gap created only
by a timezone change is not counted as missed. A server outage of more than an hour on a day
protects every streak for that day automatically.

**Source.** Matiks, verified: streaks, and Pies can be spent to protect a streak. Ours: freezes
are only earned.

### 3.6 XP, levels and achievements · v1 XP and levels, v1.1 achievements

**XP (ours).** XP measures activity, not skill, and is the weekly league score.

| Activity | XP |
| --- | --- |
| Rated duel | 10, plus 10 for a win |
| Rated ghost duel | half of the above |
| Unrated duel or room match | 5, up to 50 a day |
| Daily puzzle | 20 solved, 10 attempted |
| Five a day | 1 per correct answer |
| Drill | 5, up to 30 a day |
| Weekly event entry (v1.1) | 30 |

Rated duels against the same opponent beyond the pair limit earn no XP. Pace duels count as
drills.

**Levels.** Lifetime XP gives a level shown on the profile. Level 2 needs 100 XP, and each level
after needs 50 more than the one before. Levels unlock nothing that affects play.

**Achievements (v1.1).** About twenty to start, for example: first win in each mode, a perfect
Sprint (20 with no wrong answers), a combo of 20, a daily under 30 seconds, a 30-day streak,
reaching each division, beating a player rated 200 or more above you. They are shown on the
profile and never give XP or anything else.

**Source.** Matiks, verified: XP, ranks, quests that unlock games, and Pies earned and bought.
Ours: no currency, XP as the league score, and achievements without rewards.

---

## 4. Social and messages

### 4.1 Friends, follow and activity · v1 friends, v1.1 follow and activity

**Friends (v1).** Mutual: one player sends a request, the other accepts. Found by exact
username, a profile link, or a QR code on your profile (useful in a classroom). No contact list
upload. Friends appear on the Friends tab with online status, current streak and a Challenge
button, and on friends leaderboards. Up to 500 friends.

**Block (v1).** A blocked player cannot challenge you, send requests, find you by username or
be matched with you. Blocking removes the friendship. They are not told.

**Follow (v1.1).** One-way, for following top players without a friendship. Followers see the
followed player's public results.

**Activity (v1.1).** A list on the Friends tab of friends' events, generated by the server, with
no free text: promotions, new personal bests, daily solved, streak milestones, weekly badges.
Players can turn their own activity off.

**Chat (later).** Preset reactions after a duel ("Good game", "Rematch?") before any free text,
because free text needs moderation and teen protections (5.2, 5.3).

**Source.** Matiks, verified: friends, groups, feed posts, messages and group chat. Ours: no chat
at launch.

### 4.2 Notifications: push and email · v1

**Push categories (ours).** Each can be turned off in Settings.

| Category | When | Default |
| --- | --- | --- |
| Challenge from a friend | immediately, expires in 60 s | on |
| Friend request and accepted | immediately | on |
| Streak at risk | once, at a chosen time (default 20:00 local), only if no play that day | on after opt-in |
| Daily puzzle ready | at a chosen time | off |
| League ending | Sunday 18:00, only if within 3 places of a line | on |
| League result | after rollover | on |
| Weekly event open (v1.1) | Saturday morning local | off |
| Report outcome | when a report you made is closed | on |
| Pro trial ending | 2 days before the trial ends | on, cannot be turned off while trialling |

- At most 2 non-transactional pushes a day. Challenges and requests are transactional.
- Push permission is requested at a moment that explains itself: after the player turns on a
  streak reminder, or the first time they send a challenge. Never at first launch.
- Every push deep-links to the screen it is about.

**Email (ours).** Sign-in codes, account and deletion confirmations, fair-play decisions and
appeals, and from v1.1 an opt-in weekly summary. No marketing email without an opt-in, and none
for players under 18. Stores send purchase receipts.

**Data.** Device tokens, preferences, a send log for the daily cap.

---

## 5. Account, safety and money

### 5.1 Settings and accessibility · v1

**Gameplay and accessibility.**
- **Keypad layout:** right-handed (default) or left-handed, which mirrors the function keys so
  backspace and minus sit on the left. A choice of 1-2-3 on top (phone) or 7-8-9 on top
  (calculator).
- **Keypad size:** standard or large (taller keys, larger question type).
- **Reduced motion:** follows the system setting, with an override. It removes slides, blurs,
  rushing lines and score flips; duels keep their timing.
- **You vs them colours:** the default is orange for you and hatched ink for them, which
  differ in lightness as well as hue, so they stay distinct for the common forms of colour
  blindness. An alternative swaps your orange for blue for players who find orange hard to
  read. In every palette the opponent keeps the hatch and every score has a name label, so
  colour is never the only cue.
- **Haptics** and **sounds**, separately.
- **Text size:** menus follow Dynamic Type on iOS and font scale on Android. The duel screen has
  its own fixed layout with the large option above.
- **Screen readers:** menus, profile, history and settings work with VoiceOver and TalkBack.
  Timed duels are visual races and are not usable with a screen reader in v1; practice has an
  untimed mode that reads questions aloud. This is a stated limitation.

**Privacy.** Who can challenge me (everyone, friends, nobody); who can find me by username;
hide me from public leaderboards; share my activity with friends (v1.1); product analytics on or
off (6.3).

**Account.** Username, email, linked sign-in methods, country, signed-in devices (v1.1), export
my data (a JSON file by email within 72 hours), delete my account.

**Account deletion.** Started in the app, as Apple requires. The account is deactivated at once
and deleted after 30 days unless the player signs back in. Match records stay with the opponent
side showing "Deleted player", and the deleted player's ghost runs are removed from the pool. An
active subscription must be cancelled in the store; the deletion screen links to it.

**Other.** Notifications (4.2), Subscription (5.5), Help (FAQ and a contact form), Terms,
Privacy, Community rules, Fair play policy, app version.

### 5.2 Age rules and parental controls · v1 age gate, later school accounts

**Rules (ours).**
- Minimum age 13 everywhere, stated the same way in the Terms and the Privacy Policy. (Matiks'
  documents disagree, one with an 18+ gate and one with 13 and parental consent; Matiks,
  verified.)
- Under 13: no account. They can keep playing practice and unrated ghost duels on the device as a
  guest, with no analytics identifier attached.
- 13 to 17: challenges from friends only by default, not findable by username search (codes,
  links and QR still work), activity shared with friends only, no marketing email. They can
  change challenge and search settings once they are 16.
- No ads, no chat and no photo uploads at launch, which keeps the teen experience simple.
- **School accounts (later):** for classrooms with children under 13, accounts created by a
  teacher under the Teams plan, with consent handled by the school, no public profile and no
  matchmaking outside the class. This needs legal review (COPPA in the US, GDPR-K in the EU)
  before it is designed further.

**Store age rating.** With no chat, no user-uploaded images and no purchases of chance, the
App Store and IARC questionnaires are likely to give a low age rating, while our Terms say 13+.
This mismatch is normal, but it puts the app in front of younger players, which is why the age
gate exists. See open decision 4.

### 5.3 Reporting and moderation · v1

**What can be reported.** A player, from their profile, a result screen or a room, for:
cheating, an offensive username, harassment (repeated challenges or requests), or something
else with a short note.

**Rules (ours).**
- Up to 10 reports a day per player. Reports from players whose past reports were upheld are
  sorted higher in the queue.
- Usernames are filtered at creation (blocklist plus a simple pattern check for spaced or
  substituted letters). Reported usernames go to the queue; an upheld report forces a rename to a
  generated name such as player_48213.
- Cheating reports open or add to a fair-play case (5.4) rather than the general queue.
- The reporter is told when the report is closed, without details of the outcome.
- Actions: no action, warning, forced rename, challenge and friend-request restrictions, temporary
  ban, permanent ban. Every action records who took it and why (6.2).

**Moderated content in v1:** usernames and behaviour only. Free text arrives only with chat,
which is later.

**Source.** Matiks, verified: player reports and human review. Ours: the rules.

### 5.4 Fair play: anti-cheat and review · v1

**Purpose.** Keep ratings honest. Players need to trust that a loss was to a person doing mental
arithmetic.

**What we prevent (ours, following Matiks' list).** Calculators and solvers, automation,
sandbagging (losing on purpose to get easier opponents), boosting and win trading between
accounts, and multi-accounting.

**Signals.**
- **Timing plausibility.** For each template there is a human floor: the fastest time that real
  players reach, taken from the 1st percentile of verified answers by top players. Answers below
  the floor are marked. One or two in a match happen (a lucky single-digit answer); several in a
  match, or a pattern across matches, raise the score. A first keystroke under 150 ms after a
  question appears is treated as implausible for a visual task.
- **Rhythm.** Very even inter-key intervals, or the same time for easy and hard templates, point
  to automation.
- **Consistency of clocks.** The sum of the client's reported answer times must agree with the
  server's view of the match within the measured round-trip time.
- **Performance jumps.** Match performance far above a player's history (a high z-score on
  answer time per template), especially on a new device or account.
- **Device and integrity.** App Attest or Play Integrity verdicts; rooted or jailbroken devices
  are not banned but are weighted. The web has no attestation and stricter thresholds.
- **Sandbagging.** Many resigns, aborts or slow, inaccurate play after reaching a peak.
- **Boosting.** The same pairs repeatedly, one side always losing fast, friend clusters trading
  wins. The pair limit (2.2) makes this slow to begin with.
- **Multi-accounting.** Shared device IDs, IPs and payment accounts across accounts that play each
  other or share friends.

**Pipeline (ours).**
1. **During the match:** protocol checks. An answer that arrives before its question was sent,
   or a malformed message, is rejected. A match with repeated protocol violations is voided and
   the account flagged.
2. **After the match:** a suspicion score per player per match from the signals above.
3. **Per player:** a rolling score. Above a threshold, the player is put on a **fair-play hold**:
   they keep playing, but are matched only with other held players or ghosts, are left off
   leaderboards, and their runs are not used as ghosts. They are not told, so that a cheater
   cannot tune against the threshold.
4. **Review:** a person reviews every hold within 72 hours in the admin console (6.2), with the
   replay, per-answer times against the human floor, and the signals.
5. **Decision:** clear, warning, rating reset in a mode, temporary ban or permanent ban. No
   automatic bans, apart from voiding matches for protocol violations.
6. **Refunds:** when a cheater is confirmed, rating changes from their rated matches in the
   affected period are reversed for their opponents, and the opponents are told.
7. **Appeals:** by email within 30 days, reviewed by a different reviewer.

**Weekly events** (v1.1) have their top 100 reviewed before results are final.

**Source.** Matiks, verified (Fair Play policy §5): server-side solve-time plausibility checks,
statistical analysis for automation and collusion, device signals for multi-accounting, reports,
human review for bans, appeals; calculators, solvers, sandbagging and boosting banned. Ours:
holds, ghosts and pair limits, refunds, the specific thresholds.

### 5.5 Pro and purchases · v1

**What is free (ours, as on the Rally pricing section).** All three modes, rated and unrated,
with no daily limit; the daily puzzle; weekly leagues; friends and rooms for up to 4; the full
result screen with timing and rating maths; history list; all drills; freezes earned by playing.

**What Pro adds.** Full result and trend views for every past duel, replays beyond the last 20
(v1.1), practice plans and custom drills, the daily archive, rooms for up to 8 with custom
settings, profile themes. Nothing in Pro changes a rating, matchmaking, XP or streaks.

**Price (placeholders to test).** $5.99 a month or $39.99 a year, with a 7-day free trial that
the player starts from inside the app. Regional prices through the store tiers, with lower prices
in India and similar markets (open decision 5).

**Where Pro appears.**
- On a Pro feature: an inline card where the feature would be, with what it does and "Try Pro
  free for 7 days".
- In Settings, Subscription.
- Never in onboarding, never as a full-screen interstitial after a duel, and never in the first
  3 days after account creation unless the player opens a Pro feature.

**Purchase rules.**
- StoreKit 2 and Google Play Billing through RevenueCat, which handles receipts, renewals, grace
  periods and cross-platform entitlement. RevenueCat is a billing service, not an ad or
  attribution SDK, so it fits the concept's rule.
- Entitlement belongs to the account, so Pro bought on iPhone works on Android and the web.
- Restore purchases in Settings. Refunds are handled by the stores; a refund ends Pro at once.
- Billing problems: during the store's grace period Pro stays on with a banner to update
  payment; after it, Pro ends and Pro-only data (plans, history beyond 20) is kept, not deleted,
  for when the player returns.
- Web subscriptions with Stripe arrive with the full web player (v1.1 or later).
- Teams and classroom plans, per seat with an admin view, are later.

**Source.** Matiks, verified: Pro monthly $19.99 in the US App Store with quarterly and yearly
tiers, Pi bundles, a paywall in onboarding, no ads. Ours: no currency, the free and Pro split, and
prices.

---

## 6. Operations

### 6.1 Store listings · v1

**App Store.**
- Name (30 characters): "Rally: Mental Math Duels" for en-US, "Rally: Mental Maths Duels"
  for en-GB and en-AU.
- Subtitle (30): "Live 1v1 arithmetic races".
- Category: Games, Puzzle; secondary Education.
- Screenshots: the 6.9-inch and 6.5-inch iPhone sets, built from the Rally screens: live duel,
  result with rating maths, daily, league, three modes, profile. A 20 to 30 second preview video
  of one Sprint duel. iPad support is later; until then the app runs in iPhone mode on iPad.
- Privacy label: data linked to the player (email, user ID, gameplay, purchases, diagnostics),
  no tracking, so no App Tracking Transparency prompt.
- In-app purchases: Pro monthly and yearly with the trial as an introductory offer.

**Google Play.**
- Title (30), short description (80): "Race a real player through the same sums. Ratings for
  each mode."
- Full description, feature graphic 1024 × 500, phone screenshots, the same video.
- Data safety form matching the App Store label. IARC content rating. Target audience 13+,
  declared as not designed for children (5.2).

**Release process.** TestFlight and Play internal testing, then a closed beta of a few hundred
players, which also fills the ghost pool before launch (2.2).

**Source.** Matiks, verified: 13+ App Store rating, English only, 4.6 and 4.5 ratings. Ours:
listing content.

### 6.2 Admin and ops console · v1 minimum, v1.1 more

**Purpose.** An internal web tool for support, moderation, fair play and live operations.

**v1 minimum.**
- **Player lookup** by username, email or ID: profile, ratings, history, reports, sanctions,
  entitlements, devices.
- **Match inspector:** both players' answer logs, per-answer times against the human floor,
  keystroke timeline, signals, and the replay (built from the same generator as the clients).
- **Fair-play queue** and **report queue**, with assignment and status.
- **Actions:** warn, force rename, hold, ban, unban, reset a mode's rating, refund rating to
  opponents, void a match, grant Pro (support goodwill). Every action needs a reason and is
  written to an audit log.
- **Daily puzzle schedule:** the next 60 days, each puzzle with its shortest solution and
  difficulty, with swap and preview.
- **Queue health:** players searching per mode and band, median and p95 wait, ghost and pace
  share of rated games, match server load per region.
- **Config:** maintenance banner, minimum app version, feature flags.

**v1.1.** Event setup, league rollover status and reruns, ghost pool browser, push campaign tool
(with the daily cap enforced), cohort views from analytics.

**Access.** Roles: support, moderator, fair-play reviewer, admin. SSO with two-factor
authentication. Reviewers see usernames but not emails unless their role needs them.

### 6.3 Analytics · v1

**Approach (ours).** First-party only: clients send batched events to our API, which writes them
to the database and later a warehouse. No third-party analytics, attribution or ad SDKs. Crash
reporting uses Sentry (or a self-hosted equivalent) with personal data scrubbed. Players can turn
product analytics off in Settings; gameplay records needed to run the game are not affected.

**Events.** app_open, first_duel_started, first_duel_finished, save_prompt_shown,
account_created (method), queue_joined, match_found (wait time, range), ghost_offered,
ghost_accepted, pace_offered, search_cancelled, match_finished (mode, rated, result, reason),
rematch_requested, abort, resign, daily_started, daily_finished, daily_shared, drill_started,
drill_finished, room_created, room_joined, challenge_sent, challenge_accepted, pro_card_shown,
trial_started, subscribed, (renewals, cancellations and refunds from store webhooks),
push_permission_result, notification_opened, freeze_used, streak_lost, report_sent.

**Metrics we watch.**
- Time from first launch to the first question (target under 15 seconds).
- Guest to account conversion after the first duel.
- Day 1, 7 and 30 retention, split by first-duel result.
- Median and p95 queue wait per mode and band; share of rated games against ghosts (a health
  measure for the player base).
- Match completion, abort and disconnect rates.
- Trial start and trial to paid conversion.
- Fair-play hold rate and upheld rate.

**Retention.** Raw events 13 months; aggregates kept.

---

## Core data model

Kept to what the surfaces above need. Postgres is the system of record. Redis holds queues,
presence, rate limits and leaderboard sorted sets. Match logs go to object storage.

| Table | Key fields | Notes |
| --- | --- | --- |
| `player` | id, username, email, birth_ym, country, timezone, status (active, held, banned, deleted), settings, created_at | `held` is internal and never shown to the player |
| `auth_identity` | player_id, provider (apple, google, email), subject | several per player |
| `rating` | player_id, mode, rating, deviation, volatility, games, last_played_at, peak | one row per player and mode |
| `match` | id, mode, kind (rated, unrated, ghost, pace, room, daily), seed, generator_version, settings, room_id, region, started_at, ended_at, end_reason (normal, resign, forfeit, abort, void) | |
| `match_player` | match_id, seat, player_id or ghost_run_id, score, result (1, 0.5, 0), rating_before, rating_after, deviation_before, deviation_after, weight (1 or 0.5), suspicion | one row per seat |
| `match_log` | match_id, object key | answers, keystrokes and timings, append-only |
| `template_stat` | player_id, template, count, accuracy, avg_ms, median_ms | from rated duels only |
| `ghost_run` | id, match_id, seat, player_id, mode, rating_at, uses, status | timeline read from the match log |
| `daily_puzzle` | date, number, tiles, target, min_steps, five_seed | scheduled ahead |
| `daily_result` | player_id, date, solved, steps, ms, five_correct, five_ms | |
| `event`, `event_entry` | id, format, opens_at, closes_at, seed; event_id, player_id, score, ms, status | v1.1 |
| `league_group`, `league_member` | id, week, tier, tz_band; group_id, player_id, xp, rank, outcome | |
| `season` | id, starts_at, ends_at | v1.1 |
| `xp_entry` | player_id, amount, source, source_id, created_at | a ledger; weekly XP is a sum |
| `streak` | player_id, current, longest, last_day, freezes_held | plus `streak_day` (player_id, day, played or frozen) |
| `friendship`, `block` | player_a, player_b, status, created_at; player_id, blocked_id | |
| `room` | code, host_id, settings, state, expires_at | members live in Redis |
| `entitlement` | player_id, store, product_id, original_transaction_id, status, trial, expires_at | mirrored from RevenueCat webhooks |
| `report` | id, reporter_id, subject_id, match_id, reason, note, status, resolution, reviewer_id | |
| `fair_play_case`, `sanction` | id, player_id, score, signals, status, decision, reviewer_id; player_id, type, starts_at, ends_at, reason | |
| `achievement` | player_id, key, earned_at | v1.1 |
| `device` | player_id, platform, push_token, integrity_verdict, last_seen_at | |
| `audit_log` | staff_id, action, target, reason, created_at | |

Questions are not stored. They are rebuilt from the seed and generator version, which keeps the
database small and makes replays and ghosts exact. The generator must stay backward compatible:
old versions are kept in the package and selected by `generator_version`.

## Realtime requirements

The server is authoritative on every live surface. The client predicts only its own answer
checks and its local display of the clock.

| Surface | What is live | Transport | Budget | Server owns |
| --- | --- | --- | --- | --- |
| Matchmaking | queue state, match found | WebSocket | match found to both players within 500 ms | pairing, ranges, ghost choice |
| Live duel | opponent progress, clock, lock, end | WebSocket to the match server | relay 150 ms median, 300 ms p95; answer ack 250 ms p95; clock offset within 30 ms | clock, stream, scores, finish order, result |
| Recall flashes | synced sequence start | WebSocket | start within ±50 ms between players | start time, sequence |
| Results | rating change | same socket | within 1 s of the end | ratings |
| Rematch | both players' choice | same socket, open 15 s | 500 ms | new match creation |
| Rooms | presence, ready, host changes | WebSocket | 500 ms | membership, settings, start |
| Friend challenge | invite and answer | push plus socket | push within 5 s; accept to start within 1 s | expiry, match creation |
| League | own points; table | HTTP, refresh | points within 5 s of a match; table every 30 s while open | XP ledger, rollover |
| Leaderboards | positions | HTTP | friends immediate, global within 60 s | ranking |
| Daily | start and submit | HTTP | not live; start time stamped on the server | puzzle, timer start, scoring |
| Practice | nothing | on device, synced later | works offline | nothing at play time |
| Profile, history, settings | nothing | HTTP, cached | normal | everything stored |
| Admin queue health | counts | HTTP polling | within 10 s | |

**Regions.** Match servers run in one region at launch, chosen from the beta's player locations,
with a second added when players outside it reach about a third of matches (open decision 7).
A Sprint duel tolerates round trips up to about 250 ms because feedback is local and close
finishes use the latency rule in 2.3.

## Open decisions for Naib

1. **League tiers and rating divisions share names.** Both use Copper to Diamond, but one is
   skill per mode and the other is weekly activity. I'd keep the metals for rating divisions,
   since they sit next to ratings on the lobby, profile and result, and give weekly leagues a
   separate set of names. The design's "Gold league" copy would change.
2. **Overall rating.** Keep the fixed 50/30/20 weighting as designed, weight by games played, or
   drop the overall number. Fixed weights are the easiest to explain; dropping it is the
   clearest answer to the "ratings aren't comparable" complaint.
3. **Rated friend duels.** Allow them with the limit of 3 rated games per pair per day (my
   suggestion), or make all friend duels and rooms unrated, which removes boosting between
   friends but also removes stakes from the friend game.
4. **Under-13 players.** Block them at launch (as written) or plan school accounts early. Schools
   are a good channel for a maths game, but accounts for children change the legal work, the
   store category and the moderation needs.
5. **Pricing.** $5.99 and $39.99 are placeholders. Matiks' biggest market is India, so regional
   pricing matters from day one. Also confirm the 7-day trial and that the yearly plan is the one
   we show first.
6. **Day boundaries.** Local midnight for the daily and streaks (as written, like Wordle and
   Duolingo) or one global reset, which makes daily leaderboards cleaner but changes the puzzle
   at awkward local times.
7. **Launch region.** Where the match servers start, which depends on whether launch marketing
   targets North America, the UK or India first.
8. **Orange is both the brand and "you".** In Rally the brand colour and the player's own colour
   are the same orange by design, and the opponent is hatched ink. This keeps the palette to one
   colour, but it means brand moments (the logo, primary buttons, the lobby card) and "this is
   you" share a colour. On duel and result screens the opponent never uses orange, so the meaning
   holds there; on other screens orange can mean either. Worth confirming that this is wanted
   before the build sets the colour tokens, and whether the blue alternative in 5.1 is enough for
   players who find orange hard to read.
9. **Name.** Rally is the design's working name. It needs a trademark and store-name check
   before store listings and the domain are set up.
