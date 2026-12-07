# Shared by build.sh and release.sh (sourced, run from pixel-pet/).
# dexter.js + pixel-ui.css: from shared/ in the public pixel-pet repo, else from the pixel-apps design system (../shared/).
if [ -f shared/dexter.js ]; then SHARED_DIR=shared; else SHARED_DIR=../shared; fi
FRAMEWORKS=(-framework Cocoa -framework WebKit -framework UserNotifications -framework Speech -framework AVFoundation -framework Carbon -framework Vision)

# compile <target triple or ""> <output>
compile() {
  local target=()
  [ -n "$1" ] && target=(-target "$1")
  swiftc -O -swift-version 5 ${target[@]+"${target[@]}"} -o "$2" mac/main.swift "${FRAMEWORKS[@]}"
}

# fill_bundle <app> <version> <build>: Info.plist with the version filled in, web files, examples, shared files.
fill_bundle() {
  mkdir -p "$1/Contents/Resources/web"
  sed -e "s|__VERSION__|$2|" -e "s|__BUILD__|$3|" mac/Info.plist > "$1/Contents/Info.plist"
  cp web/* "$1/Contents/Resources/web/"
  cp -R examples "$1/Contents/Resources/examples"   # copied into "Download template"
  cp "$SHARED_DIR/dexter.js" "$SHARED_DIR/pixel-ui.css" "$1/Contents/Resources/web/"
}
