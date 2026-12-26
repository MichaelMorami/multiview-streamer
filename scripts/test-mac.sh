#!/bin/bash
# Everything that needs a Mac: the regression tests there, packaging, the signature and start-up.
set -euo pipefail
cd "$(dirname "$0")/.."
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

# Starts the app in folder $1 and checks that it is still running, with its window, $2 seconds later.
starts() {
  local profile pid result=0
  profile=$(mktemp -d)
  "$1/MultiView Streamer.app/Contents/MacOS/MultiView Streamer" --user-data-dir="$profile" &
  pid=$!
  sleep "$2"
  kill -0 "$pid" 2>/dev/null && [ -d "$profile/Partitions/streams" ] || result=1
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  return "$result"
}

signed release/mac-arm64
signed release/mac
starts release/mac-arm64 10 || fail 'the packaged Apple silicon app did not start properly.'
echo 'Apple silicon app: signed, and it starts.'

# Only an Intel Mac can really show that the Intel app works. Apple's Rosetta translator gives a
# hint, but it can be missing or slow, so it must not hold up a release.
if ! arch -x86_64 /usr/bin/true 2>/dev/null; then
  echo 'Intel app: signed. NOT started, because Rosetta is not installed.'
elif starts release/mac 30; then
  echo 'Intel app: signed, and it starts through Rosetta.'
else
  echo 'WARNING: Intel app: signed, but it did NOT start through Rosetta. Try it on an Intel Mac.'
fi
echo 'Finished. The apps are in release/mac-arm64 and release/mac (Intel).'
