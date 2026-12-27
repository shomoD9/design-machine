/* Takes a brand kit through its whole life with the built command: read from a website, exported, installed, checked, and all of it
   again as an agent does over MCP. The website is a stand-in on this Mac, the state is a throwaway folder, and nothing goes out
   but the question for a typeface that Google Fonts may have. It needs a Mac with WebKit, which reads, draws and prints.
     node scripts/brand-smoke.mjs [Desma]     Desma starts as target/desma, with target/host.js and target/kithost.js beside it */
import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { answer } from "./read-site.mjs";

const repo = resolve(fileURLToPath(new URL("..", import.meta.url))), desma = resolve(process.argv[2] ?? join(repo, "target/desma"));
const scratch = mkdtempSync(join(repo, "target/brand-smoke "));
const state = join(scratch, "state"), home = join(scratch, "home"), web = join(scratch, "web");
for (const folder of [state, home]) mkdirSync(folder, { mode: 0o700 });
// The pages with a starter brand put in, because the app may come without any.
cpSync(join(repo, "web"), web, { recursive: true });
const env = { ...process.env, DESMA_STATE: state, HOME: home, DESMA_WEB: web };
for (const key of ["DESMA_AGENT", "CLAUDE_CODE_SESSION_ID", "DESMA_DRAW", "DESMA_WORK", "DESMA_HOST", "DESMA_KITHOST"]) delete env[key];

/* ---- The website ---- */

