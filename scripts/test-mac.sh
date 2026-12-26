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

app='release/mac-arm64/MultiView Streamer.app'
codesign --verify --deep --strict "$app"
profile=$(mktemp -d)
"$app/Contents/MacOS/MultiView Streamer" --user-data-dir="$profile" &
pid=$!
sleep 10
kill -0 "$pid" 2>/dev/null || fail 'the packaged app did not keep running.'
[ -d "$profile/Partitions/streams" ] || fail 'the packaged app did not get as far as its window.'
kill "$pid"
wait "$pid" 2>/dev/null || true
echo "The Mac app works. It is in release/mac-arm64."
