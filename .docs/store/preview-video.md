# Preview video storyboard

One Sprint duel, start to result, in 26 seconds. The same cut is the App Store app preview (both
iPhone sizes) and the Google Play video (uploaded to YouTube, unlisted).

## Rules it follows

- Apple's app previews must show the app itself: everything is screen capture from the real app
  on the shared simulator, with no hands, device frames or footage from outside the app. Captions
  may be added over the capture.
- Length 15 to 30 seconds for Apple; this cut is 26. Portrait, exported at 886 × 1920, 30 fps,
  for both the 6.9-inch and 6.5-inch slots.
- The poster frame (what shows before play) is the duel at 12 to 10, the same moment as the first
  screenshot.
- Sound: the app's own key and result tones, no music. The preview plays muted by default, so
  nothing depends on the sound.
- Reduced motion is off for the capture, so the animations show as designed: `vsin` on the match
  reveal, `qs` on each question, `hot` on the score flips and `pop` on the result.

## Capture

Signed in as `amara@rally.test` against the local stack, the dev menu queues a Sprint bot
opponent shown as `priya.v` (a seeded account) at a fixed seed, so the duel is the same each take.
The bot answers on a recorded pace, so the duel ends at 20 to 17 within about 70 seconds; the
middle is cut down as below. Record with `xcrun simctl io <UDID> recordVideo` and edit in any
editor that exports H.264.

## Shots

| Time | Screen | What happens | Caption |
| --- | --- | --- | --- |
| 0:00 to 0:03 | Lobby | Sprint is picked and Play is tapped | Pick a mode |
| 0:03 to 0:06 | Matchmaking | Your plate slides in, the range widens, the other plate fills | Matched near your rating |
| 0:06 to 0:08 | Match reveal | Both plates meet; 3, 2, 1 | Same questions, same moment |
| 0:08 to 0:18 | Live duel | About ten questions answered on the keypad, one wrong answer with the shake and the 1-second lock, the lanes racing at 12 to 10 | First to 20 wins |
| 0:18 to 0:21 | Live duel | The last two answers, 20 to 17 | |
| 0:21 to 0:26 | Result | The win, then "How this was calculated" opens on the rating change | See how your rating moved |

Captions are set in Manrope 700, white on a 70% ink band at the top, at most 30 characters, and
never cover the scoreboard or the keypad.
