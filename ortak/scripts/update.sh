#!/usr/bin/env bash
#
# Bring a copy of the code to the version that has just been fetched, and keep
# what somebody has changed in it.
#
# "Get the code" in the README runs this straight out of the new version,
# because an older copy does not have it yet:
#   git fetch origin HEAD && git show FETCH_HEAD:ortak/scripts/update.sh | bash
#
# Nothing is thrown away. Every version gets a branch of its own, so the one that
# was in use stays as it is, and changed files go into git's stash as well. At the
# end it says what is not in the new version, and how to get back to the old one.

set -euo pipefail
export LC_ALL=C

list() {
  printf '\n%s\n' "$1"
  printf '%s\n' "$2" | sed 's/^/  /'
}

cd "$(git rev-parse --show-toplevel)"
here="$(printf '%q' "$PWD")"

new="$(git rev-parse FETCH_HEAD)"
day="$(git log -1 --date=short --format=%cd "$new")"
version="mandalina-${day}-$(git rev-parse --short "$new")"

if git merge-base --is-ancestor "$new" HEAD; then
  echo "✓ You have the newest version of Mandalina, from ${day}."
  exit 0
fi

half="$(git diff --name-only --diff-filter=U)"
if [[ -n "$half" ]]; then
  list "✗ Nothing has been done, because these files are only half merged:" "$half"
  list "Put this copy aside, with everything in it, and paste the block again:" "mv ${here} ${here}-old"
  exit 1
fi

if ! before="$(git symbolic-ref --quiet --short HEAD)"; then
  # On no branch, where git would forget somebody's commits after a while.
  before="before-$(date +%Y-%m-%d-%H%M%S)"
  git branch "$before"
fi
back="cd ${here} && git stash && git checkout ${before}"

# Every changed file, in a commit that is on no branch. Empty when there is none.
changes="$(git stash create)"
if [[ -n "$changes" ]]; then
  git stash store --message "Before ${version}" "$changes"
  # The whole name of it: git takes a short one that is all digits for a number.
  back="${back} && git stash apply --index ${changes}"
fi

git branch "$version" "$new" 2>/dev/null || true # There already, if somebody went back.
git reset --quiet --hard
if ! git checkout --quiet "$version"; then
  [[ -z "$changes" ]] || git stash apply --quiet --index "$changes"
  echo "✗ Nothing has been done. Give these files another name, then paste the block again."
  exit 1
fi

# Said at the end whatever happens from here on.
trap 'list "This brings back what you had before, just as it was:" "$back"' EXIT

if [[ -n "$changes" ]]; then
  # Where both have changed the same line, such as the version number of the app,
  # what was written in here counts.
  git cherry-pick --no-commit --mainline 1 -X theirs "$changes" >/dev/null 2>&1 || true
  # What does not go together at all is as the new version has it. So are the files
  # that npm writes, because it refuses them when they do not match each other.
  # With --cached, because without it git would write to the index as well, while
  # the commands inside the loop do.
  git diff --cached -z --name-only --diff-filter=U | while IFS= read -r -d '' file; do
    git checkout --quiet HEAD -- "$file" 2>/dev/null || git rm --quiet --force -- "$file"
  done
  git checkout --quiet HEAD -- '*package.json' '*package-lock.json'
fi

echo "✓ Mandalina is up to date, with the version from ${day}."

if [[ -n "$changes" ]]; then
  kept="$(git diff --name-only HEAD)"
  [[ -z "$kept" ]] || list "Your own changes are in it too:" "$kept"
  left="$(comm -23 <(git diff --name-only "$changes^1" "$changes") <(printf '%s\n' "$kept"))"
  [[ -z "$left" ]] || list "You had changed these as well. They are as the new version has them:" "$left"
fi

commits=(--no-merges "$before" --not --remotes "$new")
if [[ -n "$(git log --oneline "${commits[@]}")" ]]; then
  list "These commits are not in it:" "$(git log --oneline "${commits[@]}")"
  list "This adds them:" "cd ${here} && git cherry-pick -n -X theirs $(git log --reverse --format=%h "${commits[@]}" | xargs)"
fi
