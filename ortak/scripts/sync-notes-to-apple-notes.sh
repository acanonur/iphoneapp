#!/usr/bin/env bash
#
# Copy the notes of a shared Mandalina project into Apple Notes on a Mac.
#
# iOS gives no app write access to Apple Notes, but macOS does — through
# AppleScript — so this is the one place the copy can be made automatically
# rather than through the share sheet. Notes are written into their own folder,
# so they never get mixed up with anything you wrote by hand.
#
# Usage:
#   export ORTAK_URL=https://mandalina.example.com
#   export ORTAK_TOKEN=...            # "A token for a script" in the README
#   ~/mandalina-app/ortak/scripts/sync-notes-to-apple-notes.sh [folder-name]
#
# On a schedule, e.g. every 30 minutes:
#   */30 * * * * ORTAK_URL=... ORTAK_TOKEN=... ~/mandalina-app/ortak/scripts/sync-notes-to-apple-notes.sh
#
# One direction only: Mandalina → Apple Notes. Editing the copy in Notes does not
# come back, and the next run overwrites it. Mandalina stays the shared original.
# What is deleted in Mandalina stays in Notes.

set -euo pipefail

if [[ -z "${ORTAK_URL:-}" || -z "${ORTAK_TOKEN:-}" ]]; then
  echo "Set ORTAK_URL and ORTAK_TOKEN first." >&2
  echo "  export ORTAK_URL=https://mandalina.example.com" >&2
  echo "  export ORTAK_TOKEN=your-token" >&2
  exit 1
fi

if [[ "$(uname)" != "Darwin" ]]; then
  echo "This script only works on macOS — Apple Notes is scriptable there and nowhere else." >&2
  exit 1
fi

for tool in curl python3 osascript; do
  command -v "$tool" >/dev/null 2>&1 || { echo "Missing required tool: $tool" >&2; exit 1; }
done

echo "Fetching notes from ${ORTAK_URL}…"

# A big project comes in several answers. Each is one line here.
fetch_notes() {
  local since=0 answer
  while [[ -n "$since" ]]; do
    answer="$(curl -fsS \
      -H "Authorization: Bearer ${ORTAK_TOKEN}" \
      "${ORTAK_URL}/api/sync?since=${since}&kinds=notes")" || return 1
    printf '%s\n' "$answer"
    since="$(printf '%s' "$answer" | python3 -c '
import json, sys

data = json.load(sys.stdin)
print(data["rev"] if data.get("more") else "")
')" || return 1
  done
}

answers="$(fetch_notes)" || {
  echo "Could not get the notes. Check ORTAK_URL and ORTAK_TOKEN." >&2
  exit 1
}

# The AppleScripts take their values as arguments rather than having them pasted
# into the source, so there is no quoting to get wrong.

# What is in the folder already, one line each: the id of a copy and its title.
LIST_COPIES='
on run argv
  set folderName to item 1 of argv

  tell application "Notes"
    if not (exists folder folderName) then
      make new folder with properties {name:folderName}
    end if
    set noteIds to id of every note of folder folderName
    set noteNames to name of every note of folder folderName
  end tell

  set copies to ""
  repeat with n from 1 to (count of noteIds)
    set copies to copies & (item n of noteIds) & tab & (item n of noteNames) & linefeed
  end repeat
  return copies
end run
'

# Writes over the copy with this id, or makes a new one when there is no id, and
# returns the id.
WRITE_COPY='
on run argv
  set folderName to item 1 of argv
  set noteId to item 2 of argv
  set noteTitle to item 3 of argv
  set noteBody to item 4 of argv

  tell application "Notes"
    if noteId is "" then
      tell folder folderName
        set noteId to id of (make new note with properties {name:noteTitle, body:noteBody})
      end tell
    else
      set body of note id noteId to noteBody
    end if
  end tell
  return noteId
end run
'

no_access() {
  echo "Could not look into Notes. The first run needs permission: System Settings →" >&2
  echo "Privacy & Security → Automation → allow your terminal to control Notes." >&2
  exit 1
}

record_of() { printf '%s' "${HOME}/Library/Application Support/$1/apple-notes.tsv"; }

