#!/bin/bash
# Everything that needs a Mac: the regression tests there, packaging, the signature and start-up.
# Works on this folder, or on the one given, so that a release uses the newest checks.
set -euo pipefail
cd "${1:-$(dirname "$0")/..}"
fail() { echo "Stopped: $1" >&2; exit 1; }

[ "$(uname -sm)" = 'Darwin arm64' ] || fail 'this needs a Mac with Apple silicon.'
node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 12) ? 0 : 1)' ||
  fail "this needs Node 22.12 or later, and this is $(node --version)."

npm ci
npm run check
npx electron --version # Electron downloads itself on first use, so do that before parallel tests.
npm run test:e2e
rm -rf release
npm run dist

signed() { codesign --verify --deep --strict "$1/MultiView Streamer.app"; }

# Starts the app in folder $1, waits up to $2 seconds for its window, and checks that it stays open.
# The first start of a new app can be slow, because macOS scans all of it.
starts() {
  local profile pid result=1 code=0 from=$SECONDS
  profile=$(mktemp -d)
  "$1/MultiView Streamer.app/Contents/MacOS/MultiView Streamer" --user-data-dir="$profile" \
    > "$profile/output" 2>&1 &
  pid=$!
  while kill -0 "$pid" 2>/dev/null && [ $((SECONDS - from)) -lt "$2" ]; do
    if [ -d "$profile/Partitions/streams" ]; then
      echo "Its window came after $((SECONDS - from)) seconds."
      sleep 5
      if kill -0 "$pid" 2>/dev/null; then result=0; fi
      break
    fi
    sleep 1
  done
  if [ "$result" -ne 0 ] && kill -0 "$pid" 2>/dev/null; then
    echo "It was still running, but showed no window within $2 seconds. What it printed:"
    cat "$profile/output"
  elif [ "$result" -ne 0 ]; then
    wait "$pid" || code=$?
    echo "It quit by itself after $((SECONDS - from)) seconds with code $code. What it printed:"
    cat "$profile/output"
  fi
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  rm -rf "$profile" || true
  return "$result"
}

signed release/mac-arm64
signed release/mac
starts release/mac-arm64 90 || fail 'the packaged Apple silicon app did not start properly.'
echo 'Apple silicon app: signed, and it starts.'

# Only an Intel Mac can really show that the Intel app works. Apple's Rosetta translator gives a
# hint, but it can be missing or slow, so it must not hold up a release.
if ! arch -x86_64 /usr/bin/true 2>/dev/null; then
  echo 'Intel app: signed. NOT started, because Rosetta is not installed.'
elif starts release/mac 90; then
  echo 'Intel app: signed, and it starts through Rosetta.'
else
  echo 'WARNING: Intel app: signed, but it did NOT start through Rosetta. Try it on an Intel Mac.'
fi
echo 'Finished. The apps are in release/mac-arm64 and release/mac (Intel).'
