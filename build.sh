#!/usr/bin/env bash
# Build build/PixelPet.app for this Mac (no Xcode project needed). Copies dexter.js and pixel-ui.css from shared/ at build time,
# so this folder has no vendor/ and never drifts. Usage: ./build.sh [--run]
# Ad-hoc signed with the hardened runtime + mac/PixelPet.entitlements, same as a release, so the microphone is tested
# the way users get it. Note: every rebuild changes the ad-hoc signature, so macOS may ask for permissions again.
# For a universal, zipped build to give to others, use ./release.sh.
set -euo pipefail
cd "$(dirname "$0")"
source mac/bundle.sh
APP=build/PixelPet.app
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS"
compile "" "$APP/Contents/MacOS/PixelPet"
fill_bundle "$APP" dev "$(date +%Y%m%d%H%M)"
codesign --force --options runtime --entitlements mac/PixelPet.entitlements --sign - "$APP" >/dev/null
echo "built $APP"
if [ "${1:-}" = "--run" ]; then pkill -x PixelPet 2>/dev/null || true; open "$APP"; fi
