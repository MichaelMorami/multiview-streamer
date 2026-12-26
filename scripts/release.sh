#!/bin/bash
# Tests, packages, tags and publishes the version in package.json. Run on a Mac, from main.
set -euo pipefail
cd "$(dirname "$0")/.."
fail() { echo "Stopped: $1" >&2; exit 1; }

tag="v$(node -p 'require("./package.json").version')"
command -v gh >/dev/null || fail 'the GitHub CLI is missing. Install it from https://cli.github.com'
gh auth status --hostname github.com >/dev/null 2>&1 || fail 'sign in first with: gh auth login'
git fetch --quiet --tags origin main
[ -z "$(git status --porcelain)" ] || fail 'there are uncommitted changes.'
[ "$(git rev-parse HEAD)" = "$(git rev-parse FETCH_HEAD)" ] ||
  fail 'this is not the newest main. Run: git checkout main && git pull'
[ -z "$(git ls-remote --tags origin "refs/tags/$tag")" ] || fail "$tag is already released."
notes=$(node scripts/release-notes.mjs "$tag")
commit=$(git rev-parse HEAD)

# Kept, so that a failure can be looked at afterwards.
scripts/test-mac.sh 2>&1 | tee release.log || fail 'a check failed. The details are in release.log.'

# Every release is for both kinds of Mac.
version=${tag#v}
files=()
for arch in arm64 x64; do
  for kind in dmg zip; do
    file="release/MultiView-Streamer-$version-$arch.$kind"
    [ -s "$file" ] || fail "$file is missing."
    files+=("$file")
  done
done

work=$(mktemp -d)
# The work log reads the tag, so make it here first. Publishing creates it on GitHub.
git tag "$tag" "$commit"
undo() { git tag -d "$tag" >/dev/null; }
trap undo ERR
printf '%s\n\n### Work log\n\n%s\n' "$notes" "$(node scripts/worklog.mjs summary "$tag")" > "$work/notes.md"
node scripts/worklog.mjs report > "$work/worklog.csv"
gh release create "$tag" --target "$commit" --title "$tag" --notes-file "$work/notes.md" \
  "${files[@]}" "$work/worklog.csv"
