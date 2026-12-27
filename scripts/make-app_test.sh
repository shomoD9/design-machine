#!/bin/sh
# Exercises unsigned packaging with a built desma. Run headlessly
# from the checkout to compare the bundle's resources and Finder metadata.
set -eu
cd "$(dirname "$0")/.."

# Reuse the release command built for the smoke tests, and never replace a daily-use bundle.
mkdir -p target
fixture=$(mktemp -d "$PWD/target/.make-app-test.XXXXXX")
trap 'rm -rf "$fixture"' EXIT
trap 'exit 1' HUP INT TERM
desma=${DESMA_PATH:-$PWD/target/desma}
DESMA_RELEASE_DIR="$fixture/release" DESMA_PATH="$desma" scripts/make-app.sh --no-sign

bundle="$fixture/release/Desma.app/Contents"
plist="$bundle/Info.plist"
resources="$bundle/Resources"
[ -x "$bundle/MacOS/desma" ]
[ -x "$bundle/MacOS/desma-app" ]
cmp "$desma" "$bundle/MacOS/desma"
for part in manifest.json icon.png desma; do [ -s "$resources/extension/$part" ]; done
[ -s "$resources/Desma.icns" ]
iconutil -c iconset -o "$fixture/verified.iconset" "$resources/Desma.icns"
for size in 16 32 128 256 512; do
    [ -s "$fixture/verified.iconset/icon_${size}x${size}.png" ]
    [ -s "$fixture/verified.iconset/icon_${size}x${size}@2x.png" ]
done
[ ! -e "$resources/web/engine-check.html" ]
[ ! -e "$bundle/_CodeSignature" ]
diff -qr -x engine-check.html web "$resources/web"
node scripts/host-js.mjs > "$fixture/host.js"
cmp "$fixture/host.js" "$resources/host.js"
node scripts/host-js.mjs kithost | cmp - "$resources/kithost.js"
# THIRD-PARTY.md names this folder and these texts.
for text in LICENSE THIRD-PARTY.md Blood-LICENSE Blood-THIRD-PARTY-NOTICES.md UNICODE-LICENSE.txt DepartureMono-OFL.txt instrument-sans-OFL.txt; do
    [ -s "$resources/Licences/$text" ]
done
[ "$(ls "$resources/Licences" | wc -l | tr -d ' ')" = 7 ]

# Compare all Finder-facing fields and assert the plist's high-resolution flag type.
plist_value() {
    actual=$(plutil -extract "$1" raw -expect "$3" -o - "$plist")
    if [ "$actual" != "$2" ]; then
        printf '%s expected "%s", got "%s"\n' "$1" "$2" "$actual" >&2
        exit 1
    fi
}

plutil -lint -- "$plist"
plist_value CFBundleIdentifier dev.shomo.desma string
plist_value CFBundleName 'Desma' string
plist_value CFBundleDisplayName 'Desma' string
plist_value CFBundleExecutable desma-app string
plist_value CFBundleIconFile Desma.icns string
plist_value CFBundlePackageType APPL string
plist_value CFBundleShortVersionString 1.0.1 string
plist_value CFBundleVersion 1.0.1 string
# "desma open" recognises the app by its ID and this scheme together.
plist_value CFBundleURLTypes.0.CFBundleURLSchemes.0 desma string
plist_value LSMinimumSystemVersion 15.0 string
plist_value LSApplicationCategoryType public.app-category.graphics-design string
plist_value NSHighResolutionCapable true bool
printf 'ok: unsigned app bundle\n'
