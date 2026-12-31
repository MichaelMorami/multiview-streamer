#!/bin/bash
# Tests, packages, tags and publishes every version on main that is newer than the last one published,
# oldest first, and checks that the published version installs and opens.
# With a version, such as "npm run release 0.4.0-alpha.2", only that one. A fix to a stable version, such as
# 0.6.1, may also be on a branch of its own, stable/0.6. Run on a Mac.
set -euo pipefail
cd "$(dirname "$0")/.."
fail() { echo "Stopped: $1" >&2; exit 1; }
only=${1:-}
only=${only#v}
here=$PWD

command -v gh >/dev/null || fail 'the GitHub CLI is missing. Install it from https://cli.github.com'
gh auth status --hostname github.com >/dev/null 2>&1 || fail 'sign in first with: gh auth login'
# Whether a commit has notes in the changelog that belong to no version yet.
has_unreleased() {
  git show "$1:CHANGELOG.md" 2>/dev/null |
    awk '/^## /{on = /^## \[Unreleased\]/; next} on && NF {found = 1} END {exit !found}'
}
# Finds the versions on a branch. A version is everything merged until the next one starts, or until there is
# something under "Unreleased": that waits for the next version.
versions=() commits=()
find_versions() {
  local head commit version last
  git fetch --quiet --tags origin "$1"
  head=$(git rev-parse FETCH_HEAD)
  versions=() commits=()
  while read -r commit; do
    version=$(git show "$commit:package.json" | node -p 'JSON.parse(fs.readFileSync(0)).version')
    last=$((${#versions[@]} - 1))
    if [ "$last" -ge 0 ] && [ "${versions[$last]}" = "$version" ]; then
      has_unreleased "$commit" || commits[last]=$commit
    else
      versions+=("$version") commits+=("$commit")
    fi
  done < <(git log --first-parent --reverse --format=%H "$head" -- | while read -r c; do
    git cat-file -e "$c:scripts/release.sh" 2>/dev/null && echo "$c"
  done)
}

branch=main
find_versions main
if [[ $only =~ ^([0-9]+\.[0-9]+)\.[1-9][0-9]*$ ]] && [[ " ${versions[*]} " != *" $only "* ]]; then
  fixes=stable/${BASH_REMATCH[1]}
  if [ -n "$(git ls-remote --heads origin "refs/heads/$fixes")" ]; then
    branch=$fixes
    find_versions "$branch"
  fi
fi

published=$(git ls-remote --tags origin)
newest_stable=$(grep -oE 'refs/tags/v[0-9]+\.[0-9]+\.[0-9]+$' <<< "$published" | sed 's|.*/v||' | sort -V | tail -1) || true
# Whether the first of two versions without "-alpha" and the like is the newer one.
is_newer() { [ "$1" != "$2" ] && [ "$(printf '%s\n' "$1" "$2" | sort -V | tail -1)" = "$1" ]; }

# Apps accept only updates that are signed with this Mac's key, and builds get its public half.
if [ -f "$HOME/.config/multiview-streamer/update-key.pem" ]; then
  MV_UPDATE_KEY=$(node scripts/update-key.mjs public)
else
  signed=$(gh api 'repos/{owner}/{repo}/releases?per_page=100' --jq 'any(.[].assets[]; .name == "update.json")') ||
    fail 'GitHub did not say which versions are signed.'
  [ "$signed" = false ] || [ "${MV_NEW_UPDATE_KEY:-}" = yes ] ||
    fail "the key that updates are signed with is missing (~/.config/multiview-streamer/update-key.pem).
Put it back from a backup. With a new key, apps that are already installed refuse all later updates, and
their users have to run the install command once. To accept that: MV_NEW_UPDATE_KEY=yes npm run release"
  MV_UPDATE_KEY=$(node scripts/update-key.mjs public --new)
fi
export MV_UPDATE_KEY

work=$(mktemp -d)
cleanup() { cd "$here"; git worktree remove --force "$work/source" 2>/dev/null || true; rm -rf "$work"; }
trap cleanup EXIT

# Waits for .github/workflows/published.yml, which publishing has started.
others_work() {
  local run='' try
  echo 'GitHub is checking the installers for Windows and Linux. That takes a few minutes…'
  for try in {1..12}; do
    run=$(gh run list --workflow published.yml --limit 20 --json databaseId,displayTitle \
      --jq "[.[] | select(.displayTitle == \"Installers of $1\")][0].databaseId // empty") || true
    [ -z "$run" ] || break
    sleep 10
  done
  [ -n "$run" ] && gh run watch "$run" --exit-status --interval 15 >/dev/null
}

release() {
  local version=$1 commit=$2 tag="v$1" files=() file arch flags=() others='' news
  echo "=== $tag"
  git worktree add --quiet --detach "$work/source" "$commit"
  cd "$work/source"
  node scripts/release-notes.mjs "$tag" > "$work/notes.md"
  news=$(node "$here/scripts/release-notes.mjs" "$tag" --short)
  [ -n "$news" ] || echo "NOTE: $tag has no \"In short\" in CHANGELOG.md, so apps will not say what is new in it."
  # Kept, so that a failure can be looked at afterwards.
  "$here/scripts/test-mac.sh" "$work/source" 2>&1 | tee "$here/release.log" ||
    fail "a check failed for $tag. The details are in release.log."
  repeated+=$(sed -n "s/^NOTE: failed once, then passed: /  $tag: /p" "$here/release.log")$'\n'

  # Engine fixes reach users only through a release, so do not miss one.
  npm outdated electron || echo "NOTE: $tag does not have the newest Electron."

  # Every release is for both kinds of Mac.
  for arch in arm64 x64; do
    file="release/MultiView-Streamer-$version-$arch.dmg"
    # Later versions have an installer in its place.
    if grep -q '^pkg:' electron-builder.yml; then file="release/MultiView-Streamer-$arch.pkg"; fi
    for file in "$file" "release/MultiView-Streamer-$version-$arch.zip"; do
      [ -s "$file" ] || fail "$file is missing."
      files+=("$file")
    done
    # What updates download, from the version that has it on.
    if grep -q 'target: tar.xz' electron-builder.yml; then
      file="release/MultiView-Streamer-$version-$arch.tar.xz"
      [ -s "$file" ] || fail "$file is missing."
      files+=("$file")
    fi
  done

  # From the version that has them on. What Windows and Linux get is tested once it is published.
  if grep -q '^win:' electron-builder.yml; then
    others=yes
    npm run dist:others
    for file in release/MultiView-Streamer-Setup.exe release/MultiView-Streamer.deb; do
      [ -s "$file" ] || fail "$file is missing."
      files+=("$file")
    done
  fi

  # Signs what was tested here, not what GitHub hands out later.
  node "$here/scripts/update-key.mjs" sign "$version" "$(plutil -extract LSMinimumSystemVersion raw \
    'release/mac-arm64/MultiView Streamer.app/Contents/Info.plist')" release "$news"
  mkdir -p "$here/release/$tag"
  cp release/update.json "$here/release/$tag/"

  # The work log reads the tag, so make it here first. Publishing creates it on GitHub.
  git tag --force "$tag" "$commit" >/dev/null
  # An alpha, beta or candidate must not become the "latest release" that the README links to.
  # Neither must a stable version that is older than the newest one.
  case $version in
    *-*) flags=(--prerelease) ;;
    *) if [ -n "$newest_stable" ] && is_newer "$newest_stable" "$version"; then flags=(--latest=false); fi ;;
  esac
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
The details are in release.log. To check again: npm run test:install $version
Installed apps are not offered it. If the check passes after all, offer it to them with:
gh release upload $tag 'release/$tag/update.json'"

  # The same for Windows and Linux, on GitHub's computers.
  if [ -n "$others" ]; then
    others_work "$tag" || fail "$tag is published, but its Windows or Linux installer failed its check on GitHub:
https://github.com/MichaelMorami/multiview-streamer/actions/workflows/published.yml
Installed apps are not offered $tag. If the check passes after all, offer it to them with:
gh release upload $tag 'release/$tag/update.json'"
  fi

  # Only now do installed apps see it.
  gh release upload "$tag" "$here/release/$tag/update.json" ||
    fail "$tag is published, but installed apps are not offered it yet. To do that:
gh release upload $tag 'release/$tag/update.json'"
}

# A version that was skipped stays skipped, also by name, because the later ones have everything that was in it.
last=-1
for i in "${!versions[@]}"; do
  if grep -q "refs/tags/v${versions[$i]}\$" <<< "$published"; then last=$i; fi
done

chosen=()
for i in "${!versions[@]}"; do
  version=${versions[$i]}
  if [ "$i" -le "$last" ]; then continue; fi
  if [ -n "$only" ] && [ "$only" != "$version" ]; then continue; fi
  if grep -q "refs/tags/v$version\$" <<< "$published"; then continue; fi
  chosen+=("$i")
done
[ "${#chosen[@]}" -gt 0 ] || fail "nothing to publish${only:+: $only is already out or not on $branch}."

for i in "${chosen[@]}"; do
  [[ ${versions[$i]} =~ ^[0-9]+\.[0-9]+\.[0-9]+(-(alpha|beta|rc)\.[1-9][0-9]*)?$ ]] ||
    fail "${versions[$i]} is not a version like 0.8.0, 0.8.0-alpha.1, 0.8.0-beta.1 or 0.8.0-rc.1. See \"Releases\" in CONTRIBUTING.md."
  if has_unreleased "${commits[$i]}"; then
    fail "v${versions[$i]} leaves notes under \"Unreleased\" in CHANGELOG.md. Move them into its section first."
  fi
done

# People who get a fix in a stable version must not lose it again with the next alpha.
for i in "${chosen[@]}"; do
  version=${versions[$i]}
  if [ -n "$newest_stable" ] && is_newer "${version%%-*}" "$newest_stable" &&
    ! git merge-base --is-ancestor "v$newest_stable" "${commits[$i]}"; then
    fail "v$version lacks the fixes in v$newest_stable. Merge the branch stable/${newest_stable%.*} into $branch, with a
new version number. See \"An urgent fix\" in CONTRIBUTING.md. If a later version already has the fixes, name that
one: npm run release <version>"
  fi
done

# Whether two commits hold the same app, apart from its version.
same_app() {
  local versions
  git diff --quiet "$1" "$2" -- . ':!*.md' ':!docs' ':!package.json' ':!package-lock.json' || return 1
  versions=$(git diff --unified=0 "$1" "$2" -- package.json package-lock.json | grep '^[-+] ' | grep -v '^[-+] *"version": ') || true
  [ -z "$versions" ]
}
# What a stable version skipped on its way. A patch may be urgent.
skipped_steps() {
  local version=$1 candidate
  [[ $version = *.0 ]] || return 0
  grep -qF "refs/tags/v$version-beta." <<< "$published" ||
    echo "NOTE: v$version was never out as a beta, so nobody has tried it in real life."
  candidate=$(grep -oE "refs/tags/v$version-rc\.[0-9]+$" <<< "$published" | sed 's|.*/||' | sort -V | tail -1) || true
  if [ -z "$candidate" ]; then
    echo "NOTE: v$version was never out as a release candidate."
  elif ! same_app "$candidate" "$2"; then
    echo "NOTE: v$version is not the same app as $candidate. Another candidate would test the difference first."
  fi
}

# Installed apps trust whatever is signed here, so somebody has to look at what that is. What is shown
# is what gets built, even if $branch changes in the meantime.
for i in "${chosen[@]}"; do
  since=''
  if previous=$(git describe --tags --abbrev=0 --match 'v*' "${commits[$i]}" 2>/dev/null); then
    since="$previous.."
  fi
  echo "v${versions[$i]} has these changes${previous:+ since $previous}:"
  git --no-pager log --no-merges --format='  %h %an: %s' "$since${commits[$i]}"
  skipped_steps "${versions[$i]}" "${commits[$i]}"
done
if [ -t 0 ]; then
  read -r -p 'Test, sign and publish this? [y/N] ' answer
  [[ $answer = [yY]* ]] || fail 'nothing was published.'
fi

repeated=''
for i in "${chosen[@]}"; do release "${versions[$i]}" "${commits[$i]}"; done
echo "Published: ${#chosen[@]}"
if [[ $repeated = *[!$'\n']* ]]; then
  echo 'These tests failed once and then passed. If one keeps coming back, it needs a fix:'
  grep . <<< "$repeated"
fi
