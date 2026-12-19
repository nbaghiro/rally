# App Store listing

What App Store Connect asks for, from `product.md` 6.1 and what the code does today. Each text
field sits in a marked block so `pnpm e2e:store` can check it against Apple's limit; copy the
text inside the block, not the marker. If the code changes what it collects or sells, this file
changes with it, and the test points at the line that no longer matches.

The site address is `https://rally.app`, the default in `packages/brand/src/product.ts`. If the
name check moves Rally to another domain (open decision 9), every URL here moves with it, and the
test reads the default from that file.

## App information

- **Bundle id:** `app.rally.duels` (`RALLY_APP_ID`).
- **Primary category:** Games, with the subcategory Puzzle.
- **Secondary category:** Education.
- **Content rights:** Rally contains no third-party content.
- **Copyright:** 2026 GalleoApp, Inc.
- **Privacy Policy URL:** `https://rally.app/privacy`
- **Support URL:** `https://rally.app/support`
- **Marketing URL:** `https://rally.app`
- **Devices:** iPhone only. On iPad the app runs in the iPhone frame (`supportsTablet: false`), so
  no iPad screenshots are needed.
- **Languages:** English (U.S.) is the primary locale; English (U.K.) and English (Australia)
  use "maths" in the name and the text.

## Name (30 characters)

English (U.S.):

<!-- field: appstore.name.en-US -->
```text
Rally: Mental Math Duels
```

English (U.K.) and English (Australia):

<!-- field: appstore.name.en-GB -->
```text
Rally: Mental Maths Duels
```

## Subtitle (30 characters)

The same in all three locales.

<!-- field: appstore.subtitle -->
```text
Live 1v1 arithmetic races
```

## Keywords (100 bytes)

Comma-separated with no spaces after the commas. Words already in the name and subtitle are left
out, since Apple indexes those anyway, and so are other apps' names.

English (U.S.):

<!-- field: appstore.keywords.en-US -->
```text
times tables,multiplication,brain,training,number,puzzle,quiz,speed,ranked,league,daily,sums,game
```

English (U.K.) and English (Australia):

<!-- field: appstore.keywords.en-GB -->
```text
times tables,multiplication,brain,training,number,puzzle,quiz,speed,ranked,league,daily,sums,game
```

## Promotional text (170 characters)

Shown above the description and changeable without a new build.

<!-- field: appstore.promo -->
```text
A new daily puzzle at local midnight: one Reach puzzle and five quick Sprint questions, the same for everyone. Share your result as a grid that keeps the answer hidden.
```

## Description (4,000 characters)

English (U.S.):

<!-- field: appstore.description.en-US -->
```text
Rally is a live mental math game for two players. You're matched with someone near your rating, you both get the same questions at the same moment, and the first to 20 correct answers wins.

Three modes, three ratings
Sprint: addition, subtraction, multiplication and division, scaled to both players' ratings. The first to 20 correct answers wins, within 90 seconds.
Reach: combine five numbers with + − × ÷ to hit a target exactly, using each number once. Best of five rounds, 40 seconds each.
Recall: numbers flash one at a time and you type their sum. Each round adds a number until one player misses.

Speed, planning and memory are different skills, so each mode keeps its own Glicko-2 rating, starting at 1200. Your first 10 rated duels in a mode place you.

When the queue is quiet
If nobody near your rating is searching, Rally offers a ghost: a recorded run by a real player, labelled as a ghost on every screen. A ghost duel counts for half the rating change. You can also race a pace line or practise on your own.

Every day and every week
The daily is one Reach puzzle and five quick Sprint questions, the same for everyone that day. Your result shares as a grid that shows your path without the answer.
Each week you're placed in a league of 30 players near your level. When the week ends on Sunday evening, the top seven move up and the bottom five move down.
Play on consecutive days to build a streak. Streak freezes are earned by playing and can't be bought.

Friends and rooms
Add friends by their username or a profile link and challenge them directly. Rooms take a six-letter code; the host picks the mode, the length and whether the games are rated.

Fair play
Duels run on our servers, which check every answer and its timing. Reports and fair-play cases are reviewed by a person before any ban. Nothing that affects a rating is for sale.

Play your way
Left-handed and calculator-order keypads, large keys, reduced motion, and a blue alternative to the orange "you" colour. Haptics and sounds can each be turned off.

Rally Pro
All three modes, rated and unrated, the daily, leagues, friends and rooms for up to 4 players are free, with no daily limit. Rally Pro adds full results and rating trends for every past duel, the archive of past daily puzzles, and rooms for up to 8 players. Nothing in Pro changes a rating, matchmaking, XP or streaks.

Rally Pro is an auto-renewing subscription, monthly or yearly, with a 7-day free trial for new subscribers that you start from inside the app. Payment is charged to your Apple Account when the trial ends, or when you confirm if there's no trial. The subscription renews automatically at the price shown in the app unless you cancel at least 24 hours before the end of the current period. You can manage or cancel it in your Apple Account settings.

Rally has no ads and no third-party tracking. Accounts are for players aged 13 and over.

Terms of use: https://rally.app/terms
Privacy Policy: https://rally.app/privacy
```

