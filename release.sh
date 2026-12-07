#!/usr/bin/env bash
# Build a universal (Apple silicon + Intel) PixelPet.app and zip it to dist/PixelPet.zip for a GitHub release.
#
#   ./release.sh 0.2.0            ad-hoc signed: users click "Open Anyway" in System Settings > Privacy & Security once
#   SIGN=1 ./release.sh 0.2.0     Developer ID signed + notarized by Apple + stapled: opens with no warning
#
# SIGN=1 needs, once per Mac (done by you, never pasted into chat):
#   - a "Developer ID Application" certificate in your keychain (Xcode > Settings > Accounts)
#   - xcrun notarytool store-credentials pixelpet-notary --team-id <TEAM> --apple-id <APPLE_ID>
#     (or reuse Snip's profile: NOTARY_PROFILE=snip-notary)
set -euo pipefail
cd "$(dirname "$0")"
source mac/bundle.sh
VERSION=${1:?usage: ./release.sh <version>}
BUILD=$(git rev-list --count HEAD -- . 2>/dev/null || echo 1)
[ "$BUILD" = 0 ] && BUILD=1
PROFILE=${NOTARY_PROFILE:-pixelpet-notary}
APP=dist/PixelPet.app
rm -rf dist && mkdir -p "$APP/Contents/MacOS"
compile arm64-apple-macos13  dist/PixelPet-arm64
compile x86_64-apple-macos13 dist/PixelPet-x86_64
lipo -create dist/PixelPet-arm64 dist/PixelPet-x86_64 -output "$APP/Contents/MacOS/PixelPet"
rm dist/PixelPet-arm64 dist/PixelPet-x86_64
fill_bundle "$APP" "$VERSION" "$BUILD"

SIGN_ARGS=(--force --options runtime --entitlements mac/PixelPet.entitlements)
if [ -n "${SIGN:-}" ]; then
  IDENTITY=$(security find-identity -v -p codesigning | grep -m1 'Developer ID Application' | sed -E 's/.*"(.*)"/\1/' || true)
  [ -n "$IDENTITY" ] || { echo "No 'Developer ID Application' certificate in the keychain"; exit 1; }
  echo "Signing with: $IDENTITY"
  codesign "${SIGN_ARGS[@]}" --timestamp --sign "$IDENTITY" "$APP"
  codesign --verify --strict --verbose=2 "$APP"
  ditto -c -k --keepParent "$APP" dist/notarize.zip
  xcrun notarytool submit dist/notarize.zip --keychain-profile "$PROFILE" --wait
  xcrun stapler staple "$APP"
  spctl --assess --type execute --verbose "$APP"
  rm dist/notarize.zip
else
  codesign "${SIGN_ARGS[@]}" --sign - "$APP"
fi
ditto -c -k --keepParent "$APP" dist/PixelPet.zip
echo "Built dist/PixelPet.zip ($VERSION, build $BUILD${SIGN:+, notarized})"
