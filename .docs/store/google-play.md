# Google Play listing

What Play Console asks for, from `product.md` 6.1 and what the code does today. As in
`app-store.md`, each text field sits in a marked block that `pnpm e2e:store` checks against
Play's limit, and the data safety answers are checked against the code.

## App details

- **Package:** `app.rally.duels` (`RALLY_APP_ID`).
- **App or game:** Game. **Category:** Puzzle.
- **Free or paid:** Free, with in-app purchases (Rally Pro).
- **Contains ads:** No.
- **Website:** `https://rally.app`. **Privacy policy:** `https://rally.app/privacy`.
- **Default language:** English (United States), with an English (United Kingdom) translation
  that uses "maths".

## Title (30 characters)

<!-- field: play.title.en-US -->
```text
Rally: Mental Math Duels
```

<!-- field: play.title.en-GB -->
```text
Rally: Mental Maths Duels
```

## Short description (80 characters)

The same in both languages, as `product.md` 6.1 gives it.

<!-- field: play.short -->
```text
Race a real player through the same sums. Ratings for each mode.
```

## Full description (4,000 characters)

English (United States):

<!-- field: play.full.en-US -->
```text
Rally is a live mental math game for two players. You're matched with someone near your rating, you both get the same questions at the same moment, and the first to 20 correct answers wins.

Three modes, three ratings
• Sprint: addition, subtraction, multiplication and division, scaled to both players' ratings. The first to 20 correct answers wins, within 90 seconds.
• Reach: combine five numbers with + − × ÷ to hit a target exactly, using each number once. Best of five rounds, 40 seconds each.
• Recall: numbers flash one at a time and you type their sum. Each round adds a number until one player misses.

Speed, planning and memory are different skills, so each mode keeps its own Glicko-2 rating, starting at 1200. Your first 10 rated duels in a mode place you.

When the queue is quiet
If nobody near your rating is searching, Rally offers a ghost: a recorded run by a real player, labelled as a ghost on every screen. A ghost duel counts for half the rating change. You can also race a pace line or practise on your own.

Every day and every week
• The daily is one Reach puzzle and five quick Sprint questions, the same for everyone that day. Your result shares as a grid that shows your path without the answer.
• Each week you're placed in a league of 30 players near your level. When the week ends on Sunday evening, the top seven move up and the bottom five move down.
• Play on consecutive days to build a streak. Streak freezes are earned by playing and can't be bought.

Friends and rooms
Add friends by their username or a profile link and challenge them directly. Rooms take a six-letter code; the host picks the mode, the length and whether the games are rated.

Fair play
Duels run on our servers, which check every answer and its timing. Reports and fair-play cases are reviewed by a person before any ban. Nothing that affects a rating is for sale.

Play your way
Left-handed and calculator-order keypads, large keys, reduced motion, and a blue alternative to the orange "you" colour. Haptics and sounds can each be turned off.

Rally Pro
All three modes, rated and unrated, the daily, leagues, friends and rooms for up to 4 players are free, with no daily limit. Rally Pro adds full results and rating trends for every past duel, the archive of past daily puzzles, and rooms for up to 8 players. Nothing in Pro changes a rating, matchmaking, XP or streaks.

Rally Pro is a monthly or yearly subscription with a 7-day free trial for new subscribers that you start from inside the app. It renews automatically until you cancel, which you can do at any time in Google Play under Payments and subscriptions.

Rally has no ads and no third-party tracking. Accounts are for players aged 13 and over.

Terms of use: https://rally.app/terms
Privacy Policy: https://rally.app/privacy
```

English (United Kingdom):

