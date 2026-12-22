# Test accounts

How to run Rally on this Mac, and the accounts to sign in with. The accounts are ordinary accounts
in the local database, made by `pnpm db:seed` with 60 days of rated duels played out by the rules
package, so ratings, ghosts, leaderboards and leagues come from real Glicko-2 updates. The app has
nothing specific to them: you sign in through the sign-in screen with an email and a code, as
anyone would. Everything here runs against local stand-ins; no vendor is called.

## What you need

macOS with Xcode 26 and the iOS 26 simulator runtime, Android Studio with the SDK and the
`Linework_Pixel` emulator, Node 26, pnpm 10.33, Docker Desktop, and Maestro for the device flows.
Use only ports 9500 to 9519, and 19500 to 19519 for test stacks. On Naib's Mac, use only the
"Shared iPhone 17 Pro" simulator (`79F65AB7-1C89-46C4-8748-BA64272A6136`) and the existing
`Linework_Pixel` emulator, which other projects' apps also live on: never create, erase, rename or
shut down another device, never uninstall another project's app, and run one Maestro run at a time
(check `pgrep -fl maestro` first). Other builds run on the same Mac, so don't restart Docker or
touch other projects' containers or ports.

On your own Mac, create the simulator once with the same name, so `pnpm --filter app ios` and the
flows find it:

```sh
xcrun simctl create "Shared iPhone 17 Pro" \
    com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro \
    com.apple.CoreSimulator.SimRuntime.iOS-26-0
```

The app's `ios` script and `apps/app/maestro/run.sh` name the simulator by its UDID, so on another
Mac change those two to your device's UDID locally and leave the change out of commits.

## Running the services

```sh
pnpm install
pnpm services:up      # Postgres 18 on 9502 and Mailpit on 9506 (web) and 9507 (SMTP)
pnpm db:migrate
pnpm db:seed          # the demo data; --reset replaces what's there
pnpm dev              # the Worker on 9501, the site on 9500, the admin on 9505, the fakes on 9509
pnpm bots             # in another terminal: the bots control on 9511
```

`pnpm worker` copies `apps/worker/.dev.vars.example` to `.dev.vars` on the first run, with
`RALLY_STAND_INS=1`. Never print or commit `.env` or `.dev.vars`; `.env.example` and
`.dev.vars.example` name every variable the code reads, and `pnpm check:env` keeps them complete.
`curl localhost:9501/v1/health` answers `{"ok":true,"standIns":true}` when the stack is up.

The seed refuses anything but a local database unless told otherwise. Besides the accounts below,
it makes players across every division in each mode, a ghost pool for every mode and band, the
daily schedule for the next 60 days, leagues in several timezone bands, friends, a held player,
Pro and trial players, and one staff member per role.

## Running the app

```sh
pnpm app                         # Metro on 9503
pnpm --filter app ios            # builds and installs the development build on the simulator
pnpm --filter app android        # the same on Linework_Pixel
pnpm web                         # the web player in Expo's dev server on 9504
```

The first native build generates `ios/` and `android/` and takes several minutes; later runs only
need Metro unless native code or a dependency changed. From inside the emulator this Mac is
`10.0.2.2`, and `maestro/run.sh` sets up `adb reverse` for the ports the app uses. For a real phone
on the same network, start Metro with the Worker's LAN address in `EXPO_PUBLIC_API_URL` and point
the bots at it with `RALLY_API_URL`.

`pnpm build:assets` builds the site, the admin console and the web player into
`apps/worker/public`, so `http://localhost:9501` serves all three through the Worker as they'd be
deployed (the console on an `admin.` host, which the dev proxy maps to `admin.rally.localhost`).

## Signing in

Enter the account's email, tap Continue and type `000000`, the stand-in code. The code email still
goes through Mailpit, so you can read it at `http://localhost:9506`. Google and Apple open the
stand-in pages on 9509. Any other email makes a new account, which then asks for a birth month and
year and a username.

| Email               | Username       | What it shows                                                                 |
| ------------------- | -------------- | ----------------------------------------------------------------------------- |
| `amara@rally.test`  | `amara_o`      | The account in the design: Gold in Sprint, a long streak, friends and a league |
| `priya@rally.test`  | `priya.v`      | Amara's friend and rival, with recorded runs in the ghost pool                |
| `new@rally.test`    | `new_player`   | No rated games, so every rating shows as provisional                          |
| `pro@rally.test`    | `lena.m`       | Pro on the yearly plan, renewing                                              |
| `trial@rally.test`  | `tomasz.r`     | Three days into the 7-day Pro trial                                           |
| `held@rally.test`   | `quickfingers` | On a fair-play hold, waiting in the review queue with an open report          |
| `teen@rally.test`   | `sam_okafor`   | 15: challenges from friends only and not findable by username                 |
| `leaving@rally.test` | `olek`        | Asked to delete the account 10 days ago; signing in cancels it                |
| `review@rally.test` | `store_review` | For App Store and Play review: placed in every mode, friends, a league, no Pro |

