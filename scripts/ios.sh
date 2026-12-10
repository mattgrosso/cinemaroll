#!/bin/sh
# Build Cinema Roll's iOS shell (ios/) and put it on a device or simulator.
#
#   sh scripts/ios.sh phone          build, sign and install on Matt's iPhone Duo over Wi-Fi
#   sh scripts/ios.sh sim            build for the "Duo Lab" simulator, served from the live site
#   sh scripts/ios.sh sim local      the same, but loading http://localhost:8093 (a served dist/)
#
# The shell only loads cinemaroll.org, so this is needed ONLY when something
# under ios/ changes; web deploys reach the installed app on their own.
# Never run `npx cap sync`: it rewrites CapApp-SPM/Package.swift to fetch
# Capacitor from GitHub, and Xcode's checkout of that hangs on this Mac.
set -eu
cd "$(dirname "$0")/../ios/App"
export DEVELOPER_DIR="$HOME/code/Xcode.app/Contents/Developer"
PHONE="00008160-000E0D5A3E28000A"
SIM="B97D360B-99F5-4FCC-AEE3-7F79B46D7C45"
[ -d ../vendor/capacitor-swift-pm/Capacitor.xcframework ] || sh ../fetch-capacitor.sh

case "${1:-phone}" in
  phone)
    . "$HOME/.appstoreconnect/config"
    xcodebuild -project App.xcodeproj -scheme App -configuration Debug \
      -destination "id=$PHONE" -derivedDataPath build \
      -allowProvisioningUpdates -authenticationKeyPath "$ASC_KEY_PATH" \
      -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID" \
      build > build.log 2>&1 || { tail -30 build.log; exit 1; }
    xcrun devicectl device install app --device "$PHONE" build/Build/Products/Debug-iphoneos/App.app
    ;;
  sim)
    xcodebuild -project App.xcodeproj -scheme App -configuration Debug -sdk iphonesimulator \
      -destination "id=$SIM" -derivedDataPath build-sim build > sim.log 2>&1 || { tail -30 sim.log; exit 1; }
    APP=build-sim/Build/Products/Debug-iphonesimulator/App.app
    if [ "${2:-}" = local ]; then
      python3 - "$APP/capacitor.config.json" <<'PY'
import json, sys
p = sys.argv[1]; c = json.load(open(p))
c['server'] = {'url': 'http://localhost:8093', 'cleartext': True, 'allowNavigation': ['localhost']}
c['ios']['limitsNavigationsToAppBoundDomains'] = False
json.dump(c, open(p, 'w'))
PY
    fi
    xcrun simctl terminate "$SIM" com.mattgrosso.cinemaroll 2>/dev/null || true
    xcrun simctl install "$SIM" "$APP"
    # A third word is a route to open, e.g. "/login?testToken=…" (yarn mint-test-token).
    if [ -n "${3:-}" ]; then xcrun simctl launch "$SIM" com.mattgrosso.cinemaroll --open "$3"; else xcrun simctl launch "$SIM" com.mattgrosso.cinemaroll; fi
    ;;
  *) echo "usage: sh scripts/ios.sh phone | sim [local]"; exit 1 ;;
esac