<!-- field: play.full.en-GB -->
```text
Rally is a live mental maths game for two players. You're matched with someone near your rating, you both get the same questions at the same moment, and the first to 20 correct answers wins.

Three modes, three ratings
• Sprint: addition, subtraction, multiplication and division, scaled to both players' ratings. The first to 20 correct answers wins, within 90 seconds.
• Reach: combine five numbers with + − × ÷ to hit a target exactly, using each number once. Best of five rounds, 40 seconds each.
• Recall: numbers flash one at a time and you type their sum. Each round adds a number until one player misses.

Speed, planning and memory are different skills, so each mode keeps its own Glicko-2 rating, starting at 1200. Your first 10 rated duels in a mode place you.

When the queue is quiet
If nobody near your rating is searching, Rally offers a ghost: a recorded run by a real player, labelled as a ghost on every screen. A ghost duel counts for half the rating change. You can also race a pace line or practise on your own.

Every day and every week
• The daily is one Reach puzzle and five quick Sprint questions, the same for everyone that day. Your result shares as a grid that shows your path without the answer.
• Each week you're placed in a league of 30 players near your level. When the week ends on Sunday evening, the top seven move up and the bottom five move down.
• Play on consecutive days to build a streak. Streak freezes are earned by playing and can't be bought.

Friends and rooms
Add friends by their username or a profile link and challenge them directly. Rooms take a six-letter code; the host picks the mode, the length and whether the games are rated.

Fair play
Duels run on our servers, which check every answer and its timing. Reports and fair-play cases are reviewed by a person before any ban. Nothing that affects a rating is for sale.

Play your way
Left-handed and calculator-order keypads, large keys, reduced motion, and a blue alternative to the orange "you" colour. Haptics and sounds can each be turned off.

Rally Pro
All three modes, rated and unrated, the daily, leagues, friends and rooms for up to 4 players are free, with no daily limit. Rally Pro adds full results and rating trends for every past duel, the archive of past daily puzzles, and rooms for up to 8 players. Nothing in Pro changes a rating, matchmaking, XP or streaks.

Rally Pro is a monthly or yearly subscription with a 7-day free trial for new subscribers that you start from inside the app. It renews automatically until you cancel, which you can do at any time in Google Play under Payments and subscriptions.

Rally has no ads and no third-party tracking. Accounts are for players aged 13 and over.

Terms of use: https://rally.app/terms
Privacy Policy: https://rally.app/privacy
```

## Graphics and video

- **App icon:** 512 × 512 PNG, rendered by `pnpm brand` from `packages/brand`.
- **Feature graphic:** 1024 × 500, described in `screenshots.md`.
- **Phone screenshots:** the six in `screenshots.md`, at 1080 × 1920.
- **Video:** the YouTube upload of the preview in `preview-video.md`, unlisted, linked by URL.

## Subscriptions

Two subscriptions, each with one auto-renewing base plan and one free-trial offer. The product ids
match `apps/app/src/purchase.ts`; RevenueCat reports a Play purchase as
`<product id>:<base plan id>`, which the app matches by prefix.

| Product id | Base plan id | Billing period | Working US price | Offer id | Offer |
| --- | --- | --- | --- | --- | --- |
| `rally_pro_yearly` | `yearly` | 1 year | $39.99 | `free-week` | 7-day free trial, new customers only |
| `rally_pro_monthly` | `monthly` | 1 month | $5.99 | `free-week` | 7-day free trial, new customers only |

Both have a grace period and account hold, as RevenueCat expects, so a failed payment keeps Pro
on during the grace period (`product.md` 5.5). Prices are working prices until decision 5 is
settled.

Name of each subscription (55 characters) and its benefits (up to 4, 40 characters each):

<!-- field: play.sub.yearly.name -->
```text
Rally Pro, yearly
```

<!-- field: play.sub.monthly.name -->
```text
Rally Pro, monthly
```

<!-- field: play.sub.benefits -->
```text
Full results for every past duel
Rating trends for each mode
The archive of past daily puzzles
Rooms for up to 8 players
```

## Content rating (IARC)

Category: Game. Answers to the questionnaire:

