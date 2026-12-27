/* Drives desma, MCP, app registration and the window's SSE endpoints using private state and a temporary HOME. Run after building target/desma. */
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { chmod, copyFile, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, truncate, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const scratch = await mkdtemp(resolve("target/session smoke "));
const state = join(scratch, "state");
const env = { ...process.env, DESMA_STATE: state, HOME: join(scratch, "home") };
for (const key of ["DESMA_AGENT", "CLAUDE_CODE_SESSION_ID", "DESMA_OPEN", "DESMA_DRAW", "DESMA_HOST", "DESMA_WEB"]) delete env[key];
// Other smoke calls should have the same registration behavior when run from Terminal or from CI.
env.DESMA_AGENT_APP = "";
// This script opens Home, which would ask the real address for a new version.
env.DESMA_NO_UPDATE = "1";
env.DESMA_OPEN = join(scratch, "open");
env.DESMA_OPEN_LOG = join(scratch, "opened");
await mkdir(state, { mode: 0o700 });
await mkdir(env.HOME, { mode: 0o700 });
const desma = resolve("target/desma"), run = promisify(execFile);
const cli = async (args, vars = {}, binary = desma) => (await run(binary, args, { env: { ...env, ...vars }, timeout: 30000 })).stdout.trim();
const marker = async () => JSON.parse(await readFile(join(state, "server.json")));

async function fakeApp(name, bundle, binary = false) {
  const path = join(scratch, name + ".app"), plist = join(path, "Contents/Info.plist");
  await mkdir(dirname(plist), { recursive: true });
  await writeFile(plist, `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${bundle}</string></dict></plist>`);
  if (binary) await run("/usr/bin/plutil", ["-convert", "binary1", plist]);
  return path;
}

// Run a live parent from the nested helper so desma can see both bundle components in the executable path.
async function checkAppWalk() {
  const outer = await realpath(await fakeApp("Outer", "test.outer"));
  const helper = join(outer, "Contents/Frameworks/Inner Helper.app/Contents/MacOS/x");
  const source = join(scratch, "parent.c");
  await mkdir(dirname(helper), { recursive: true });
  await writeFile(source, `/* Runs the desma guide fixture as a child and returns its status. */
#include <sys/wait.h>
#include <unistd.h>
int main(int argc, char **argv) {
    if (argc < 2) return 1;
    pid_t child = fork();
    if (child == 0) { execv(argv[1], argv + 1); _exit(127); }
    int status;
    return child > 0 && waitpid(child, &status, 0) == child && WIFEXITED(status) ? WEXITSTATUS(status) : 1;
}
`);
  await run("/usr/bin/cc", [source, "-o", helper]);
  // Both commands inherit the same host ancestry. Only the second has the nested fixture in its chain.
  await cli(["guide"], { DESMA_AGENT: "Walk ambient", DESMA_AGENT_APP: undefined });
  await cli([desma, "guide"], { DESMA_AGENT: "Walk fixture", DESMA_AGENT_APP: undefined }, helper);
  const folder = join(state, "clients");
  const records = await Promise.all((await readdir(folder)).filter(file => file.endsWith(".json"))
    .map(async file => JSON.parse(await readFile(join(folder, file), "utf8"))));
  const ambient = records.find(record => record.name === "Walk ambient")?.app;
  const found = records.find(record => record.name === "Walk fixture")?.app;
  assert.equal(found, ambient || outer, "The live parent walk should find the outermost app");
  console.log(found === outer ? "App walk found Outer.app" : `App walk found higher app ${basename(found)}`);
}

const children = new Set();
function launch(binary, args, vars = {}) {
  const child = spawn(binary, args, { env: { ...env, ...vars }, stdio: ["pipe", "pipe", "pipe"] });
  children.add(child);
  let stderr = "";
  child.stderr.on("data", chunk => { stderr += chunk; });
  const end = once(child, "close").then(([code, signal]) => ({ code, signal, stderr, at: performance.now() }));
  end.finally(() => children.delete(child));
  return { child, end };
}

// A waiter has its own shell and records receipt before the shell itself exits.
function wait(args, name) {
  const proc = launch("/bin/sh", ["-c", 'exec "$@"', "desma-wait", desma, "wait", ...args], { DESMA_AGENT: name });
  let stdout = "", at;
  proc.child.stdout.on("data", chunk => { stdout += chunk; at ??= performance.now(); });
  return { ...proc, out: proc.end.then(result => ({ ...result, at: at ?? result.at, stdout: stdout.trim() })) };
}

// Dispatch by JSON-RPC ID so calls can answer in the order they finish.
function mcp(vars = {}, binary = desma) {
  const proc = launch("/bin/sh", ["-c", 'exec "$@"', "desma-mcp", binary, "mcp"], vars);
  const inbox = new EventEmitter(), messages = [];
  createInterface({ input: proc.child.stdout }).on("line", line => {
    const item = { ...JSON.parse(line), received: performance.now() };
    messages.push(item);
    inbox.emit("message", item);
  });
  let seq = 0;
  const send = (method, params, id) => proc.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params, id }) + "\n");
  function hear(test, timeout = 4000) {
    const already = messages.find(test);
    if (already) return Promise.resolve(already);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { inbox.off("message", check); reject(Error("No MCP answer: " + JSON.stringify(messages))); }, timeout);
      function check(item) {
        if (!test(item)) return;
        clearTimeout(timer);
        inbox.off("message", check);
        resolve(item);
      }
      inbox.on("message", check);
    });
  }
  function call(method, params, timeout) {
    const id = ++seq;
    send(method, params, id);
    return { id, answer: hear(x => x.id === id, timeout) };
  }
  const tool = (name, args, meta, timeout) => call("tools/call", { name, arguments: args, _meta: meta }, timeout);
  return { ...proc, messages, send, hear, call, tool };
}

