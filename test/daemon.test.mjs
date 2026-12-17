/*
 * daemon.test.mjs exercises bin/graphic's daemon, standalone helper, skill links, deadlines and local
 * reports, plus the built Chrome renderer and the pixel-proof script. npm test runs it after
 * smoke.mjs. Stand-ins cover sandbox behaviour. The parity test uses real Chromium when it can start.
 */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, copyFile, cp, mkdir, mkdtemp, readFile, readdir, readlink, realpath, rename, rm, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import renderer from "../dist/renderer.js";

const studio = fileURLToPath(new URL("../", import.meta.url));
// Stand-ins keep the private skill launcher so linked installs can test the path agents actually invoke.
const skillDir = join("skills", "design-machine");
const hasSkillLauncher = existsSync(join(studio, skillDir, "bin", "graphic"));
const proof = join(studio, "scripts", "pixel-proof.mjs");
const fakeChrome = join(studio, "test", "fake-chrome.cjs");
const chromeStartupBlocked = /Chrome exited with (SIGABRT|134)\./;
const exec = promisify(execFile);
const options = { encoding: "utf8", timeout: 120_000 };

async function fixture(t, standIn = true) {
  const root = await mkdtemp(join(tmpdir(), "dm-daemon-test-"));
  const queue = join(root, "queue");
  const heartbeat = join(root, "render-alive");
  const testStudio = standIn ? join(root, "studio") : studio;
  const launcher = join(testStudio, "bin", "graphic");
  const home = join(root, "home");
  await mkdir(home);
  const env = {
    ...process.env, GM_RENDER_QUEUE: queue, GM_NO_DAEMON: "0", GM_DAEMON_IDLE_S: "600", TMPDIR: root,
    HOME: home, GM_REPORTS: join(root, "reports.jsonl"), GM_SHARED_DIR: join(root, "shared"),
    GM_WORKSPACE: home, GM_NO_APP: "1", GM_NO_OPEN: "1", GM_SELF: "", GM_NO_PING: "1", GM_RENDERER: "",
    ...(standIn ? { GM_CHROME: join(root, "fake-chrome") } : {}),
  };
  const run = (args, overrides) => exec(launcher, args, { ...options, env: { ...env, ...overrides } });
  const json = async (args, overrides) => JSON.parse((await run(args, overrides)).stdout);
  const stop = () => json(["daemon", "--stop"]);
  t.after(async () => {
    try { await json(["stop"]); }
    finally { await rm(root, { recursive: true, force: true }); }
  });
  if (standIn) {
    // Exercise the CLI in a plugin layout with no Electron or node_modules at all.
    await copyFile(fakeChrome, env.GM_CHROME);
    await chmod(env.GM_CHROME, 0o700);
    await cp(join(studio, "bin"), join(testStudio, "bin"), { recursive: true });
    await mkdir(join(testStudio, skillDir), { recursive: true });
    if (hasSkillLauncher) await cp(join(studio, skillDir, "bin"), join(testStudio, skillDir, "bin"), { recursive: true });
    await copyFile(join(studio, skillDir, "SKILL.md"), join(testStudio, skillDir, "SKILL.md"));
    await mkdir(join(testStudio, "dist"));
    await copyFile(join(studio, "package.json"), join(testStudio, "package.json"));
    await copyFile(join(studio, "dist", "renderer.js"), join(testStudio, "dist", "renderer.js"));
    await copyFile(join(studio, "dist", "sheet.js"), join(testStudio, "dist", "sheet.js"));
  }
  const piece = (name, example = "ridge") => join(root, name, example);
  const copyPiece = async (name, example = "ridge") => {
    const dir = piece(name, example);
    const source = join(studio, "examples", example);
    await cp(source, dir, { recursive: true, filter: (p) => p !== join(source, "out") });
    return dir;
  };
  return { root, queue, heartbeat, launcher, testStudio, env, run, json, stop, copyPiece };
}

// Wait for the actual claim before starting a job that must wait behind it.
async function queueFiles(queue, suffix, count = 1) {
  for (let i = 0; i < 80; i++) {
    const files = (await readdir(queue)).filter((file) => file.endsWith(suffix));
    if (files.length === count) return files;
    await delay(25);
  }
  assert.fail(`expected ${count} queue files ending in ${suffix}`);
}

function timeoutReply(seconds) {
  return (error) => {
    assert.equal(error.code, 3);
    const summary = JSON.parse(error.stdout);
    assert.equal(summary.ok, false);
    assert.equal(summary.error, `The piece was still running after ${seconds} s and was stopped. A loop in piece.js probably never ends, or it draws far too many shapes; a normal render takes about a second.`);
    assert.match(error.stdout, /"ok": false,\n "seconds": \d+\.\d,/);
    assert.equal(error.stderr, "");
    return true;
  };
}

