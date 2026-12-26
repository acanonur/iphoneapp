# Shared by the scripts that drive the simulator: picks an ordinary, current
# iPhone, starts it, and leaves its id in $UDID. Has a function that takes a
# picture of the app, too. Sourced, not run.
#
# PHONES (optional): the models to prefer, best first, separated by "|".

PHONES="${PHONES:-iPhone 17 Pro|iPhone 17|iPhone 16 Pro|iPhone 16}"
export PHONES
UDID=$(xcrun simctl list devices available -j | python3 -c '
import json, os, sys
devices = [d for runtime, ds in json.load(sys.stdin)["devices"].items() if "iOS" in runtime for d in ds]
phones = [d for d in devices if d["name"].startswith("iPhone")]
wanted = os.environ["PHONES"].split("|")
def rank(d):
    name = d["name"]
    return wanted.index(name) if name in wanted else 99
phones.sort(key=rank)
print(phones[0]["udid"] if phones else "")
')
if [ -z "$UDID" ]; then
  echo "No iPhone simulator is available."
  exit 1
fi
echo "Simulator: $(xcrun simctl list devices | grep "$UDID" | head -n 1)"

xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b
# The same clean status bar on every picture.
xcrun simctl status_bar "$UDID" override --time "9:41" --batteryState charged --batteryLevel 100 \
  --cellularBars 4 --wifiBars 3 --operatorName "" || true

# photo <file.png or file.jpg>
#
# Takes a picture of the screen, and makes sure that the app is on it. On a
# busy machine an app can take longer than usual to start, and then there is
# nothing but its logo yet. Such a picture is far smaller than one of any
# screen (as a PNG, half size: 50 KB instead of 150 and more).
photo() {
  PHOTO="$1"
  case "$PHOTO" in *.jpg) TYPE=jpeg ;; *) TYPE=png ;; esac
  PROBE="${TMPDIR:-/tmp}/yaver-photo.png"
  TRIES=0
  while :; do
    xcrun simctl io "$UDID" screenshot --type="$TYPE" "$PHOTO" >/dev/null 2>&1
    sips -s format png -Z 1748 "$PHOTO" --out "$PROBE" >/dev/null 2>&1 || break
    BYTES=$(wc -c < "$PROBE" | tr -d ' ')
    [ "$BYTES" -lt 90000 ] || break
    TRIES=$((TRIES + 1))
    if [ "$TRIES" -gt 15 ]; then
      echo "::error::$PHOTO: the app does not get past its logo"
      exit 1
    fi
    echo "  (nothing but the logo yet: waiting)"
    sleep 2
  done
  # It has only just appeared: once more, when everything is in its place.
  if [ "$TRIES" -gt 0 ]; then
    sleep 3
    xcrun simctl io "$UDID" screenshot --type="$TYPE" "$PHOTO" >/dev/null 2>&1
  fi
}
