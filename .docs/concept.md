# Our version

Working notes for a live mental-maths duel app. The name is open; `names` on the scratchpad
lists the options. The research this builds on is in `research.md`.

## Who it's for

People aged 16 to 35 who want a short, competitive thing to do on their phone that leaves them
a little sharper. Three groups in particular:

- **Students and test takers** preparing for aptitude tests, quant interviews (trading firms
  screen with timed arithmetic) and exams where speed matters.
- **Adults who liked maths at school** and want a daily habit that is quicker than a puzzle
  book and more social than a solo brain-training app.
- **Friends, classrooms and offices** who want to play each other directly, with their own rooms
  and leaderboards.

English first, with a layout that can take other languages. Ages 13+ with a teen-safe default
for chat.

## The core loop

1. **Duel.** Tap Play, get matched with someone near your rating within a few seconds, and race
   through the same questions for about 90 seconds.
2. **See what changed.** Your rating moves, and the result screen shows where you lost time:
   which questions were slow, which you got wrong, and how that compares to your usual pace.
3. **Daily.** One puzzle a day, the same for everyone, with a shareable result grid that shows
   your path without giving away the answer.
4. **League.** Duels and the daily earn points toward a weekly league of 30 players near your
   level. The top places move up a division on Sunday night.
5. **Streak.** Playing one rated duel or the daily keeps the streak. Freezes are earned, never
   sold.

## Game modes for v1

Three duel modes, each with its own rating, plus an overall rating that is a weighted average
and is labelled as such.

**Sprint.** Both players get the same seeded stream of arithmetic questions (add, subtract,
multiply, divide, scaled to the pair's rating). Answers are typed on a custom keypad that
submits as soon as the answer is right, so there is no enter key. First to 20 correct wins, or
the higher count after 90 seconds. A wrong answer locks the keypad for one second. Each player
sees the other's progress as a bar.

**Reach.** A target number and five number tiles. Combine tiles with + − × ÷ to hit the target
exactly; each tile is used at most once. The first player to submit a valid solution wins the
round; best of five rounds. If nobody reaches it in 40 seconds, the closest answer wins. This is
a well-known public-domain puzzle format (Countdown, 24) with our own presentation.

**Recall.** A short sequence of numbers flashes one at a time; type the sum. Speed and length go
up each round until someone misses. A sudden-death memory mode.

**Daily.** One Reach puzzle with a single best solution, plus a timed "five a day" Sprint set.
Everyone gets the same puzzle. Results share as a small grid of coloured squares with the time.

**Friend rooms.** A six-letter code or link. The host picks the mode, difficulty, length and
whether it's rated. Rooms hold up to 8 players for a class or office.

## Rating and matchmaking

- Glicko-2 per mode, starting at 1200 with a high uncertainty so the first ten games place you
  quickly. Provisional ratings are marked with a "?" until then.
- Matchmaking widens the rating window every few seconds. If nobody is in range after 8
  seconds, you are offered a **ghost**: a recorded run by a real player at your rating, played
  back question by question. Ghost duels are labelled clearly and count for half the rating
  change. This keeps waits short at launch without pretending bots are people.
- Divisions are named and visible: Copper, Bronze, Silver, Gold, Platinum, Diamond, then a
  top-100 table per region.

## What we keep from Matiks

- Live 1v1 as the centre of the product, with an Elo-family rating per mode.
- A daily challenge everyone shares, weekly events and streaks.
- Short sessions that fit a queue or a commute.
- Server-side fair-play checks: solve-time plausibility, pattern analysis, reports, human
  review before bans.

## What we do differently

These are the places where we think the product can be better, based on the research. Each one
is a decision with a cost, listed with it.

1. **Try it before any account or payment.** The first duel is a ghost duel you can play
   straight from the store page or the website, without signing up. The account is created
   after it, to save the rating. No onboarding paywall. Recent Matiks reviews show this is
   where they are losing new players. Cost: lower early conversion to paid.
2. **Duels, the daily and leagues are free, with no limit.** Pro sells depth (analysis, practice
   plans, puzzle archive, custom rooms, cosmetics), not access. Cost: a smaller share of players
   will pay.
3. **Nothing that affects a rating is for sale.** No paid streak freezes, XP boosts or skips.
   Cost: removes the Pi-style revenue Matiks has.
4. **Clear ratings.** Each mode has its own rating and division, the overall rating is shown as
   a weighted average with the weights explained on the profile, and the result screen shows
   the exact rating maths. This answers the "ratings aren't comparable" review.
5. **A useful result screen.** Every duel shows per-question timing for both players, your
   slowest question types and one suggested drill. The basic view is free; the history and
   trend view is Pro.
6. **Ghosts, not hidden bots.** When the queue is thin, you play a labelled recording of a real
   person. Players always know whether the opponent is live.
7. **Rooms for groups.** Classrooms and offices get private rooms and a room leaderboard. This
   is a second acquisition channel that Matiks does not lead with.
8. **Accessible input.** Large keypad, left-handed layout, haptics that can be turned off,
   colour choices that work for common colour-blindness, and Dynamic Type on menus.
9. **No ad or attribution SDKs at launch.** Analytics are first-party. This keeps the privacy
   label short and avoids the "why does a no-ads app ship ad SDKs" question.
10. **Plain copy.** No "brain rot score" or scare framing. Onboarding says what the game is and
    lets you play.

What we are not doing better at launch: Matiks has four categories, many game types, prizes,
widgets and two years of tuning. v1 has three modes and no prizes. We'd be competing on a
cleaner first session, fairness and a better post-game screen, not breadth.

## Monetisation

- **Free:** all duel modes, rated and unrated, the daily, leagues, friends, rooms up to 4
  players, basic result screen.
- **Pro, $5.99 a month or $39.99 a year**, 7-day free trial started from inside the app, never
  during onboarding: full duel history and trends, practice plans built from your slow question
  types, the daily archive, rooms up to 8 players with custom settings, profile themes.
- **Teams and classrooms (later):** a per-seat plan for schools and companies, with an admin
  view and weekly room reports.
- No ads in v1.

Prices are placeholders to test, chosen to sit well under Matiks' US $19.99 monthly listing.

## v1 scope

In:

- iOS and Android (Expo / React Native), plus a web build of the first ghost duel for the
  landing page.
- Sprint, Reach and Recall duels; ghost fallback; friend rooms up to 8.
- Glicko-2 per mode, divisions, weekly leagues of 30.
- Daily puzzle with share grid.
- Profile with streak, ratings per mode and recent duels.
- Result screen with per-question timing.
- Sign in with Apple, Google and email magic link.
- Pro subscription through the stores (RevenueCat or StoreKit / Play Billing directly).
- Server-authoritative game state over WebSockets; fair-play checks on solve times.

Out of v1: chat, feed posts, memory and logic modes beyond Recall, prizes and sponsored events,
widgets, tournaments, localisation.

## Look and voice

Our own name, characters, illustrations and layout. Nothing taken from Matiks' mascot, lime on
black palette, condensed display type, grid background or sticker illustration style. Four
directions are on the scratchpad; each has a different brand, palette, type and illustration
approach.