/** Replace only the host operations the agent sandbox can block. Keep the real helper process and inbox. */
async function helperHost(root) {
  const preload = join(root, "helper-host.cjs");
  const opened = join(root, "opened");
  await writeFile(preload, `/* Simulates sandbox sockets and signals and captures open calls for daemon.test.mjs. */
const { Server } = require("node:net");
const fail = () => Object.assign(new Error("operation not permitted"), { code: "EPERM" });
Server.prototype.listen = function (_port, _host, ready) {
  queueMicrotask(() => process.env.DM_TEST_DENY_LISTEN ? this.emit("error", fail()) : ready());
  return this;
};
Server.prototype.address = () => ({ port: 48791 });
Server.prototype.close = function () { return this; };
globalThis.fetch = async () => { throw new TypeError("fetch failed", { cause: fail() }); };
const kill = process.kill;
process.kill = (pid, signal) => {
  if (pid === Number(process.env.DM_TEST_UNSIGNALABLE)) throw fail();
  return kill(pid, signal);
};
const childProcess = require("node:child_process");
const { spawn, execFile } = childProcess;
childProcess.spawn = (bin, args, opts) => {
  if (process.env.DM_TEST_DENY_RENDERER && args.includes("--queue")) throw fail();
  return spawn(bin, args, opts);
};
childProcess.execFile = (bin, args) => {
  if (bin !== "/usr/bin/open") throw new Error("Unexpected program: " + bin);
  require("node:fs").appendFileSync(process.env.DM_TEST_OPENED, args[0] + "\\n");
};
`);
  return { opened, overrides: { NODE_OPTIONS: `--require "${preload}"`, DM_TEST_OPENED: opened } };
}

test("start is idempotent and stop takes down the standalone helper and daemon", async (t) => {
  const { root, env, json, testStudio } = await fixture(t);
  const { overrides } = await helperHost(root);
  const statePath = join(env.GM_SHARED_DIR, "sheet-serve.json");
  const [a, b] = await Promise.all([json(["start"], overrides), json(["start"], overrides)]);
  assert.equal(a.ok && b.ok, true);
  assert.equal(a.renderer.pid, b.renderer.pid);
  assert.equal(a.sheets.url, b.sheets.url);
  assert.equal([a, b].filter(({ renderer }) => renderer.already).length, 1);
  assert.equal([a, b].filter(({ sheets }) => sheets.already).length, 1);
  const state = JSON.parse(await readFile(statePath, "utf8"));
  assert.equal(state.url, a.sheets.url);
  assert.equal(state.version, JSON.parse(await readFile(join(testStudio, "package.json"), "utf8")).version);
  assert.equal(state.queue, (await json(["daemon", "--status"])).queue);
  assert.ok((await stat(join(env.GM_SHARED_DIR, "ask"))).isDirectory());
  assert.deepEqual(await json(["start"], overrides), {
    ok: true, renderer: { pid: a.renderer.pid, already: true }, sheets: { url: a.sheets.url, already: true },
  });

  // A helper from a different version is replaced when it can be signalled.
  await writeFile(statePath, JSON.stringify({ ...state, version: "older" }));
  const restarted = await json(["start"], overrides);
  assert.equal(restarted.sheets.already, false);
  assert.notEqual(restarted.sheets.url, state.url);
  assert.equal(restarted.renderer.pid, a.renderer.pid);
  assert.deepEqual(await json(["stop"]), { ok: true });
  await assert.rejects(stat(statePath), { code: "ENOENT" });
  assert.equal((await json(["daemon", "--status"])).running, false);
  assert.deepEqual(await json(["stop"]), { ok: true });
});

test("a sandboxed render asks the helper to restart a renderer for its queue", async (t) => {
  const { root, env, json, copyPiece, stop } = await fixture(t);
  const { overrides } = await helperHost(root);
  const started = await json(["start"], overrides);
  await stop();
  const piece = await copyPiece("over-ask");
  const rendered = await json(["render", piece], { ...overrides, DM_TEST_DENY_RENDERER: "1" });
  assert.equal(rendered.ok, true);
  const status = await json(["daemon", "--status"]);
  assert.equal(status.running, true);
  assert.notEqual(status.pid, started.renderer.pid);
  assert.deepEqual(await readdir(join(env.GM_SHARED_DIR, "ask")), []);
});

test("the helper ignores a foreign or stale open request and opens its own fresh URL", async (t) => {
  const { root, env, json } = await fixture(t);
  const { overrides, opened } = await helperHost(root);
  const { sheets } = await json(["start"], overrides);
  const ask = join(env.GM_SHARED_DIR, "ask");
  const own = sheets.url + "/rounds/01/";
  const old = new Date(Date.now() - 31_000);
  // Publish the stale file only after setting its clock, so the helper cannot pick it up while fresh.
  await writeFile(join(ask, "stale.tmp"), JSON.stringify({ do: "open", url: own + "stale" }));
  await utimes(join(ask, "stale.tmp"), old, old);
  await rename(join(ask, "stale.tmp"), join(ask, "stale.json"));
  const external = join(root, "external.json");
  await writeFile(external, JSON.stringify({ do: "open", url: own + "linked" }));
  await symlink(external, join(ask, "linked.json"));
  await Promise.all(Object.entries({
    foreign: "https://example.test/", escape: sheets.url + "/../other", valid: own,
  }).map(async ([name, url]) => {
    await writeFile(join(ask, name + ".tmp"), JSON.stringify({ do: "open", url }));
    await rename(join(ask, name + ".tmp"), join(ask, name + ".json"));
  }));
  await queueFiles(ask, ".json", 0);
  assert.equal(await readFile(opened, "utf8"), own + "\n");
  assert.equal(JSON.parse(await readFile(external, "utf8")).url, own + "linked");
});

