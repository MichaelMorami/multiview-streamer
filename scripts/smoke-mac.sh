#!/bin/sh
# Checks that the packaged app has a valid signature, starts, and is still running after 10 seconds.
set -eu
app="release/mac-arm64/MultiView Streamer.app"
codesign --verify --deep --strict "$app"
profile=$(mktemp -d)
"$app/Contents/MacOS/MultiView Streamer" --user-data-dir="$profile" &
pid=$!
sleep 10
kill -0 "$pid"
test -d "$profile/Partitions/streams"
kill "$pid"
echo "The app started and kept running."