English (U.K.) and English (Australia):

<!-- field: appstore.description.en-GB -->
```text
Rally is a live mental maths game for two players. You're matched with someone near your rating, you both get the same questions at the same moment, and the first to 20 correct answers wins.

Three modes, three ratings
Sprint: addition, subtraction, multiplication and division, scaled to both players' ratings. The first to 20 correct answers wins, within 90 seconds.
Reach: combine five numbers with + − × ÷ to hit a target exactly, using each number once. Best of five rounds, 40 seconds each.
Recall: numbers flash one at a time and you type their sum. Each round adds a number until one player misses.

Speed, planning and memory are different skills, so each mode keeps its own Glicko-2 rating, starting at 1200. Your first 10 rated duels in a mode place you.

When the queue is quiet
If nobody near your rating is searching, Rally offers a ghost: a recorded run by a real player, labelled as a ghost on every screen. A ghost duel counts for half the rating change. You can also race a pace line or practise on your own.

Every day and every week
The daily is one Reach puzzle and five quick Sprint questions, the same for everyone that day. Your result shares as a grid that shows your path without the answer.
Each week you're placed in a league of 30 players near your level. When the week ends on Sunday evening, the top seven move up and the bottom five move down.
Play on consecutive days to build a streak. Streak freezes are earned by playing and can't be bought.

Friends and rooms
Add friends by their username or a profile link and challenge them directly. Rooms take a six-letter code; the host picks the mode, the length and whether the games are rated.

Fair play
Duels run on our servers, which check every answer and its timing. Reports and fair-play cases are reviewed by a person before any ban. Nothing that affects a rating is for sale.

Play your way
Left-handed and calculator-order keypads, large keys, reduced motion, and a blue alternative to the orange "you" colour. Haptics and sounds can each be turned off.

Rally Pro
All three modes, rated and unrated, the daily, leagues, friends and rooms for up to 4 players are free, with no daily limit. Rally Pro adds full results and rating trends for every past duel, the archive of past daily puzzles, and rooms for up to 8 players. Nothing in Pro changes a rating, matchmaking, XP or streaks.

Rally Pro is an auto-renewing subscription, monthly or yearly, with a 7-day free trial for new subscribers that you start from inside the app. Payment is charged to your Apple Account when the trial ends, or when you confirm if there's no trial. The subscription renews automatically at the price shown in the app unless you cancel at least 24 hours before the end of the current period. You can manage or cancel it in your Apple Account settings.

Rally has no ads and no third-party tracking. Accounts are for players aged 13 and over.

Terms of use: https://rally.app/terms
Privacy Policy: https://rally.app/privacy
```

## Age rating

Answer Apple's questionnaire as below, then set the age rating override to 13+, so the listing
matches the Terms and the age gate: nobody under 13 can make an account (`product.md` 5.2,
decision 4). Without the override the answers give a lower rating, and the listing would then
suggest the app is meant for younger children.

| Question | Answer | Why |
| --- | --- | --- |
| Cartoon or fantasy violence | None | |
| Realistic violence | None | |
| Prolonged graphic or sadistic violence | None | |
| Profanity or crude humour | None | |
| Mature or suggestive themes | None | |
| Horror or fear themes | None | |
| Medical or treatment information | None | |
| Alcohol, tobacco or drug use or references | None | |
| Simulated gambling | None | |
| Sexual content or nudity | None | |
| Graphic sexual content and nudity | None | |
| Contests | None | Leagues and leaderboards carry no prizes. |
| Gambling (real money) | No | |
| Loot boxes | No | Pro is a plain subscription; nothing is random. |
| Unrestricted web access | No | Links open Rally's own pages in the browser. |
| User-generated content | Yes | Usernames are chosen by players and shown to others. They're filtered at creation and can be reported; an upheld report forces a rename. There is no chat and no photo upload. |
| Messaging and chat | No | |
| Advertising | No | |
| Age assurance | Yes | The birth month is asked at sign-up; under 13 gets no account. |
| Parental controls | No | |
| Made for Kids | No | |

## App Privacy

Data linked to the player is collected for the reasons below. None of it is used for tracking:
the app sets `NSPrivacyTracking` to false, contains no advertising, attribution or third-party
analytics SDK, and never shows the App Tracking Transparency prompt. Crash reports are not linked
to the player, because Sentry is set up with no user, device name, screenshots or view hierarchy
(`apps/app/src/crash.ts`).

Each row's key is what `pnpm e2e:store` checks against the code: every table column, analytics
event and SDK that collects something maps to one of these keys, and every key here must have a
source in the code.