test("a denied sheet server leaves round 1 free and names the launcher in its retry hint", async (t) => {
  const { root, env, launcher, testStudio, copyPiece, run } = await fixture(t);
  const { overrides } = await helperHost(root);
  // The private wrapper preserves the caller's path through a skill link. The plugin runs its root launcher from PATH.
  let command = await realpath(launcher);
  if (hasSkillLauncher) {
    const linked = join(root, "linked skill");
    await symlink(join(testStudio, skillDir), linked);
    command = join(linked, "bin", "graphic");
  }
  const retry = hasSkillLauncher ? `'${command}'` : command;
  const piece = await copyPiece("no-sheet-server");
  await assert.rejects(exec(command, ["round", piece, "--to", "browser"], {
    ...options, env: { ...env, ...overrides, DM_TEST_DENY_LISTEN: "1" },
  }), (error) => {
    assert.equal(error.code, 1);
    assert.equal(error.stderr, "");
    assert.equal(error.stdout.trim().split("\n").length, 1);
    assert.ok(JSON.parse(error.stdout).error.includes(`\`${retry} start\` once`));
    return true;
  });
  await assert.rejects(stat(join(piece, "rounds")), { code: "ENOENT" });
  // A direct serve reports listen denial without a Node stack trace as well.
  await assert.rejects(run(["serve"], { ...overrides, DM_TEST_DENY_LISTEN: "1" }), (error) => {
    assert.equal(error.code, 1);
    assert.equal(error.stderr, "");
    assert.match(JSON.parse(error.stdout).error, /permission to run outside the sandbox/);
    return true;
  });
});

test("browser rounds return the review link and next steps even with loopback and signals blocked", async (t) => {
  const { root, env, json, copyPiece, testStudio } = await fixture(t);
  const { overrides, opened } = await helperHost(root);
  await json(["start"], overrides);
  const piece = await copyPiece("review");
  const statePath = join(env.GM_SHARED_DIR, "sheet-serve.json");
  const state = JSON.parse(await readFile(statePath, "utf8"));
  const version = JSON.parse(await readFile(join(testStudio, "package.json"), "utf8")).version;
  assert.equal(version, state.version);
  await writeFile(statePath, JSON.stringify({ ...state, version: "other-version" }));
  const blocked = { ...overrides, DM_TEST_UNSIGNALABLE: String(state.pid) };
  const browser = await json(["round", piece, "--to", "browser"], { ...blocked, GM_NO_OPEN: "0" });
  assert.equal(browser.round, 1);
  assert.equal(browser.where, "browser");
  assert.ok(browser.url.startsWith(state.url + "/") && browser.url.endsWith("/rounds/01/"));
  const comments = `When they reply, run \`graphic comments ${piece}\`.`;
  const next = "Give them this url as the link (not sheet.html, which has no comment controls), " +
    "ask for comments in one line, and end the message there. " + comments;
  assert.equal(browser.next, "The sheet is open in the person's browser. " + next);
  await queueFiles(join(env.GM_SHARED_DIR, "ask"), ".json", 0);
  assert.equal(await readFile(opened, "utf8"), browser.url + "\n");
  const quiet = await json(["round", piece, "--to", "browser"], blocked);
  assert.equal(quiet.next, next);
  assert.equal(quiet.round, 2);
  assert.deepEqual(await readdir(join(env.GM_SHARED_DIR, "ask")), []);
});

test("the app place gives next steps and still writes its show request", async (t) => {
  const { root, env, json, copyPiece } = await fixture(t);
  await mkdir(env.GM_SHARED_DIR);
  const stage = "http://127.0.0.1:1/test";
  await writeFile(join(env.GM_SHARED_DIR, "sheet-app.json"), JSON.stringify({ url: stage, root, pid: process.pid }));
  await writeFile(join(env.GM_SHARED_DIR, "app-alive"), "");
  const piece = await copyPiece("stage");
  const app = await json(["round", piece, "--to", "app"], { GM_NO_APP: "0", GM_RENDER_QUEUE: "" });
  assert.equal(app.where, "app");
  assert.equal(app.next, "It is on Design Machine's stage. Ask for comments in one line and end the message there. " +
    `When they reply, run \`graphic comments ${piece}\`.`);
  assert.equal((await readdir(join(env.GM_SHARED_DIR, "show"))).length, 1);
});

test("permission errors from new, round and the renderer tell the caller where a write failed",
  { skip: process.getuid?.() === 0 }, async (t) => {
    const { root, run, copyPiece } = await fixture(t);
    const { overrides } = await helperHost(root);
    const piece = await copyPiece("protected");
    await chmod(piece, 0o500);
    try {
      for (const args of [["new", join(piece, "new")], ["round", piece, "--to", "browser"], ["render", piece]]) {
        await assert.rejects(run(args, overrides), (error) => {
          assert.equal(error.code, 1);
          if (args[0] !== "render") assert.equal(error.stdout.trim().split("\n").length, 1);
          assert.match(JSON.parse(error.stdout).error, /^Cannot write in .*Use a folder you may write in/);
          assert.equal(error.stderr, "");
          return true;
        });
      }
    } finally {
      await chmod(piece, 0o700);
    }
  });

test("a Chrome startup failure returns the one-time start command and preserves its exit detail", async (t) => {
  const { launcher, run, copyPiece } = await fixture(t);
  const piece = await copyPiece("abort");
  const real = await realpath(launcher);
  await assert.rejects(run(["check", piece], { DM_TEST_ABORT_CHROME: "1" }), (error) => {
    assert.equal(error.code, 1);
    assert.equal(error.stderr, "");
    const result = JSON.parse(error.stdout);
    assert.ok(result.error.includes("`" + real + " start` once"));
    assert.match(result.detail, /Chrome exited with 134/);
    return true;
  });
});

