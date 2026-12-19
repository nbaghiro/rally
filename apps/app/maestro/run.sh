#!/bin/sh
# Runs the Maestro flows on one platform against Metro on 9503 and the Worker on 9501.
#   run.sh ios|android            the whole suite (the numbered flows, in order)
#   run.sh ios|android f.yaml...  just those flows
# iOS runs on "Shared iPhone 17 Pro"; Android on the existing Linework_Pixel emulator, which
# reaches this Mac's ports through adb reverse. The development build must be installed first
# (`pnpm --filter app ios` or `android`). Output goes to .tmp/maestro/<platform>, never
# ~/.maestro/tests.
# The sign-in flows read their codes from CODE_URL (the fakes' Mailpit reader by default) and
# make addresses from EMAIL_BASE; STAND_INS=0 tells them a person finishes the provider pages.
# `pnpm e2e:signin` sets all three for a run against Neon.
set -eu
cd "$(dirname "$0")"
PLATFORM="${1:?ios or android}"
shift
FLOWS_GIVEN=0
[ "$#" -gt 0 ] && FLOWS_GIVEN=1
ROOT="$(cd ../../.. && pwd)"
OUT="$ROOT/.tmp/maestro/$PLATFORM"
SDK="$HOME/Library/Android/sdk"
ADB="$SDK/platform-tools/adb"

IOS="79F65AB7-1C89-46C4-8748-BA64272A6136"

case "$PLATFORM" in
    ios)
        DEVICE="$IOS"
        xcrun simctl boot "$IOS" 2>/dev/null || true
        ;;
    android)
        # The serial of the running Linework_Pixel, whichever console port it started on.
        DEVICE=""
        for serial in $("$ADB" devices | awk '/^emulator-/ { print $1 }'); do
            name="$("$ADB" -s "$serial" emu avd name 2>/dev/null | head -n 1 | tr -d '\r')"
            [ "$name" = "Linework_Pixel" ] && DEVICE="$serial"
        done
        if [ -z "$DEVICE" ]; then
            echo "Linework_Pixel isn't running. Start it with $SDK/emulator/emulator -avd Linework_Pixel." >&2
            exit 1
        fi
        for port in 9501 9503 9506 9509 9511 9514; do "$ADB" -s "$DEVICE" reverse "tcp:$port" "tcp:$port"; done
        ;;
    *)
        echo "Say ios or android." >&2
        exit 1
        ;;
esac

curl -sf http://localhost:9503/status | grep -q running || {
    echo "Metro isn't running on 9503. Start it with pnpm app." >&2
    exit 1
}
curl -sf http://localhost:9501/v1/health | grep -q '"ok":true' || {
    echo "The Worker isn't running on 9501. Start it with pnpm dev." >&2
    exit 1
}

# The live duel flow plays bots from the bots control.
if [ "$FLOWS_GIVEN" = 0 ] || echo "$*" | grep -q "06-live-bot"; then
    curl -sf http://localhost:9511/bots >/dev/null || {
        echo "The bots control isn't running on 9511. Start it with pnpm bots." >&2
        exit 1
    }
fi

# One Maestro run per machine. Matches Maestro's JVM only; the brackets stop it matching a shell
# that quotes this pattern.
while pgrep -f "[m]aestro\.cli\.AppKt .*test" >/dev/null; do
    echo "Another Maestro run is using a device; waiting." >&2
    sleep 20
done

rm -rf "$OUT"
mkdir -p "$OUT/shots"
before="$(ls "$HOME/.maestro/tests" 2>/dev/null || true)"
status=0
APP_ID="${RALLY_APP_ID:-app.rally.duels}"
set -- --device "$DEVICE" test --test-output-dir "$OUT/run" -e APP_ID="$APP_ID" \
    -e CODE_URL="${CODE_URL:-http://localhost:9509/mail}" \
    -e EMAIL_BASE="${EMAIL_BASE:-rally-e2e@example.com}" \
    -e STAND_INS="${STAND_INS:-1}" "$@"
if [ "$FLOWS_GIVEN" = 1 ]; then
    maestro "$@" || status=$?
else
    maestro "$@" [0-9]*.yaml || status=$?
fi
# Maestro also writes its log under ~/.maestro/tests; remove only the folders this run made.
for dir in $(ls "$HOME/.maestro/tests" 2>/dev/null); do
    echo "$before" | grep -qx "$dir" || rm -rf "$HOME/.maestro/tests/$dir"
done
find "$OUT/run" -path "*takeScreenshot*" -name "*.png" -exec cp {} "$OUT/shots/" \;
exit "$status"
