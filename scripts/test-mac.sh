#!/bin/bash
# Everything that needs a Mac: the regression tests there, packaging, the signature and start-up.
# Works on this folder, or on the one given, so that a release uses the newest checks.
set -euo pipefail
scripts=$(cd "$(dirname "$0")" && pwd)
cd "${1:-$(dirname "$0")/..}"
fail() { echo "Stopped: $1" >&2; exit 1; }

[ "$(uname -sm)" = 'Darwin arm64' ] || fail 'this needs a Mac with Apple silicon.'
node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 12) ? 0 : 1)' ||
  fail "this needs Node 22.12 or later, and this is $(node --version)."

# Somebody is waiting, so the tests stop at the first failure, and what failed runs first the next time. The list
# is in the .git folder, because a release tests a copy that is deleted afterwards. A test that fails is repeated
# once, right away. If it then passes, that was probably the timing, and it is listed at the end.
kept=$(git -C "$scripts" rev-parse --absolute-git-dir)
export MV_FAILED_TESTS=$kept/failed-tests MV_REPEATED_TESTS=$kept/repeated-tests
rm -f "$MV_REPEATED_TESTS"
regression_tests() {
  npm run test:e2e -- --max-failures 1 --retries 1 --reporter "list,$scripts/failed-tests.mjs" "$@"
}

npm ci
npx electron --version # Electron downloads itself on first use, so do that before parallel tests.
if [ -s "$MV_FAILED_TESTS" ]; then
  echo 'First, what failed the last time:'
  cat "$MV_FAILED_TESTS"
  cp "$MV_FAILED_TESTS" "$MV_FAILED_TESTS-now" # The list changes when the tests end.
  regression_tests --pass-with-no-tests --test-list "$MV_FAILED_TESTS-now"
fi
npm run check
regression_tests
rm -rf release
npm run dist

signed() { codesign --verify --deep --strict "$1/MultiView Streamer.app"; }

# The first start of a new app can be slow, because macOS scans all of it.
starts() { "$scripts/app-starts.sh" "$PWD/$1/MultiView Streamer.app" 90; }

signed release/mac-arm64
signed release/mac
starts release/mac-arm64 || fail 'the packaged Apple silicon app did not start properly.'
echo 'Apple silicon app: signed, and it starts.'

# Only an Intel Mac can really show that the Intel app works. Apple's Rosetta translator gives a
# hint, but it can be missing or slow, so it must not hold up a release.
if ! arch -x86_64 /usr/bin/true 2>/dev/null; then
  echo 'Intel app: signed. NOT started, because Rosetta is not installed.'
elif starts release/mac; then
  echo 'Intel app: signed, and it starts through Rosetta.'
else
  echo 'WARNING: Intel app: signed, but it did NOT start through Rosetta. Try it on an Intel Mac.'
fi

# An older version is released with the newest checks, and may not have the updater yet.
if [ -f src/main/update.ts ]; then
  node "$scripts/test-update.mjs" "$PWD" || fail 'the app did not update itself properly.'
fi
echo 'Finished. The apps are in release/mac-arm64 and release/mac (Intel).'
echo 'They cannot update themselves. For everyday use, open the installed app, not these.'
if [ -s "$MV_REPEATED_TESTS" ]; then sort -u "$MV_REPEATED_TESTS" | sed 's/^/NOTE: failed once, then passed: /'; fi