test("skill manages each link and preserves real entries and unrelated links", async (t) => {
  const { root, env, json, run, testStudio } = await fixture(t);
  // The command links the real folder; macOS reaches its temp folder through a link (/var to /private/var).
  const target = await realpath(join(testStudio, skillDir));
  const claude = join(env.HOME, ".claude", "skills", "design-machine");
  const agents = join(env.HOME, ".agents", "skills", "design-machine");
  const status = (claudeHere, agentsHere) => ({
    ok: true, links: [{ path: claude, here: claudeHere }, { path: agents, here: agentsHere }],
  });
  assert.deepEqual(await json(["skill"]), status(false, false));
  assert.deepEqual(await json(["skill", "--install"]), status(true, true));
  assert.equal(await readlink(claude), target);
  assert.equal(await readlink(agents), target);
  assert.deepEqual(await json(["skill", "--remove"]), status(false, false));
  await assert.rejects(readlink(claude), { code: "ENOENT" });
  await assert.rejects(readlink(agents), { code: "ENOENT" });

  const unrelated = join(root, "other", "skill");
  await mkdir(unrelated, { recursive: true });
  await writeFile(join(unrelated, "SKILL.md"), "---\nname: other\n---\n");
  await symlink(unrelated, agents);
  await mkdir(claude);
  assert.deepEqual(await json(["skill", "--remove"]), status(false, false));
  assert.equal(await readlink(agents), unrelated);
  await assert.rejects(run(["skill", "--install"]), (error) => {
    assert.equal(error.code, 1);
    const result = JSON.parse(error.stdout);
    assert.equal(result.links[0].path, claude);
    assert.match(result.links[0].error, /already exists.*Move it away/);
    assert.equal(result.links[1].here, true);
    return true;
  });
  assert.ok((await stat(claude)).isDirectory());
  assert.equal(await readlink(agents), target);

  // Cleanup accepts broken links left by either checkout layout.
  await rm(agents);
  await symlink(join(root, "missing", "skill"), agents);
  assert.deepEqual(await json(["skill", "--remove"]), status(false, false));
  await assert.rejects(readlink(agents), { code: "ENOENT" });
  await symlink(join(root, "missing", skillDir), agents);
  assert.deepEqual(await json(["skill", "--remove"]), status(false, false));
  await assert.rejects(readlink(agents), { code: "ENOENT" });
});

// Advance only monotonic deadlines so the process, queue and fallback are still real.
async function fastClientClock(root) {
  const clock = join(root, "fast-clock.cjs");
  await writeFile(clock, `/* Loaded by the CLI to test long deadlines without sleeping through them. */
const now = performance.now.bind(performance);
const start = now();
Object.defineProperty(performance, "now", { value: () => start + (now() - start) * 100 });
`);
  return { NODE_OPTIONS: `--require "${clock}"` };
}

test("hung one-shot render and check stop within their overrides and never write output", async (t) => {
  const { root, run, copyPiece } = await fixture(t);
  const piece = await copyPiece("hung-one-shot");
  const destroyed = join(root, "destroyed");
  for (const command of ["render", "check"]) {
    const startedAt = performance.now();
    await assert.rejects(run([command, piece, "--set", "hang=true", "--timeout", "0.15"], {
      GM_NO_DAEMON: "1", DM_TEST_DESTROYED: destroyed,
    }), timeoutReply(0.15));
    assert.ok(performance.now() - startedAt < 1400);
  }
  assert.equal(await readFile(destroyed, "utf8"), "destroyed\ndestroyed\n");
  await assert.rejects(readdir(join(piece, "out")), { code: "ENOENT" });
});

test("a hung daemon render stops and queued success and failure both report their wait", async (t) => {
  const { root, queue, json, run, copyPiece } = await fixture(t);
  const destroyed = join(root, "destroyed");
  const { pid } = await json(["daemon", "--start"], { DM_TEST_DESTROYED: destroyed });
  const hung = await copyPiece("hung-daemon");
  const next = await copyPiece("queued-success");
  const broken = await copyPiece("queued-failure");
  const startedAt = performance.now();
  const stopped = assert.rejects(run(["render", hung, "--set", "hang=true", "--timeout", "2.8"]), timeoutReply(2.8));
  await queueFiles(queue, ".working");
  const success = run(["render", next, "--timeout", "0.5"]);
  await queueFiles(queue, ".job.json");
  const failure = assert.rejects(run(["check", broken, "--timeout", "0.5", "--set", "fail=true"]), (error) => {
    const summary = JSON.parse(error.stdout);
    assert.equal(error.code, 2);
    assert.equal(summary.error, "piece failed");
    assert.ok(summary.waited > 2 && summary.seconds >= summary.waited);
    return true;
  });
  await stopped;
  assert.ok(performance.now() - startedAt < 4100);
  const { stdout } = await success;
  const summary = JSON.parse(stdout);
  assert.deepEqual(Object.keys(summary).slice(0, 4), ["ok", "seconds", "waited", "ms"]);
  assert.match(stdout, /"seconds": \d+\.\d,\n "waited": \d+\.\d,/);
  assert.ok(summary.ok && summary.waited > 2 && summary.seconds >= summary.waited);
  assert.equal(summary.ms, 8);
  await failure;
  assert.equal((await json(["daemon", "--status"])).pid, pid);
  assert.equal(await readFile(destroyed, "utf8"), "destroyed\n");
  await assert.rejects(readdir(join(hung, "out")), { code: "ENOENT" });
  assert.deepEqual(await readdir(queue), []);
});

