#!/bin/sh
# Xcode's own checkout of capacitor-swift-pm hangs on this Mac (2026-11-07),
# so the package lives in ios/vendor and its two frameworks are fetched here
# once (they're gitignored). Run before the first iOS build on a new machine.
set -eu
cd "$(dirname "$0")/vendor/capacitor-swift-pm"
for n in Capacitor Cordova; do
  [ -d "$n.xcframework" ] && continue
  curl -sL -o "$n.zip" "https://github.com/ionic-team/capacitor-swift-pm/releases/download/7.6.10/$n.xcframework.zip"
  unzip -q -o "$n.zip" && rm "$n.zip"
done
echo "frameworks ready"