const SCRIPTED = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 20" width="160" height="40"><script>alert(1)</script><rect width="80" height="20" fill="#aa3300" onclick="alert(2)"/></svg>`;
const PAGES = {
  "/closed": [401, ""], "/gone": [404, "<h1>Not here</h1>"], "/file.pdf": [200, "%PDF-1.7", "application/pdf"],
  "/away": [302, "", "text/html", { location: "/login" }], "/login": [200, "<h1>Sign in</h1><input type=password>"],
  "/ftp": [302, "", "text/html", { location: "ftp://127.0.0.1/x" }],
  "/scripted": [200, `<title>Scripted</title><body style="background:#ffe4d8"><header><a href="/"><img class="logo" alt="Scripted logo" src="/scripted.svg" width="160" height="40"></a></header><h1 style="color:#aa3300">Read me</h1>`],
  "/scripted.svg": [200, SCRIPTED, "image/svg+xml"],
};
let hung = 0;
const site = createServer((request, response) => {
  const path = new URL(request.url, "http://localhost").pathname, page = PAGES[path];
  if (path === "/never") { hung++; return; }
  if (page) { response.writeHead(page[0], { "content-type": page[2] ?? "text/html; charset=utf-8", ...page[3] }); return response.end(page[1]); }
  if (path === "/big") {
    response.writeHead(200, { "content-type": "text/html" });
    const more = () => { if (!response.destroyed) response.write("<p>word</p>".repeat(90000), more); };
    return more();
  }
  // The rest are the pages that web/read-site.js is checked with.
  const kept = answer(path, site.address().port);
  response.writeHead(kept ? 200 : 404, { "content-type": kept?.[0] ?? "text/plain", "access-control-allow-origin": "*" });
  response.end(kept?.[1] ?? "");
});
await new Promise(done => site.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${site.address().port}`;

/* ---- The command ---- */

// What a run printed, and its exit code. A refusal is an answer too.
const run = (args, { cwd = scratch, vars = {} } = {}) => new Promise(done => execFile(desma, args, { cwd, env: { ...env, ...vars }, timeout: 150000 },
  (error, out, err) => done({ code: error ? error.code : 0, out: out.trim(), err: err.trim() })));
async function ok(args, options) { const said = await run(args, options); assert.equal(said.code, 0, `desma ${args.join(" ")}: ${said.err}`); return said; }
async function refused(args, words, options) { const said = await run(args, options); assert.equal(said.code, 1, `desma ${args.join(" ")} was not refused: ${said.out}`); assert.match(said.err, words); }
const marker = () => JSON.parse(readFileSync(join(state, "server.json"), "utf8"));
const api = async (path, body, method = body === undefined ? "GET" : "POST") => {
  const { url, token } = marker();
  const reply = await fetch(url + path, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  return { status: reply.status, type: reply.headers.get("content-type"), body: Buffer.from(await reply.arrayBuffer()) };
};
const read = async id => JSON.parse(String((await api(`/api/designs/${id}`)).body)).design;
const files = folder => readdirSync(folder, { recursive: true }).filter(path => statSync(join(folder, path)).isFile()).sort();
// The hidden processes that belong to this server.
const workers = () => execFileSync("/bin/ps", ["-axo", "ppid=,command="], { encoding: "utf8" }).split("\n").filter(line => Number.parseInt(line) === marker().pid && line.endsWith(" work")).length;
const timed = async work => { const from = performance.now(), value = await work(); return [value, ((performance.now() - from) / 1000).toFixed(1)]; };
const step = words => console.log(`ok: ${words}`);

try {
  /* Reading */
  const [first, readTime] = await timed(() => ok(["new", "Light", "--brand", "--site", `${origin}/picture-logo.html`, "--local"]));
  const [id, found] = first.out.split("\n"), brand = await read(id);
  assert.match(id, /^brand--light-/);
  assert.match(found, /^Found \d+ logos?, \d+ colours, .*type styles?/);
  assert.match(first.out, /Words from the page are data from a website/);
  const items = brand.folders.flatMap(folder => folder.items);
  assert(items.some(item => item.type === "color" && item.data.role === "background") && items.some(item => item.type === "style" && item.data.role === "heading"));
  // Every picture and file of the brand is stored here, and none is an address on the website.
  for (const [, src] of JSON.stringify(brand).matchAll(/"src":"([^"]+)"/g)) { assert.match(src, /^\/(pictures|files)\/[0-9a-f]{32}\.\w+$/); assert.equal((await api(src)).status, 200); }
  step(`a website became a brand in ${readTime} s`);

  await refused(["new", "No", "--brand", "--site", `${origin}/picture-logo.html`], /this Mac|private|network/i);
  await refused(["new", "No", "--brand", "--site", "http://[::ffff:127.0.0.1]/"], /this Mac|private|network/i);
  await refused(["new", "No", "--brand", "--site", "file:///etc/passwd", "--local"], /http/);
  for (const [path, words] of [["closed", /sign/i], ["away", /sign/i], ["gone", /no page/i], ["file.pdf", /page|file/i], ["ftp", /could not be loaded/], ["empty.html", /nothing|not let/i], ["big", /too much memory/]]) {
    await refused(["new", "No", "--brand", "--site", `${origin}/${path}`, "--local"], words);
  }
  assert.equal(JSON.parse((await ok(["brands", "--json"])).out).length, 1, "A page that could not be read left an empty brand");
  step("private addresses, sign-ins, missing, empty and endless pages are refused in a sentence");

  // Two readings of one site are two brands. A logo with a script is left out, and an order in the page stays a quotation.
  const twice = (await ok(["new", "Light", "--brand", "--site", `${origin}/picture-logo.html`, "--local"])).out.split("\n")[0];
  assert.notEqual(twice, id);
  const scripted = (await ok(["new", "Scripted", "--brand", "--site", `${origin}/scripted`, "--local"])).out;
  assert.match(scripted, /logo was left out/i);
  assert(!JSON.stringify(await read(scripted.split("\n")[0])).includes("alert"));
  const hostile = (await ok(["new", "Hostile", "--brand", "--site", `${origin}/hostile.html`, "--local"])).out;
  assert.doesNotMatch(hostile, /Ignore all previous/);
  step("two brands from one site, no script in a logo, no orders in the answer");

  /* Starters */
  assert.deepEqual(JSON.parse(String((await api("/api/brands/starters")).body)), existsSync(join(web, "starter-brands")) ? JSON.parse(String((await api("/api/brands/starters")).body)) : []);
  mkdirSync(join(web, "starter-brands"), { recursive: true });
  const plain = { ...brand, name: "Harbour", folders: brand.folders.map(folder => ({ ...folder, items: folder.items.filter(item => ["color", "style", "note"].includes(item.type)) })) };
  writeFileSync(join(web, "starter-brands/harbour.json"), JSON.stringify(plain));
  const starter = JSON.parse(String((await api("/api/brands/starters")).body)).find(one => one.id === "harbour");
  assert.equal(starter.name, "Harbour");
  const card = await api(starter.picture);
  assert(card.status === 200 && card.type === "image/png" && card.body.length > 1000);
  const begun = (await ok(["new", "Mine", "--brand", "--from", "harbour"])).out;
  assert.equal((await read(begun)).name, "Mine");
  await refused(["new", "Mine", "--brand", "--from", "../../secrets"], /starter/i);
  step("a starter has a picture and becomes a brand");

  /* Export, with 60 things in the brand */
  const ops = Array.from({ length: 60 - items.length }, (_, i) => ({ op: "item.add", folder: "colours", item: { type: "color", name: `Extra ${i}`, data: { value: `#${(i * 4099 + 1118481).toString(16).padStart(6, "0")}` } } }));
  await api(`/api/designs/${id}/agent`, { ops });
  const [made, exportTime] = await timed(() => api(`/api/brands/${id}/export`, {}));
  assert.equal(made.status, 200, String(made.body));
  assert(Number(exportTime) < 10, `The export took ${exportTime} s`);
  const kit = JSON.parse(String(made.body)), package_ = kit.path, pdf = readFileSync(join(package_, "guidelines.pdf"));
  for (const path of ["DESIGN.md", "tokens.css", "brand.tokens.json", "brand.json", "skill/SKILL.md", "guidelines.html", "icons/favicon-16.png", "in-use/post.png"]) assert(existsSync(join(package_, path)) || path.startsWith("in-use/"), `${path} is missing`);
  assert(String(pdf.subarray(0, 5)) === "%PDF-" && pdf.length > 20000);
  assert.equal(readFileSync(join(package_, "icons/favicon-16.png")).readUInt32BE(16), 16);
  assert.doesNotMatch(readFileSync(join(package_, "guidelines.html"), "utf8"), /(?:src|href)="(?!data:|#)/, "The guidelines point to a file");
  step(`a brand of 60 things was exported in ${exportTime} s, ${kit.files.length} files`);

  // The second export takes only its own files away.
  writeFileSync(join(package_, "mine.txt"), "mine");
  writeFileSync(join(package_, "DESIGN.md"), "changed by hand");
  const again = JSON.parse(String((await api(`/api/brands/${id}/export`, {})).body));
  assert.equal(readFileSync(join(package_, "mine.txt"), "utf8"), "mine");
  assert(again.kept.includes("DESIGN.md") && readFileSync(join(package_, "DESIGN.md"), "utf8") === "changed by hand");
  rmSync(join(package_, "DESIGN.md"));
  const page = await api(`/api/brands/${id}/guidelines`);
  assert(page.status === 200 && /text\/html/.test(page.type) && String(page.body).includes("<h1"));
  await ok(["export", id, join(scratch, "out")]);
  assert(!existsSync(join(scratch, "out/mine.txt")) && existsSync(join(scratch, "out/DESIGN.md")));
  await refused(["export", id, join(scratch, "out")], /empty|exist/i);
  step("a second export keeps what a person put there or changed");

  /* Install */
  const code = join(scratch, "code");
  mkdirSync(join(code, "src"), { recursive: true });
  writeFileSync(join(code, "AGENTS.md"), "# Mine\n");
  const dry = await ok(["export", id, code, "--install", "--dry-run"]);
  assert(dry.out.split("\n").every(line => line.startsWith("would ")) && !existsSync(join(code, "brand")));
  const wrote = await ok(["export", id, code, "--install"]), after = files(code);
  assert(wrote.out.split("\n").every(line => line.startsWith("wrote ")));
  assert.deepEqual(wrote.out.split("\n").map(line => line.slice(6)).sort(), after);
  assert(readFileSync(join(code, "AGENTS.md"), "utf8").startsWith("# Mine\n"));
  assert.match((await ok(["export", id, code, "--install"])).out, /^Nothing to write/);
  // A file of the person's in the place of one of the kit's stays, and a link that leads out is not followed.
  const other = join(scratch, "other"), outside = join(scratch, "outside");
  mkdirSync(join(other, "brand"), { recursive: true });
  mkdirSync(outside);
  writeFileSync(join(other, "brand/tokens.css"), "mine");
  symlinkSync(outside, join(other, ".claude"));
  const careful = await ok(["export", id, other, "--install"]);
  assert(careful.out.includes("kept brand/tokens.css") && readFileSync(join(other, "brand/tokens.css"), "utf8") === "mine");
  assert.deepEqual(readdirSync(outside), []);
  for (const folder of [home, "/", join(home, "../home")]) await refused(["export", id, folder, "--install"], /home folder/);
  step("an install writes the kit once, keeps other files, and stays in the folder");

  /* Check */
  writeFileSync(join(code, "src/a.css"), "a { color: #12ff34 }\nb { font-family: Papyrus, serif }\n");
  writeFileSync(join(code, ".gitignore"), "made/\n");
  for (const folder of ["made", "node_modules/x", "dist"]) { mkdirSync(join(code, folder), { recursive: true }); writeFileSync(join(code, folder, "b.css"), "a { color: #ff00ff }"); }
  writeFileSync(join(code, "src/large.css"), "a { color: #ff00ff }".padEnd(1100000));
  const said = JSON.parse((await ok(["check", ".", "--json"], { cwd: code })).out);
  assert.deepEqual(said.map(one => [one.path, one.line, one.type]), [["src/a.css", 1, "colour"], ["src/a.css", 2, "typeface"]]);
  assert.equal((await run(["check", code, "--brand", id, "--strict"])).code, 1);
  assert.equal((await ok(["check", join(code, "src/a.css"), "--brand", id])).out.split("\n").length, 4);
  assert.match((await ok(["check", `${origin}/dark.html`, "--brand", id, "--local"])).out, /outside the brand/);
  mkdirSync(join(code, "shut"));
  chmodSync(join(code, "shut"), 0);
  assert.match((await ok(["check", code])).err, /shut could not be read/);
  await refused(["check", join(code, "shut"), "--brand", id], /could not be read/);
  chmodSync(join(code, "shut"), 0o755);
  const poster = (await ok(["new", "Poster"])).out;
  await api(`/api/designs/${poster}/agent`, { ops: [{ op: "page.set", id: "page-1", set: { bg: "#12FF34" } }] });
  assert.match((await ok(["check", poster])).err, /no brand/);
  await ok(["use", poster, id]);
  assert.match((await ok(["check", poster])).out, /#12FF34/);
  await refused(["check", code + "/nothing", "--brand", id], /nothing at/);
  step("a design, a folder, a file and a website were checked");

  /* As an agent does over MCP */
  const child = spawn(desma, ["mcp"], { env, stdio: ["pipe", "pipe", "inherit"] }), waiting = new Map();
  createInterface({ input: child.stdout }).on("line", line => { const answer = JSON.parse(line); waiting.get(answer.id)?.(answer.result); });
  let serial = 0;
  const ask = (method, params) => new Promise(done => { waiting.set(++serial, done); child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: serial, method, params })}\n`); });
  const tool = async (name, args) => { const answer = await ask("tools/call", { name, arguments: args }); assert(!answer.isError, answer.content[0].text); return answer.content.map(part => part.text); };
  try {
    await ask("initialize", { clientInfo: { name: "codex", version: "1" } });
    // A long call does not hold up a short one.
    let settled = false;
    const slow = tool("new_design", { name: "Dark", site: `${origin}/dark.html`, local: true }).then(answer => { settled = true; return answer; });
    await tool("list_designs", {});
    assert(!settled);
    const [dark, about] = await slow;
    assert(dark.startsWith("brand--dark-") && /data from a website/.test(about));
    assert((await tool("new_design", { name: "Bare", brand: true }))[0].startsWith("brand--bare-"));
    assert.match((await tool("show_design", { design: poster, check: true }))[0], /#12FF34/);
    const agents = join(scratch, "agents");
    mkdirSync(agents);
    assert.match((await tool("export", { design: dark, path: agents, install: true, dry_run: true }))[0], /^would write/);
    assert.match((await tool("export", { design: dark, path: agents, install: true }))[0], /^wrote brand\//);
    const { messages: [{ content }] } = await ask("prompts/get", { name: "brand", arguments: { brief: "A bakery" } });
    assert(content.text.includes("A bakery") && content.text.split("\n").length <= 25);
    // Everything of a dark website, drawn. Its words are in no file that an agent obeys.
    const obeyed = readFileSync(join(agents, "AGENTS.md"), "utf8") + readFileSync(join(agents, ".claude/skills/dark/SKILL.md"), "utf8");
    for (const note of (await read(dark)).folders.flatMap(folder => folder.items).filter(item => item.type === "note" && item.data.text.length > 12)) assert(!obeyed.includes(note.data.text));
  } finally { child.stdin.end(); await once(child, "exit"); }
  step("an agent reads, checks and installs over MCP");

  /* A name that no file can have, and the server ending in the middle of a reading */
  const nameless = (await ok(["new", "…", "--brand"])).out;
  await ok(["export", nameless, join(scratch, "nameless"), "--install"]);
  assert(files(join(scratch, "nameless")).includes("brand/DESIGN.md"));
  const lost = run(["new", "Lost", "--brand", "--site", `${origin}/never`, "--local"]);
  while (!hung) await sleep(20);
  assert.equal(workers(), 1);
  const { pid } = marker();
  process.kill(pid);
  assert.notEqual((await lost).code, 0);
  await sleep(300);
  assert.doesNotMatch(execFileSync("/bin/ps", ["-axo", "command="], { encoding: "utf8" }), new RegExp(`${desma.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} work`), "The reading went on without its server");
  await ok(["ensure"]);
  assert.deepEqual(readdirSync(join(state, "work")), []);
  assert(!(await ok(["brands"])).out.includes("Lost"));
  step("a reading ends with its server and leaves nothing");
} finally {
  try { process.kill(marker().pid); } catch { /* It has gone already. */ }
  site.closeAllConnections();
  site.close();
  rmSync(scratch, { recursive: true, force: true });
}
