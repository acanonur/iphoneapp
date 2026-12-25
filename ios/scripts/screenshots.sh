#!/bin/sh
# Photographs every screen of the app in the simulator, in each of its three
# languages, over the ready-made data in Support/Staging.swift.
#
#   ios/scripts/screenshots.sh <path to AISecretary.app> <output folder>
#
# This is how the design is checked: the pictures show the real screens, as
# built, rather than what the code was meant to draw.
set -eu

APP="$1"
OUT="$2"
BUNDLE=com.canonur.aisecretary
# The app with a server of one's own, then what is different about it with the
# server that is there for everybody.
STAGES="onboarding connect home offline brief call report answered failed translator settings answering consent"
STAGES="$STAGES shared-onboarding shared-data shared-home shared-offline shared-brief shared-used-up"
STAGES="$STAGES shared-call shared-letter shared-settings shared-consent"

. "$(dirname "$0")/simulator.sh"
xcrun simctl install "$UDID" "$APP"

for LANGUAGE in en de tr; do
  case "$LANGUAGE" in
    de) LOCALE=de_DE; NAME="Jonas Becker"; CALLS=tr ;;
    tr) LOCALE=tr_TR; NAME="Deniz Kaya"; CALLS=de ;;
    *)  LOCALE=en_GB; NAME="Deniz Kaya"; CALLS=de ;;
  esac
  mkdir -p "$OUT/$LANGUAGE"
  for STAGE in $STAGES; do
    xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
    xcrun simctl launch "$UDID" "$BUNDLE" \
      -yaverStage "$STAGE" \
      -AppleLanguages "($LANGUAGE)" -AppleLocale "$LOCALE" \
      -aisecretary.onboarded YES \
      -aisecretary.userName "$NAME" \
      -aisecretary.reportLanguage "$LANGUAGE" \
      -aisecretary.callLanguage "$CALLS" >/dev/null
    sleep 3
    xcrun simctl io "$UDID" screenshot "$OUT/$LANGUAGE/$STAGE.png" >/dev/null 2>&1
    # Half size is plenty to judge a layout, and keeps the branch small.
    sips -Z 1748 "$OUT/$LANGUAGE/$STAGE.png" >/dev/null 2>&1 || true
    echo "  $LANGUAGE/$STAGE"
  done
done
xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
