/*
 * ping.test.mjs runs bin/graphic.js against isolated consent files and a local HTTP receiver.
 * npm test uses it to verify consent, UTC week rollover and the exact request contents.
 */

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import ping from "../bin/ping.js";

const studio = fileURLToPath(new URL("../", import.meta.url));
const exec = promisify(execFile);
const defaultUrl = "https://shomo.dev/api/ping";
const prompt = 'Ask the person once: "Design Machine counts anonymous weekly use to see whether people come back. Allow?" Then run graphic ping on or graphic ping off.';

test("ISO week boundaries use UTC and follow the Thursday's year", () => {
  for (const [now, week] of [
    ["2020-12-31T23:59:59Z", "2020-W53"], ["2021-01-01T00:00:00Z", "2020-W53"],
    ["2021-01-04T00:00:00Z", "2021-W01"], ["2024-12-29T16:00:00-08:00", "2025-W01"],
    ["2026-12-17T00:00:00Z", "2026-W51"],
  ]) assert.equal(ping.isoWeek(new Date(now)), week);
});

test("CLI asks until answered, attempts once per UTC week, and silences opt-outs and network failures", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "dm-ping-"));
  const home = join(root, "home");
  const file = join(home, ".design-machine", "ping.json");
  const piece = join(root, "ridge");
  const chrome = join(root, "fake-chrome");
  await mkdir(home);
  await cp(join(studio, "examples", "ridge"), piece, { recursive: true });
  await copyFile(join(studio, "test", "fake-chrome.cjs"), chrome);
  await chmod(chrome, 0o700);
  await writeFile(join(piece, "sheet.html"), '<!doctype html><img src="out/image.png">');
  const requests = [];
  const server = createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      requests.push({ method: req.method, path: req.url, type: req.headers["content-type"], cookie: req.headers.cookie, body });
      res.writeHead(204).end();
    });
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const url = `http://127.0.0.1:${server.address().port}/ping`;
  t.after(async () => {
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  const version = JSON.parse(await readFile(join(studio, "package.json"), "utf8")).version;
  const env = {
    ...process.env, HOME: home, USERPROFILE: home, TMPDIR: root, GM_CHROME: chrome, GM_RENDERER: "",
    GM_NO_DAEMON: "1", GM_PING_URL: url, DO_NOT_TRACK: "", GM_NO_PING: "", GM_NO_OPEN: "1",
  };
  const run = async (args, overrides) => {
    const { stdout, stderr } = await exec(process.execPath, [join(studio, "bin", "graphic.js"), ...args], {
      env: { ...env, ...overrides }, encoding: "utf8",
    });
    return { reply: JSON.parse(stdout), stderr };
  };
  const get = async (args, overrides) => (await run(args, overrides)).reply;
  const status = (consent, endpoint = url) => ({ ok: true, consent, url: endpoint });
  const state = async () => JSON.parse(await readFile(file, "utf8"));
  const check = ["check", piece];
  const render = ["render", piece];
  const round = ["round", piece, "--to", "artifact", "--out", join(root, "publish")];

  const noOverride = { ...env };
  delete noOverride.GM_PING_URL;
  const fresh = await exec(process.execPath, [join(studio, "bin", "graphic.js"), "ping", "status"], { env: noOverride });
  assert.deepEqual(JSON.parse(fresh.stdout), status("unasked", defaultUrl));
  for (const args of [render, check, round]) assert.equal((await get(args)).ping, prompt);
  assert.deepEqual(requests, []);
  await assert.rejects(readFile(file), { code: "ENOENT" });

  assert.deepEqual(await get(["ping", "on"]), status("yes"));
  const { id } = await state();
  assert.match(id, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
  const replies = await Promise.all([get(check), get(render), get(round)]);
  assert.ok(replies.every(({ ok, ping }) => ok && ping === undefined));
  assert.deepEqual(requests, [{ method: "POST", path: "/ping", type: "application/json",
    cookie: undefined, body: JSON.stringify({ id, machine: "design-machine", version }) }]);
  assert.equal((await state()).lastWeek, ping.isoWeek());

  const priorWeek = async () => writeFile(file, JSON.stringify({ ...await state(), lastWeek: "2000-W01" }));
  await priorWeek();
  for (const variable of ["DO_NOT_TRACK", "GM_NO_PING"]) {
    const disabled = { [variable]: "1" };
    assert.deepEqual(await get(["ping", "status"], disabled), status("no"));
    assert.equal((await get(round, disabled)).ping, undefined);
  }
  assert.equal(requests.length, 1);
  assert.equal((await state()).lastWeek, "2000-W01");
  assert.equal((await get(round)).ok, true);
  assert.equal(requests.length, 2);

  assert.deepEqual(await get(["ping", "off"]), status("no"));
  await priorWeek();
  assert.equal((await state()).id, id);
  assert.equal((await get(check)).ping, undefined);
  assert.equal(requests.length, 2);
  assert.deepEqual(await get(["ping", "on"]), status("yes"));
  assert.equal((await state()).id, id);

  // Close the receiver before trying a new week. Connection refusal must not alter the reply or log.
  await new Promise((resolve) => server.close(resolve));
  const refused = await run(check);
  assert.equal(refused.reply.ok, true);
  assert.equal(refused.reply.ping, undefined);
  assert.equal(refused.stderr, "[log] piece rendered\n");
  assert.equal((await state()).lastWeek, ping.isoWeek());

  const noHome = join(root, "home-is-a-file");
  await writeFile(noHome, "");
  assert.deepEqual(await get(["ping", "on"], { HOME: noHome, USERPROFILE: noHome }), status("unasked"));
});
