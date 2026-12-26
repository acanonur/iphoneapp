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
# Once more with the large text somebody may have set on their iPhone, in
# German, which has the longest words: nothing may be cut off or overlap.
LARGE_STAGES="shared-onboarding shared-data shared-home shared-offline shared-brief shared-used-up"
LARGE_STAGES="$LARGE_STAGES call report failed shared-letter translator settings shared-settings"

. "$(dirname "$0")/simulator.sh"
xcrun simctl install "$UDID" "$APP"

# photograph <language> <folder> <stage>…
photograph() {
  LANGUAGE="$1"; FOLDER="$OUT/$2"; shift 2
  case "$LANGUAGE" in
    de) LOCALE=de_DE; NAME="Jonas Becker"; CALLS=tr ;;
    tr) LOCALE=tr_TR; NAME="Deniz Kaya"; CALLS=de ;;
    *)  LOCALE=en_GB; NAME="Deniz Kaya"; CALLS=de ;;
  esac
  mkdir -p "$FOLDER"
  for STAGE in "$@"; do
    xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
    xcrun simctl launch "$UDID" "$BUNDLE" \
      -yaverStage "$STAGE" \
      -AppleLanguages "($LANGUAGE)" -AppleLocale "$LOCALE" \
      -aisecretary.onboarded YES \
      -aisecretary.userName "$NAME" \
      -aisecretary.reportLanguage "$LANGUAGE" \
      -aisecretary.callLanguage "$CALLS" >/dev/null
    sleep 3
    xcrun simctl io "$UDID" screenshot "$FOLDER/$STAGE.png" >/dev/null 2>&1
    # Half size is plenty to judge a layout, and keeps the branch small.
    sips -Z 1748 "$FOLDER/$STAGE.png" >/dev/null 2>&1 || true
    echo "  $(basename "$FOLDER")/$STAGE"
  done
}

for EACH in en de tr; do
  # shellcheck disable=SC2086 # the stages are words
  photograph "$EACH" "$EACH" $STAGES
done

xcrun simctl ui "$UDID" content_size accessibility-large
# shellcheck disable=SC2086
photograph de de-large-text $LARGE_STAGES
xcrun simctl ui "$UDID" content_size large
xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