test("a drawing that answers after its daemon timeout cannot replace existing output", async (t) => {
  const { run, json, copyPiece } = await fixture(t);
  const piece = await copyPiece("late");
  await json(["render", piece]);
  const image = join(piece, "out", "image.png");
  const before = await readFile(image);
  await assert.rejects(run(["render", piece, "--set", "delay=350", "--timeout", "0.1"]), timeoutReply(0.1));
  await delay(400);
  assert.deepEqual(await readFile(image), before);
  assert.equal((await json(["check", piece])).ok, true);
});

test("a crashed browser releases its queue and the next render starts a new browser", async (t) => {
  const { root, queue, run, json, copyPiece } = await fixture(t);
  const piece = await copyPiece("browser-crash");
  const first = await json(["daemon", "--start"]);
  await assert.rejects(run(["render", piece, "--set", "crash=true"]), (error) => {
    assert.equal(JSON.parse(error.stdout).ok, false);
    return true;
  });
  for (let i = 0; i < 60 && (await json(["daemon", "--status"])).running; i++) await delay(25);
  assert.equal((await json(["daemon", "--status"])).running, false);
  assert.deepEqual(await readdir(queue), []);
  assert.ok(!(await readdir(root)).some((name) => name.startsWith("gm-chrome-")));
  assert.equal((await json(["render", piece])).ok, true);
  assert.notEqual((await json(["daemon", "--status"])).pid, first.pid);
});

test("a large CDP reply streams through the queue with console and exception events", async (t) => {
  const { run, copyPiece } = await fixture(t);
  const piece = await copyPiece("large");
  const size = 18 * 1024 * 1024;
  const { stdout, stderr } = await run(["render", piece, "--frame", "0", "--set", "large=" + size, "--set", "exception=true"]);
  assert.equal(JSON.parse(stdout).ok, true);
  assert.equal((await stat(join(piece, "out", "frame-0.png"))).size, size);
  assert.equal(stderr, "[log] piece rendered\n[error] fixture exception\n");
});

test("a cold daemon startup contributes to waited without using the drawing budget", async (t) => {
  const { run, copyPiece } = await fixture(t);
  const piece = await copyPiece("cold-start");
  const { stdout } = await run(["render", piece, "--timeout", "0.5"], { DM_TEST_READY_DELAY: "2150" });
  const summary = JSON.parse(stdout);
  assert.ok(summary.ok && summary.waited > 2 && summary.seconds >= summary.waited);
});

test("defaults allow 45 seconds for stills and GIF frames and 100 seconds for GIFs and multiple seeds", async (t) => {
  const { queue, json, copyPiece } = await fixture(t);
  const still = await copyPiece("still");
  const gif = await copyPiece("gif", "drift");
  const { pid } = await json(["daemon", "--start"]);
  process.kill(pid, "SIGSTOP");
  const pending = Promise.all([
    json(["render", still]), json(["check", gif]),
    json(["render", gif, "--frame", "0"]), json(["render", still, "--variants", "2"]),
  ]);
  try {
    const jobs = await queueFiles(queue, ".job.json", 4);
    const defaults = {};
    for (const file of jobs) {
      const job = JSON.parse(await readFile(join(queue, file), "utf8"));
      defaults[[job.dir === gif ? "gif" : "still", job.frame, job.seeds.length].join("/")] = job.timeoutMs;
    }
    assert.deepEqual(defaults, { "still//1": 45_000, "gif//1": 100_000, "gif/0/1": 45_000, "still//2": 100_000 });
  } finally {
    process.kill(pid, "SIGCONT");
    assert.ok((await pending).every(({ ok }) => ok));
  }
});

test("render and check reject missing, nonpositive and nonnumeric timeouts with usage", async (t) => {
  const { run, copyPiece } = await fixture(t);
  const piece = await copyPiece("invalid-timeout");
  for (const command of ["render", "check"]) {
    for (const value of [[], ["0"], ["-1"], ["Infinity"], ["NaN"]]) {
      await assert.rejects(run([command, piece, "--timeout", ...value]), (error) => {
        assert.equal(error.code, 1);
        assert.match(JSON.parse(error.stdout).error, new RegExp(`^usage: graphic ${command} .*\\[--timeout SECONDS\\]$`));
        assert.equal(error.stderr, "");
        return true;
      });
    }
  }
});

test("the daemon client caps unclaimed wait at 100 seconds and gives claimed jobs their own grace", async (t) => {
  const { root, queue, run, json, copyPiece } = await fixture(t);
  const piece = await copyPiece("client-deadline");
  const env = await fastClientClock(root);
  const { pid } = await json(["daemon", "--start"]);
  process.kill(pid, "SIGSTOP");
  try {
    await assert.rejects(run(["render", piece, "--timeout", "0.1"], env), (error) => {
      const summary = JSON.parse(error.stdout);
      assert.equal(error.code, 1);
      assert.match(summary.error, /busy or stuck.*graphic daemon --stop.*render again/);
      assert.ok(summary.waited >= 100 && summary.waited < 145);
      assert.ok(summary.seconds >= summary.waited);
      return true;
    });
    assert.deepEqual(await readdir(queue), []);

    const stalled = assert.rejects(run(["render", piece, "--timeout", "0.1"], env), (error) => {
      const summary = JSON.parse(error.stdout);
      assert.equal(error.code, 3);
      assert.equal(summary.error, "The renderer did not reply within 10.1 s.");
      assert.ok(summary.seconds - (summary.waited ?? 0) >= 10);
      return true;
    });
    const [job] = await queueFiles(queue, ".job.json");
    // Simulate a renderer that takes the job and gets stuck before it can send its timeout reply.
    await rename(join(queue, job), join(queue, "unanswered.working"));
    await stalled;
    await rm(join(queue, "unanswered.working"));
  } finally {
    process.kill(pid, "SIGCONT");
  }
});