The seed also leaves a guest with one unrated ghost duel, for trying Save your rating and the merge.
The accounts are defined in `packages/db/src/demo.ts`. `review@rally.test` signs in through the
stand-ins only; production needs its own path (see the production ticket in `launch-qa.md`).

**The admin console** at `http://localhost:9505` signs in through the Cloudflare Access stand-in
in the fakes. Use one address per role: `support@rally.test`, `moderator@rally.test`,
`reviewer@rally.test` or `admin@rally.test`. Any other address is refused as not on staff.

## Developer tools

Development builds open `rally:///dev` (on the web, `/dev` on 9504). The keys run in this order,
then the screen in `open` opens and the status reads "Ready":

- `as=amara` (any demo account's key: `amara`, `priya`, `newcomer`, `pro`, `trial`, `held`, `teen`,
  `leaving`, `review`) signs out and in again with the stand-in code; `as=guest` makes a new guest
  and `as=out` signs out.
- `motion`, `palette`, `hand`, `layout`, `size` set reduced motion, the you colour and the keypad.
- `clock=reset`, `clock=+1d` (or `+2h`, `+30m`) or an ISO time move the Worker's dev clock.
- `job=hourly`, `ghosts`, `nightly` or `monthly` runs that cron job now.
- `pro=trial`, `buy`, `renew`, `cancel`, `billing`, `expire` or `refund` sends that RevenueCat
  event through the fakes for the signed-in player.
- `bot=queue`, `accept`, `challenge`, `room` or `idle`, with `mode`, `rated`, `rating`, `speed`,
  `accuracy`, `behaviour` (`normal`, `cheater`, `disconnector`, `resigner`), `to`, `from` and
  `code`, starts a bot through the bots control.

For example `xcrun simctl openurl booted "rally:///dev?as=amara&bot=queue&mode=sprint&open=/search"`
puts Amara in the Sprint queue with a bot already searching. On Android use
`adb shell am start -d "<link>"`. `POST /v1/dev/config` sets maintenance or the minimum protocol for
the lobby states. Every dev route answers only with stand-ins on, and store builds have no `/dev`
route.

`pnpm bots duel --mode reach --rated` plays two bots against each other and prints both results.

## The test suites

| Command                        | What it runs                                                                       |
| ------------------------------ | ---------------------------------------------------------------------------------- |
| `pnpm check`                   | Coverage, format, lint, type checks, unit and object tests, ports, env, schema and the Linear plan |
| `pnpm test:db`                 | The database and seed tests, each in a throwaway database                          |
| `pnpm e2e:site`, `e2e:web`, `e2e:admin`, `e2e:store` | Playwright against a test stack on 19501, started when nothing answers there |
| `pnpm e2e:api [file]`          | The API journeys with two scripted players                                         |
| `pnpm e2e:ios [flow.yaml …]`   | Maestro on the shared simulator; output in `.tmp/maestro/ios`                      |
| `pnpm e2e:android [flow.yaml …]` | Maestro on `Linework_Pixel`; output in `.tmp/maestro/android`                     |
| `pnpm e2e:ios gallery`         | Every screen into `.docs/design/ios/` (and `android` the same)                     |

The device flows need the services, Metro and the bots running. They sign in through the sign-in
screen and start bots over HTTP; pushes are checked in the fake sink and delivered to the device by
the relay on 9515. The admin suite and `pnpm e2e:api` share the stack on 19501 and move its dev
clock, so run them one after the other; `pnpm e2e:purchase --dry-run` starts its own stack and
refuses to run while another is on 19501.

## Things worth trying

- **A rated duel.** As amara, play Sprint against a bot, then Reach and Recall from the tiles, and
  open "How this was calculated" on each result.
- **The ghost offer.** Search with no bot and wait 8 seconds.
- **A room.** Make a room, then start two bots with `bot=room&code=…` and play it.
- **The daily.** Play today's daily, then `clock=+1d` for tomorrow's.
- **A league week.** Open League, move the clock to Sunday 21:05 and run `job=hourly`.
- **Fair play.** Start a `cheater` bot for a few duels, run `job=nightly`, and review it in the
  console as reviewer@rally.test.
- **Pro.** As amara, open the daily archive, start the trial, then send `pro=billing` and
  `pro=expire`.
- **Offline.** On the emulator, turn on airplane mode and open the app, the daily and Practice. A
  flow can't take the iOS simulator offline, so on iPhone this needs a real phone.
