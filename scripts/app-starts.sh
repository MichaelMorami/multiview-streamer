#!/bin/bash
# app-starts.sh <app> <seconds> [open]
# Starts the app, waits up to so many seconds for its window, and checks that it stays open.
# With "open" it is started the way Finder does, otherwise directly, which also tells its exit code.
# It gets a profile of its own, so a copy that is in use keeps its streams and settings.
set -euo pipefail
# The real path, as macOS reports it for a running app.
app=$(cd "$1" && pwd -P) limit=$2 how=${3:-direct}
profile=$(mktemp -d)
pid='' opener=''

alive() { [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; }
# Matches only this copy, never another one on the computer.
find_pid() { pgrep -f "^$app/Contents/MacOS/" | head -n 1 || true; }

cleanup() {
  [ -n "$pid" ] || [ "$how" != open ] || pid=$(find_pid)
  if alive; then
    kill "$pid" 2>/dev/null || true
    for _ in 1 2 3 4 5; do
      alive || break
      sleep 1
    done
    # A frozen app does not react to a polite request.
    if alive; then kill -9 "$pid" 2>/dev/null || true; fi
  fi
  [ -z "$opener" ] || kill "$opener" 2>/dev/null || true
  rm -rf "$profile" 2>/dev/null || true
}
trap cleanup EXIT

from=$SECONDS
if [ "$how" = open ]; then
  # In the background, because it can wait for an app that never answers.
  open -n -g --stdout "$profile/output" --stderr "$profile/output" "$app" \
    --args --user-data-dir="$profile" > "$profile/open" 2>&1 &
  opener=$!
  while [ -z "$pid" ] && [ $((SECONDS - from)) -lt "$limit" ]; do
    pid=$(find_pid)
    [ -n "$pid" ] || sleep 0.2
  done
else
  "$app/Contents/MacOS/$(basename "$app" .app)" --user-data-dir="$profile" \
    > "$profile/output" 2>&1 &
  pid=$!
fi

while alive && [ $((SECONDS - from)) -lt "$limit" ]; do
  if [ -d "$profile/Partitions/streams" ]; then
    echo "Its window came after $((SECONDS - from)) seconds."
    sleep 5
    if alive; then exit 0; fi
    break
  fi
  sleep 1
done

if alive; then
  echo "It was still running, but showed no window within $limit seconds. What it printed:"
elif [ -z "$pid" ]; then
  echo "macOS did not start it within $limit seconds. What was printed:"
elif [ "$how" = open ]; then
  echo "It quit by itself after $((SECONDS - from)) seconds. What it printed:"
else
  code=0
  wait "$pid" || code=$?
  echo "It quit by itself after $((SECONDS - from)) seconds with code $code. What it printed:"
fi
cat "$profile/open" "$profile/output" 2>/dev/null || true
exit 1
