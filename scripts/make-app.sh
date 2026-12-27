#!/bin/sh
# Builds the Finder bundle from app.main and server.main. Run from the checkout
# or call with --no-sign and a built DESMA_PATH from make-app_test.sh.
set -eu
cd "$(dirname "$0")/.."

fail() {
    printf 'make-app: %s\n' "$*" >&2
    exit 1
}

check_disk() {
    # df reports free KiB. Check before each Blood build on this Mac. All builds of both programs, debug and release,
    # take 0.4 GiB in .blood, and on 25 December 2026 macOS added a 1 GiB swap file during one build. 2 GiB covers both.
    available=$(df -kP . | awk 'NR == 2 { print $4 }')
    [ "${available:-0}" -ge 2097152 ] || fail 'less than 2 GiB free'
}

case $#:${1:-} in
    0:) sign=yes ;;
    1:--no-sign) sign=no ;;
    *) fail 'usage: make-app.sh [--no-sign]' ;;
esac
[ "$(uname -sm)" = 'Darwin arm64' ] || fail 'requires an Apple silicon Mac'

# Read the version from the same manifest that Blood uses.
version=$(sed -n 's/^[[:space:]]*version:[[:space:]]*"\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\)"[[:space:]]*$/\1/p' app/package.blood)
case "$version" in ''|*[!0-9.]*) fail 'app/package.blood must have one X.Y.Z version' ;; esac
if [ -n "${DESMA_PATH:-}" ]; then
    [ -f "$DESMA_PATH" ] && [ -x "$DESMA_PATH" ] || fail 'DESMA_PATH must name an executable file'
fi

# Both programs are built for size: they start as fast, and scripts/weight.mjs holds the app to 8 MB.
# Finish one Blood build before starting the next and assemble in a private staging directory.
check_disk
blood=${BLOOD:-"$HOME/.blood/default/blood"}
export BLOOD_JOBS=2
release=${DESMA_RELEASE_DIR:-target/release}
mkdir -p "$release"
staging=$(mktemp -d "$release/.make-app.XXXXXX")
trap 'rm -rf "$staging"' EXIT
trap 'exit 1' HUP INT TERM
bundle="$staging/Desma.app"
macos="$bundle/Contents/MacOS"
resources="$bundle/Contents/Resources"
mkdir -p "$macos" "$resources/web"
"$blood" build app.main -o "$macos/desma-app" --release --opt z
check_disk
if [ -n "${DESMA_PATH:-}" ]; then
    cp "$DESMA_PATH" "$macos/desma"
else
    "$blood" build server.main -o "$macos/desma" --release --opt z
fi
check_disk

# desma locates the pages and the JavaScriptCore host relative to its own executable.
rsync -a --exclude='/engine-check.html' web/ "$resources/web/"
node scripts/host-js.mjs > "$resources/host.js"
# What only a brand kit needs is a file of its own, so the server never loads it.
node scripts/host-js.mjs kithost > "$resources/kithost.js"
scripts/licences.sh "$resources/Licences" "$blood"

# Generate the standard icon representations from the supplied 1024-pixel artwork.
icons="$staging/Desma.iconset"
mkdir "$icons"
for size in 16 32 128 256 512; do
    sips -z "$size" "$size" app/icon.png --out "$icons/icon_${size}x${size}.png" >/dev/null
    retina=$((2 * size))
    sips -z "$retina" "$retina" app/icon.png --out "$icons/icon_${size}x${size}@2x.png" >/dev/null
