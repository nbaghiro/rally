#!/bin/sh
# Runs the Maestro flows on one platform against Metro on 9503 (METRO_PORT to use another) and the
# Worker on 9501.
#   run.sh ios|android            the whole suite (the numbered flows, in order)
#   run.sh ios|android f.yaml...  just those flows
#   run.sh ios|android gallery    flows/gallery.yaml: every screen into .docs/design/<platform>/
#                                 and the animated screens recorded into .tmp/motion/<platform>/
# iOS runs on "Shared iPhone 17 Pro"; Android on the existing Linework_Pixel emulator, which
# reaches this Mac's ports through adb reverse. The development build must be installed first
# (`pnpm --filter app ios` or `android`). Output goes to .tmp/maestro/<platform>, never
# ~/.maestro/tests.
# The sign-in flows read their codes from CODE_URL (the fakes' Mailpit reader by default) and
# make addresses from EMAIL_BASE; STAND_INS=0 tells them a person finishes the provider pages.
# `pnpm e2e:signin` sets all three for a run against Neon.
# The device relay (scripts/device-relay.ts, 9515) runs for the length of the run: it delivers the
# push sink's last message to the device and records the screen, which flows can't do themselves.
set -eu
cd "$(dirname "$0")"
METRO_PORT="${METRO_PORT:-9503}"
PLATFORM="${1:?ios or android}"
shift
FLOWS_GIVEN=0
GALLERY=0
if [ "${1:-}" = "gallery" ]; then
    GALLERY=1
    shift
    set -- flows/gallery.yaml "$@"
fi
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
        # A flow that stopped while offline (20-offline) can leave airplane mode on.
        "$ADB" -s "$DEVICE" shell cmd connectivity airplane-mode disable || true
        for port in 9501 "$METRO_PORT" 9506 9509 9511 9514 9515; do "$ADB" -s "$DEVICE" reverse "tcp:$port" "tcp:$port"; done
        ;;
    *)
        echo "Say ios or android." >&2
        exit 1
        ;;
esac

curl -sf "http://localhost:$METRO_PORT/status" | grep -q running || {
    echo "Metro isn't running on $METRO_PORT. Start it with pnpm app." >&2
    exit 1
}
curl -sf http://localhost:9501/v1/health | grep -q '"ok":true' || {
    echo "The Worker isn't running on 9501. Start it with pnpm dev." >&2
    exit 1
}

# Most flows play bots from the bots control.
if [ "$FLOWS_GIVEN" = 0 ] || ! echo "$*" | grep -qE "^0[1-4]-[a-z-]+\.yaml( 0[1-4]-[a-z-]+\.yaml)*$"; then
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
APP_ID="${RALLY_APP_ID:-app.rally.duels}"
node "$ROOT/scripts/device-relay.ts" "$PLATFORM" "$DEVICE" "$APP_ID" >"$OUT/relay.log" 2>&1 &
RELAY=$!
restore() {
    kill "$RELAY" 2>/dev/null || true
    if [ "$PLATFORM" = android ]; then
        "$ADB" -s "$DEVICE" shell cmd connectivity airplane-mode disable >/dev/null 2>&1 || true
        "$ADB" -s "$DEVICE" reverse tcp:9501 tcp:9501 >/dev/null 2>&1 || true
    fi
}
trap restore EXIT INT TERM
before="$(ls "$HOME/.maestro/tests" 2>/dev/null || true)"
status=0
set -- --device "$DEVICE" test --test-output-dir "$OUT/run" -e APP_ID="$APP_ID" \
    -e CODE_URL="${CODE_URL:-http://localhost:9509/mail}" \
    -e EMAIL_BASE="${EMAIL_BASE:-rally-e2e@example.com}" \
    -e STAND_INS="${STAND_INS:-1}" -e METRO_PORT="$METRO_PORT" -e RELAY_URL="http://localhost:9515" "$@"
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
if [ "$GALLERY" = 1 ]; then
    DESIGN="$ROOT/.docs/design/$PLATFORM"
    mkdir -p "$DESIGN"
    find "$OUT/run" -path "*takeScreenshot*" -name "*.png" -exec cp {} "$DESIGN/" \;
fi
exit "$status"
