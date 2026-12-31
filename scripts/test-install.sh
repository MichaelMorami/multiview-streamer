#!/bin/bash
# Installs a published version with install-mac.sh and checks that it opens. Without a version it
# takes the newest stable one. Everything happens in a temporary folder, so the copy in your Applications
# folder, its streams and its settings are left alone, also while it is open.
set -euo pipefail
scripts=$(cd "$(dirname "$0")" && pwd)
version=${1:-}
[ "$(uname -s)" = Darwin ] || { echo 'Stopped: this needs a Mac.' >&2; exit 1; }

folder=$(cd "$(mktemp -d)" && pwd -P)
trap 'rm -rf "$folder"' EXIT

# Read from standard input, as with the command in the README. GitHub can take a moment to list a
# version that was just published.
try=1
until bash -s -- "$version" "$folder" < "$scripts/install-mac.sh"; do
  [ "$try" -lt 4 ] || { echo 'Stopped: it could not be installed.' >&2; exit 1; }
  try=$((try + 1))
  echo 'Trying again in 20 seconds…'
  sleep 20
done
"$scripts/app-starts.sh" "$folder/MultiView Streamer.app" 90 open ||
  { echo 'Stopped: the installed app did not open properly.' >&2; exit 1; }
echo 'The published app installs and opens.'