done
icon="$resources/Desma.icns"
if ! iconutil -c icns -o "$icon" "$icons" 2>"$staging/iconutil.log" || [ ! -s "$icon" ]; then
    # Some headless Mac sessions can extract iconsets with iconutil but cannot assemble them.
    # Preserve the system-encoded small icons and place the larger PNGs in the ICNS container.
    printf 'make-app: iconutil could not assemble the iconset; packaging the sips images.\n' >&2
    for size in 16 32; do
        sips -s format icns "$icons/icon_${size}x${size}.png" --out "$staging/$size.icns" >/dev/null
    done
    node --input-type=module - "$icons" "$staging" "$icon" <<'JS'
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// make-app.sh uses this fallback to assemble the representations sips encoded.
const [icons, staging, destination] = process.argv.slice(2);
function entry(type, length) {
    const header = Buffer.alloc(8);
    header.write(type, "ascii");
    header.writeUInt32BE(length + header.length, 4);
    return header;
}

// Copy the small color data and masks as-is. Each source has its own table of contents.
const chunks = [];
for (const size of [16, 32]) {
    const single = readFileSync(join(staging, `${size}.icns`));
    for (let offset = 8; offset < single.length;) {
        const next = offset + single.readUInt32BE(offset + 4);
        if (next <= offset + 7 || next > single.length) throw new Error("Invalid sips icon");
        if (single.toString("ascii", offset, offset + 4) !== "TOC ") chunks.push(single.subarray(offset, next));
        offset = next;
    }
}

// The larger slots store complete PNG files, including the retina representations.
for (const [size, type, retina] of [
    [128, "ic07"], [256, "ic08"], [512, "ic09"], [16, "ic11", true],
    [32, "ic12", true], [128, "ic13", true], [256, "ic14", true], [512, "ic10", true],
]) {
    const png = readFileSync(join(icons, `icon_${size}x${size}${retina ? "@2x" : ""}.png`));
    chunks.push(Buffer.concat([entry(type, png.length), png]));
}
const data = Buffer.concat(chunks);
writeFileSync(destination, Buffer.concat([entry("icns", data.length), data]));
JS
fi

plist="$bundle/Contents/Info.plist"
cat > "$plist" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleIdentifier</key>
    <string>dev.shomo.desma</string>
    <key>CFBundleName</key>
    <string>Desma</string>
    <key>CFBundleDisplayName</key>
    <string>Desma</string>
    <key>CFBundleExecutable</key>
    <string>desma-app</string>
    <key>CFBundleIconFile</key>
    <string>Desma.icns</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>$version</string>
    <key>CFBundleVersion</key>
    <string>$version</string>
    <key>CFBundleURLTypes</key>
    <array>
        <dict>
            <key>CFBundleURLName</key>
            <string>dev.shomo.desma</string>
            <key>CFBundleURLSchemes</key>
            <array>
                <string>desma</string>
            </array>
        </dict>
    </array>
    <key>LSMinimumSystemVersion</key>
    <string>15.0</string>
    <key>LSApplicationCategoryType</key>
    <string>public.app-category.graphics-design</string>
    <key>NSHighResolutionCapable</key>
    <true/>
</dict>
</plist>
XML
plutil -lint -- "$plist"

if [ "$sign" = yes ]; then
    # Local bundles use an ad-hoc signature. The inner program is signed first, as codesign expects.
    identity=${DESMA_SIGN_ID:--}
    timestamp=--timestamp=none
    if [ "$identity" != - ]; then timestamp=--timestamp; fi
    scripts/sign-desma.sh "$macos/desma"
fi
# What the Claude extension needs beside the app's own files. Seal the whole app after placing it in Resources.
scripts/make-extension.sh --parts "$bundle" "$resources/extension"
if [ "$sign" = yes ]; then
    codesign --force --options runtime "$timestamp" --sign "$identity" "$bundle"
    codesign --verify --deep --strict "$bundle"
fi

# The previous build stays in place until the staged bundle passes its checks.
destination="$release/Desma.app"
if [ -e "$destination" ]; then mv "$destination" "$staging/previous.app"; fi
if ! mv "$bundle" "$destination"; then
    if [ -e "$staging/previous.app" ]; then
        mv "$staging/previous.app" "$destination" || trap - EXIT
    fi
    fail "could not install the staged bundle from $staging"
fi
printf 'Built %s\n' "$destination"