| Question | Answer | Why |
| --- | --- | --- |
| Violence | No | |
| Fear or horror | No | |
| Sexuality or nudity | No | |
| Language (profanity, crude humour) | No | |
| Controlled substances | No | |
| Gambling or simulated gambling | No | |
| Crude humour | No | |
| Users can interact or exchange content | Yes | Players see each other's usernames and play live duels. There is no chat and no free-text messaging; usernames are filtered and reportable. |
| Shares the user's current physical location with other users | No | The country on a country board is set by the player and is not a physical location. |
| Allows users to purchase digital goods | Yes | Rally Pro subscription. |
| Unrestricted internet access | No | Links open Rally's own pages. |
| Random items purchased with real money | No | |

## Target audience and content

- **Target age groups:** 13 to 15, 16 to 17, and 18 and over.
- **Designed for children:** No. The app isn't in the Families programme, has no ads, and blocks
  account creation under 13 (`product.md` 5.2, decision 4).
- **Could the listing unintentionally appeal to children:** No. The listing describes a rated
  competitive game for teenagers and adults, uses no characters or child-directed art, and states
  the 13+ account age.
- **Ads:** none. **News app:** no. **Government app:** no. **Financial features:** none.
- **Health apps:** not a health app.

## App access (testing notes for review)

All functionality needs an account beyond the first guest duel. The review account and the
steps are the same as in `app-store.md`'s App Review notes:

<!-- field: play.access -->
```text
Sign in by email: on the first screen tap "I have an account", then "Continue with email". Email: review@rally.test. Code: the 6-digit code in these instructions' password field. No email is sent for this account. It is placed in all three modes and has friends and a weekly league. Rally Pro: You tab, settings, Subscription, then start the free trial through the Google Play test purchase. Account deletion: You tab, settings, Account, Delete account.
```

## Data safety

Answers to the form, matching the App Store privacy label row for row: each Play key below
names the App Store key it corresponds to, and `pnpm e2e:store` checks that the two sets agree.

- **Does the app collect or share any of the required user data types?** Yes.
- **Is all user data encrypted in transit?** Yes. Store builds refuse any API address that isn't
  `https` (`apps/app/app.config.ts`), and duels use `wss`.
- **Can users request that their data is deleted?** Yes: in the app under You, Settings, Account,
  Delete account, and on the web at `https://rally.app/delete-account`.
- **Shared with third parties:** No. Neon (database and sign-in), Cloudflare (hosting),
  RevenueCat (purchases), Expo (push delivery), Resend (email) and Sentry (crash reports) process
  data on Rally's behalf, which Play counts as service providers rather than sharing.
- **Independent security review:** No.

| Key | Play data type | Apple key | Collected | Optional | Ephemeral | Purposes |
| --- | --- | --- | --- | --- | --- | --- |
| `email` | Personal info: Email address | `email` | Yes | No (needed for an account) | No | App functionality, Account management |
| `user-ids` | Personal info: User IDs | `user-id` | Yes | No | No | App functionality, Account management |
| `other-info` | Personal info: Other info (birth month) | `other-data` | Yes | No | No | App functionality, Account management |
| `approximate-location` | Location: Approximate location | `coarse-location` | Yes | No | No | App functionality |
| `device-ids` | Device or other IDs | `device-id` | Yes | No | No | App functionality, Fraud prevention, security and compliance |
| `other-actions` | App activity: Other actions (gameplay, friends) | `gameplay` | Yes | No | No | App functionality, Fraud prevention, security and compliance |
| `other-ugc` | App activity: Other user-generated content (report notes) | `other-content` | Yes | Yes | No | App functionality |
| `app-interactions` | App activity: App interactions | `product-interaction` | Yes | Yes (Settings, Privacy, Product analytics) | No | Analytics |
| `purchase-history` | Financial info: Purchase history | `purchases` | Yes | Yes | No | App functionality |
| `crash-logs` | App info and performance: Crash logs | `crash-data` | Yes | No | No | App functionality |
| `diagnostics` | App info and performance: Diagnostics | `performance-data` | Yes | No | No | App functionality |

Not collected: name, address, phone number, race, political or religious beliefs, sexual
orientation, precise location, web browsing, financial details other than purchase history,
health and fitness, messages, photos and videos (the QR scanner reads frames on the device and
uploads nothing), audio, files and documents, calendar, contacts, installed apps, in-app search
history.