# The app used to be called Hane. Whoever has copies from then keeps them where they
# are. The oldest are in no record, so without one Notes itself is asked.
NAME=Mandalina
if [[ -e "$(record_of Hane)" ]]; then
  NAME=Hane
elif [[ ! -e "$(record_of Mandalina)" ]]; then
  has_hane="$(osascript -e 'tell application "Notes" to exists folder "Hane"')" || no_access
  if [[ "$has_hane" == true ]]; then NAME=Hane; fi
fi

FOLDER="${1:-$NAME}"

# Which copy belongs to which note, one line each: folder, note, copy. The title
# does not tell: several notes can have the same one, or none, and people change it.
RECORD="$(record_of "$NAME")"

copies="$(osascript -e "$LIST_COPIES" "$FOLDER")" || no_access

mkdir -p "$(dirname "$RECORD")"
touch "$RECORD"

# Emit NUL-delimited (note, copy, title, html), where the copy is empty for a note
# that has none yet. NUL is the one byte that cannot appear in the text itself, so
# titles and bodies containing newlines, quotes, emoji or backslashes survive intact.
plan_copies() {
  printf '%s\n' "$answers" | python3 -c '
import json, sys
from html import escape

folder, record = sys.argv[1:]

# A note that is changed while the answers come in is in two of them.
notes = {}
for answer in sys.stdin.buffer.read().splitlines():
    for note in json.loads(answer).get("changes", {}).get("notes", []):
        notes.pop(note["id"], None)
        notes[note["id"]] = note

def title(note):
    return (note.get("title") or "").strip() or "Untitled"

def as_shown(text):
    return " ".join(text.split()).casefold()

with open(3, encoding="utf-8", errors="replace") as lines:
    there = dict(line.rstrip("\n").split("\t", 1) for line in lines if "\t" in line)
with open(record, encoding="utf-8") as lines:
    entries = [line.rstrip("\n").split("\t") for line in lines]
copy_of = {note: copy for where, note, copy in entries if where == folder}

# A copy that is not in the record can only be told by its title. That goes for the
# ones that older versions of this script have made, with the last of several notes
# with one title in it, and for all of them once Notes has been set up anew.
new_here = not any(note in copy_of for note in notes)
spare = [copy for copy in there if copy not in copy_of.values()]
with open(record, "a", encoding="utf-8") as lines:
    for id, note in reversed(list(notes.items())):
        if note.get("deleted") or copy_of.get(id) in there or not (new_here or id in copy_of):
            continue
        same = [copy for copy in spare if as_shown(there[copy]) == as_shown(title(note))]
        if same:
            spare.remove(same[0])
            copy_of[id] = same[0]
            lines.write(f"{folder}\t{id}\t{same[0]}\n")

for id, note in notes.items():
    if note.get("deleted"):
        continue
    copy = copy_of.get(id)
    # Apple Notes renders its body as HTML, so escape the text and keep breaks.
    body = escape(note.get("body") or "", quote=False).replace("\n", "<br>")
    html = f"<h1>{escape(title(note), quote=False)}</h1>{body}"
    sys.stdout.write("\0".join([id, copy if copy in there else "", title(note), html, ""]))
' "$FOLDER" "$RECORD" 3<<< "$copies"
}

created=0
updated=0
failed=0

# Process substitution rather than a pipeline, so the counters below stay in
# this shell — and rather than "$(...)", which silently strips the NUL bytes the
# delimiting depends on.
while IFS= read -r -d '' note && IFS= read -r -d '' copy &&
  IFS= read -r -d '' title && IFS= read -r -d '' html; do
  if ! result="$(osascript -e "$WRITE_COPY" "$FOLDER" "$copy" "$title" "$html")"; then
    failed=$((failed + 1))
    echo "  ! failed: ${title}" >&2
  elif [[ -n "$copy" ]]; then
    updated=$((updated + 1))
    echo "  updated: ${title}"
  else
    created=$((created + 1))
    printf '%s\t%s\t%s\n' "$FOLDER" "$note" "$result" >> "$RECORD"
    echo "  created: ${title}"
  fi
done < <(plan_copies)

echo
echo "Done — ${created} created, ${updated} updated in the “${FOLDER}” folder in Notes."
if [[ "$failed" -gt 0 ]]; then
  echo "${failed} note(s) failed." >&2
  exit 1
fi
