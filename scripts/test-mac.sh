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

check_app() {
  local app="$1/MultiView Streamer.app"
  codesign --verify --deep --strict "$app"
  if [ "$2" = skip-start ]; then return; fi
  local profile pid
  profile=$(mktemp -d)
  "$app/Contents/MacOS/MultiView Streamer" --user-data-dir="$profile" &
  pid=$!
  sleep "$2"
  kill -0 "$pid" 2>/dev/null || fail "the app in $1 did not keep running."
  [ -d "$profile/Partitions/streams" ] || fail "the app in $1 did not get as far as its window."
  kill "$pid"
  wait "$pid" 2>/dev/null || true
}

check_app release/mac-arm64 10
# Apple silicon can run the Intel app through Rosetta, which is slower to start the first time.
if arch -x86_64 /usr/bin/true 2>/dev/null; then
  check_app release/mac 30
  intel='works too, through Rosetta'
else
  check_app release/mac skip-start
  intel='is signed correctly, but was NOT started, because Rosetta is not installed'
fi
echo "The Mac app works. It is in release/mac-arm64. The Intel app in release/mac $intel."
