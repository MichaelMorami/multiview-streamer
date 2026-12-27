#!/bin/bash
# Tests, packages, tags and publishes every version on main that is not out yet, oldest first, and
# checks that the published version installs and opens.
# With a version, such as "npm run release 0.4.0-alpha.2", only that one. Run on a Mac.
set -euo pipefail
cd "$(dirname "$0")/.."
fail() { echo "Stopped: $1" >&2; exit 1; }
only=${1:-}
only=${only#v}
here=$PWD

command -v gh >/dev/null || fail 'the GitHub CLI is missing. Install it from https://cli.github.com'
gh auth status --hostname github.com >/dev/null 2>&1 || fail 'sign in first with: gh auth login'
git fetch --quiet --tags origin main
main=$(git rev-parse FETCH_HEAD)
published=$(git ls-remote --tags origin)

# A version is everything merged up to the point where the next one starts.
versions=() commits=()
while read -r commit; do
  version=$(git show "$commit:package.json" | node -p 'JSON.parse(fs.readFileSync(0)).version')
  last=$((${#versions[@]} - 1))
  if [ "$last" -ge 0 ] && [ "${versions[$last]}" = "$version" ]; then
    commits[last]=$commit
  else
    versions+=("$version") commits+=("$commit")
  fi
done < <(git log --first-parent --reverse --format=%H "$main" -- | while read -r c; do
  git cat-file -e "$c:scripts/release.sh" 2>/dev/null && echo "$c"
done)

work=$(mktemp -d)
cleanup() { cd "$here"; git worktree remove --force "$work/source" 2>/dev/null || true; rm -rf "$work"; }
trap cleanup EXIT

release() {
  local version=$1 commit=$2 tag="v$1" files=() file arch kind flags=()
  echo "=== $tag"
  git worktree add --quiet --detach "$work/source" "$commit"
  cd "$work/source"
  node scripts/release-notes.mjs "$tag" > "$work/notes.md"
  # Kept, so that a failure can be looked at afterwards.
  "$here/scripts/test-mac.sh" "$work/source" 2>&1 | tee "$here/release.log" ||
    fail "a check failed for $tag. The details are in release.log."

  # Every release is for both kinds of Mac.
  for arch in arm64 x64; do
    for kind in dmg zip; do
      file="release/MultiView-Streamer-$version-$arch.$kind"
      [ -s "$file" ] || fail "$file is missing."
      files+=("$file")
    done
  done

  # The work log reads the tag, so make it here first. Publishing creates it on GitHub.
  git tag --force "$tag" "$commit" >/dev/null
  # An alpha or beta must not become the "latest release" that the README links to.
  case $version in *-*) flags=(--prerelease) ;; esac
  if ! {
    printf '\n### Work log\n\n%s\n' "$(node scripts/worklog.mjs summary "$tag")" >> "$work/notes.md" &&
      node scripts/worklog.mjs report > "$work/worklog.csv" &&
      gh release create "$tag" --target "$commit" --title "$tag" --notes-file "$work/notes.md" \
        ${flags[@]+"${flags[@]}"} "${files[@]}" "$work/worklog.csv"
  }; then
    git tag -d "$tag" >/dev/null
    fail "$tag could not be published."
  fi
  cd "$here"
  git worktree remove --force "$work/source"

  # What people get, which the checks above cannot see: they start an app that was never downloaded.
  "$here/scripts/test-install.sh" "$version" 2>&1 | tee -a "$here/release.log" ||
    fail "$tag is published, but the check of installing and opening it failed. Do not install it yet.
The details are in release.log. To check again: npm run test:install $version"
}

done=0
for i in "${!versions[@]}"; do
  version=${versions[$i]}
  if [ -n "$only" ] && [ "$only" != "$version" ]; then continue; fi
  if grep -q "refs/tags/v$version\$" <<< "$published"; then continue; fi
  release "$version" "${commits[$i]}"
  done=$((done + 1))
done
[ "$done" -gt 0 ] || fail "nothing to publish${only:+: $only is already out or not on main}."
echo "Published: $done"