test("the one-shot client stops a renderer that outlives the drawing budget and grace", async (t) => {
  const { run, copyPiece } = await fixture(t);
  const piece = await copyPiece("one-shot-watchdog");
  const startedAt = performance.now();
  await assert.rejects(run(["render", piece, "--timeout", "0.1"], {
    GM_NO_DAEMON: "1", DM_TEST_READY_DELAY: "60000",
  }), (error) => {
    const summary = JSON.parse(error.stdout);
    assert.equal(error.code, 3);
    assert.equal(summary.error, "The renderer did not reply within 10.1 s.");
    assert.ok(summary.seconds >= 10.1 && summary.seconds < 13);
    return true;
  });
  assert.ok(performance.now() - startedAt < 13_000);
  await assert.rejects(readdir(join(piece, "out")), { code: "ENOENT" });
});

test("report appends JSON lines to GM_REPORTS with bounded text and the last checks", async (t) => {
  const { env, run, json, copyPiece } = await fixture(t);
  const piece = await copyPiece("report");
  await mkdir(join(piece, "out"));
  await writeFile(join(piece, "out", "check.json"), JSON.stringify({ ms: 42, checks: [
    { status: "pass" }, { status: "warn" }, { status: "fail" },
  ] }));
  const message = "Render failed\n" + "🎨".repeat(2020);
  const expected = { ok: true, report: env.GM_REPORTS };
  assert.deepEqual(await json(["report", message, "--piece", relative(process.cwd(), piece)]), expected);
  assert.deepEqual(await json(["report", "another report"]), expected);
  const [first, second] = (await readFile(env.GM_REPORTS, "utf8")).trimEnd().split("\n").map(JSON.parse);
  const { version } = JSON.parse(await readFile(join(studio, "package.json"), "utf8"));
  assert.equal(first.at, new Date(first.at).toISOString());
  assert.deepEqual(first, {
    at: first.at, version, message: "Render failed\n" + "🎨".repeat(1986), cwd: process.cwd(), piece, last: { ms: 42, problems: 2 },
  });
  assert.deepEqual(second, { at: second.at, version, message: "another report", cwd: process.cwd() });
  await assert.rejects(stat(join(env.HOME, "DesignMachine")), { code: "ENOENT" });
  const { stdout } = await run(["--help"]);
  assert.match(stdout, /graphic render[\s\S]*\[--timeout SECONDS\]/);
  assert.match(stdout, /graphic check .*\[--timeout SECONDS\]/);
  assert.match(stdout, /graphic report .*\[--piece <dir>\]/);
});

test("report tries the existing workspace and falls through permission errors to a private temp folder", async (t) => {
  const { root, env, json } = await fixture(t);
  const workspace = join(env.HOME, "DesignMachine");
  const tmp = join(root, `design-machine-${process.getuid()}`);
  const tmpReport = join(tmp, "reports.jsonl");
  assert.deepEqual(await json(["report", "no workspace"], { GM_REPORTS: undefined }), { ok: true, report: tmpReport });
  assert.equal((await stat(tmp)).mode & 0o777, 0o700);
  await assert.rejects(stat(workspace), { code: "ENOENT" });
  await mkdir(workspace);
  assert.deepEqual(await json(["report", "workspace exists"], { GM_REPORTS: undefined }), {
    ok: true, report: join(workspace, "reports.jsonl"),
  });

  // Deny the same operations that a read-only workspace or agent sandbox can deny, even if tests run as root.
  const deny = join(root, "deny-report.cjs");
  await writeFile(deny, `/* Loaded by graphic report to stand in for filesystem permission denials. */
const fs = require("node:fs");
const { join } = require("node:path");
const access = fs.accessSync;
const append = fs.appendFileSync;
fs.accessSync = (dir, ...args) => {
  if (process.env.DM_TEST_DENY_WORKSPACE && dir === join(process.env.HOME, "DesignMachine")) {
    throw Object.assign(new Error("read-only workspace"), { code: "EROFS" });
  }
  return access(dir, ...args);
};
fs.appendFileSync = (file, ...args) => {
  if (file === process.env.GM_REPORTS) {
    throw Object.assign(new Error("report access denied"), { code: process.env.DM_TEST_DENY_REPORT });
  }
  return append(file, ...args);
};
`);
  const blocked = { NODE_OPTIONS: `--require "${deny}"`, DM_TEST_DENY_REPORT: "EACCES" };
  assert.deepEqual(await json(["report", "override denied"], blocked), {
    ok: true, report: join(workspace, "reports.jsonl"),
  });
  assert.deepEqual(await json(["report", "both denied"], {
    ...blocked, DM_TEST_DENY_REPORT: "EPERM", DM_TEST_DENY_WORKSPACE: "1",
  }), { ok: true, report: tmpReport });
  await assert.rejects(stat(env.GM_REPORTS), { code: "ENOENT" });
  const lines = (await readFile(tmpReport, "utf8")).trimEnd().split("\n").map(JSON.parse);
  assert.deepEqual(lines.map(({ message }) => message), ["no workspace", "both denied"]);
});

