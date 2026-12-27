#!/bin/sh
# Packs the Claude Desktop MCPB from a built Desma app. With --parts it writes only what the app does not have already,
# the manifest, the icon and the launcher, into a folder. make-app.sh calls that after signing desma, and server/connection.blood packs
# them with the app's own files when a person connects Claude, so the app does not carry a second copy of itself.
set -eu
cd "$(dirname "$0")/.."

parts=
if [ "${1:-}" = --parts ]; then parts=yes; shift; [ $# -eq 2 ] || set -- 1 2 3; fi
[ $# -le 2 ] || { printf '%s\n' 'usage: make-extension.sh [APP [DESTINATION]] | --parts APP FOLDER' >&2; exit 2; }
app=${1:-target/release/Desma.app}
output=${2:-target/Desma.mcpb}
contents="$app/Contents"
binary="$contents/MacOS/desma"
[ -x "$binary" ] && [ -s "$contents/Resources/host.js" ] && [ -s "$contents/Resources/kithost.js" ] && [ -d "$contents/Resources/web" ] || {
    printf 'make-extension: build %s first.\n' "$app" >&2
    exit 1
}
version=$(plutil -extract CFBundleShortVersionString raw -o - "$contents/Info.plist")
mkdir -p target "$(dirname "$output")"
staging=$(mktemp -d "$PWD/target/.make-extension.XXXXXX")
trap 'rm -rf "$staging"' EXIT
trap 'exit 1' HUP INT TERM
mkdir -m 700 "$staging/state"
package="$staging/extension"
mkdir -p "$package/server"
# Claude shows the icon small.
sips -z 256 256 app/icon.png --out "$package/icon.png" >/dev/null
cp "$binary" "$package/server/desma-bin"
cp scripts/desma-launcher.sh "$package/server/desma"
chmod 755 "$package/server/desma" "$package/server/desma-bin"
cp "$contents/Resources/host.js" "$package/server/host.js"
cp "$contents/Resources/kithost.js" "$package/server/kithost.js"
# The extension keeps all runtime resources beside its own copy of desma.
cp -R "$contents/Resources/web" "$package/server/web"
# The licences of the app and of what is compiled into desma, as make-app.sh put them there.
cp -R "$contents/Resources/Licences" "$package/server/Licences"

# The real server supplies every listed description and the packaged prompt texts. None of these requests starts desma serve.
DESMA_STATE="$staging/state" node --input-type=module - "$binary" "$package/manifest.json" "$version" <<'JS'
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

// The MCPB catalogue uses the names and prose from the same program that implements the tools.
const [binary, file, version] = process.argv.slice(2);
function ask(...requests) {
    const input = requests.map(([method, params], id) => JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n").join("");
    const replies = execFileSync(binary, ["mcp"], { input, encoding: "utf8" }).trim().split("\n").map(line => JSON.parse(line));
    return requests.map((_, id) => replies.find(reply => reply.id === id).result);
}
const [listed, offered] = ask(["tools/list"], ["prompts/list"]);
const tools = listed.tools.map(({ name, description }) => ({ name, description }));
// A client fills in ${arguments.NAME}, so each argument goes in as its own placeholder.
const texts = ask(...offered.prompts.map(({ name, arguments: args }) =>
    ["prompts/get", { name, arguments: Object.fromEntries(args.map(arg => [arg.name, "${arguments." + arg.name + "}"])) }]));
const prompts = offered.prompts.map(({ name, description, arguments: args }, i) => ({
    name, description, arguments: args.map(arg => arg.name), text: texts[i].messages[0].content.text,
}));
writeFileSync(file, JSON.stringify({
    manifest_version: "0.3", name: "desma", display_name: "Desma", version,
    description: "Make designs with your agent and change them by hand.",
    author: { name: "Shomo", url: "https://shomo.dev" }, icon: "icon.png",
    server: { type: "binary", entry_point: "server/desma", mcp_config: { command: "${__dirname}/server/desma", args: ["mcp"] } },
    compatibility: { platforms: ["darwin"] }, tools, prompts,
}, null, 2) + "\n");
JS

if [ -n "$parts" ]; then
    mkdir -p "$output"
    cp "$package/manifest.json" "$package/icon.png" "$package/server/desma" "$output/"
    exit 0
fi
# The zip retains the executable bits of the launcher and the signed desma.
(cd "$package" && /usr/bin/zip -q -r "$staging/extension.zip" manifest.json icon.png server)
mv "$staging/extension.zip" "$output"
printf 'Packed %s %s\n' "$output" "$version"
