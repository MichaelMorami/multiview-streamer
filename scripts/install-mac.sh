#!/bin/bash
# Installs a published version into your own Applications folder, without a browser or an admin
# account. Without a version it takes the newest one, alphas included. A second argument names
# another folder to install in, which test-install.sh uses.
#
# Browsers mark what they download, and macOS can freeze a marked app that is not notarized before
# any of its code runs. curl adds no mark. In place of the check that this skips, the file has to
# match the checksum that GitHub publishes for it.
set -euo pipefail

fail() { echo "Stopped: $1" >&2; exit 1; }

# Puts the old copy back if the new one did not get there, also when interrupted.
cleanup() {
  if [ -e "$work/old.app" ] && [ ! -e "$installed" ]; then mv "$work/old.app" "$installed"; fi
  rm -rf "$work"
}

# In a function, so that nothing runs if the download of this script is cut off.
main() {
  local version=${1:-} name='MultiView Streamer.app' target=${2:-$HOME/Applications} arch=x64
  local api=https://api.github.com/repos/MichaelMorami/multiview-streamer/releases
  local found tag url digest running
  version=${version#v}

  [ "$(uname -s)" = Darwin ] || fail 'this needs a Mac.'
  # Unlike uname, this also tells the truth under Rosetta.
  [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" != 1 ] || arch=arm64
  # A copy that froze looks closed, but it is still running.
  running="/$name/Contents/MacOS/"
  # In another folder, only a copy running from there is in the way.
  if [ -n "${2:-}" ]; then running="^$target$running"; fi
  if pgrep -f "$running" >/dev/null; then
    fail 'MultiView Streamer is running. Quit it first, or force quit it with Cmd+Option+Esc.'
  fi

  mkdir -p "$target"
  # Beside the target, so that putting the app in place is only a rename.
  work=$(mktemp -d "$target/.multiview-install.XXXXXX")
  installed="$target/$name"
  trap cleanup EXIT

  curl -fsSL "$api?per_page=100" -o "$work/releases.json" ||
    fail 'GitHub could not be reached, or it got too many requests from this network. Try again in an hour.'
  found=$(perl -MJSON::PP -0777 -e '
    my ($version, $arch, $file) = @ARGV;
    open my $in, "<", $file or die;
    # GitHub lists by date, so a fix to a stable version can come before a newer alpha.
    # "stable" sorts after "alpha", "beta" and "rc".
    my $order = sub {
      my ($numbers, $stage) = split /-/, $_[0]{tag_name} =~ s/^v//r, 2;
      join " ", map { /^\d+$/ ? sprintf "%09d", $_ : $_ } split(/\./, $numbers), split(/\./, $stage // "stable");
    };
    for my $release (sort { $order->($b) cmp $order->($a) } @{ decode_json(<$in>) }) {
      next if $release->{draft} || ($version ne "" && $release->{tag_name} ne "v$version");
      for my $asset (@{ $release->{assets} }) {
        next unless $asset->{name} =~ /-\Q$arch\E\.zip$/;
        print join("\t", $release->{tag_name}, $asset->{browser_download_url}, $asset->{digest} // "");
        exit;
      }
    }' "$version" "$arch" "$work/releases.json")
  [ -n "$found" ] || fail "there is no published version${version:+ $version} for this Mac."
  IFS=$'\t' read -r tag url digest <<< "$found"
  [[ $digest = sha256:* ]] || fail "GitHub gives no checksum for $tag."

  echo "Downloading $tag ($arch)…"
  curl -fL --progress-bar "$url" -o "$work/app.zip" || fail 'the download failed.'
  [ "$(shasum -a 256 "$work/app.zip" | cut -d' ' -f1)" = "${digest#sha256:}" ] ||
    fail 'the download does not match the checksum on GitHub.'
  ditto -x -k "$work/app.zip" "$work/new"
  codesign --verify --deep --strict "$work/new/$name" || fail 'the app is damaged.'

  if [ -e "$installed" ]; then mv "$installed" "$work/old.app"; fi
  mv "$work/new/$name" "$installed" || fail 'the app could not be put in place.'

  echo "Installed $tag in $target. Your streams and settings are kept."
  if [ -z "${2:-}" ] && [ -e "/Applications/$name" ]; then
    echo "There is another copy in /Applications. Open the one in $target instead."
  fi
}

main "$@"