const text = reply => reply.result.content[0].text;
const lines = value => value.split("\n").map(JSON.parse);
function ok(reply) { assert.equal(reply.result.isError, false, JSON.stringify(reply)); return reply; }
async function request(path, options = {}, endpoint) {
  const { url, token } = endpoint ?? await marker();
  return fetch(url + path, { ...options, headers: { ...options.headers, Authorization: "Bearer " + token } });
}
const post = body => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const watch = async (id, path = "/api/designs/" + id + "/live?client=watch") => {
  const controller = new AbortController(), events = [], changes = new EventEmitter();
  const stream = await request(path, { signal: controller.signal });
  assert.equal(stream.status, 200);
  void (async () => {
    let buffer = "";
    try {
      for await (const chunk of stream.body.pipeThrough(new TextDecoderStream())) {
        buffer += chunk;
        let end;
        while ((end = buffer.indexOf("\n\n")) >= 0) {
          const frame = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const event = /^event: (.+)$/m.exec(frame)?.[1], data = /^data: (.+)$/m.exec(frame)?.[1];
          if (!event || !data) continue;
          events.push({ event, data: JSON.parse(data), at: performance.now() });
          changes.emit("frame", events.at(-1));
        }
      }
    } catch (error) { if (error.name !== "AbortError" && error.cause?.code !== "UND_ERR_SOCKET") throw error; }
  })();
  function found(test, timeout = 3500) {
    const already = events.find(test);
    if (already) return Promise.resolve(already);
    return new Promise((done, fail) => {
      const timer = setTimeout(() => { changes.off("frame", check); fail(Error("No window event for " + path)); }, timeout);
      function check(frame) {
        if (!test(frame)) return;
        clearTimeout(timer);
        changes.off("frame", check);
        done(frame);
      }
      changes.on("frame", check);
    });
  }
  const links = () => events.findLast(frame => frame.event === "links")?.data ?? events.find(frame => frame.event === "open")?.data.links ?? [];
  return { events, found, links, close: () => controller.abort() };
};

