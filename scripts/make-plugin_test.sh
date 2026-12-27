#!/bin/bash
# Checks the Claude Code plugin that make-plugin.sh packs: what is in it, its versions, and that bin/desma works from anywhere.
# It packs target/desma (or DESMA_PATH) into a folder of its own, uses a home folder and a state folder of its own, and stops the
# server it started.
set -euo pipefail
cd "$(dirname "$0")/.."

desma=${DESMA_PATH:-target/desma}
[[ -x $desma ]] || { printf 'make-plugin_test: build target/desma first\n' >&2; exit 1; }
mkdir -p target
fixture=$(cd "$(mktemp -d target/.make-plugin-test.XXXXXX)" && pwd -P)
# End the server of this test, by the process number it wrote down, and wait until it has gone.
stop() {
    [[ -f $fixture/state/server.json ]] || return 0
    pid=$(plutil -extract pid raw -o - "$fixture/state/server.json")
    kill "$pid" 2>/dev/null || return 0
    for ((i = 0; i < 100; i++)); do kill -0 "$pid" 2>/dev/null || return 0; sleep 0.05; done
}
finish() {
    result=$?
    stop
    rm -rf "$fixture"
    exit "$result"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM
bad() { printf 'make-plugin_test: %s\n' "$*" >&2; exit 1; }

# A folder with a space in it, as people have them.
plugin="$fixture/a plugin"
DESMA_PATH="$desma" scripts/make-plugin.sh "$plugin"
version=$(sed -n 's/^pub const VERSION: str = "\(.*\)"$/\1/p' server/files.blood)

# Everything from plugin/ is there as it is, apart from the shared launcher and version in the manifest, with the pages, the host beside
# desma, and the licence texts.
cmp scripts/desma-launcher.sh "$plugin/bin/desma"
diff -r -x plugin.json -x desma plugin "$plugin" | grep -v "^Only in $plugin: \(Licences\|libexec\|web\)$" && bad 'the package differs from plugin/'
diff -qr -x engine-check.html web "$plugin/web"
node scripts/host-js.mjs | cmp - "$plugin/libexec/host.js"
node scripts/host-js.mjs kithost | cmp - "$plugin/libexec/kithost.js"
[[ $(ls "$plugin/Licences" | wc -l) -eq 7 && -s "$plugin/Licences/Blood-LICENSE" ]] || bad 'the licence texts are missing'
[[ ! -e "$plugin/web/engine-check.html" ]] || bad 'engine-check.html was packed'
codesign --verify --strict "$plugin/libexec/desma"
node --input-type=module - "$plugin/.claude-plugin" "$version" <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const [folder, version] = process.argv.slice(2), read = (name) => JSON.parse(readFileSync(`${folder}/${name}`, "utf8"));
const plugin = read("plugin.json"), market = read("marketplace.json");
assert.equal(plugin.version, version);
assert.deepEqual([plugin.name, market.name, market.plugins.length, market.plugins[0].name, market.plugins[0].source], [...Array(2).fill("desma"), 1, "desma", "./"]);
JS
if grep -rlF "$HOME" "$plugin"; then bad 'the package names this home folder'; fi
# Validate through the installed command without using its configuration or account.
mkdir -p "$fixture/validator-home"
if command -v claude >/dev/null; then
    HOME="$fixture/validator-home" CLAUDE_CONFIG_DIR="$fixture/validator-home/config" claude plugin validate "$plugin"
    HOME="$fixture/validator-home" CLAUDE_CONFIG_DIR="$fixture/validator-home/config" claude plugin validate "$plugin/.claude-plugin/plugin.json"
else
    printf 'claude is not installed, so its own check was left out\n'
fi

# From here on another home folder counts, so that an installed app plays no part.
export HOME="$fixture/home" DESMA_STATE="$fixture/state"
unset CLAUDE_CODE_SESSION_ID DESMA_AGENT DESMA_WEB DESMA_HOST
mkdir -p "$HOME"
mkdir -m 700 "$DESMA_STATE"
# By its whole path, from another folder, through PATH, and through a link to a link.
cd /
[[ $("$plugin/bin/desma" help | head -n 1) == desma* ]] || bad 'bin/desma does not run'
id=$(PATH="$plugin/bin:$PATH" desma new 'From the plugin')
mkdir "$fixture/links"
ln -s "../a plugin/bin/desma" "$fixture/links/first"
ln -s first "$fixture/links/desma"
[[ $("$fixture/links/desma" list | cut -f 1) == "$id" ]] || bad 'bin/desma does not work through a link'
(cd "$fixture/links" && ./desma show "$id" >/dev/null)
"$plugin/bin/desma" picture "$id" page-1 "$fixture/page.png" --width 300 >/dev/null
[[ $(sips -g pixelWidth "$fixture/page.png") == *'pixelWidth: 300' ]] || bad 'the packed desma does not draw'
stop

# An app that is as new or newer brings its own desma, and that one runs. An older app does not.
app="$HOME/Applications/Desma.app/Contents"
mkdir -p "$app/MacOS"
printf '#!/bin/sh\nprintf "app %%s\\n" "$*"\n' > "$app/MacOS/desma"
chmod +x "$app/MacOS/desma"
app_is() { printf '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>%s</string><key>CFBundleShortVersionString</key><string>%s</string></dict></plist>\n' "$1" "$2" > "$app/Info.plist"; }
IFS=. read -r major minor patch <<< "$version"
for newer in "$version" "$major.$minor.$((patch + 10))" "$major.$((minor + 7)).0" "$((major + 1)).0.0"; do
    app_is dev.shomo.desma "$newer"
    [[ $("$plugin/bin/desma" 'a b' c) == 'app a b c' ]] || bad "the app $newer was passed over"
done
app_is dev.shomo.desma 0.0.9
[[ $("$plugin/bin/desma" help | head -n 1) == desma* ]] || bad 'an older app was used'
app_is com.example.another 99.0.0
[[ $("$plugin/bin/desma" help | head -n 1) == desma* ]] || bad 'another app was used'

# Without a Mac, without Apple silicon or below macOS 15 there is one line and exit 1. Stand-ins on PATH pretend.
mkdir "$fixture/fake"
refuses() {
    if said=$(PATH="$fixture/fake:$PATH" "$plugin/bin/desma" help 2>&1); then bad "ran on $1"; fi
    [[ $said == "$2" ]] || bad "on $1 it said: $said"
}
printf '#!/bin/sh\necho 14.6.1\n' > "$fixture/fake/sw_vers"
chmod +x "$fixture/fake/sw_vers"
refuses 'macOS 14' 'desma needs macOS 15 or later, and this is macOS 14.6.1.'
printf '#!/bin/sh\necho 0\n' > "$fixture/fake/sysctl"
chmod +x "$fixture/fake/sysctl"
printf '#!/bin/sh\ncase "$1" in -s) echo Darwin;; -m) echo x86_64;; esac\n' > "$fixture/fake/uname"
chmod +x "$fixture/fake/uname"
refuses 'an Intel Mac' 'desma needs a Mac with Apple silicon.'
printf '#!/bin/sh\necho Linux\n' > "$fixture/fake/uname"
chmod +x "$fixture/fake/uname"
refuses Linux 'desma needs a Mac.'
printf 'ok: plugin package\n'
