#!/bin/bash
# Double-click this file in the Finder to tell the iPhone app which server it
# belongs to: the one that is there for everybody who installs the app. Do it
# once, on the Mac on which you build the app, after that server is running
# (docs/server-for-everybody.md says how to set it up).

main() {
  cd "$(dirname "$0")" || exit 1
  # Where XcodeGen usually lives, in case this window does not know.
  export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
  local settings=ios/Config/Local.xcconfig
  local now
  now=$(sed -n 's/^YAVER_SERVER *= *//p' "$settings" 2>/dev/null | tail -n 1)

  echo
  if [ -n "$now" ]; then
    echo "  The app belongs to the server   $now"
  else
    echo "  The app belongs to no server yet: everybody would need one of their own."
  fi
  echo
  echo "  Type the address of the server, for example   yaver.example.com"
  if [ -n "$now" ]; then
    echo "  (or the word   home   to go back to a server on your own computer)"
  fi
  echo "  and press Enter. Press Enter alone to leave everything as it is."
  echo
  local typed address
  read -r -p "  Address: " typed
  address=$(clean "$typed")

  if [ -z "$address" ]; then
    echo
    echo "  Nothing has been changed."
    pause
    return
  fi

  if [ "$address" = home ]; then
    write "$settings" ""
  else
    case "$address" in
      *[!A-Za-z0-9.:-]*) fail "That does not look like an address. It should look like   yaver.example.com" ;;
    esac
    check "$address"
    write "$settings" "$address"
  fi

  command -v xcodegen >/dev/null 2>&1 ||
    fail "The address is saved, but one tool is missing. Open the Terminal, type   brew install xcodegen   and press Enter. (If it says 'command not found: brew', install Homebrew first: https://brew.sh) Then double-click \"Update Yaver.command\"."
  echo
  (cd ios && ./generate.sh) || fail "The address is saved, but the Xcode project could not be prepared."
  open ios/AISecretary.xcodeproj

  echo
  if [ "$address" = home ]; then
    echo "  Done. The app looks for a server on your own computer again."
  else
    echo "  Done. The app now belongs to   $address"
    echo "  Whoever installs it connects by itself and sets nothing up."
  fi
  echo
  echo "  In Xcode (it is opening now): choose your iPhone at the top and press ▶."
  pause
}

# "https://yaver.example.com/health " → "yaver.example.com"
clean() {
  printf '%s' "$1" | tr -d '[:space:]' | sed -e 's|^[A-Za-z]*://||' -e 's|/.*$||'
}

# Asks the server whether it is one for everybody.
check() {
  local scheme=https answer
  case "$1" in
    # A computer at home, for trying things out.
    localhost* | *.local | *.local:* | 127.* | 10.* | 192.168.*) scheme=http ;;
  esac
  echo
  echo "  Asking $scheme://$1 …"
  answer=$(curl -fsS --max-time 30 "$scheme://$1/health" 2>/dev/null)
  case "$answer" in
    *'"service":"yaver"'*) ;;
    "") fail "Nobody answers there. Is the server running, and is the address right? Open   $scheme://$1/health   in Safari to look for yourself." ;;
    *) fail "Something answers there, but it is not a Yaver server. Check the address." ;;
  esac
  case "$answer" in
    *'"auth":"register"'*) ;;
    *) fail "This Yaver server is meant for one person, not for everybody. On the server, set   HOSTED   to   true   (docs/server-for-everybody.md), then try again." ;;
  esac
  echo "  It is there, and it is a server for everybody."
}

# Writes the address down, and leaves every other line of the file alone.
write() {
  local others
  others=$(grep -v -e '^YAVER_SERVER' -e '^// The server this app belongs to' "$1" 2>/dev/null)
  {
    if [ -n "$others" ]; then printf '%s\n' "$others"; fi
    if [ -n "$2" ]; then
      printf '// The server this app belongs to (without "https:", which would start a comment here).\n'
      printf 'YAVER_SERVER = %s\n' "$2"
    fi
  } > "$1.new" && mv "$1.new" "$1" || fail "The address could not be saved in $1."
}

pause() {
  echo
  read -r -p "Press Enter to close this window. " _
}

fail() {
  echo
  echo "  $1"
  pause
  exit 1
}

main "$@"; exit