test("report prints JSON errors for invalid destinations and empty messages", async (t) => {
  const { root, run } = await fixture(t);
  await assert.rejects(run(["report", "invalid destination"], { GM_REPORTS: root }), (error) => {
    assert.equal(error.code, 1);
    assert.match(JSON.parse(error.stdout).error, /EISDIR/);
    return true;
  });
  await assert.rejects(run(["report", "  "]), (error) => {
    assert.equal(error.code, 1);
    assert.match(JSON.parse(error.stdout).error, /^usage: graphic report/);
    return true;
  });
});

test("concurrent starts use one daemon, and a warm render publishes and consumes a job", async (t) => {
  const { root, queue, heartbeat, json, copyPiece, stop } = await fixture(t);
  assert.equal((await json(["daemon", "--status"])).running, false);
  const [a, b] = await Promise.all([json(["daemon", "--start"]), json(["daemon", "--start"])]);
  assert.equal(a.pid, b.pid);
  assert.equal([a, b].filter((r) => r.already).length, 1);
  assert.equal(Number(await readFile(heartbeat, "utf8")), a.pid);
  assert.equal((await json(["daemon", "--status"])).pid, a.pid);
  assert.ok((await readdir(root)).some((file) => file.startsWith("gm-chrome-")));

  const ridge = await copyPiece("warm");
  // Pause the daemon to show that a render goes through the queue before it begins drawing.
  process.kill(a.pid, "SIGSTOP");
  const pending = json(["render", ridge]);
  try {
    for (let i = 0; i < 80; i++) {
      if ((await readdir(queue)).some((file) => file.endsWith(".job.json"))) break;
      await delay(25);
    }
    const jobs = (await readdir(queue)).filter((file) => file.endsWith(".job.json"));
    assert.equal(jobs.length, 1);
    assert.equal(JSON.parse(await readFile(join(queue, jobs[0]), "utf8")).dir, ridge);
  } finally {
    process.kill(a.pid, "SIGCONT");
    assert.equal((await pending).ok, true);
  }
  assert.deepEqual((await json(["render", ridge, "--frame", "2"])).files, ["out/frame-2.png"]);
  assert.deepEqual(await readdir(queue), []);
  assert.equal((await stop()).running, false);
  await assert.rejects(readFile(heartbeat), { code: "ENOENT" });
});

test("render starts the daemon automatically, preserves the job flags and lets active work finish before idle exit", async (t) => {
  const { queue, json, copyPiece } = await fixture(t);
  const ridge = await copyPiece("auto");
  const env = { GM_DAEMON_IDLE_S: "0.1" };
  const flags = ["--seed", "1", "--variants", "2", "--set", "delay=1200", "--preview", "160", "--crop", "0,1,30,40"];
  const render = await json(["render", ridge, ...flags], env);
  assert.deepEqual(render.files, [
    "out/image.png", "out/image.gif", "out/preview-160.png", "out/crop.png",
    "out/variants/seed-1.png", "out/variants/seed-2.png", "out/variants.png",
  ]);
  assert.deepEqual(JSON.parse(await readFile(join(ridge, "out", "crop.png"), "utf8")).crop, [0, 1, 30, 40]);
  for (let i = 0; i < 60; i++) {
    if (!(await json(["daemon", "--status"])).running) break;
    await delay(50);
  }
  assert.equal((await json(["daemon", "--status"])).running, false);
  assert.deepEqual(await readdir(queue), []);
});

test("desktop queue overrides and symlinks are redirected to the default headless queue", async (t) => {
  const { root, json } = await fixture(t);
  const shared = join(root, "desktop");
  const desktop = join(shared, "queue");
  const workspace = join(root, "workspace", ".studio", "queue");
  await mkdir(desktop, { recursive: true });
  await mkdir(workspace, { recursive: true });
  const alias = join(root, "alias");
  await symlink(workspace, alias);
  // Exercise the default-path guard under a synthetic UID so status never reads the person's heartbeat.
  const uid = 2_147_483_646;
  const preload = join(root, "uid.cjs");
  await writeFile(preload, `/* Loaded by the queue path test to avoid the person's default paths. */
process.getuid = () => ${uid};
`);
  for (const path of [desktop, workspace, alias, `/tmp/design-machine-${uid}/queue`]) {
    const status = await json(["daemon", "--status"], {
      GM_RENDER_QUEUE: path, GM_SHARED_DIR: shared, NODE_OPTIONS: `--require "${preload}"`,
    });
    assert.equal(status.queue, `/tmp/dm-headless-${uid}/queue`);
  }
  assert.deepEqual(await readdir(desktop), []);
  assert.deepEqual(await readdir(workspace), []);
});

test("the app's separate launcher still sends jobs to its desktop queue", async (t) => {
  const { root, env, copyPiece } = await fixture(t);
  const queue = join(root, "desktop", ".studio", "queue");
  await mkdir(queue, { recursive: true });
  const launcher = join(root, "studio", "bin", "desktop", "graphic");
  const ridge = await copyPiece("app");
  const reply = { ok: true, files: ["out/image.png"] };
  // Stand in for an already running desktop app, which claims and replies to the submitted job.
  const answer = async () => {
    for (let i = 0; i < 80; i++) {
      const job = (await readdir(queue)).find((file) => file.endsWith(".job.json"));
      if (job) {
        const id = job.slice(0, -".job.json".length);
        assert.equal(JSON.parse(await readFile(join(queue, job), "utf8")).timeoutMs, 45_000);
        await rm(join(queue, job));
        await writeFile(join(queue, id + ".tmp"), JSON.stringify({ summary: reply, code: 0, log: [] }));
        await rename(join(queue, id + ".tmp"), join(queue, id + ".out.json"));
        return;
      }
      await delay(25);
    }
    assert.fail("desktop launcher did not write a job to the app queue");
  };
  const [result] = await Promise.all([
    exec(launcher, ["render", ridge], { ...options, env: { ...env, GM_RENDER_QUEUE: queue, GM_APP_AGENT: "1" } }),
    answer(),
  ]);
  const { seconds, ...summary } = JSON.parse(result.stdout);
  assert.equal(typeof seconds, "number");
  assert.deepEqual(summary, reply);
  assert.deepEqual(await readdir(queue), []);
});