| Key | Apple data type | Linked | Tracking | Purposes | What and where |
| --- | --- | --- | --- | --- | --- |
| `email` | Contact info: Email address | Yes | No | App functionality | Sign-in codes and account email, held by Neon Auth, not in Rally's tables |
| `user-id` | Identifiers: User ID | Yes | No | App functionality | `players.id`, the username and past usernames (`names`) |
| `device-id` | Identifiers: Device ID | Yes | No | App functionality | `devices`: the install id the app makes, the push token and the App Attest or Play Integrity verdict |
| `coarse-location` | Location: Coarse location | Yes | No | App functionality | `players.country` (from the store region or the request's country, editable) and `players.timezone`, for the country board, league bands and local days |
| `gameplay` | User content: Gameplay content | Yes | No | App functionality | Matches, answers and their times, ratings, daily attempts, drills, streak days, league groups, friends and blocks |
| `other-content` | User content: Other user content | Yes | No | App functionality | The optional note on a report |
| `other-data` | Other data: Other data types | Yes | No | App functionality | The birth month (`players.born`), for the age rules |
| `purchases` | Purchases: Purchase history | Yes | No | App functionality | Rally Pro events from RevenueCat (`purchases`), and the trial and subscribe events |
| `product-interaction` | Usage data: Product interaction | Yes | No | Analytics | The first-party events in `packages/contract/src/events.ts`, sent only while Product analytics is on |
| `crash-data` | Diagnostics: Crash data | No | No | App functionality | Sentry crash reports, scrubbed |
| `performance-data` | Diagnostics: Performance data | No | No | App functionality | Sentry session health (crash-free sessions), with no user attached |

Not collected: name, phone number, physical address, precise location, contacts, photos or
videos, audio, browsing or search history, health, financial details beyond purchase history,
sensitive info, advertising data. The camera reads a room's QR code on the device; no image
leaves the phone.

## In-app purchases

One auto-renewable subscription group with two products at the same level, so a player can move
between them. The product ids are the ones in `apps/app/src/purchase.ts`, and RevenueCat's `pro`
entitlement includes both.

- **Subscription group reference name:** Rally Pro
- **Group display name (all locales):** Rally Pro

| Product id | Reference name | Duration | Working US price | Introductory offer |
| --- | --- | --- | --- | --- |
| `rally_pro_yearly` | Rally Pro yearly | 1 year | $39.99 | Free trial, 1 week, new subscribers, every territory |
| `rally_pro_monthly` | Rally Pro monthly | 1 month | $5.99 | Free trial, 1 week, new subscribers, every territory |

The prices are the working prices from `product.md` 5.5, with regional prices set through the
store's tiers (decision 5, pending). The app shows whatever price the store returns, so changing
a price needs no build.

Display name and description for each product (30 and 45 characters):

<!-- field: appstore.iap.yearly.name -->
```text
Rally Pro, yearly
```

<!-- field: appstore.iap.yearly.description -->
```text
Full history, daily archive and rooms of 8
```

<!-- field: appstore.iap.monthly.name -->
```text
Rally Pro, monthly
```

<!-- field: appstore.iap.monthly.description -->
```text
Full history, daily archive and rooms of 8
```

Each product's review screenshot is the Subscription screen (`06-subscription` in the gallery),
and its review note is the purchase path in the App Review notes below.

## App Review notes (4,000 characters)

The review account is `DEMO_ACCOUNTS.review` from `packages/db/src/demo.ts`: placed in every
mode, with friends and a league, and no Pro. In the sign-in information fields, the user name is
its email and the password field holds the 6-digit code described below.

<!-- field: appstore.review-notes -->
```text
Rally is a live mental maths duel game. Signing in is by email code, Sign in with Apple or Google.

Review account: review@rally.test (username store_review). On the first screen tap "I have an account", then "Continue with email", enter the address and type the 6-digit code from the Password field of this submission. No email is sent for this account. The account is placed in all three modes, has friends and a weekly league, and has no Pro.

To play: Play tab, pick Sprint, Reach or Recall, then Play. If no other player is searching, a ghost (a recorded run by a real player, labelled as such) is offered after 8 seconds and can be accepted at once.

Rally Pro (auto-renewable, monthly or yearly, 7-day free trial for new subscribers): You tab, the settings button, then Subscription. Choose a plan and start the trial through the sandbox purchase sheet. Restore purchases is on the same screen. Pro adds full results for past duels, the daily archive and rooms of 8; nothing in Pro changes a rating.

Account deletion: You tab, settings, Account, Delete account. The account is switched off at once and deleted after 30 days.

Age: the birth month is asked at sign-up and nobody under 13 can make an account. There is no chat and no photo upload; usernames are filtered and can be reported from a profile or a result.

The camera is used only to scan a room's QR code. Notification permission is never asked at launch, only when the player turns on a streak reminder or sends their first challenge.
```
