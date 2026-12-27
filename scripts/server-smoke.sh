#!/bin/bash
# Runs the built desma app bundle layout, routes, commands, and latency checks on Mac loopback.
# Build the program first: mkdir -p target && node scripts/host-js.mjs > target/host.js && node scripts/host-js.mjs kithost > target/kithost.js && blood build server.main -o target/desma --release --opt z
set -euo pipefail
cd "$(dirname "$0")/.."
# Keep credentials, designs and logs entirely within a private disposable state folder.
repo=$PWD
node scripts/host-js.mjs > target/host.js
node scripts/host-js.mjs kithost > target/kithost.js
scratch=$(mktemp -d "$repo/target/smoke.XXXXXXXX")
export DESMA_STATE=$scratch/state
export DESMA_OPEN=/usr/bin/true
unset DESMA_WEB DESMA_HOST DESMA_AGENT CLAUDE_CODE_SESSION_ID
mkdir -m 700 "$DESMA_STATE"
# Nothing here may ask the real address for a new version. This program answers in its place and writes down that it was asked.
export DESMA_UPDATE=$scratch/update
printf '#!/bin/sh\nprintf "%%s\\n" "$*" >> "%s/asked"\nprintf "99.0.0\\n"\n' "$scratch" > "$DESMA_UPDATE"
chmod +x "$DESMA_UPDATE"
unset DESMA_NO_UPDATE
pid=
children=()
cleanup() {
    # macOS ships bash 3.2, where an empty array counts as unset.
    for process in ${children[@]+"${children[@]}"}; do kill "$process" 2>/dev/null || true; done
    if [[ -n $pid ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
    rm -rf "$scratch"
}
trap cleanup EXIT
trap 'exit 1' INT TERM
trap 'printf "Server smoke failed at line %s.\n" "$LINENO" >&2' ERR
# macOS ships bash 3.2, where `set -e` ignores a failed [[ ]]. Each of those checks ends the script through this.
failed_here() { printf 'The check on line %s of scripts/server-smoke.sh failed.\n' "${BASH_LINENO[0]}" >&2; exit 1; }

# Exercise the Mac resource layout through a link outside the bundle.
binary=$scratch/Contents/MacOS/desma
desma=$scratch/bin/desma
mkdir -p "$scratch/Contents/MacOS" "$scratch/Contents/Resources" "$scratch/bin"
cp "$repo/target/desma" "$binary"
cp "$repo/target/host.js" "$repo/target/kithost.js" "$scratch/Contents/Resources/"
cp -R "$repo/web" "$scratch/Contents/Resources/web"
ln -s ../Contents/MacOS/desma "$desma"
resolved_binary=$(cd "$(dirname "$binary")" && printf '%s/desma' "$(pwd -P)")
# Escape the path for pgrep so a command in any other folder cannot match.
resolved_pattern=$(printf '%s\n' "$resolved_binary" | sed 's/[][\\.^$*+?(){}|]/\\&/g')

read_endpoint() {
    url=$(jq -er .url "$DESMA_STATE/server.json")
    token=$(jq -er .token "$DESMA_STATE/server.json")
    port=$(jq -er .port "$DESMA_STATE/server.json")
}

start() {
    "$desma" serve --stay --port 0 > "$scratch/server.log" 2>&1 &
    pid=$!
    for ((i=0; i<100; i++)); do
        if [[ -s $DESMA_STATE/server.json ]]; then break; fi
        if ! kill -0 "$pid" 2>/dev/null; then cat "$scratch/server.log" >&2; exit 1; fi
        sleep 0.05
    done
    read_endpoint
}

call() { curl -fsS --max-time 25 -H "Authorization: Bearer $token" "$@"; }
# A window stays open for as long as the script needs it.
watch() { curl -fsSN --max-time 300 -H "Authorization: Bearer $token" "$url/$1"; }
post() { call -H 'Content-Type: application/json' -d "$2" "$url/$1"; }
status() { curl -sS --max-time 25 -o "$scratch/body" -w '%{http_code}' "$@"; }
wait_line() {
    for ((retry=0; retry<150; retry++)); do
        if grep -q "$2" "$1"; then return; fi
        sleep 0.05
    done
    printf 'Timed out waiting for %s.\n' "$2" >&2
    return 1
}
stop() {
    call -X POST "$url/api/quit"
    wait "$pid"
    pid=
}
# Say one thing to "desma mcp" and wait for its answer, which is left in $reply. bash 3.2 has no coprocesses, so two pipes do it.
listen() {
    mkfifo "$scratch/mcp-in" "$scratch/mcp-out"
    "$desma" mcp < "$scratch/mcp-in" > "$scratch/mcp-out" 2> "$scratch/mcp-errors" &
    mcp=$!
    children+=("$mcp")
    exec 8> "$scratch/mcp-in" 9< "$scratch/mcp-out"
}
hear() { reply=; IFS= read -r -t 25 reply <&9 || { printf 'desma mcp did not answer.\n' >&2; return 1; }; }
tell() { printf '%s\n' "$1" >&8; hear; }
tool() { tell "$(jq -cn --arg tool "$1" --argjson input "${2:-null}" '{jsonrpc:"2.0",id:7,method:"tools/call",params:{name:$tool,arguments:($input // {})}}')"; }
# What a tool answered, and whether it was a refusal.
said() { jq -r '.result.content[0].text' <<< "$reply"; }
refused() { jq -e '.id == 7 and .result.isError' <<< "$reply" >/dev/null; }

# Hold the stand-in at startup so a picture can join a start that two agents have already asked for.
warm_lifecycle() (
    export DESMA_STATE=$scratch/warm-state DESMA_DRAW=$scratch/warm-draw DESMA_TEST_DRAW_IDLE_MS=3500
    export DESMA_WARM_TEST_DIR=$scratch DESMA_WARM_TEST_DRAW=$repo/server/fixtures/render.mjs
    mkdir -m 700 "$DESMA_STATE"
    cat > "$DESMA_DRAW" <<'SH'
#!/bin/sh
# Records each start for server-smoke.sh and holds the renderer before it can attach.
echo "$$" >> "$DESMA_WARM_TEST_DIR/warm-starts"
while [ ! -f "$DESMA_WARM_TEST_DIR/warm-ready" ]; do sleep 0.05; done
exec node "$DESMA_WARM_TEST_DRAW" "$@"
SH
    chmod +x "$DESMA_DRAW"
    pid=
    children=()
    # The outer trap owns the scratch folder. This one owns the server and any picture client in this check.
    trap 'for process in ${children[@]+"${children[@]}"}; do kill "$process" 2>/dev/null || true; done
        if [[ -n $pid ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi' EXIT
    start
    local design one two drawer starts=$scratch/warm-starts
    touch "$starts" "$scratch/tries"
    design=$(post api/designs '{"name":"Window design"}' | jq -er .id)
    call "$url/api/designs/$design" >/dev/null
    post "api/designs/$design/agent" '{"ops":[{"op":"page.set","id":"page-1","set":{"bg":"#123456"}}]}' >/dev/null
    DESMA_AGENT=One "$desma" list >/dev/null
    DESMA_AGENT=One "$desma" link >/dev/null
    call "$url/api/connection" >/dev/null
    curl -fsS "$url/api/hello" >/dev/null
    [[ ! -s $starts ]] || failed_here

    DESMA_AGENT=One "$desma" show "$design" >/dev/null & one=$!
    DESMA_AGENT=Two "$desma" link "$design" >/dev/null & two=$!
    wait "$one"
    wait "$two"
    wait_line "$starts" '^[0-9]'
    drawer=$(cat "$starts")
    kill -0 "$drawer" || failed_here
    "$desma" picture "$design" page-1 "$scratch/warm.png" --width 100 > "$scratch/warm-facts" & children+=("$!")
    one=$!
    sleep 0.2
    [[ ! -e $scratch/warm.png && $(cat "$starts") == "$drawer" ]] || failed_here
    touch "$scratch/warm-ready"
    wait "$one"
    children=()
    grep -qx 'snapshot page-1 #123456' "$scratch/warm-facts"
    [[ $(cat "$starts") == "$drawer" ]] || failed_here

    # A sign keeps it alive beyond the original deadline. Without further signs it then goes away on its own.
    sleep 2
    DESMA_AGENT=One "$desma" show "$design" >/dev/null
    sleep 2
    kill -0 "$drawer" || failed_here
    for ((i=0; i<100; i++)); do kill -0 "$drawer" 2>/dev/null || break; sleep 0.05; done
    if kill -0 "$drawer" 2>/dev/null; then failed_here; fi

    # Quitting during the next startup takes the blocked stand-in with it.
    rm "$scratch/warm-ready"
    DESMA_AGENT=Two "$desma" show "$design" >/dev/null
    for ((i=0; i<100; i++)); do [[ $(wc -l < "$starts" | tr -d ' ') == 2 ]] && break; sleep 0.05; done
    one=$(tail -n 1 "$starts")
    [[ $one != "$drawer" ]] && kill -0 "$one" || failed_here
    stop
    if kill -0 "$one" 2>/dev/null; then failed_here; fi

    # A failed hint is silent and leaves the next hints on pause. A picture still gets its two attempts and its own error.
    printf '#!/bin/sh\n# Fails each start for server-smoke.sh.\necho started >> "%s"\necho "There is no screen here." >&2\nexit 1\n' "$scratch/tries" > "$DESMA_DRAW"
    start
    DESMA_AGENT=One "$desma" show "$design" >/dev/null
    wait_line "$scratch/tries" '^started'
    for ((i=0; i<3; i++)); do DESMA_AGENT=One "$desma" show "$design" >/dev/null; done
    [[ $(wc -l < "$scratch/tries" | tr -d ' ') == 1 ]] || failed_here
    if DESMA_AGENT=One "$desma" picture "$design" page-1 "$scratch/none.png" 2> "$scratch/warning"; then failed_here; fi
    [[ $(cat "$scratch/warning") == 'There is no screen here.' && $(wc -l < "$scratch/tries" | tr -d ' ') == 3 && ! -e $scratch/none.png ]] || failed_here
    stop
    printf '%s\n' 'Renderer lifecycle passed with the stand-in.'
)
warm_lifecycle
if [[ ${DESMA_TEST_DRAW_STANDIN:-} == 1 ]]; then exit 0; fi

# Concurrent callers must both print the same endpoint, including its token.
ensure_twice() {
    "$desma" ensure > "$scratch/ensure-a" &
    local first=$!
    "$desma" ensure > "$scratch/ensure-b" &
    local second=$!
    local failed=0
    wait "$first" || failed=1
    wait "$second" || failed=1
    read_endpoint
    pid=$(jq -er .pid "$DESMA_STATE/server.json")
    [[ $failed == 0 ]] || failed_here
    cmp "$scratch/ensure-a" "$scratch/ensure-b"
    jq -e --arg url "$url" --arg token "$token" \
        'keys == ["token","url","version"] and .url == $url and .token == $token' "$scratch/ensure-a" >/dev/null
}

# Confirm the access gates, one-time cookie entry, static MIME and ETag responses.
start
"$desma" help >/dev/null
"$desma" ensure | jq -e --arg url "$url" '.url == $url' >/dev/null
build=$(jq -er .build "$DESMA_STATE/server.json")
[[ $build == "$resolved_binary:"* ]] || failed_here
curl -fsS "$url/api/hello" | jq -e --arg build "$build" '.name == "desma" and .build == $build' >/dev/null
[[ $(status -H 'Host: example.invalid' "$url/api/hello") == 403 ]] || failed_here
[[ $(status "$url/api/designs") == 401 ]] || failed_here
[[ $(status -X POST -H "Authorization: Bearer $token" -H 'Origin: https://example.invalid' "$url/api/quit") == 403 ]] || failed_here
link=$("$desma" link)
[[ $(status -c "$scratch/cookie" "$link") == 303 ]] || failed_here
[[ $(status "$link") == 401 ]] || failed_here
curl -fsS -b "$scratch/cookie" "$url/" | grep -q '<html'
call "$url/edit" | grep -q '<html'
call -D "$scratch/headers" -o /dev/null "$url/editor.js"
etag=$(awk 'tolower($1)=="etag:" {gsub(/\r/,"",$2); print $2}' "$scratch/headers")
[[ -n $etag && $(status -H "Authorization: Bearer $token" -H "If-None-Match: $etag" "$url/editor.js") == 304 ]] || failed_here
call "$url/api/guide" > "$scratch/guide"
{ cat "$scratch/guide"; printf '\n'; } | cmp - <("$desma" guide)

# Let an agent start the renderer on new and keep it warm on apply. The first real picture includes a shape.
drawers() { pgrep -f "^$resolved_pattern draw " | wc -l | tr -d ' '; }
# Keep a failed picture's error on stderr while its elapsed time is the only captured output.
ms() { perl -MTime::HiRes=time -e 'open my $clock, ">&=3" or die $!; $t = time; system(@ARGV) and exit 1; printf $clock "%.0f", (time - $t) * 1000' "$@" 3>&1 >/dev/null; }
[[ $(drawers) == 0 ]] || failed_here
sheet=$(DESMA_AGENT=Smoke "$desma" new Drawing --size 400x300)
sleep 1
printf '%s\n' '{"op":"add","el":{"id":"warm-shape","kind":"shape","x":10,"y":10,"w":12,"h":12}}' |
    DESMA_AGENT=Smoke "$desma" apply "$sheet" --page page-1 >/dev/null
first_picture=$(ms "$desma" picture "$sheet" page-1 "$scratch/look.png")
printf 'First picture after new and apply %s ms\n' "$first_picture"
[[ $first_picture -lt 400 && $(drawers) == 1 ]] || failed_here
printf 'Second picture %s ms\n' "$(ms "$desma" picture "$sheet" page-1 "$scratch/look.png")"
printf '%s\n' '{"op":"remove","id":"warm-shape"}' | DESMA_AGENT=Smoke "$desma" apply "$sheet" --page page-1 | jq -e '.[0].ok' >/dev/null

# Create designs both ways, attach two windows and a home watcher, and compare echoes.
other=$(post api/designs '{"name":"Empty"}' | jq -er .id)
id=$("$desma" new 'Smoke Design' --size 640x480)
prefix=${id:0:8}
api=api/designs/$id
"$desma" list | grep -q 'Smoke Design'
"$desma" list --json | jq -e --arg id "$id" 'any(.[]; .id == $id and .pages == 1 and .w == 640 and .h == 480)' >/dev/null
"$desma" show 'Smoke Design' --page 'Page 1' | jq -e '.w == 640' >/dev/null
for name in first second; do
    watch "$api/live?client=$name" > "$scratch/$name" &
    children+=("$!")
    wait_line "$scratch/$name" 'event: open'
done
# No command and no design window asks for a new version. An open Home does, once.
version=$(jq -er .version "$DESMA_STATE/server.json")
[[ ! -e $scratch/asked ]] || failed_here
call "$url/api/update" | jq -e --arg version "$version" '. == {version: $version, latest: null, address: "https://statemachines.app/desma"}' >/dev/null
watch api/home > "$scratch/home" &
children+=("$!")
for ((i=0; i<150; i++)); do
    if call "$url/api/update" | jq -e '.latest == "99.0.0"' >/dev/null; then break; fi
    sleep 0.05
done
call "$url/api/update" | jq -e '.latest == "99.0.0"' >/dev/null
[[ $(cat "$scratch/asked") == update-worker ]] || failed_here
jq -e '.latest == "99.0.0" and .failed == false' "$DESMA_STATE/update.json" >/dev/null

# Write 60 elements, then test exact replay results and comment handling across CLI and HTTP.
jq -n '[range(1;61) | {op:"add",el:{id:("box-"+tostring),kind:"shape",x:0,y:0,w:20,h:20}}]' > "$scratch/operations"
"$desma" apply "$prefix" --page page-1 --label 'Fill page' "$scratch/operations" | jq -e 'length == 60 and all(.ok)' >/dev/null
printf '%s\n' '{"op":"set","id":"box-1","set":{"y":2}}' | "$desma" apply "$id" | jq -e '.[0].ok' >/dev/null
post "$api/agent" '{"ops":[{"op":"set","id":"box-1","set":{"y":3}}]}' | jq -e '.results[0].ok' >/dev/null
batch='{"client":"first","commands":[{"id":"talk-1","at":1,"do":"talk.add","comment":{"id":"comment-1","page":"page-1","el":"box-1","x":12,"y":18,"text":"Please review","waiting":true}}]}'
post "$api/run" "$batch" > "$scratch/accepted"
post "$api/run" "$batch" | cmp - "$scratch/accepted"
wait_line "$scratch/second" 'talk-1'
"$desma" comments | jq -e '.comment.id == "comment-1"' >/dev/null
"$desma" comments "$id" | jq -e '.comment.waiting' >/dev/null
"$desma" reply "$id" comment-1 'Reviewed.' --done
"$desma" comments "$id" --all | jq -e '.comment.done and .comment.replies[0].by == "claude" and (.comment.replies[0] | has("agent") | not)' >/dev/null

# An agent can sign its work, with an option or once for all its commands.
printf '%s\n' '{"op":"set","id":"box-2","set":{"y":4}}' | "$desma" apply "$id" --as Codex --label 'Move a box' | jq -e '.[0].ok' >/dev/null
wait_line "$scratch/second" '"by":"claude","label":"Move a box","agent":"Codex"'
printf '%s\n' '{"op":"set","id":"box-2","set":{"y":5}}' | DESMA_AGENT='Smoke Agent' "$desma" apply "$id" | jq -e '.[0].ok' >/dev/null
wait_line "$scratch/second" '"agent":"Smoke Agent"'
DESMA_AGENT=Codex "$desma" reply "$id" comment-1 'Moved.' --as 'Smoke Agent'
"$desma" comments "$id" --all | jq -e '.comment.replies[1] | .by == "claude" and .agent == "Smoke Agent"' >/dev/null
if "$desma" reply "$id" comment-1 'Moved.' --as "$(printf 'x%.0s' {1..41})" 2> "$scratch/warning"; then exit 1; fi
grep -q 'Give the agent a name of 1 to 40 characters.' "$scratch/warning"

# Serve the same image by hash and accept a thumbnail.
base64 -D > "$scratch/input.png" <<'PNG'
iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jlr0AAAAASUVORK5CYII=
PNG
src=$(call -X POST --data-binary @"$scratch/input.png" "$url/api/pictures" | jq -er .src)
call "$url$src" | cmp - "$scratch/input.png"
call -X PUT -H 'Content-Type: image/png' --data-binary @"$scratch/input.png" "$url/$api/thumb"
call "$url/$api/thumb" | cmp - "$scratch/input.png"
# The colour of the last pixel of a picture, as blue, green and red.
pixel() { sips -s format bmp "$1" --out "$scratch/pixel.bmp" >/dev/null; tail -c 4 "$scratch/pixel.bmp" | xxd -p | cut -c 1-6; }
jq -n '[{op:"page.set",id:"page-1",set:{bg:"#102030"}},
    {op:"kind.set",kind:{id:"endless",name:"Endless",type:"element",params:[],code:"for (;;) {}"}},
    {op:"add",page:"page-1",el:{id:"disc",kind:"shape",x:300,y:200,w:100,h:100,p:{fill:"#FF8000"}}},
    {op:"add",page:"page-1",el:{id:"words",kind:"text",x:10,y:10,w:200,h:20,p:{text:"One two three four five six",font:"No Such Face 7",size:40,color:"#FFFFFF"}}}]' |
    "$desma" apply "$sheet" >/dev/null
"$desma" picture "$sheet" 'Page 1' "$scratch/look.png" --width 800 > "$scratch/facts"
[[ $(sed -n 1p "$scratch/facts") == 'page page-1 400x300, picture 800x600' ]] || failed_here
grep -qx 'note words font unavailable: No Such Face 7' "$scratch/facts"
grep -qE '^note words text overflows by [0-9]+ px$' "$scratch/facts"
grep -qE '^text words [0-9] lines [0-9]+x[0-9]+ in 200x20$' "$scratch/facts"
[[ $(grep -cv '^\(page\|note\|text\) ' "$scratch/facts") == 0 ]] || failed_here
sips -g pixelWidth -g pixelHeight "$scratch/look.png" | tr -d '\n' | grep -q 'pixelWidth: 800  pixelHeight: 600'
[[ $(pixel "$scratch/look.png") == 0080ff ]] || failed_here
[[ $("$desma" picture "$sheet" page-1 "$scratch/look.png" --crop 300,200,100,100 --width 50 | sed -n 1p) == 'page page-1 400x300, crop 300,200,100,100, picture 50x50' ]] || failed_here
if "$desma" picture "$sheet" page-1 "$scratch/none.png" --crop 900,900,10,10 2> "$scratch/warning"; then failed_here; fi
grep -q 'The crop is outside the page, which is 400x300.' "$scratch/warning"
[[ ! -e $scratch/none.png ]] || failed_here

# Ten changes and a picture after each. Every picture has the change that came right before it.
for ((i=0; i<10; i++)); do
    printf '{"op":"set","id":"disc","set":{"p":{"fill":"#%d0%d0%d0"}}}\n' $i $i $i | "$desma" apply "$sheet" >/dev/null
    "$desma" picture "$sheet" page-1 "$scratch/look.png" --width 100 >/dev/null
    [[ $(pixel "$scratch/look.png") == "$i"0"$i"0"$i"0 ]] || failed_here
done
# Two agents at once: each gets its own page.
second=$("$desma" new 'Drawing two' --size 200x200)
printf '{"op":"page.set","id":"page-1","set":{"bg":"#0000FF"}}\n' | "$desma" apply "$second" >/dev/null
looks=()
for ((i=0; i<4; i++)); do
    "$desma" picture "$sheet" page-1 "$scratch/a-$i.png" --width 100 >/dev/null & looks+=("$!")
    "$desma" picture "$second" page-1 "$scratch/b-$i.png" --width 100 >/dev/null & looks+=("$!")
done
for process in "${looks[@]}"; do wait "$process"; done
for ((i=0; i<4; i++)); do [[ $(pixel "$scratch/a-$i.png") == 909090 && $(pixel "$scratch/b-$i.png") == ff0000 ]] || failed_here; done
[[ $(drawers) == 1 ]] || failed_here

# A program that never ends is stopped and named. The rest of the page is there.
printf '{"op":"add","page":"page-1","el":{"id":"stuck","kind":"endless","x":0,"y":0,"w":50,"h":50}}\n' | "$desma" apply "$sheet" >/dev/null
"$desma" picture "$sheet" page-1 "$scratch/look.png" --width 100 > "$scratch/facts"
grep -q '^note stuck .*4 ' "$scratch/facts" || { cat "$scratch/facts" >&2; failed_here; }
[[ $(pixel "$scratch/look.png") == 909090 ]] || failed_here
"$desma" undo "$sheet" >/dev/null

# When the process is killed, also in the middle of a drawing, the next picture comes from a new one.
drawer=$(pgrep -f "^$resolved_pattern draw ")
kill -9 "$drawer"
"$desma" picture "$sheet" page-1 "$scratch/look.png" --width 100 >/dev/null
[[ $(drawers) == 1 && $(pgrep -f "^$resolved_pattern draw ") != "$drawer" ]] || failed_here
drawer=$(pgrep -f "^$resolved_pattern draw ")
"$desma" redo "$sheet" >/dev/null
"$desma" picture "$sheet" page-1 "$scratch/look.png" --width 100 > "$scratch/facts" &
looking=$!
sleep 1
kill -9 "$drawer"
wait "$looking"
grep -q '^note stuck ' "$scratch/facts"
"$desma" undo "$sheet" >/dev/null

# A command that goes away during its draw also retires the renderer, without taking the server with it.
"$desma" redo "$sheet" >/dev/null
drawer=$(pgrep -f "^$resolved_pattern draw ")
"$desma" picture "$sheet" page-1 "$scratch/withdrawn.png" --width 100 >/dev/null &
looking=$!
sleep 1
kill -9 "$looking"
wait "$looking" 2>/dev/null || true
for ((i=0; i<60; i++)); do kill -0 "$drawer" 2>/dev/null || break; sleep 0.05; done
if kill -0 "$drawer" 2>/dev/null; then failed_here; fi
[[ ! -e $scratch/withdrawn.png ]] || failed_here
"$desma" undo "$sheet" >/dev/null

# Every page on one sheet, and files of all four kinds.
printf '%s\n' '{"op":"page.add","page":{"id":"back","name":"Back / side","w":300,"h":600,"bg":"none","els":[]}}' | "$desma" apply "$sheet" >/dev/null
"$desma" picture "$sheet" all "$scratch/sheet.png" --width 700 > "$scratch/facts"
grep -qE '^sheet 700x[0-9]+, 2 pages$' "$scratch/facts"
grep -qE '^page back 300x600, number 2, picture [0-9]+x[0-9]+$' "$scratch/facts"
if "$desma" export "$sheet" "$scratch/file.png" 2> "$scratch/warning"; then failed_here; fi
grep -q 'has 2: page-1 (Page 1), back (Back / side). Name one with --page' "$scratch/warning"
"$desma" export "$sheet" "$scratch/file.png" --page back --scale 2 >/dev/null
[[ $(file -b "$scratch/file.png") == 'PNG image data, 600 x 1200,'* ]] || failed_here
"$desma" export "$sheet" "$scratch/file.JPG" --page page-1 >/dev/null
[[ $(file -b "$scratch/file.JPG") == 'JPEG image data'*'400x300'* ]] || failed_here
"$desma" export "$sheet" "$scratch/file.pdf" >/dev/null
[[ $(file -b "$scratch/file.pdf") == 'PDF document, version 1.4, 2 pages'* ]] || failed_here
"$desma" export "$sheet" "$scratch/file.zip" --clear >/dev/null
[[ $(unzip -Z1 "$scratch/file.zip" | tr '\n' '|') == '1 Page 1.png|2 Back side.png|' ]] || failed_here
[[ $(stat -f %Lp "$scratch/file.pdf") == 644 ]] || failed_here

# A page that is in no design, for another command of desma. The answer is the picture and nothing else.
post api/picture '{"page":{"id":"p","w":100,"h":50,"bg":"#00FF00","els":[{"id":"a","kind":"shape","x":0,"y":0,"w":10,"h":10,"p":{"fill":"#000000"}}]},"width":200}' > "$scratch/look.png"
[[ $(file -b "$scratch/look.png") == 'PNG image data, 200 x 100,'* && $(pixel "$scratch/look.png") == 00ff00 ]] || failed_here
[[ $(status -H "Authorization: Bearer $token" -d '{"page":{"id":"p"}}' "$url/api/picture") == 400 ]] || failed_here

# The history, and going back in it. An agent takes back its own last step and leaves everyone else's.
[[ $("$desma" history "$sheet" | sed -n 1p) == *$'\tan agent\t'*'T'*Z ]] || failed_here
printf '{"op":"page.set","id":"back","set":{"bg":"#FF0000"}}\n' | "$desma" apply "$sheet" --as Codex --label 'Make it red' >/dev/null
if "$desma" undo "$sheet" 2> "$scratch/warning"; then failed_here; fi
grep -q 'The last step, "Make it red", is by Codex.' "$scratch/warning"
"$desma" show "$sheet" --page back | jq -e '.bg == "#FF0000"' >/dev/null
[[ $("$desma" undo "$sheet" --as Codex) == *$'\tCodex\tMake it red' ]] || failed_here
"$desma" show "$sheet" --page back | jq -e '.bg == "none"' >/dev/null
"$desma" history "$sheet" | sed -n 1p | grep -q 'Make it red.* undone$'
"$desma" redo "$sheet" >/dev/null
[[ $("$desma" undo "$sheet" --any) == *$'\tCodex\tMake it red' ]] || failed_here

# Names, copies, the way out and back, a comment, and showing it to the person. A stand-in for open keeps the screen as it is.
"$desma" rename "$second" 'Another name'
twin=$("$desma" copy "$second" --name Twin)
"$desma" show "$twin" | jq -e '.name == "Twin"' >/dev/null
[[ $("$desma" remove Twin) == "$twin" ]] || failed_here
if "$desma" show "$twin" 2>/dev/null; then failed_here; fi
"$desma" restore "$twin"
"$desma" show "$twin" >/dev/null
"$desma" comment "$sheet" back 'Is this side needed?' --at 20,30 --as Codex >/dev/null
"$desma" comments "$sheet" --all | jq -e '.comment | .page == "back" and .x == 20 and .y == 30 and .agent == "Codex" and .by == "claude" and .on == "Back / side"' >/dev/null
printf '#!/bin/sh\nprintf "%%s\\n" "$@" > "%s"\n' "$scratch/opened" > "$scratch/open"
chmod +x "$scratch/open"
HOME=$scratch DESMA_OPEN=$scratch/open "$desma" open "$sheet"
[[ $(status -c "$scratch/cookie" -D "$scratch/headers" "$(cat "$scratch/opened")") == 303 ]] || failed_here
grep -qi "^location: .*/edit?design=$sheet" "$scratch/headers"
[[ $(status -D "$scratch/headers" "$("$desma" link "$sheet")") == 303 ]] || failed_here
grep -qi "^location: .*/edit?design=$sheet" "$scratch/headers"

# Measure the loaded reactor with a 60-element page and observe rename, copy and restore.
if rss=$(ps -o rss= -p "$pid" 2>/dev/null) && [[ -n $rss ]]; then
    printf '%s\n' "$rss" | awk '{printf "Server RSS after opening 60 elements: %.2f MiB\n", $1/1024}'
else
    printf '%s\n' 'Server RSS unavailable. The process listing could not be read.'
fi
queue_id=$("$desma" new 'Queue Check')
perl server/fixtures/latency.pl "$port" "$token" "$id" "$queue_id"
post "$api/rename" '{"name":"Renamed"}'
copy=$(call -X POST "$url/$api/copy" | jq -er .id)
call -X DELETE "$url/api/designs/$copy"
call -X POST "$url/api/removed/$copy/restore"
call -X DELETE "$url/api/designs/$other"
wait_line "$scratch/home" 'event: changed'

# Make a brand the way an agent would: upload a logo and a PDF, then add things of every sort, one of an invented type.
brand=$("$desma" new 'Ink & "Paper": 🛠' --brand)
[[ $brand == brand--ink-paper-* ]] || failed_here
if "$desma" new Sized --brand --size 10x10 2>/dev/null; then exit 1; fi
printf '%s' '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 32"><rect width="64" height="32" fill="#1B1A17"/></svg>' > "$scratch/Logo.svg"
printf '%s\n' '%PDF-1.4' '%%EOF' > "$scratch/Rules 2026.pdf"
"$desma" upload "$scratch/Logo.svg" "$scratch/Rules 2026.pdf" "$scratch/input.png" > "$scratch/uploads"
jq -es '.[0].mime == "image/svg+xml" and .[0].w == 64 and .[0].h == 32 and .[1].mime == "application/pdf"
    and .[1].file == "Rules 2026.pdf" and (.[1] | has("w") | not) and .[2].w == 1 and .[2].h == 1' "$scratch/uploads" >/dev/null
grep -q '"w":64,"h":32}' "$scratch/uploads"
logo=$(jq -r .src "$scratch/uploads" | sed -n 1p)
rules=$(jq -r .src "$scratch/uploads" | sed -n 2p)
call -D "$scratch/headers" "$url$rules" | cmp - "$scratch/Rules 2026.pdf"
grep -qi '^content-disposition: attachment' "$scratch/headers"
grep -qi "^content-security-policy: default-src 'none'; style-src 'unsafe-inline'; sandbox" "$scratch/headers"
[[ $(status "$url$rules") == 401 ]] || failed_here
jq -n --arg logo "$logo" --arg rules "$rules" '
    def item(folder; type; name; data; note): {op:"item.add",folder:folder,item:{type:type,name:name,data:data,note:note}};
    [item("logos";"image";"Logo";{src:$logo,w:64,h:32};"Keep clear space."),
     item("logos";"image";"Logo";{src:$logo,w:64,h:32};""),
     item("colours";"color";"Ink: dark";{value:"#1B1A17"};"Text"), item("colours";"color";"Paper";{value:"#F3EDDD"};""),
     item("type";"style";"Headline";{font:"Instrument Serif",size:120,weight:400,lead:0.95,track:-0.02,upper:false,italic:false};""),
     item("voice";"note";"About";{text:"## Plain words\n\nSay what it does."};""),
     item("guidelines";"file";"Rules";{src:$rules,file:"Rules 2026.pdf",mime:"application/pdf",size:15};""),
     item("graphics";"motion preset";"Fade in";{ms:200,curve:[0.2,0,0,1],nested:{deep:null}};"Slow")]' > "$scratch/things"
"$desma" apply "$brand" "$scratch/things" | jq -e 'length == 8 and all(.ok)' >/dev/null
"$desma" show "$brand" | jq -e '[.folders[].items[]] | length == 8 and any(.type == "motion preset" and .data.nested == {deep:null} and .note == "Slow")' >/dev/null
"$desma" brands | grep -q "$brand"
"$desma" brands --json | jq -e --arg logo "$logo" '.[0] | .things == 8 and .colours == ["#1B1A17","#F3EDDD"] and .font == "Instrument Serif" and .logo.src == $logo and .designs == 0' >/dev/null
"$desma" list --json | jq -e --arg id "$brand" 'all(.[]; .id != $id)' >/dev/null

# Use it in an open design, then change its ink there. The locked element keeps the old one.
"$desma" use "$id" "$brand"
if "$desma" use "$id" brand--unknown 2>/dev/null; then exit 1; fi
printf '%s\n' '{"op":"add","el":{"id":"ink","kind":"text","x":0,"y":0,"w":50,"h":20,"p":{"color":"#1b1a17"}}}' |
    "$desma" apply "$id" --page page-1 | jq -e 'all(.ok)' >/dev/null
# Only a person can lock an element, so this one comes from a window.
post "$api/run" '{"client":"first","commands":[{"id":"held-1","at":1,"do":"apply","by":"you","ops":[{"op":"add","page":"page-1","el":{"id":"held","kind":"text","x":0,"y":0,"w":50,"h":20,"lock":true,"p":{"color":"#1B1A17"}}}]}]}' |
    jq -e '.results[0][0].ok' >/dev/null
call "$url/api/brands/$brand/uses?colour=%231B1A17" | jq -e --arg id "$id" '.broken == [] and any(.designs[]; .id == $id and .count == 62)' >/dev/null
[[ $("$desma" recolour "$brand" '#1B1A17' '#C8452B') == "$id"$'\tRenamed\t61 changed, 1 locked' ]] || failed_here
wait_line "$scratch/second" 'Brand colour changed'
call "$url/$api" | jq -e '[.design.pages[0].els[] | select(.id == "ink" or .id == "held").p.color] == ["#C8452B","#1B1A17"]' >/dev/null

# Export it, and read the token file and the front matter with parsers of their own.
"$desma" export "$brand" "$scratch/package" >/dev/null
if "$desma" export "$brand" "$scratch/package" 2>/dev/null; then exit 1; fi
for file in DESIGN.md brand.tokens.json brand.json assets/logos/logo.svg assets/logos/logo-2.svg assets/guidelines/rules.pdf other/fade-in.json; do
    [[ -s $scratch/package/$file ]] || failed_here
done
cmp "$scratch/package/assets/guidelines/rules.pdf" "$scratch/Rules 2026.pdf"
jq -e '.Colours["Ink: dark"]["$value"] == {colorSpace:"srgb",components:[0.1059,0.102,0.0902],alpha:1,hex:"#1b1a17"}
    and .Type.Headline["$value"].letterSpacing == {value:-2.4,unit:"px"}' "$scratch/package/brand.tokens.json" >/dev/null
ruby -ryaml -rjson -e 'puts JSON.generate(YAML.safe_load(File.read(ARGV[0], encoding: "UTF-8").split(/^---\n/)[1]))' "$scratch/package/DESIGN.md" |
    jq -e '.name == "Ink & \"Paper\": 🛠" and .description == "Say what it does." and .colors["ink-dark"] == "#1B1A17" and .typography.headline.fontSize == "120px" and .typography.headline.lineHeight == 0.95' >/dev/null
[[ -z $(grep '^## ' "$scratch/package/DESIGN.md" | sort | uniq -d) ]] || failed_here

# A deleted brand is refused while it is away, and the design finds it again once it is restored.
call -X DELETE "$url/api/designs/$brand"
[[ $(status -H "Authorization: Bearer $token" "$url/api/brands/$brand/uses?colour=%23C8452B") == 404 ]] || failed_here
"$desma" show "$id" | jq -e --arg brand "$brand" '.brand == $brand' >/dev/null
call -X POST "$url/api/removed/$brand/restore"
"$desma" brands --json | jq -e --arg id "$brand" 'any(.[]; .id == $id and .designs == 1)' >/dev/null
call "$url/api/designs/$brand" | jq -S . > "$scratch/brand"

# Keep a page with a picture and an element of its own kind, as an agent would. The home page hears of each change.
heard() { grep -c 'event: changed' "$scratch/home" || true; }
hears_after() { for ((retry=0; retry<100; retry++)); do [[ $(heard) == "$1" ]] || return 0; sleep 0.05; done; printf 'The home page heard nothing.\n' >&2; return 1; }
[[ $("$desma" template list --json) == '[]' && -z $("$desma" template list) ]] || failed_here
card=$("$desma" new 'Card' --size 300x200)
jq -n --arg src "$src" '[{op:"kind.set",kind:{id:"reeds",name:"Reeds",type:"element",params:[],code:"ctx.fill();"}},
    {op:"kind.set",kind:{id:"spare",name:"Spare",type:"element",params:[],code:"1;"}},
    {op:"add",el:{id:"reed",kind:"reeds",x:0,y:0,w:20,h:20}}, {op:"add",el:{id:"photo",kind:"image",x:0,y:0,w:20,h:20,p:{src:$src}}},
    {op:"page.add",page:{id:"back",name:"Back",w:400,h:500,bg:"#102030",els:[]}}]' | "$desma" apply "$card" | jq -e 'length == 5 and all(.ok)' >/dev/null
sleep 0.6
before=$(heard)
template=$("$desma" template keep Card --page 'Page 1' --name 'Quote "card"')
[[ $template == template--quote-card-* && -s $DESMA_STATE/templates/$template/template.json ]] || failed_here
hears_after "$before"
back=$("$desma" template keep "$card" --page back)
"$desma" template list | grep -q "^$template	Quote \"card\"	300x200	"
"$desma" template list --json | jq -e --arg id "$template" --arg back "$back" --arg src "$src" '([.[] | [.id, .name]] == [[$back, "Card, Back"], [$id, "Quote \"card\""]])
    and (.[1] | .page.els[1].p.src == $src and (.kinds | keys) == ["reeds"] and .at > 0)' >/dev/null
"$desma" list --json | jq -e --arg id "$template" 'all(.[]; .id != $id)' >/dev/null
"$desma" show "$template" --page 'Page 1' | jq -e '.w == 300' >/dev/null

# Use it in a design whose own kind has the same ID, then start a design from it.
taker=$("$desma" new 'Taker')
printf '%s\n' '{"op":"kind.set","kind":{"id":"reeds","name":"Mine","type":"element","params":[],"code":"ctx.stroke();"}}' '{"op":"add","el":{"id":"reed","kind":"reeds","x":0,"y":0,"w":9,"h":9}}' |
    "$desma" apply "$taker" | jq -e 'all(.ok)' >/dev/null
placed=$("$desma" template use 'Quote "card"' --design Taker --as Codex)
"$desma" show "$taker" | jq -e --arg id "$placed" '(.pages | length) == 2 and .pages[1].id == $id and .pages[1].name == "Quote \"card\"" and .pages[1].w == 300
    and [.pages[1].els[].id] == ["reed-2","photo"] and .pages[1].els[0].kind == "reeds-2" and .kinds["reeds-2"].code == "ctx.fill();" and .kinds.reeds.code == "ctx.stroke();"' >/dev/null
started=$("$desma" new 'Started' --template "$template")
"$desma" show "$started" | jq -e '.name == "Started" and (.pages | length) == 1 and .pages[0].h == 200 and (.kinds | keys) == ["reeds"]' >/dev/null
if "$desma" new Sized --template "$template" --size 10x10 2>/dev/null; then exit 1; fi
if "$desma" new Lost --template template--unknown 2> "$scratch/warning"; then exit 1; fi
grep -q 'Template is missing. Run desma template list to find it.' "$scratch/warning"

# The design it came from can go, picture and all. Deleting and restoring the template are changes the home page hears of.
call -X DELETE "$url/api/designs/$card"
"$desma" template list --json | jq -r --arg id "$template" '.[] | select(.id == $id).page.els[1].p.src' | { read -r kept; call "$url$kept" | cmp - "$scratch/input.png"; }
sleep 0.6
before=$(heard)
call -X DELETE "$url/api/templates/$template"
hears_after "$before"
if "$desma" show "$template" 2>/dev/null; then exit 1; fi
sleep 0.6
before=$(heard)
call -X POST "$url/api/removed/$template/restore"
hears_after "$before"
# One that was broken by hand is left out, and its file stays as it is.
cp "$DESMA_STATE/templates/$back/template.json" "$scratch/back.json"
printf '{broken' > "$DESMA_STATE/templates/$back/template.json"
"$desma" template list --json | jq -e --arg id "$template" '[.[].id] == [$id]' >/dev/null
[[ $(status -H "Authorization: Bearer $token" -H 'Content-Type: application/json' -d "{\"name\":\"x\",\"template\":\"$back\"}" "$url/api/designs") == 422 ]] || failed_here
[[ $(cat "$DESMA_STATE/templates/$back/template.json") == '{broken' ]] || failed_here
cp "$scratch/back.json" "$DESMA_STATE/templates/$back/template.json"
"$desma" template list --json | jq -S . > "$scratch/templates"
jq -e 'length == 2' "$scratch/templates" >/dev/null

# A large brand beside forty designs. The first list reads the files and later ones do not.
big=$("$desma" new 'Large' --brand)
jq -n '[range(60) | {op:"kind.set",kind:{id:("own-"+tostring),name:"Own",type:"element",params:[],code:("ctx.fillRect(0,0,"+tostring+",9);"*20)}}]
    + [range(400) | {op:"item.add",folder:(["colours","graphics","voice"][. % 3]),item:([{type:"color",name:"C",data:{value:"#1B1A17"}},
        {type:"kind",name:"K",data:{kind:"own-1"}},{type:"note",name:"N",data:{text:("words "*50)}}][. % 3])}]' > "$scratch/large-brand"
"$desma" apply "$big" "$scratch/large-brand" | jq -e 'length == 460 and all(.ok)' >/dev/null
for ((i=0; i<40; i++)); do
    made=$(post api/designs "{\"name\":\"Many $i\"}" | jq -er .id)
    post "api/designs/$made/agent" "{\"ops\":[{\"op\":\"design.set\",\"set\":{\"brand\":\"$big\"}},{\"op\":\"page.set\",\"id\":\"page-1\",\"set\":{\"bg\":\"#1B1A17\"}}]}" >/dev/null
done
timed() { call -o "$scratch/timed" -w '%{time_total}' "$@" | awk '{printf "%.1f", $1*1000}'; }

# Work on the open design as another app would, through the Model Context Protocol. The window still watches.
listen
tell '{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"smoke","title":"Smoke App","version":"1"}}}'
jq -e '.id == 0 and .result.protocolVersion == "2025-06-18" and .result.serverInfo.name == "desma"' <<< "$reply" >/dev/null
# A notification gets no answer, so the next answer belongs to the next request.
printf '%s\n' '{"jsonrpc":"2.0","method":"notifications/initialized"}' >&8
tell '{"jsonrpc":"2.0","id":"p","method":"ping"}'
[[ $reply == '{"jsonrpc":"2.0","id":"p","result":{}}' ]] || failed_here
tell '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
jq -e '.result.tools | length == 19' <<< "$reply" >/dev/null
tell 'not json'
jq -e '.error.code == -32700' <<< "$reply" >/dev/null
tool guide
{ said; } | cmp - <("$desma" guide)
tool list_designs
said | jq -e --arg id "$id" 'any(.[]; .id == $id and .open == 2)' >/dev/null
tool new_design '{"name":"From MCP","width":300}'
made=$(said)
tool show_design "{\"design\":\"$made\",\"page\":\"page-1\"}"
said | jq -e '.w == 300 and .h == 1350' >/dev/null
tool apply "{\"design\":\"$id\",\"page\":\"Page 1\",\"label\":\"Add a dot\",\"operations\":[{\"op\":\"add\",\"el\":{\"id\":\"dot\",\"kind\":\"shape\",\"x\":1,\"y\":1,\"w\":9,\"h\":9}},{\"op\":\"remove\",\"id\":\"nothing-here\"}]}"
# One operation was refused. The agent gets both results, and the call itself did not fail.
jq -e '.result.isError == false' <<< "$reply" >/dev/null
said | jq -e '.[0].ok and (.[1].ok | not)' >/dev/null
wait_line "$scratch/second" '"by":"claude","label":"Add a dot","agent":"Smoke App"'
tool apply "{\"design\":\"$id\"}"
refused && [[ $(said) == 'Give operations as an array of objects.' ]] || failed_here
tool show_design '{"design":"no-such-design"}'
refused && [[ $(said) == "$("$desma" show no-such-design 2>&1)" ]] || failed_here
post "$api/run" '{"client":"first","commands":[{"id":"talk-2","at":1,"do":"talk.add","comment":{"id":"comment-2","page":"page-1","el":"dot","x":1,"y":1,"text":"Bigger","waiting":true}}]}' >/dev/null
tool list_comments
said | jq -e --arg id "$id" '.design == $id and .comment.text == "Bigger"' >/dev/null
tool reply "{\"design\":\"$id\",\"comment\":\"comment-2\",\"text\":\"It is bigger.\",\"done\":true}"
if refused; then failed_here; fi
tool list_comments '{"all":false}'
[[ $(said) == 'No comments.' ]] || failed_here
tool list_comments "{\"design\":\"$id\",\"all\":true}"
said | jq -es 'any(.[]; .comment.id == "comment-2" and .comment.done and .comment.replies[0].agent == "Smoke App")' >/dev/null
tool list_brands
said | jq -e --arg id "$brand" 'any(.[]; .id == $id)' >/dev/null

# Credits come from a file that this check writes itself, because it uses no network. Quotes and HTML in a title come through as text.
[[ $("$desma" credits "$made") == 'No picture in this design has a credit.' ]] || failed_here
jq -cn --arg src "$src" '{op:"add",el:{id:"photo",kind:"image",x:0,y:0,w:90,h:90,p:{src:$src}}}' | "$desma" apply "$made" --page page-1 | jq -e 'all(.ok)' >/dev/null
[[ $("$desma" credits "$made") == 'No picture in this design has a credit.' ]] || failed_here
jq -n --arg src "$src" '{($src):{title:"A \"dot\" <b>",author:"É. Dot",licence:"CC BY 4.0",licenceUrl:"https://creativecommons.org/licenses/by/4.0/",page:"https://example.invalid/dot",archive:"Openverse"}}' > "$DESMA_STATE/credits.json"
credit='"A "dot" <b>" by É. Dot, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), Openverse: https://example.invalid/dot'
[[ $("$desma" credits "$made") == "$credit" ]] || failed_here
tool credits "{\"design\":\"$made\"}"
[[ $(said) == "$credit" ]] || failed_here
call "$url/api/designs/$made/credits" | jq -e --arg src "$src" --arg line "$credit" '(.credits | length) == 1 and (.credits[0] | .src == $src and .line == $line
    and .title == "A \"dot\" <b>" and .author == "É. Dot" and .licence == "CC BY 4.0" and .archive == "Openverse" and (.licenceUrl | endswith("/by/4.0/")) and (.page | endswith("/dot")))' >/dev/null
call "$url/api/designs/$sheet/credits" | jq -e '. == {credits:[]}' >/dev/null
# Wrong options end the photo search before it starts.
for words in '' '--count 13 dot' '--shape round dot' '--sheet'; do
    # shellcheck disable=SC2086
    code=0; "$desma" photos $words >/dev/null 2>&1 || code=$?
    [[ $code == 2 ]] || failed_here
done
tool photos '{"words":"dot","count":13}'
refused && [[ $(said) == 'Give count as a number from 1 to 12.' ]] || failed_here
# The page's search has the same rules. A picture that no search has listed cannot be kept.
search() { status -H "Authorization: Bearer $token" -H 'Content-Type: application/json' -d "$1" "$url/api/photos${2:-}"; }
[[ $(search '{"words":"dot","count":13}') == 400 && $(jq -r .error "$scratch/body") == 'Give count as a number from 1 to 12.' ]] || failed_here
[[ $(search '{"id":"0"}' /keep) == 404 && $(jq -r .error "$scratch/body") == 'Search again, then pick the picture.' ]] || failed_here
if "$desma" help | grep -q 'desma find'; then failed_here; fi
# A search in a sandbox that reaches this Mac only. It says so at once, prints no line and leaves the credits as they were.
if command -v sandbox-exec >/dev/null; then
    cp "$DESMA_STATE/credits.json" "$scratch/credits-before"
    code=0
    here='(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:*"))'
    offline='No network here. Run the same command again with permission to use the network.'
    sandbox-exec -p "$here" \
        "$desma" photos 'a "dot" & é' --count 2 --sheet "$scratch/finds.png" > "$scratch/photos" 2> "$scratch/photos-errors" || code=$?
    [[ $code == 1 && ! -s $scratch/photos && ! -e $scratch/finds.png ]] || failed_here
    [[ $(cat "$scratch/photos-errors") == "$offline" ]] || { cat "$scratch/photos-errors" >&2; failed_here; }
    cmp "$scratch/credits-before" "$DESMA_STATE/credits.json"
    # The same through a server in that sandbox, which the process that searches for it cannot leave either. Words that look like
    # options are words here.
    mkdir -m 700 "$scratch/alone"
    DESMA_STATE=$scratch/alone sandbox-exec -p "$here" "$desma" serve --stay --port 0 > "$scratch/alone.log" 2>&1 &
    alone=$!
    children+=("$alone")
    for ((i=0; i<100; i++)); do [[ -s $scratch/alone/server.json ]] && break; sleep 0.05; done
    (
        url=$(jq -er .url "$scratch/alone/server.json")
        token=$(jq -er .token "$scratch/alone/server.json")
        for words in 'a "dot" & é' '--count 3' '--'; do
            for list in true false; do
                [[ $(search "$(jq -cn --arg words "$words" --argjson list "$list" '{words:$words,count:2,sheet:true,list:$list}')") == 503 ]] || failed_here
                [[ $(jq -r .error "$scratch/body") == "$offline" ]] || failed_here
            done
        done
        [[ ! -e $scratch/alone/credits.json ]] || failed_here
        # The process works on the folder of that server.
        printf '{"broken' > "$scratch/alone/credits.json"
        [[ $(search '{"words":"dot"}') == 500 ]] && grep -q 'credits.json in the state folder is damaged' "$scratch/body" || failed_here
        call -X POST "$url/api/quit"
    ) || exit 1
    wait "$alone"
    cmp "$scratch/credits-before" "$DESMA_STATE/credits.json"
fi
# Damaged credits stop a search before it reaches for the network, and the file stays as it is. Without the file all goes on.
printf '{"broken' > "$DESMA_STATE/credits.json"
if "$desma" photos dot > "$scratch/photos" 2> "$scratch/photos-errors"; then failed_here; fi
grep -q 'credits.json in the state folder is damaged' "$scratch/photos-errors"
[[ $(status -H "Authorization: Bearer $token" "$url/api/designs/$made/credits") == 500 ]] && grep -q 'credits.json in the state folder is damaged' "$scratch/body" || failed_here
[[ $(cat "$DESMA_STATE/credits.json") == '{"broken' ]] || failed_here
rm "$DESMA_STATE/credits.json"
[[ $("$desma" credits "$made") == 'No picture in this design has a credit.' ]] || failed_here

# Take the background out of pictures that a script draws. The process that does it is there only while it works.
node scripts/cut-pictures.mjs "$scratch"
cutters() { pgrep -f "^$resolved_pattern cut-out-worker" | wc -l | tr -d ' '; }
ask_cut() { status -H "Authorization: Bearer $token" -H 'Content-Type: application/json' -d "$1" "$url/api/pictures/cut"; }
stored() { find "$DESMA_STATE/pictures" "$DESMA_STATE/cuts" -type f | sort; }
"$desma" cut-out "$scratch/two.png" --out "$scratch/two-out.png" > "$scratch/cut"
jq -e '(.src | test("^/pictures/[0-9a-f]{32}\\.png$")) and .from == {w:800,h:600} and .subjects == 2 and .w == .crop.w and .h == .crop.h
    and .crop.x > 60 and .crop.x < 95 and .crop.w > 610 and .crop.w < 660 and (keys_unsorted == ["src","w","h","crop","from","subjects"])' "$scratch/cut" >/dev/null
cmp "$scratch/two-out.png" "$DESMA_STATE$(jq -r .src "$scratch/cut")"
[[ $(file -b "$scratch/two-out.png") == *'8-bit/color RGBA'* ]] || failed_here
# The middle of the red ball is as it was, and a corner is clear.
node -e '
    const { inflateSync } = require("node:zlib"), file = require("node:fs").readFileSync(process.argv[1]), crop = JSON.parse(process.argv[2]);
    let data = [], w = file.readUInt32BE(16), h = file.readUInt32BE(20);
    for (let at = 8; at < file.length; at += 12 + file.readUInt32BE(at)) if (file.toString("latin1", at + 4, at + 8) === "IDAT") data.push(file.subarray(at + 8, at + 8 + file.readUInt32BE(at)));
    const raw = inflateSync(Buffer.concat(data)), row = w * 4, px = Buffer.alloc(row * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < row; x++) {
        const a = x < 4 ? 0 : px[y * row + x - 4], b = y ? px[(y - 1) * row + x] : 0, c = x < 4 || !y ? 0 : px[(y - 1) * row + x - 4];
        const p = a + b - c, near = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
        px[y * row + x] = raw[y * (row + 1) + 1 + x] + [0, a, b, (a + b) >> 1, near][raw[y * (row + 1)]];
    }
    const at = (224 - crop.x + (360 - crop.y) * w) * 4, [red, green, blue, alpha] = px.subarray(at, at + 4);
    if (px[3] !== 0 || alpha !== 255 || red < 100 || green > 80 || blue > 80) throw new Error(`${px[3]} ${red} ${green} ${blue} ${alpha}`);
' "$scratch/two-out.png" "$(jq -c .crop "$scratch/cut")"
two=$("$desma" upload "$scratch/two.png" | jq -er .src)
# One subject, by a point on it. A point beside both tells where they are. Neither that nor a picture without a subject stores anything.
"$desma" cut-out "$two" --at 0.74,0.62 | jq -e '.crop.x > 400 and .crop.w < 260 and .subjects == 2' >/dev/null
"$desma" upload "$scratch/sky.png" "$scratch/broken.png" > "$scratch/uploads"
stored > "$scratch/stored"
[[ $(ask_cut "{\"src\":\"$two\",\"at\":[0.02,0.02]}") == 422 ]] || failed_here
jq -r .error "$scratch/body" | grep -Eq '^The point 0\.02,0\.02 is on the background\. The 2 subjects are at ([0-9.]+,){3}[0-9.]+ and ([0-9.]+,){3}[0-9.]+ \(x,y,w,h, each from 0 to 1\)\.$'
[[ $(ask_cut "$(sed -n 1p "$scratch/uploads")") == 422 && $(jq -r .error "$scratch/body") == 'No subject stands out from the background of this picture.' ]] || failed_here
[[ $(ask_cut "$(sed -n 2p "$scratch/uploads")") == 422 && $(jq -r .error "$scratch/body") == 'The picture could not be read. Its file may be damaged.' ]] || failed_here
if "$desma" cut-out "$scratch/drawing.svg" 2> "$scratch/warning"; then failed_here; fi
grep -q '^An SVG cannot be cut out\.' "$scratch/warning"
if "$desma" cut-out https://example.invalid/a.png 2> "$scratch/warning"; then failed_here; fi
grep -q '^Give the src of a picture that is stored here' "$scratch/warning"
stored | cmp - "$scratch/stored"
# Grey, 16 bits, inks, transparent in part, turned by a phone, and very small.
kinds=()
for name in grey.png deep.png ink.jpg clear.png turned.jpg tiny.png; do kinds+=("$("$desma" cut-out "$scratch/$name")"); done
printf '%s\n' "${kinds[@]}" | jq -es 'all(.subjects >= 1 and .w == .crop.w and .h == .crop.h) and .[3].crop.x == 160 and .[4].from == {w:600,h:800} and .[4].h > .[4].w and .[5].from == {w:20,h:20}' >/dev/null
# 40 megapixels come back with their crop in pixels of the source. Meanwhile other requests are answered, and a second window that
# asks for the same waits for the same process.
large=$("$desma" upload "$scratch/large.jpg" | jq -er .src)
post api/pictures/cut "{\"src\":\"$large\"}" > "$scratch/large-one" & one=$!
post api/pictures/cut "{\"src\":\"$large\"}" > "$scratch/large-two" & two_pid=$!
children+=("$one" "$two_pid")
for ((i=0; i<200; i++)); do [[ $(cutters) == 0 ]] || break; sleep 0.01; done
call "$url/api/hello" >/dev/null
[[ $(cutters) == 1 ]] || failed_here
wait "$one"
wait "$two_pid"
cmp "$scratch/large-one" "$scratch/large-two"
jq -e '.from == {w:7304,h:5478} and .crop.w > 5500 and .w > 3000 and .w <= 4096' "$scratch/large-one" >/dev/null
[[ $(cutters) == 0 ]] || failed_here
# The worker is killed in the middle. The caller hears of it, nothing is stored, and the next try works.
stored > "$scratch/stored"
ask_cut "{\"src\":\"$large\",\"at\":[0.28,0.6]}" > "$scratch/code" & one=$!
children+=("$one")
for ((i=0; i<200; i++)); do worker=$(pgrep -f "^$resolved_pattern cut-out-worker" || true); [[ -z $worker ]] || break; sleep 0.01; done
kill -9 "$worker"
wait "$one"
[[ $(cat "$scratch/code") == 502 && $(jq -r .error "$scratch/body") == 'The cut-out broke off without a result. Try it again.' ]] || failed_here
stored | cmp - "$scratch/stored"
# The cut of before needs no process. The credit of its source goes with it, and the tool says the same in words and shows it on grey.
jq -n --arg src "$two" '{($src):{title:"Two balls",author:"A. Hand",licence:"CC0",licenceUrl:"",page:"https://example.invalid/two",archive:""}}' > "$DESMA_STATE/credits.json"
tool cut_out "{\"src\":\"$two\"}"
whole=$(jq -r .src "$scratch/cut")
[[ $(said) == "$whole is "*' pixels. In the source of 800 by 600 it was at '*' (x,y,w,h). The source has 2 subjects.' ]] || failed_here
jq -er '.result.content[1] | select(.type == "image" and .mimeType == "image/png") | .data' <<< "$reply" | base64 -D > "$scratch/look.png"
[[ $(pixel "$scratch/look.png") == 808080 && $(sips -g pixelWidth "$scratch/look.png") == *' 512' ]] || failed_here
jq -cn --arg src "$whole" '{op:"add",el:{id:"ball",kind:"image",x:0,y:0,w:90,h:90,p:{src:$src}}}' | "$desma" apply "$made" --page page-1 | jq -e 'all(.ok)' >/dev/null
[[ $("$desma" credits "$made") == '"Two balls" by A. Hand, CC0'*'https://example.invalid/two' ]] || failed_here
tool cut_out "{\"path\":\"$scratch/sky.png\"}"
refused && [[ $(said) == 'No subject stands out from the background of this picture.' ]] || failed_here
tool cut_out '{}'
refused && [[ $(said) == 'Give either a src or a path.' ]] || failed_here
# It needs no network at all.
if command -v sandbox-exec >/dev/null; then
    sandbox-exec -p '(version 1)(allow default)(deny network*)' "$binary" cut-out-worker "$scratch/two.png" "$scratch/alone.png" > "$scratch/lines"
    cmp "$scratch/alone.png" "$scratch/two-out.png"
fi

tool use_brand "{\"design\":\"$made\",\"brand\":\"$brand\"}"
"$desma" show "$made" | jq -e --arg brand "$brand" '.brand == $brand' >/dev/null
tool use_brand "{\"design\":\"$made\",\"brand\":\"none\"}"
"$desma" show "$made" | jq -e '.brand == null' >/dev/null
tool templates '{"action":"list"}'
said | jq -e --arg id "$template" 'any(.[]; .id == $id and .w == 300 and (has("page") | not))' >/dev/null
tool templates "{\"action\":\"use\",\"template\":\"$template\",\"design\":\"$made\"}"
"$desma" show "$made" | jq -e --arg id "$(said)" '.pages[1].id == $id and .pages[1].els[0].kind == "reeds"' >/dev/null
tool templates "{\"action\":\"new\",\"template\":\"$template\",\"name\":\"From a tool\"}"
"$desma" show "$(said)" | jq -e '.name == "From a tool" and .pages[0].w == 300' >/dev/null
tool templates "{\"action\":\"keep\",\"design\":\"$made\",\"page\":\"page-1\",\"name\":\"By an app\"}"
kept=$(said)
[[ $kept == template--by-an-app-* ]] || failed_here
call -X DELETE "$url/api/templates/$kept"
tool templates '{"action":"burn"}'
refused && [[ $(said) == 'Give action as list, keep, use or new.' ]] || failed_here
tool templates '{"action":"use","design":"x"}'
refused && [[ $(said) == 'Give template as text.' ]] || failed_here
tool picture "{\"design\":\"$sheet\",\"page\":\"page-1\",\"width\":100}"
jq -er '.result.content[0] | select(.type == "image" and .mimeType == "image/png") | .data' <<< "$reply" | base64 -D > "$scratch/look.png"
[[ $(pixel "$scratch/look.png") == 909090 ]] || failed_here
jq -e '.result.content[1].text | startswith("page page-1 400x300, picture 100x75\n")' <<< "$reply" >/dev/null
tool picture "{\"design\":\"$sheet\",\"page\":\"page-1\",\"crop\":[0,0,40,20],\"width\":80}"
jq -e '.result.content[1].text | startswith("page page-1 400x300, crop 0,0,40,20, picture 80x40")' <<< "$reply" >/dev/null
tool picture "{\"design\":\"$sheet\",\"page\":\"all\"}"
jq -e '.result.content[1].text | startswith("sheet 1200x")' <<< "$reply" >/dev/null
tool export "{\"design\":\"$sheet\",\"path\":\"$scratch/tool.pdf\"}"
[[ $(file -b "$scratch/tool.pdf") == 'PDF document'* ]] || failed_here
tool export "{\"design\":\"$sheet\",\"path\":\"tool.pdf\"}"
refused || failed_here
tool apply "{\"design\":\"$sheet\",\"label\":\"By a tool\",\"operations\":[{\"op\":\"page.set\",\"id\":\"back\",\"set\":{\"bg\":\"#00FF00\"}}]}"
tool undo "{\"design\":\"$sheet\"}"
[[ $(said) == *$'\tSmoke App\tBy a tool' ]] || failed_here
tool apply "{\"design\":\"$sheet\",\"operations\":[{\"page\":\"back\"},{\"op\":\"add\",\"el\":{\"id\":\"tool-note\",\"kind\":\"text\",\"x\":0,\"y\":0,\"w\":80,\"h\":50,\"hide\":true,\"p\":{\"colour\":\"#f00\"}}}]}"
said | jq -e 'all(.ok) and (.[1].note | contains("did you mean \"color\"?"))' >/dev/null
"$desma" show "$sheet" --page back | jq -e 'any(.els[]; .id == "tool-note")' >/dev/null
tool comment "{\"design\":\"$sheet\",\"page\":\"back\",\"text\":\"From a tool\",\"at\":[1,2]}"
"$desma" comments "$sheet" --all | jq -es 'any(.[]; .comment.text == "From a tool" and .comment.agent == "Smoke App" and .comment.y == 2)' >/dev/null
tool manage "{\"action\":\"copy\",\"design\":\"$sheet\",\"name\":\"Tool copy\"}"
twin=$(said)
tool manage "{\"action\":\"rename\",\"design\":\"$twin\",\"name\":\"Tool copy two\"}"
tool manage "{\"action\":\"remove\",\"design\":\"Tool copy two\"}"
[[ $(said) == *"$twin"* ]] || failed_here
tool manage "{\"action\":\"restore\",\"design\":\"$twin\"}"
"$desma" show "$twin" | jq -e '.name == "Tool copy two"' >/dev/null

# Save on quit and read the same design after restart.
call "$url/$api" | jq -S . > "$scratch/snapshot"
[[ $(drawers) == 1 ]] || failed_here
stop
# The process that draws ends with the server, and also when the server is killed.
no_drawers() { for ((i=0; i<60; i++)); do [[ $(drawers) == 0 ]] && return; sleep 0.05; done; failed_here; }
no_drawers
start
# The server has just started, so nothing is open and nothing is known yet.
printf 'Brand list with 2 brands and 40 designs: first %s ms' "$(timed "$url/api/brands")"
again=$(timed "$url/api/brands")
printf ', again %s ms\n' "$again"
awk -v ms="$again" 'BEGIN {exit !(ms < 50)}'
jq -e --arg id "$big" 'any(.[]; .id == $id and .things == 400 and .designs == 40)' "$scratch/timed" >/dev/null
ps -o rss= -p "$pid" 2>/dev/null | awk '{printf "Server RSS after listing with nothing open: %.2f MiB\n", $1/1024}' || true
printf 'Recolouring 40 closed designs: %s ms\n' "$(timed -H 'Content-Type: application/json' -d '{"from":"#1B1A17","to":"#C8452B"}' "$url/api/brands/$big/recolour")"
jq -e '(.designs | length) == 40 and all(.designs[]; .count == 1)' "$scratch/timed" >/dev/null
call "$url/$api" | jq -S . | cmp - "$scratch/snapshot"
call "$url/api/designs/$brand" | jq -S . | cmp - "$scratch/brand"
"$desma" template list --json | jq -S . | cmp - "$scratch/templates"
call "$url$logo" | cmp - "$scratch/Logo.svg"
last_port=$port
stop

# An open page keeps its unsent edits only while the address stays the same, after a crash too.
ensure_twice
[[ $port == "$last_port" ]] || failed_here
"$desma" picture "$sheet" page-1 "$scratch/look.png" >/dev/null
kill -9 "$pid"
no_drawers
ensure_twice
[[ $port == "$last_port" ]] || failed_here

# Concurrent cold starts converge. A rebuild in place then replaces that server and preserves its design.
old_pid=$pid
old_build=$(jq -er .build "$DESMA_STATE/server.json")
touch -t 202612240012.34 "$binary"
ensure_twice
[[ $pid != "$old_pid" ]] || failed_here
build=$(jq -er .build "$DESMA_STATE/server.json")
[[ $build == "$resolved_binary:"* && $build != "$old_build" ]] || failed_here
curl -fsS "$url/api/hello" | jq -e --arg build "$build" '.build == $build and .version == "1.0.1"' >/dev/null
call "$url/$api" | jq -S . | cmp - "$scratch/snapshot"

# The app and the plugin can bring different versions of desma. A stand-in for another version's server answers hello, and ends
# when it is asked to. An older desma uses the server of a newer one as it is. A newer desma has it end and starts its own.
stand_in() {
    # It must not hold the pipes of "desma mcp" open, which waits for the end of its input.
    mkdir -m 700 "$1"
    node -e '
        const { createServer } = require("node:http"), { writeFileSync } = require("node:fs"), [folder, version] = process.argv.slice(1);
        const build = "/another/desma:1:1", pid = process.pid, server = createServer((request, answer) => {
            answer.setHeader("Connection", "close");
            answer.end(request.url === "/api/hello" ? JSON.stringify({ name: "desma", version, pid, build }) : "{}");
            if (request.url === "/api/quit") { writeFileSync(`${folder}/asked`, ""); setTimeout(() => process.exit(), 50); }
        });
        server.listen(0, "127.0.0.1", () => { const { port } = server.address();
            writeFileSync(`${folder}/server.json`, JSON.stringify({ url: `http://127.0.0.1:${port}`, port, token: "0".repeat(64), pid, version, build }), { mode: 0o600 }); });
    ' "$1" "$2" 8>&- 9<&- &
    children+=("$!")
    for ((i=0; i<100; i++)); do [[ -s $1/server.json ]] && return; sleep 0.05; done
    failed_here
}
stand_in "$scratch/newer" 1.10.0
DESMA_STATE=$scratch/newer "$desma" ensure | jq -e '.version == "1.10.0"' >/dev/null
[[ ! -e $scratch/newer/asked ]] || failed_here
stand_in "$scratch/older" 0.2.9
DESMA_STATE=$scratch/older "$desma" ensure | jq -e '.version == "1.0.1"' >/dev/null
[[ -e $scratch/older/asked ]] || failed_here
kill "$(jq -er .pid "$scratch/older/server.json")"

# A marker written before builds were recorded also causes a graceful replacement.
old_pid=$pid
jq 'del(.build)' "$DESMA_STATE/server.json" > "$scratch/legacy-marker"
chmod 600 "$scratch/legacy-marker"
mv "$scratch/legacy-marker" "$DESMA_STATE/server.json"
ensure_twice
[[ $pid != "$old_pid" ]] || failed_here
"$desma" show "$id" | jq -e '.name == "Renamed"' >/dev/null
call -X POST "$url/api/quit"
gone() {
    for ((i=0; i<100; i++)); do [[ -e $DESMA_STATE/server.json ]] || break; sleep 0.05; done
    [[ ! -e $DESMA_STATE/server.json ]] || failed_here
    pid=
}
gone

# "desma mcp" has been running since before the rebuild. It starts a server when it needs one, and another when that has quit.
for turn in one two; do
    tool list_designs
    said | jq -e --arg id "$id" 'any(.[]; .id == $id)' >/dev/null
    read_endpoint
    pid=$(jq -er .pid "$DESMA_STATE/server.json")
    call -X POST "$url/api/quit"
    gone
done
tool list_designs
[[ -z $(ps -axo ppid=,pid=,stat= | awk -v mcp="$mcp" '$1 == mcp && $3 ~ /Z/') ]] || failed_here
read_endpoint
pid=$(jq -er .pid "$DESMA_STATE/server.json")
call -X POST "$url/api/quit"
gone
# It ends when its input does, and has printed nothing but answers.
exec 8>&-
wait "$mcp"
if IFS= read -r -t 2 reply <&9; then failed_here; fi
exec 9<&-
[[ ! -s $scratch/mcp-errors ]] || failed_here

for ((i=0; i<100; i++)); do pgrep -f "^$resolved_pattern " >/dev/null || break; sleep 0.05; done
# Nothing that this script started is left.
if pgrep -f "^$resolved_pattern "; then failed_here; fi
printf '%s\n' 'desma server smoke checks passed.'