const personComment = async (id, words) => cli(["comment", id, "page-1", words]);
const waiting = (frame, name, value = true) => frame.event === "links" && frame.data.some(x => x.agent === name && x.listening === value);
const edits = { operations: [{ op: "page.set", id: "page-1", set: { bg: "#334455" } }] };
const streams = [];
try {
  const guideApp = await fakeApp('夜 "Guide"', "test.guide");
  const unnamedApp = await fakeApp("Custom Terminal", "test.terminal");
  const mcpApp = await fakeApp("Claude Fixture", "test.claude", true);
  // Capture the exact arguments, including separators, without opening any real app.
  await writeFile(env.DESMA_OPEN, '#!/bin/sh\nprintf "%s\\0" "$@" > "$DESMA_OPEN_LOG"\n', { mode: 0o700 });
  const guide = await cli(["guide"], { DESMA_AGENT_APP: guideApp, DESMA_AGENT: "Custom agent" });
  assert.equal(await cli(["guide"], { DESMA_AGENT_APP: unnamedApp }), guide);
  // A state path occupied by a file cannot accept a record but must still print the same guide.
  const blocked = join(scratch, "blocked-state");
  await writeFile(blocked, "");
  assert.equal(await cli(["guide"], { DESMA_STATE: blocked, DESMA_AGENT_APP: guideApp, DESMA_AGENT: "Custom agent" }), guide);
  await assert.rejects(marker(), { code: "ENOENT" });

  const claude = mcp({ DESMA_AGENT_APP: mcpApp });
  const hello = await claude.call("initialize", { clientInfo: { name: "claude-ai", version: "fixture" } }).answer;
  assert.equal(hello.result.serverInfo.name, "desma");
  assert.deepEqual(hello.result.capabilities, { tools: {}, prompts: {} });
  const catalogue = await claude.call("tools/list").answer;
  assert.equal(catalogue.result.tools.length, 19);
  const { prompts } = (await claude.call("prompts/list").answer).result;
  assert.deepEqual(prompts.map(({ name, title, arguments: [arg] }) => [name, title, arg.name, arg.required]),
    [["comments", "Resolve my comments", "design", false], ["brand", "Make a brand", "brief", false], ["ideas", "Rough ideas first", "brief", false]]);
  const regFile = (await readdir(join(state, "clients"))).find(file => /^claude-ai--[0-9a-f]+\.json$/.test(file));
  assert(regFile);
  const reg = join(state, "clients", regFile);
  const registered = await readFile(reg, "utf8");
  assert.equal(JSON.parse(registered).version, "fixture");
  await claude.call("initialize", { clientInfo: { name: "claude-ai", version: "again" } }).answer;
  assert.equal(await readFile(reg, "utf8"), registered);
  await writeFile(reg, JSON.stringify({ name: "claude-ai", version: "old", at: 1 }));
  await claude.call("initialize", { clientInfo: { name: "claude-ai", version: "fixture" } }).answer;
  assert.equal(JSON.parse(await readFile(reg)).version, "fixture");
  await assert.rejects(marker(), { code: "ENOENT" });
  claude.child.stdin.write("broken line\n");
  assert.equal((await claude.hear(x => x.error)).error.code, -32700);

  const name = '夜 "with spaces"', id = await cli(["new", name]), other = await cli(["new", "Second"]);
  const connected = async () => (await (await request("/api/connection")).json()).clients;
  const clients = await connected();
  for (const [agent, app, bundle, path] of [
    ["Custom agent", '夜 "Guide"', "test.guide", guideApp],
    ["", "Custom Terminal", "test.terminal", unnamedApp],
    ["claude-ai", "Claude Fixture", "test.claude", mcpApp],
  ]) {
    const entry = clients.find(x => x.name === agent);
    assert.deepEqual([entry.app, entry.bundle], [app, bundle]);
    assert.deepEqual(Object.keys(entry).sort(), ["app", "at", "bundle", "id", "name", "version"]);
    assert(!JSON.stringify(entry).includes(path));
  }
  const custom = clients.find(x => x.name === "Custom agent");
  // Use the same cookie and origin as the editor does when a person presses the button.
  const { url, token } = await marker();
  const open = () => fetch(url + "/api/connection/open", {
    ...post({ client: custom.id }), headers: { "Content-Type": "application/json", Cookie: "desma=" + token, Origin: url },
  });
  assert.equal((await open()).status, 204);
  assert.equal(await readFile(env.DESMA_OPEN_LOG, "utf8"), "-a\0" + guideApp + "\0");
  await rm(guideApp, { recursive: true });
  await rm(env.DESMA_OPEN_LOG);
  const missing = await open();
  assert.equal(missing.status, 404);
  assert.match((await missing.json()).error, /agent's app/);
  await assert.rejects(readFile(env.DESMA_OPEN_LOG), { code: "ENOENT" });
  const deleted = (await connected()).find(x => x.id === custom.id);
  assert.deepEqual([deleted.app, deleted.bundle], ["", ""]);

  // A named CLI can upgrade an existing link without creating another one or changing its display name.
  await cli(["show", other], { DESMA_AGENT: "CLI fixture" });
  const linkFile = join(state, "designs", other, "links.json");
  const oldLink = JSON.parse(await readFile(linkFile)).find(x => x.agent === "CLI fixture");
  await cli(["show", other], { DESMA_AGENT: "CLI fixture", DESMA_AGENT_APP: unnamedApp });
  assert.deepEqual((await connected()).filter(x => x.name === "CLI fixture").map(x => x.app), ["Custom Terminal"]);
  assert(!(await connected()).some(x => x.name === "" && x.app === "Custom Terminal"));
  assert.equal(JSON.parse(await readFile(linkFile)).find(x => x.agent === "CLI fixture").id, oldLink.id);

  const pasted = 'Work on ' + (await marker()).url + '/edit?design=' + id + '&mode=review today';
  const window = await watch(id), home = await watch(id, "/api/home");
  streams.push(window, home);
  assert.deepEqual((await window.found(x => x.event === "open")).data.links, []);
  assert.equal((await home.found(x => x.event === "open")).data.designs.find(item => item.id === id).linked, "");
  const sameName = await cli(["new", pasted]);
  assert.equal(JSON.parse(await cli(["show", pasted])).name, pasted);
  await cli(["remove", sameName]);
  assert.equal(JSON.parse(await cli(["show", pasted])).name, name);
  assert.equal(JSON.parse(await cli(["show", "See '" + id + "' now."])).name, name);
  const brand = await cli(["new", "Studio brand", "--brand"]);
  assert.equal(JSON.parse(await cli(["show", "Use /brand?id=" + brand + " from this chat"])).name, "Studio brand");
  const prompt = async (name, args) => (await claude.call("prompts/get", { name, arguments: args }).answer).result.messages[0].content.text;
  assert((await prompt("comments", { design: pasted })).endsWith(" The design is " + pasted + "."));
  assert((await prompt("comments")).endsWith("with done set to true."));
  const brief = 'A "kite day" poster\nfor 夜';
  assert((await prompt("ideas", { brief })).includes("What to design: " + brief + "\n\nIf that is empty, use the design we were already talking about, or ask me"));
  assert((await prompt("ideas")).includes("What to design: \n\nIf that is empty"));
  assert.equal((await claude.call("prompts/get", { name: "nothing" }).answer).error.code, -32602);

  // A session that waited for nothing is on the design and never was at work.
  assert.equal((await wait([id, "--for", "0.2"], "Idle waiter").out).stdout, "No comments yet.");
  await window.found(x => waiting(x, "Idle waiter", false));
  assert(!window.events.some(x => x.event === "links" && x.data.some(link => link.busy)));

  // A comment that was pinned and not sent is there for an agent that is asked about this design, and for nobody else.
  const quiet = (await cli(["new", "Pinned", "--size", "400x400"])).split("\n")[0];
  await request("/api/designs/" + quiet + "/run", post({ client: "person", commands: [
    { id: "pin-1", at: 1, do: "talk.add", comment: { id: "pinned", page: "page-1", x: 1, y: 1, text: "Bigger", by: "you" } }] }));
  const named = async () => [await cli(["comments", quiet]), text(ok(await claude.tool("list_comments", { design: quiet }).answer))];
  for (const list of await named()) assert.equal(JSON.parse(list).comment.id, "pinned");
  assert(!(await cli(["comments"])).includes("pinned"));
  await cli(["reply", quiet, "pinned", "Done", "--done"]);
  for (const list of await named()) assert(!list.includes("pinned"));

  // The two waits run together while another agent applies an edit and the person sends two comments.
  const shell = wait([pasted, "--for", "9"], "Terminal Claude");
  const tool = claude.tool("list_comments", { design: pasted, wait: 9 }, { progressToken: "two-shells" }, 12000);
  const both = await window.found(x => waiting(x, "Claude") && waiting(x, "Terminal Claude"));
  // Waiting for the person is no work.
  assert(both.data.every(link => !link.busy));
  const ping = claude.call("ping");
  const change = claude.tool("apply", { design: id, label: "During wait", ...edits });
  await ping.answer;
  ok(await change.answer);
  await cli(["show", other, "--as", "Terminal Claude"]);
  assert.equal((await (await request("/api/designs")).json()).find(item => item.id === other).linked, "Terminal Claude");
  await home.found(frame => frame.event === "changed" && frame.data.designs.some(item => item.id === other && item.linked === "Terminal Claude"));
  const start = window.events.length;
  const one = await personComment(id, "First from Terminal");
  const two = await personComment(id, "Second in the same batch");
  const when = await window.found(x => x.event === "run" && x.data.commands.some(command => command.comment?.id === one));
  const [terminal, answer] = await Promise.all([shell.out, tool.answer]);
  assert.equal(terminal.code, 0, terminal.stderr);
  ok(answer);
  for (const value of [terminal.stdout, text(answer)]) assert.deepEqual(lines(value).map(x => x.comment.id), [one, two]);
  const deltas = [terminal.at - when.at, answer.received - when.at].map(Math.round);
  for (const elapsed of deltas) assert(elapsed >= 650 && elapsed <= 1700, "batch latency " + elapsed);
  console.log("Live run", JSON.stringify({ design: id, comment: one, commandMs: deltas[0], mcpMs: deltas[1] }));
  for (const frame of window.events.filter((x, i) => x.event === "links" && i <= start + 6)) console.log("event: links\ndata: " + JSON.stringify(frame.data));

  assert.equal((await wait([id, "--for", "0.2"], "Terminal Claude").out).stdout, "No comments yet.");
  assert.equal(text(ok(await claude.tool("list_comments", { design: id, wait: 1 }).answer)), "No comments came. You can repeat the call.");
  await request("/api/designs/" + id + "/run", post({ client: "person", commands: [
    { id: "another-reply", at: Date.now(), do: "talk.reply", comment: one, reply: { by: "you", at: Date.now(), text: "A newer reply" } },
  ] }));
  assert.deepEqual(lines((await wait([id, "--for", "2"], "Terminal Claude").out).stdout).map(x => x.comment.id), [one]);
  // A session that was given something is at work on it.
  await sleep(50);
  const given = window.links().find(link => link.agent === "Terminal Claude");
  assert.deepEqual([given.busy, given.listening], [true, false]);

  const earlier = performance.now();
  assert.equal(lines((await wait([id, "--for", "3"], "First look").out).stdout).length, 2);
  assert(performance.now() - earlier < 650);
  await cli(["reply", id, one, "Done.", "--done"]);
  await cli(["reply", id, two, "Done.", "--done"]);

  // What "Copy for agent" puts on the clipboard, with the words a person adds. Names in it may hold quotes and other IDs.
  const copied = (kind, title, path) => kind + ' in Desma: "' + title + '"\ndesma:/' + path +
    '\nPage: "Cover of ' + other + '" (id page-1)\nSelected: "Title" (id t1), "夜" (id e-2) and 3 more\n' +
    "Work on it with the Desma tools, or with the `desma` command in a terminal on this Mac. They take the address above.\n\nMake the title larger.";
  for (const [kind, title, path] of [["Design", name, "/edit?design=" + id], ["Brand", "Studio brand", "/brand?id=" + brand]]) {
    assert.equal(JSON.parse(await cli(["show", copied(kind, title, path)])).name, title);
    assert.equal(JSON.parse(text(ok(await claude.tool("show_design", { design: copied(kind, title, path) }).answer))).name, title);
  }

  // Unlink while the socket waits. The link stays gone through delivery and returns with a new ID on the next call.
  const unlinked = wait([id, "--for", "4"], "Remove me");
  const old = (await window.found(x => waiting(x, "Remove me"))).data.find(x => x.agent === "Remove me");
  assert.equal((await request("/api/designs/" + id + "/unlink", post({ link: old.id }))).status, 204);
  const removedDuringWait = await personComment(id, "Still listening without a link");
  assert.equal(lines((await unlinked.out).stdout)[0].comment.id, removedDuringWait);
  assert(!window.links().some(x => x.id === old.id));
  await cli(["show", id, "--as", "Remove me"]);
  await window.found(x => x.event === "links" && x.data.some(link => link.agent === "Remove me" && link.id !== old.id));

  // A server lost during a wait has a new token. Both callers reconnect, preserving their own identities.
  await cli(["reply", id, removedDuringWait, "Done.", "--done"]);
  // The document journal saves after a half-second. Crash after the acknowledged replies are on disk.
  await sleep(650);
  const crashShell = wait([id, "--for", "14"], "Crash waiter");
  const crashTool = claude.tool("list_comments", { design: id, wait: 14 }, null, 18000);
  await window.found(x => waiting(x, "Crash waiter") && waiting(x, "Claude") && x.at > when.at);
  const before = await marker();
  process.kill(before.pid, "SIGKILL");
  let replacement;
  for (let i = 0; i < 60; i++) {
    try { replacement = await marker(); if (replacement.pid !== before.pid) break; } catch {}
    await sleep(50);
  }
  assert.notEqual(replacement?.pid, before.pid);
  const reopened = await watch(id);
  streams.push(reopened);
  await reopened.found(x => x.event === "open");
  assert.equal(reopened.links().find(x => x.agent === "Claude")?.id, window.links().find(x => x.agent === "Claude")?.id);
  const after = await personComment(id, "Across a crash");
  for (const result of [(await crashShell.out).stdout, text(ok(await crashTool.answer))]) assert.equal(lines(result)[0].comment.id, after);
  await cli(["reply", id, after, "Done.", "--done"]);

  // Cancellation and killing desma close the wait socket without losing the surviving session link.
  const killed = wait([id], "Kill me");
  await reopened.found(x => waiting(x, "Kill me"));
  const death = performance.now();
  killed.child.kill("SIGKILL");
  const dropped = await reopened.found(x => waiting(x, "Kill me", false), 2000);
  assert(dropped.at - death < 2000);
  assert.equal(dropped.data.find(link => link.agent === "Kill me").busy, false);
  // A call that ended keeps its session at work for eight seconds more, and the window hears when that is over.
  await cli(["show", id, "--as", "Reader"]);
  const read = performance.now();
  assert(reopened.links().find(link => link.agent === "Reader").busy);
  const interrupted = wait([id], "Interrupt me");
  await reopened.found(x => waiting(x, "Interrupt me"));
  interrupted.child.kill("SIGINT");
  assert.equal((await interrupted.out).signal, "SIGINT");
  await reopened.found(x => waiting(x, "Interrupt me", false), 2000);
  const cancel = claude.tool("list_comments", { design: id, wait: 50 }, { progressToken: "cancel" }, 14000);
  // Cancelled requests do not answer and can be followed by another request on the same connection.
  cancel.answer.catch(() => {});
  const progress = await claude.hear(x => x.params?.progressToken === "cancel", 12500);
  assert.equal(progress.params.progress, 10);
  const cool = await reopened.found(x => x.event === "links" && x.data.some(link => link.agent === "Reader" && !link.busy));
  assert(cool.at - read >= 7800 && cool.at - read <= 9100, "cooldown " + (cool.at - read));
  claude.send("notifications/cancelled", { requestId: cancel.id });
  await claude.call("ping").answer;
  await reopened.found(x => waiting(x, "Claude", false) && x.at > progress.received);
  assert(!claude.messages.some(x => x.id === cancel.id));

  const eof = claude.tool("list_comments", { design: id, wait: 50 });
  eof.answer.catch(() => {});
  await reopened.found(x => waiting(x, "Claude") && x.at > progress.received);
  const closed = performance.now();
  claude.child.stdin.end();
  assert.deepEqual(await claude.end.then(({ code, signal }) => [code, signal]), [0, null]);
  assert(performance.now() - closed < 2000);
  await reopened.found(x => x.event === "links" && x.at > closed && x.data.every(link => link.agent !== "Claude"));

  // A Claude Code command and MCP caller with the same environment share one public link and hide the raw ID.
  const session = { CLAUDE_CODE_SESSION_ID: "this ID never appears on disk" };
  const codeAt = performance.now(), code = mcp(session);
  await code.call("initialize", { clientInfo: { name: "claude-code", version: "fixture" } }).answer;
  ok(await code.tool("show_design", { design: id }).answer);
  const shared = (await reopened.found(x => waiting(x, "Claude", false) && x.at > codeAt)).data.find(x => x.agent === "Claude");
  await cli(["show", id], { ...session, DESMA_AGENT_APP: mcpApp });
  assert.deepEqual((await connected()).filter(x => x.name === "claude-code").map(x => x.bundle), ["test.claude"]);
  await cli(["show", id, "--as", "Custom Claude"], session);
  assert.equal((await reopened.found(x => waiting(x, "Custom Claude", false))).data.find(x => x.agent === "Custom Claude").id, shared.id);
  assert(!(await readFile(join(state, "designs", id, "links.json"), "utf8")).includes(session.CLAUDE_CODE_SESSION_ID));
  code.child.stdin.end();
  await code.end;

  // Reject bad local files and direct network requests outside the HTTPS and file-size rules.
  const upload = mcp();
  const local = join(scratch, 'ภาพ "small".png');
  await writeFile(local, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jlr0AAAAASUVORK5CYII=", "base64"));
  const stored = JSON.parse(text(ok(await upload.tool("upload", { path: local, design: id }).answer)));
  assert.equal(stored.w, 1);
  assert.equal(stored.h, 1);
  assert.match(stored.src, /^\/pictures\//);
  const huge = join(scratch, "huge.png");
  await writeFile(huge, await readFile(local));
  const maxUpload = 40 * 1024 * 1024;
  await truncate(huge, maxUpload);
  assert.equal(JSON.parse(text(ok(await upload.tool("upload", { path: huge }, null, 15000).answer))).size, maxUpload);
  await truncate(huge, maxUpload + 1);
  for (const args of [{}, { path: local, address: "https://example.com/a" }, { path: scratch }, { path: local + "missing" },
    { path: huge }, { path: "short.png" }, { address: "http://example.com/a.png" }, { address: "https://127.0.0.1/file" }]) {
    assert.equal((await upload.tool("upload", args).answer).result.isError, true, JSON.stringify(args));
  }
  upload.child.stdin.end();
  await upload.end;

  const global = mcp();
  const globalWait = global.tool("list_comments", { wait: 5 }, null, 7000);
  const globalComment = await personComment(other, "From another design");
  assert.equal(lines(text(ok(await globalWait.answer)))[0].comment.id, globalComment);
  await cli(["reply", other, globalComment, "Read it.", "--done"]);
  global.child.stdin.end();
  await global.end;

  const copy = await cli(["copy", other, "--as", "Terminal Claude"]);
  assert.equal((await (await request("/api/designs")).json()).find(x => x.id === copy).linked, "");
  const disappearing = wait([other, "--for", "5"], "Losing design");
  const side = await watch(other);
  streams.push(side);
  await side.found(x => waiting(x, "Losing design") || (x.event === "open" && x.data.links.some(link => link.agent === "Losing design")));
  await cli(["remove", other]);
  const gone = await disappearing.out;
  assert.equal(gone.code, 1);
  assert.match(gone.stderr, /Design is missing/);
  await cli(["restore", other]);
  assert.equal((await (await request("/api/designs")).json()).find(x => x.id === other).linked, "");
  assert.equal((await request("/api/" + ["a", "sk"].join(""), post({}))).status, 404);
  const connection = await (await request("/api/connection")).json();
  assert.equal(connection.command, desma);
  // Programs are looked for in the person's folders. The rest of this Mac can have them as well.
  for (const key of ["desktop", "code", "cursor", "codex", "extension"]) assert.equal(typeof connection[key], "boolean", key);
  await mkdir(join(env.HOME, "Applications/Cursor.app"), { recursive: true });
  await mkdir(join(env.HOME, ".local/bin"), { recursive: true });
  for (const program of ["codex", "claude"]) await writeFile(join(env.HOME, ".local/bin", program), "#!/bin/sh\n", { mode: 0o755 });
  const found = await (await request("/api/connection")).json();
  assert.deepEqual([found.code, found.cursor, found.codex], [true, true, true]);
  assert(connection.clients.some(x => x.name === "claude-ai" && x.version === "fixture"));

  // Explicit ensure may replace an equally new server, just as opening the app after the extension does.
  const previous = await marker();
  const binary = join(scratch, "App with spaces/Contents/MacOS/desma");
  await mkdir(dirname(binary), { recursive: true });
  await mkdir(join(dirname(binary), "../Resources"));
  await copyFile(desma, binary);
  await chmod(binary, 0o755);
  await copyFile(resolve("target/host.js"), join(dirname(binary), "../Resources/host.js"));
  await symlink(resolve("web"), join(dirname(binary), "../Resources/web"), "dir");
  const active = wait([id, "--for", "10"], "Across ensure");
  await reopened.found(x => waiting(x, "Across ensure"));
  const detached = reopened.links().find(link => link.agent === "Across ensure");
  assert.equal((await request("/api/designs/" + id + "/unlink", post({ link: detached.id }))).status, 204);
  await cli(["ensure"], {}, binary);
  const newest = await marker();
  assert.notEqual(previous.pid, newest.pid);
  assert(newest.build.startsWith(binary + ":"));
  const appended = await watch(id);
  streams.push(appended);
  await appended.found(x => x.event === "open");
  assert(!appended.links().some(link => link.agent === "Across ensure"));
  assert.equal(lines((await Promise.all([active.out, personComment(id, "Across ensure")]))[0].stdout)[0].comment.text, "Across ensure");
  console.log("ok: session links, waits, replacement, MCP, uploads and connection");
  // Leave the live process inspection until after the deterministic app and connection checks.
  if (process.platform === "darwin") await checkAppWalk();
} finally {
  for (const stream of streams) stream.close();
  for (const child of children) child.kill("SIGKILL");
  try {
    const endpoint = await marker();
    await request("/api/quit", { method: "POST" }, endpoint);
  } catch {}
  await rm(scratch, { recursive: true, force: true });
}
