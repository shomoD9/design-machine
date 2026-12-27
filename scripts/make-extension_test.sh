#!/bin/bash
# Unpacks the extension into a path with spaces and talks to the packaged MCP process. Run after building target/desma.
set -euo pipefail
cd "$(dirname "$0")/.."

desma=${DESMA_PATH:-$PWD/target/desma}
scratch=$(mktemp -d "$PWD/target/.make-extension-test.XXXXXX")
cleanup() {
    if [[ -s $DESMA_STATE/server.json ]]; then
        kill "$(plutil -extract pid raw -o - "$DESMA_STATE/server.json")" 2>/dev/null || true
    fi
    rm -rf "$scratch"
}
export DESMA_STATE="$scratch/state"
# Blood is in the real home folder, which this test leaves.
blood=${BLOOD:-"$HOME/.blood/default/blood"}
export HOME="$scratch/home"
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
unset DESMA_HOST DESMA_WEB CLAUDE_CODE_SESSION_ID DESMA_AGENT
mkdir -m 700 "$DESMA_STATE" "$HOME"

# Stage the built command and its resources in the same layout as make-app.sh.
app="$scratch/Desma.app"
contents="$app/Contents"
mkdir -p "$contents/MacOS" "$contents/Resources"
cp "$desma" "$contents/MacOS/desma"
node scripts/host-js.mjs > "$contents/Resources/host.js"
node scripts/host-js.mjs kithost > "$contents/Resources/kithost.js"
rsync -a --exclude='/engine-check.html' web/ "$contents/Resources/web/"
scripts/licences.sh "$contents/Resources/Licences" "$blood"
version=$(sed -n 's/^pub const VERSION: str = "\(.*\)"$/\1/p' server/files.blood)
cat > "$contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>dev.shomo.desma</string>
<key>CFBundleShortVersionString</key><string>$version</string>
</dict></plist>
PLIST
extension="$scratch/Desma.mcpb"
scripts/make-extension.sh "$app" "$extension"
scripts/make-extension.sh --parts "$app" "$contents/Resources/extension"
folder="$scratch/extracted with a space"
mkdir "$folder"
unzip -q "$extension" -d "$folder"
[[ -x $folder/server/desma && -x $folder/server/desma-bin ]]
cmp "$contents/Resources/extension/icon.png" "$folder/icon.png"
cmp "$contents/Resources/host.js" "$folder/server/host.js"
[[ -s $folder/server/Licences/Blood-LICENSE && -s $folder/server/Licences/THIRD-PARTY.md ]]
cmp "$contents/Resources/kithost.js" "$folder/server/kithost.js"

# A packaged app can replace the extracted server. A stand-in logs the opener's fixed arguments without opening Claude.
mkdir -p "$HOME/Applications/Claude.app"
export DESMA_OPEN="$scratch/fake opener"
export DESMA_OPENED="$scratch/opened"
cat > "$DESMA_OPEN" <<'SH'
#!/bin/sh
# Captures the extension route's arguments without contacting Claude.
printf '%s\n' "$@" > "$DESMA_OPENED"
SH
chmod +x "$DESMA_OPEN"
if [[ ${DESMA_TEST_DRAW_STANDIN:-} == 1 ]]; then
    export DESMA_DRAW="$PWD/server/fixtures/render.mjs"
    printf '%s\n' 'Using the renderer protocol stand-in in this headless check.'
fi

node --input-type=module - "$folder" "$app" <<'JS'
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { readFileSync, existsSync, mkdtempSync } from "node:fs";
import { createInterface } from "node:readline";
import { join } from "node:path";

