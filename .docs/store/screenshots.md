# Screenshot plan

Six screenshots, built from the Rally screens in `.scratchpad/rally/app.html` and captured from
the real app, in the order `product.md` 6.1 gives: live duel, result with rating maths, daily,
league, three modes, profile. The same six go to both stores, with the same captions in every
English locale.

## How they're made

1. The screen gallery signs in as `amara@rally.test` (the account the design shows: Gold in
   Sprint, a long streak, friends and a league) with the dev clock fixed, and captures each source
   screen below on the shared iPhone 17 Pro simulator and the `Linework_Pixel` emulator. Its
   captures land in `.docs/design/ios/` and `.docs/design/android/` under the names in the
   Source column, after the gallery's number (`63-results-sprint` for `results-sprint`). The
   status bar is set with `xcrun simctl status_bar` (9:41, full battery and signal) before the
   run.
2. Each store image is the capture inside a plain phone outline on a Rally background, with the
   caption above it in Kanit italic 900. Backgrounds alternate as on the site's mode cards:
   orange (`signal`), ink and sun, with the hatch at 7% white over each.
3. The finished images go to `.docs/store/screenshots/` in the folders below. Nothing in a
   screenshot is mocked up: scores, names and ratings are whatever the seeded demo shows, and the
   opponent in the duel and result shots is `priya.v`, a seeded account.

`pnpm e2e:store` checks both steps once they've run: every source capture exists after the
gallery has written its folder, and every store image exists at the exact size once
`.docs/store/screenshots/` exists.

## Sizes

| Folder | Store | Size (portrait) |
| --- | --- | --- |
| `ios-6.9` | App Store, 6.9-inch iPhone | 1320 × 2868 |
| `ios-6.5` | App Store, 6.5-inch iPhone | 1284 × 2778 |
| `android` | Google Play, phone | 1080 × 1920 |

The Play feature graphic is `android/feature-graphic.png` at 1024 × 500: the Rally wordmark and
"Live 1v1 mental maths" on orange, with the two lanes from the live duel (orange for you, hatched
ink for them) running across the lower third. No screenshot, price or ranking text in it.

## The six

| File | Source capture | Screen in the design | Caption | What it shows |
| --- | --- | --- | --- | --- |
| `01-duel.png` | `duel-sprint-playing` | 03 Live duel | Race a real player through the same sums | A Sprint duel mid-race: the split scoreboard at 12 to 10, both lanes of 20 bars, the question and the keypad |
| `02-result.png` | `results-rated-maths` | 04 Result | See exactly how your rating moved | The win with "How this was calculated" open: both ratings, the expected score and the change, and time per question |
| `03-daily.png` | `daily` | 05 Daily puzzle | One daily puzzle, the same for everyone | The day's puzzle before it starts: the hidden target on the hatch, the one-attempt rule and Five a day below |
| `04-league.png` | `league` | 06 League | A weekly league of 30 near your level | The league table with the move-up and move-down lines and the time left in the week |
| `05-modes.png` | `lobby` | 01 Lobby | Three modes, three separate ratings | The lobby with Sprint, Reach and Recall and each rating, and the Play button |
| `06-profile.png` | `you` | 07 Profile and streak | Your ratings, streak and history | The profile with the streak bars, a freeze, each mode's rating and recent duels |

Captions are at most 40 characters so they fit on two lines at the 6.5-inch width.

The in-app purchase review screenshot for App Store Connect is the gallery's `subscription`
capture as it is, without a frame.
