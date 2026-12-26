#!/bin/bash
# Does with the server what docs/server-for-everybody.md tells its reader to do,
# as a hosting company would: build it, start it with the settings of the grey
# box, use it, and put a new version in its place.
set -euo pipefail
cd "$(dirname "$0")/../.."

settings=$(mktemp)
at=http://127.0.0.1:18787
trap 'docker rm -f yaver-try >/dev/null 2>&1; docker volume rm yaver-try >/dev/null 2>&1; rm -f "$settings"' EXIT
fail() { echo "FAILED: $1"; docker logs yaver-try 2>&1 | tail -30; exit 1; }

# The box that begins with HOSTED=true, and the address Sliplane tells its services.
sed -n '/^ *HOSTED=true$/,/^ *```/p' docs/server-for-everybody.md | sed '/```/d; s/^ *//' > "$settings"
grep -q '^HOSTED=true$' "$settings" || fail "the guide has no box with settings"
echo 'SLIPLANE_DOMAIN=yaver.sliplane.app' >> "$settings"

# shellcheck disable=SC2086 — several options in one variable
docker build --quiet ${BUILD_OPTIONS:--f backend/Dockerfile} -t yaver-try backend

start() { # the options of its volume, if it is to have one
  docker run -d --name yaver-try --memory 512m -p 127.0.0.1:18787:8787 \
    --env-file "$settings" "$@" yaver-try >/dev/null
  for _ in $(seq 60); do curl -sf "$at/health" >/dev/null && return; sleep 0.5; done
  fail "the server does not answer"
}

start -v yaver-try:/data
page=$(curl -sf "$at/status")
grep -q 'Yaver is running' <<<"$page" || fail "the status page does not say that Yaver is running"
grep -q 'survives a restart' <<<"$page" || fail "the volume is not recognised"
for path in '/?lang=de' /privacy/en /imprint/tr /called/de; do
  curl -sf "$at$path" >/dev/null || fail "$path cannot be opened"
done

key=$(curl -sf -X POST "$at/api/devices" | sed 's/.*"key":"\([^"]*\)".*/\1/')
curl -sf -X POST -H "authorization: Bearer $key" -H 'content-type: application/json' \
  -d '{"kind":"followup","goal":"Ask again about the heating","todoWhen":"in March"}' "$at/api/tasks" >/dev/null ||
  fail "a task is not taken"

docker stop yaver-try >/dev/null
code=$(docker inspect yaver-try --format '{{.State.ExitCode}}')
# Anything else means that it was killed, with whatever call was going on.
[ "$code" = 0 ] || fail "the server does not end by itself when it is stopped (exit code $code)"

docker rm yaver-try >/dev/null
start -v yaver-try:/data
curl -sf -H "authorization: Bearer $key" "$at/api/tasks" | grep -q 'Ask again about the heating' ||
  fail "the task is gone after a new version was put in place"

# While a backup is restored, the server has no volume for a moment. An iPhone
# that heard "unknown key" would start as a new user, and not find its list again.
docker rm -f yaver-try >/dev/null
start
code=$(curl -s -o /dev/null -w '%{http_code}' -H "authorization: Bearer $key" "$at/api/tasks")
[ "$code" = 503 ] || fail "without its volume, the server sends its users away (it says $code)"
docker rm -f yaver-try >/dev/null
start -v yaver-try:/data
curl -sf -H "authorization: Bearer $key" "$at/api/tasks" | grep -q 'Ask again about the heating' ||
  fail "the task is gone after the volume was put back"
echo "The server starts, works, stops, starts again and gets its data back as the guide says."
