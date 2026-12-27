#!/bin/sh
# Packs desma as a Claude Code plugin: "make-plugin.sh [FOLDER]" writes target/plugin/, or FOLDER. The folder is a marketplace
# and its one plugin at once. The manifests, the launcher and the skill come from plugin/, and the version from
# app/package.blood. DESMA_PATH names a desma to pack in place of a new release build, for make-plugin_test.sh.
set -eu
cd "$(dirname "$0")/.."

fail() {
    printf 'make-plugin: %s\n' "$*" >&2
    exit 1
}

[ $# -le 1 ] || fail 'usage: make-plugin.sh [FOLDER]'
destination=${1:-target/plugin}
[ "$(uname -sm)" = 'Darwin arm64' ] || fail 'requires an Apple silicon Mac'
version=$(sed -n 's/^[[:space:]]*version:[[:space:]]*"\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\)"[[:space:]]*$/\1/p' app/package.blood)
case "$version" in ''|*[!0-9.]*) fail 'app/package.blood must have one X.Y.Z version' ;; esac
grep -q "^pub const VERSION: str = \"$version\"" server/files.blood || fail "server/files.blood and app/package.blood name different versions"
# An earlier package may be replaced. A folder with anything else in it is somebody's.
if [ -e "$destination" ] && [ ! -f "$destination/.claude-plugin/marketplace.json" ] && [ -n "$(ls -A "$destination")" ]; then
    fail "$destination holds something else"
fi

# Assemble beside the destination, so that the last step is a rename.
mkdir -p "$(dirname "$destination")"
staging=$(mktemp -d "$(dirname "$destination")/.make-plugin.XXXXXX")
trap 'rm -rf "$staging"' EXIT
trap 'exit 1' HUP INT TERM
package="$staging/plugin"
rsync -a --exclude=.DS_Store plugin/ "$package/"
# Both packages select an installed app using the same version and identifier checks.
cp scripts/desma-launcher.sh "$package/bin/desma"
chmod 755 "$package/bin/desma"
mkdir -p "$package/libexec" "$package/web"
blood=${BLOOD:-"$HOME/.blood/default/blood"}

if [ -n "${DESMA_PATH:-}" ]; then
    [ -f "$DESMA_PATH" ] && [ -x "$DESMA_PATH" ] || fail 'DESMA_PATH must name an executable file'
    cp "$DESMA_PATH" "$package/libexec/desma"
else
    # The same limits as in make-app.sh: one build at a time, with room for what it leaves behind.
    available=$(df -kP . | awk 'NR == 2 { print $4 }')
    [ "${available:-0}" -ge 2097152 ] || fail 'less than 2 GiB free'
    BLOOD_JOBS=2 "$blood" build server.main -o "$package/libexec/desma" --release --opt z
fi
scripts/sign-desma.sh "$package/libexec/desma"

# desma finds the host beside itself and the pages in the folder above.
rsync -a --exclude='/engine-check.html' --exclude=.DS_Store web/ "$package/web/"
node scripts/host-js.mjs > "$package/libexec/host.js"
node scripts/host-js.mjs kithost > "$package/libexec/kithost.js"
scripts/licences.sh "$package/Licences" "$blood"

# Put the version into the plugin's manifest, where Claude Code and bin/desma read it.
node --input-type=module - "$package/.claude-plugin/plugin.json" "$version" <<'JS'
import { readFileSync, writeFileSync } from "node:fs";
const [file, version] = process.argv.slice(2);
const { name, displayName, ...rest } = JSON.parse(readFileSync(file, "utf8"));
writeFileSync(file, `${JSON.stringify({ name, displayName, version, ...rest }, null, 2)}\n`);
JS

# The package goes to other people's Macs.
if named=$(grep -rlF "$HOME" "$package"); then fail "these files name $HOME: $named"; fi

if [ -e "$destination" ]; then mv "$destination" "$staging/previous"; fi
if ! mv "$package" "$destination"; then
    if [ -e "$staging/previous" ]; then mv "$staging/previous" "$destination" || trap - EXIT; fi
    fail "could not put the package in place from $staging"
fi
printf 'Packed %s %s\n' "$destination" "$version"