// Read the manifest from the zip, then use its launcher from another working directory.
const [folder, app] = process.argv.slice(2), read = path => JSON.parse(readFileSync(path, "utf8"));
const manifest = read(join(folder, "manifest.json"));
assert.equal(manifest.manifest_version, "0.3");
assert.equal(manifest.display_name, "Desma");
assert.deepEqual(manifest.compatibility.platforms, ["darwin"]);
assert.deepEqual(manifest.server, { type: "binary", entry_point: "server/desma", mcp_config: { command: "${__dirname}/server/desma", args: ["mcp"] } });
const child = spawn(manifest.server.mcp_config.command.replace("${__dirname}", folder), ["mcp"], { cwd: "/", stdio: ["pipe", "pipe", "inherit"] });
const exited = once(child, "exit");
const requests = new Map();
createInterface({ input: child.stdout }).on("line", line => {
    const answer = JSON.parse(line);
    requests.get(answer.id)?.(answer);
});
let seq = 0;
function call(method, params) {
    const id = ++seq;
    return new Promise((done, fail) => {
        const timeout = setTimeout(() => fail(Error("MCP did not answer " + method)), 15000);
        requests.set(id, answer => { clearTimeout(timeout); requests.delete(id); done(answer.result); });
        child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
}
async function tool(name, args) {
    const result = await call("tools/call", { name, arguments: args });
    assert.equal(result.isError, false, result.content[0].text);
    return result.content;
}
try {
    const hello = await call("initialize", { clientInfo: { name: "claude-ai", version: "packing test" } });
    assert.equal(hello.serverInfo.name, manifest.name);
    assert.equal(hello.serverInfo.version, manifest.version);
    const tools = await call("tools/list");
    const prompts = await call("prompts/list");
    assert.deepEqual(manifest.tools, tools.tools.map(({ name, description }) => ({ name, description })));
    assert.deepEqual(manifest.prompts.map(({ name, description, arguments: args }) => ({ name, description, args })),
        prompts.prompts.map(({ name, description, arguments: args }) => ({ name, description, args: args.map(arg => arg.name) })));
    // A client that fills in the packaged text gets what the server would have said.
    for (const { name, arguments: [arg], text } of manifest.prompts) {
        const answer = await call("prompts/get", { name, arguments: { [arg]: "A kite day" } });
        assert.equal(text.replaceAll("${arguments." + arg + "}", "A kite day"), answer.messages[0].content.text);
        assert(answer.messages[0].content.text.includes("A kite day"));
    }
    assert(!existsSync(join(process.env.DESMA_STATE, "server.json")));
    const [{ text: design }] = await tool("new_design", { name: 'An extension’s "画" design', width: 100, height: 100 });
    const [{ text: applied }] = await tool("apply", { design: "Edit /edit?design=" + design, operations: [
        { op: "page.set", id: "page-1", set: { bg: "#123456" } },
    ] });
    assert(JSON.parse(applied)[0].ok);
    const picture = tool("picture", { design, page: "page-1", width: 1 });
    const change = tool("apply", { design, operations: [{ op: "page.set", id: "page-1", set: { bg: "#654321" } }] });
    const [image, facts] = await picture;
    await change;
    assert.equal(image.type, "image");
    assert.equal(image.mimeType, "image/png");
    assert.equal(Buffer.from(image.data, "base64").subarray(1, 4).toString(), "PNG");
    if (process.env.DESMA_DRAW) assert.equal(facts.text, "snapshot page-1 #123456");

    const binary = join(app, "Contents/MacOS/desma");
    const { url, token } = JSON.parse(execFileSync(binary, ["ensure"], { encoding: "utf8" }));
    const request = (path, options = {}) => fetch(url + path, { ...options, headers: { Authorization: "Bearer " + token } });
    const connection = await (await request("/api/connection")).json();
    assert(connection.desktop && connection.extension);
    assert.equal(connection.command, binary);
    assert.equal((await request("/api/connection/extension", { method: "POST", body: 'ignored "payload"' })).status, 204);
    const [flag, claude, packed] = readFileSync(process.env.DESMA_OPENED, "utf8").trim().split("\n");
    assert.equal(flag, "-a");
    assert(claude.endsWith("/Applications/Claude.app"));
    // The server packs the same extension from the app's own files.
    assert.equal(packed, join(process.env.DESMA_STATE, "extension/Desma.mcpb"));
    const again = mkdtempSync(join(process.env.DESMA_STATE, "../again-"));
    execFileSync("/usr/bin/unzip", ["-q", packed, "-d", again]);
    execFileSync("/usr/bin/diff", ["-r", folder, again]);
    assert.equal(execFileSync(join(again, "server/desma"), ["help"], { encoding: "utf8" }).startsWith("desma serve"), true);
} finally {
    child.stdin.end();
    assert.deepEqual(await exited, [0, null]);
}
JS
printf '%s\n' 'ok: Claude Desktop extension package'