test("the desktop launcher falls back to one-shot when the app does not claim the job", async (t) => {
  const { root, env, copyPiece } = await fixture(t);
  const queue = join(root, "desktop", ".studio", "queue");
  await mkdir(queue, { recursive: true });
  const launcher = join(root, "studio", "bin", "desktop", "graphic");
  const piece = await copyPiece("desktop-fallback");
  const { stdout } = await exec(launcher, ["render", piece], {
    ...options, env: { ...env, ...await fastClientClock(root), GM_RENDER_QUEUE: queue },
  });
  const summary = JSON.parse(stdout);
  assert.ok(summary.ok && summary.waited >= 8 && summary.waited < 25);
  assert.equal(summary.ms, 12, "the one-shot renderer answered");
  assert.deepEqual(await readdir(queue), []);
});

test("pixel proof compares queue with one-shot and detects changed output", async (t) => {
  const { root, queue, env, launcher, copyPiece } = await fixture(t);
  const ridge = await copyPiece("proof");
  const proofEnv = { ...env, GM_PIXEL_PROOF_QUEUE_A: "", GM_PIXEL_PROOF_QUEUE_B: queue };
  const result = await exec(process.execPath, [proof, launcher, launcher, ridge], { ...options, env: proofEnv });
  assert.match(result.stdout, /out\/variants\.png \| MATCH/);
  assert.match(result.stdout, /stdout \| MATCH/);
  assert.match(result.stdout, /out\/check\.json \| MATCH/);

  // Add an output on only one side to verify recursive comparison and nonzero exit status.
  const withExtra = join(root, "with-extra");
  await writeFile(withExtra, `#!/bin/sh
# Pixel-proof test launcher. The proof invokes it on a temporary program copy.
"${launcher}" "$@" && printf extra > "$2/out/variants/extra.bin"
`, { mode: 0o700 });
  await assert.rejects(exec(process.execPath, [proof, launcher, withExtra, ridge], { ...options, env: proofEnv }), (error) => {
    assert.equal(error.code, 1);
    assert.match(error.stdout, /out\/variants\/extra\.bin \| DIFF \| missing/);
    return true;
  });
});

test("real Chrome queue and one-shot match for examples and render flags", async (t) => {
  const { env, launcher, queue, run, json, copyPiece } = await fixture(t, false);
  try {
    await json(["daemon", "--start"]);
  } catch (error) {
    if (chromeStartupBlocked.test(error.stdout ?? "")) t.skip("Installed Chrome aborted in the local sandbox");
    else if ((error.stdout ?? "").includes(renderer.NO_BROWSER)) t.skip("No installed Chrome, Chromium or Edge");
    else throw error;
    return;
  }
  // Compare every shipped example. The private checkout also carries the effects sheet.
  const examplesDir = join(studio, "examples");
  const examples = (await readdir(examplesDir, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(examplesDir, entry.name));
  const { stdout } = await exec(process.execPath, [proof, launcher, launcher, ...examples],
    { ...options, env: { ...env, GM_PIXEL_PROOF_QUEUE_A: "", GM_PIXEL_PROOF_QUEUE_B: queue } });
  assert.match(stdout, /out\/image\.gif \| MATCH/);
  assert.match(stdout, /out\/variants\.png \| MATCH/);
  const a = await copyPiece("one-shot", "drift");
  const b = await copyPiece("daemon", "drift");
  const aEnv = { GM_NO_DAEMON: "1" };
  const compare = async (command, flags) => {
    const [one, warm] = await Promise.all([run([command, a, ...flags], aEnv), run([command, b, ...flags])]);
    const left = JSON.parse(one.stdout), right = JSON.parse(warm.stdout);
    // The two transports can take different times to deliver identical files and checks.
    for (const summary of [left, right]) {
      delete summary.ms;
      delete summary.seconds;
      delete summary.waited;
    }
    assert.deepEqual(left, right);
    assert.equal(left.ok, true);
    for (const file of left.files) assert.deepEqual(await readFile(join(a, file)), await readFile(join(b, file)), file);
    const [aCheck, bCheck] = await Promise.all([a, b].map(async (p) => JSON.parse(await readFile(join(p, "out", "check.json"), "utf8"))));
    delete aCheck.ms;
    delete bCheck.ms;
    assert.deepEqual(aCheck, bCheck);
    return left.files;
  };
  assert.deepEqual(await compare("render", ["--frame", "2", "--preview", "160", "--crop", "0,0,80,80", "--set", "unused=2"]),
    ["out/frame-2.png", "out/preview-160.png", "out/crop.png"]);
  assert.deepEqual(await compare("check", ["--frame", "2", "--set", "unused=3"]), []);

  // Verify the real browser recovers from a synchronous infinite loop as well as a pending promise.
  const hung = await copyPiece("real-loop");
  await writeFile(join(hung, "piece.js"), "export default function () { for (;;) {} }\n");
  await assert.rejects(run(["render", hung, "--timeout", "0.3"]), timeoutReply(0.3));
  assert.equal((await json(["check", b])).ok, true);
});
