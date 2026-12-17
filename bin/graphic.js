/*
 * graphic — the command bin/graphic starts for headless agents and bin/desktop/graphic loads for app agents.
 *
 *   graphic new <dir> [--preset thumbnail|x|og|square|portrait|story|header|poster|print|print-landscape] [--size WxH]
 *                     [--title T] [--gif] [--frames N] [--fps N] [--tags a,b]
 *   graphic render <dir> [--seed N] [--variants N] [--set id=value ...] [--as NAME] [--preview WIDTH]
 *                        [--frame N] [--crop x,y,w,h] [--timeout SECONDS]
 *   graphic check <dir> [--timeout SECONDS]    render and report the rule checks only
 *   graphic report "<what went wrong>" [--piece <dir>]   append a local tool report
 *   graphic start | stop                    start or stop the standalone sheets and renderer
 *   graphic daemon --start|--stop|--status   manage this checkout's background renderer
 *   graphic skill [--install | --remove]    manage the Claude Code and Codex skill links
 *   graphic image "<query>" [--into DIR] [--n 4] [--aspect WxH] [--min 1000] [--no-sheet]   download open-licensed images and preview them
 *   graphic round <piece-dir> [sheet.html] [--to app|claude|browser] [--out <dir>]   hand over a round: under
 *                                  Claude Code, a folder to publish as a Claude artifact (src/sheet/artifact.ts);
 *                                  otherwise snapshot it into rounds/<nn>/ and show it on the app's stage, or in a
 *                                  browser tab when the app is closed
 *   graphic comments <piece-dir>   the latest round's comments and tweaks, as JSON
 *   graphic serve [--port N]       the local sheet server for browser tabs (graphic round starts it when needed)
 *   graphic migrate [--yes | --undo <manifest>] [--workspace <dir>]   file the old flat pieces/ into folders;
 *                                  prints the plan unless --yes
 *   graphic fonts | palettes | presets | api
 *   graphic ping on|off|status   manage consent for the anonymous weekly-use ping
 *   graphic --version
 *
 * Render and check use the Chrome daemon in dist/renderer.js (Electron in the packaged app). GM_NO_DAEMON=1 starts a fresh renderer.
 * They report elapsed time and stop drawings after 45 s (100 s for GIFs and multiple seeds).
 * Both modes call the same job runner in src/render/runner.ts. The review commands and standalone helper live in dist/sheet.js
 * (src/sheet/cli.ts). Image search runs in dist/images.js (src/cli/images.ts) and renders its contact sheet
 * through the same transport as `graphic render`. Agents call the CLI directly, through skills/design-machine/SKILL.md,
 * or from the app's agent sessions (which have the launcher on their PATH).
 */
const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn, execFile } = require("child_process");
const { setTimeout: delay } = require("timers/promises");
const ping = require("./ping");

const STUDIO = path.resolve(__dirname, "..");
// Claude Code discovers the plugin skill here, and the CLI links the same folder for standalone installs.
const SKILL_DIR = path.join(STUDIO, "skills", "design-machine");
const MAIN = path.join(STUDIO, "dist", "main.js");
const CHROME_RENDERER = path.join(STUDIO, "dist", "renderer.js");
const SHEET = path.join(STUDIO, "dist", "sheet.js");
const RENDER_GRACE_MS = 10_000;
const studioVersion = () => require(path.join(STUDIO, "package.json")).version;

/** Print each distinct console line once, with a count: a log inside a GIF piece runs once per frame. */
function squash(lines) {
  const counts = new Map();
  for (const l of lines) counts.set(l, (counts.get(l) || 0) + 1);
  return [...counts].map(([l, n]) => (n > 1 ? `${l}  (×${n})` : l));
}
const PRESETS = {
  thumbnail: [1280, 720, "YouTube thumbnail"],
  x: [1600, 900, "X post image, 16:9"],
  og: [1200, 630, "Open Graph / link preview"],
  square: [1080, 1080, "Instagram square"],
  portrait: [1080, 1350, "Instagram portrait / carousel slide"],
  story: [1080, 1920, "Story / reel cover"],
  header: [1456, 816, "Newsletter header (Substack/Beehiiv 16:9)"],
  poster: [1800, 2400, "Poster, 3:4"],
  print: [1414, 2000, "Print poster, 1:√2 portrait (A sizes)"],
  "print-landscape": [2000, 1414, "Print poster, 1:√2 landscape (A sizes)"],
  wallpaper: [2560, 1600, "Desktop wallpaper"],
};

const args = process.argv.slice(2);
const cmd = args.shift();
const flag = (name, def) => {
  const i = args.indexOf("--" + name);
  if (i < 0) return def;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const bool = (name) => {
  const i = args.indexOf("--" + name);
  if (i < 0) return false;
  args.splice(i, 1);
  return true;
};
const die = (msg) => { throw new Error(msg); };

/** Keep the launcher path as the agent called it, including a path through an installed skill link. */
function launcherPath() {
  const p = process.env.GM_SELF || path.join(STUDIO, "bin", "graphic");
  return /^[\w/.-]+$/.test(p) ? p : "'" + p.replace(/'/g, "'\\''") + "'";
}

/** Carry the startup detail separately from the command the agent can retry. */
function startupError(detail) {
  return Object.assign(new Error(detail), { code: "GM_STARTUP" });
}

const writeDenied = (code) => ["EPERM", "EACCES", "EROFS"].includes(code);
const writeHint = (dir) => `Cannot write in ${path.resolve(dir)}. Use a folder you may write in, such as one inside your working folder, or ask the person for permission.`;

/** Commands share one JSON failure format, including errors thrown before a command can print its reply. */
function failureReply(error) {
  const message = error instanceof Error ? error.message : String(error);
  if (error?.code === "GM_STARTUP") {
    return { ok: false, error: "Design Machine's renderer could not start, usually because this command ran in a sandbox. " +
      `Run \`${launcherPath()} start\` once, with permission to run outside the sandbox, then run this command again. ` +
      "The rest works inside the sandbox.", detail: message };
  }
  if (cmd === "stop" && error?.code === "EPERM") {
    return { ok: false, error: `Run ${launcherPath()} stop with permission to run outside the sandbox.` };
  }
  const target = error?.dest || error?.path;
  if (["new", "render", "check", "round"].includes(cmd) && target && writeDenied(error.code)) {
    return { ok: false, error: writeHint(error.syscall === "mkdir" ? target : path.dirname(target)) };
  }
  return { ok: false, error: message };
}

// Inside Design Machine.app the studio is Contents/Resources/app, and the app binary itself renders.
const PACKAGED = path.join(STUDIO, "..", "..", "MacOS", "Electron");

const wantsElectron = () => fs.existsSync(PACKAGED) || process.env.GM_RENDERER === "electron";

function requireBuild() {
  const entry = wantsElectron() ? MAIN : CHROME_RENDERER;
  if (!fs.existsSync(entry)) throw new Error("Studio not built: run `npm run build` in " + STUDIO);
  return entry;
}

/** The packaged CLI runs as Node inside Electron, so clear its mode flag before starting the renderer. */
function rendererCommand() {
  const entry = requireBuild();
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: "", ELECTRON_ENABLE_LOGGING: "" };
  if (entry === CHROME_RENDERER) return { executable: process.execPath, entry, env };
  try {
    const executable = fs.existsSync(PACKAGED) ? PACKAGED : require(path.join(STUDIO, "node_modules", "electron"));
    return { executable, entry, env };
  } catch { throw new Error("The comparison renderer is missing in " + STUDIO); }
}

/** An invalid explicit path must fail even when a different browser already serves the queue. */
function checkBrowserOverride() {
  if (wantsElectron() || process.env.GM_CHROME === undefined) return;
  const { findBrowser, NO_BROWSER } = require(requireBuild());
  if (!findBrowser()) throw Object.assign(new Error(NO_BROWSER), { exitCode: 2 });
}

// Unix queues keep their well-known /tmp location, including when macOS sets TMPDIR per login.
const queueTemp = () => process.platform === "win32" ? os.tmpdir() : "/tmp";
const userSuffix = () => process.getuid?.() ?? 0;

// Resolve symlinks even when the requested queue has yet to be created.
function canonicalPath(p) {
  try { return fs.realpathSync(p); }
  catch (error) {
    const parent = path.dirname(p);
    if (error.code !== "ENOENT" || parent === p) throw error;
    return path.join(canonicalPath(parent), path.basename(p));
  }
}

function queuePaths() {
  const uid = userSuffix();
  // Keep source comparison daemons separate from the default Chrome queue.
  const comparison = process.env.GM_RENDERER === "electron" && !fs.existsSync(PACKAGED) ? "electron-" : "";
  const defaultQueue = path.join(queueTemp(), `dm-headless-${comparison}${uid}`, "queue");
  let queue = path.resolve(process.env.GM_RENDER_QUEUE || defaultQueue);
  const appQueues = [path.join(queueTemp(), `design-machine-${uid}`, "queue")];
  if (process.env.GM_SHARED_DIR) appQueues.push(path.resolve(process.env.GM_SHARED_DIR, "queue"));
  // App agents may inherit an old queue override. Also guard against aliases to either desktop queue.
  const isWorkspaceQueue = (p) => path.basename(p) === "queue" && path.basename(path.dirname(p)) === ".studio";
  const isAppQueue = (p) => appQueues.some((q) => p === canonicalPath(q)) ||
    isWorkspaceQueue(p) || path.basename(p) === "queue" && fs.existsSync(path.join(path.dirname(p), "app-alive"));
  const resolved = canonicalPath(queue);
  if (isWorkspaceQueue(queue) || isAppQueue(resolved)) {
    queue = defaultQueue;
    if (isAppQueue(canonicalPath(queue))) throw new Error("The default headless queue points to a desktop queue");
  } else if (queue !== defaultQueue) {
    // Use the target for overrides so aliases share a daemon and startup lock.
    queue = resolved;
  }
  // Distinct explicitly named queues can share a parent without sharing their heartbeat or lock.
  const prefix = path.basename(queue) === "queue" ? "" : path.basename(queue) + "-";
  const alongside = (file) => path.join(path.dirname(queue), prefix + file);
  return { queue, heartbeat: alongside("render-alive"), lock: alongside("render-starting") };
}

/** A fresh heartbeat from a live process is the readiness signal for a queue. */
function daemonPid({ heartbeat }) {
  try {
    if (Date.now() - fs.statSync(heartbeat).mtimeMs >= 6000) return null;
    const pid = Number(fs.readFileSync(heartbeat, "utf8"));
    if (!Number.isSafeInteger(pid) || pid <= 0) return null;
    try { process.kill(pid, 0); }
    catch (error) {
      // A sandbox can read the heartbeat even when it cannot signal the daemon.
      if (error.code !== "EPERM") return null;
    }
    return pid;
  } catch { return null; }
}

async function startDaemon(paths, cwd) {
  checkBrowserOverride();
  const existing = daemonPid(paths);
  if (existing) return { pid: existing, already: true };
  const idle = Number(process.env.GM_DAEMON_IDLE_S ?? "600");
  if (!(idle > 0 && Number.isFinite(idle * 1000))) throw new Error("GM_DAEMON_IDLE_S must be a positive number of seconds");
  const { executable, entry, env } = rendererCommand();
  fs.mkdirSync(path.dirname(paths.queue), { recursive: true, mode: 0o700 });

  // Keep concurrent cold clients behind one launcher while the renderer starts. Recover an abandoned startup lock.
  // Starting Chrome and opening the render page can take over 15 s on a busy machine.
  const startupMs = 30_000;
  const waitUntil = Date.now() + startupMs + 2000;
  for (;;) {
    try {
      fs.mkdirSync(paths.lock, { mode: 0o700 });
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      const pid = daemonPid(paths);
      if (pid) return { pid, already: true };
      try {
        if (Date.now() - fs.statSync(paths.lock).mtimeMs > startupMs + 1000) fs.rmdirSync(paths.lock);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      if (Date.now() >= waitUntil) throw new Error("Timed out waiting for the render daemon startup lock");
      await delay(50);
    }
  }

  let child, ready = false;
  try {
    const pid = daemonPid(paths);
    if (pid) return { pid, already: true };
    child = spawn(executable, [entry, "--queue", paths.queue, paths.heartbeat, String(idle)], {
      cwd, detached: true, windowsHide: true, stdio: ["ignore", "ignore", "pipe"], env,
    });
    // Read startup errors until the daemon publishes its heartbeat. Close the pipe once it is warm.
    let failure, diagnostics = "";
    child.stderr.setEncoding("utf8").on("data", (chunk) => { diagnostics = (diagnostics + chunk).slice(-8192); });
    child.once("error", (error) => { failure = error.message; });
    child.once("close", (code, signal) => { failure = `The renderer exited with ${signal || code}`; });
    child.unref();
    const readyUntil = Date.now() + startupMs;
    while (Date.now() < readyUntil) {
      if (failure) {
        const detail = diagnostics.trim();
        if (entry === CHROME_RENDERER && detail === require(entry).NO_BROWSER) throw new Error(detail);
        throw startupError(`Could not start the render daemon: ${failure}.${detail ? "\n" + detail : ""}`);
      }
      if (daemonPid(paths) === child.pid) {
        ready = true;
        return { pid: child.pid };
      }
      await delay(50);
    }
    throw startupError("Timed out waiting for the render daemon heartbeat.");
  } finally {
    if (child && !ready) child.kill();
    child?.stderr?.destroy();
    fs.rmdirSync(paths.lock);
  }
}

/** Wait for a daemon to release its heartbeat so a subsequent start can safely replace it. */
async function stopDaemon(paths) {
  const pid = daemonPid(paths);
  if (!pid) return;
  try {
    // Node on Windows implements SIGTERM as a forced kill. Let the daemon release its Chrome profile itself.
    if (process.platform === "win32" && !wantsElectron()) {
      fs.writeFileSync(paths.heartbeat + ".stop", String(pid), { mode: 0o600 });
    } else process.kill(pid, "SIGTERM");
  }
  catch (error) { if (error.code !== "ESRCH") throw error; }
  const stopUntil = Date.now() + 15_000;
  while (daemonPid(paths) === pid) {
    if (Date.now() >= stopUntil) throw new Error("Timed out waiting for the render daemon to stop");
    await delay(50);
  }
}

async function daemon() {
  if (args.length !== 1 || !["--start", "--stop", "--status"].includes(args[0])) {
    throw new Error("usage: graphic daemon --start|--stop|--status");
  }
  const paths = queuePaths();
  const { queue } = paths;
  if (args[0] === "--start") {
    console.log(JSON.stringify({ ok: true, queue, running: true, ...await startDaemon(paths) }));
    return;
  }
  if (args[0] === "--stop") await stopDaemon(paths);
  const running = daemonPid(paths);
  console.log(JSON.stringify({ ok: true, queue, running: running !== null, pid: running }));
}

/** Start the two standalone services explicitly. The helper stays available if the renderer idles out. */
async function start() {
  if (args.length) die("usage: graphic start");
  const { state, already } = await sheetBundle().ensureServe(__filename, studioVersion());
  const renderer = await startDaemon(queuePaths());
  console.log(JSON.stringify({
    ok: true, renderer: { pid: renderer.pid, already: renderer.already ?? false },
    sheets: { url: state.url, already },
  }));
}

async function stop() {
  if (args.length) die("usage: graphic stop");
  // Stop accepting helper requests before checking for a renderer that needs to be stopped.
  await sheetBundle().stopServe();
  await stopDaemon(queuePaths());
  console.log(JSON.stringify({ ok: true }));
}

// This deadline covers the transport in case the renderer fails to deliver its own timeout reply.
function missingRenderReply(timeoutMs) {
  const error = new Error(`The renderer did not reply within ${(timeoutMs + RENDER_GRACE_MS) / 1000} s.`);
  error.exitCode = 3;
  return error;
}

async function submitRender(job, queue, { rendererStopped, unclaimedMs = Infinity, unclaimedError, timing }) {
  const id = `${Date.now()}-${process.pid}`;
  const jobPath = path.join(queue, id + ".job.json");
  const stagedJob = path.join(queue, id + ".job.tmp");
  const outPath = path.join(queue, id + ".out.json");
  let submittedAt, claimedAt;
  try {
    // A watching renderer can read the job as soon as it appears.
    fs.writeFileSync(stagedJob, JSON.stringify(job));
    fs.renameSync(stagedJob, jobPath);
    submittedAt = performance.now();
    while (!fs.existsSync(outPath)) {
      if (job.expiresAt !== undefined && Date.now() >= job.expiresAt) {
        throw new Error("Timed out rendering the candidate sheet");
      }
      const now = performance.now();
      // The renderer moves the job out of this path as soon as it claims it.
      if (job.timeoutMs !== undefined && claimedAt === undefined && !fs.existsSync(jobPath)) claimedAt = now;
      const stopped = rendererStopped?.();
      if (claimedAt === undefined && (stopped || now - submittedAt >= unclaimedMs)) {
        // The unlink succeeds only for an unclaimed job. A claimed job must never be submitted twice.
        let removed = false;
        try { fs.unlinkSync(jobPath); removed = true; }
        catch (error) {
          if (error.code !== "ENOENT") throw error;
          claimedAt = now;
        }
        if (removed) {
          if (!stopped && unclaimedError) throw new Error(unclaimedError);
          return null;
        }
      }
      if (stopped) {
        if (fs.existsSync(outPath)) break;
        throw new Error("Render daemon stopped while processing the job");
      }
      if (job.timeoutMs !== undefined && claimedAt !== undefined && now - claimedAt >= job.timeoutMs + RENDER_GRACE_MS) {
        if (fs.existsSync(outPath)) break;
        throw missingRenderReply(job.timeoutMs);
      }
      await delay(25);
    }
    const out = JSON.parse(fs.readFileSync(outPath, "utf8"));
    fs.rmSync(outPath);
    return out;
  } finally {
    if (timing && submittedAt !== undefined) timing.waitedMs += (claimedAt ?? performance.now()) - submittedAt;
    fs.rmSync(stagedJob, { force: true });
    fs.rmSync(jobPath, { force: true });
    if (job.expiresAt !== undefined) fs.rmSync(outPath, { force: true });
  }
}

/** Ask the live helper before starting the renderer inside the agent's sandbox. */
async function ensureDaemon(paths) {
  if (daemonPid(paths)) return;
  const request = fs.existsSync(SHEET) && sheetBundle().askForRenderer(paths.queue, studioVersion());
  if (request) {
    try {
      const until = performance.now() + 15_000;
      while (performance.now() < until) {
        if (daemonPid(paths)) return;
        await delay(50);
      }
    } finally {
      // Withdraw any request still waiting when the client finishes or falls back to a direct launch.
      try { fs.rmSync(request, { force: true }); } catch {}
    }
  }
  await startDaemon(paths);
}

async function queueRender(job, paths, timing) {
  // Retry once if the daemon goes away before claiming the job, including at the idle boundary.
  for (let attempt = 0; attempt < 2; attempt++) {
    const startupAt = performance.now();
    try { await ensureDaemon(paths); }
    finally { timing.waitedMs += performance.now() - startupAt; }
    const out = await submitRender(job, paths.queue, {
      rendererStopped: () => !daemonPid(paths), unclaimedMs: 100_000, timing,
      unclaimedError: "The renderer is busy or stuck. Run `graphic daemon --stop` and then render again to restart it.",
    });
    if (out) return out;
  }
  throw new Error("The render daemon stopped before claiming the job");
}

async function render(dir, mode, desktop, pingField) {
  const startedAt = performance.now();
  const timing = { waitedMs: 0 };
  const usage = `usage: graphic ${mode} <piece-dir> [--seed N] [--variants N] [--set id=value ...] [--as NAME] [--preview WIDTH] [--frame N] [--crop x,y,w,h] [--timeout SECONDS]`;
  if (!dir || dir.startsWith("-")) die(usage);
  // Check presence separately because a missing flag value also comes back as undefined.
  let timeoutMs;
  if (args.includes("--timeout")) {
    timeoutMs = Number(flag("timeout")) * 1000;
    if (!(timeoutMs > 0 && Number.isFinite(timeoutMs))) die(usage);
  }
  const seedFlag = flag("seed");
  const variants = parseInt(flag("variants", "0"), 10);
  const values = {};
  for (;;) {
    const s = flag("set");
    if (s === undefined) break;
    const k = s.indexOf("=");
    const raw = s.slice(k + 1);
    let v = raw;
    try { v = JSON.parse(raw); } catch {}
    values[s.slice(0, k)] = v;
  }
  const as = flag("as");
  const pv = flag("preview");
  const preview = pv ? parseInt(pv, 10) : undefined;
  const fr = flag("frame");
  const frame = fr !== undefined ? parseInt(fr, 10) : undefined;
  const cr = flag("crop");
  const crop = cr ? cr.split(",").map(Number) : undefined;
  if (crop && (crop.length !== 4 || crop.some((v) => !Number.isFinite(v)))) die("--crop takes x,y,w,h in px, for example --crop 0,0,600,400");
  let out;
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(dir, "piece.json"), "utf8"));
    const base = seedFlag !== undefined ? parseInt(seedFlag, 10) : meta.seed ?? 1;
    const seeds = variants > 1 ? Array.from({ length: variants }, (_, i) => base + i) : [base];
    // An explicit GIF frame renders as a still, unless the job also requests multiple seeds.
    timeoutMs ??= seeds.length > 1 || (meta.format === "gif" && frame === undefined) ? 100_000 : 45_000;
    const job = { dir: path.resolve(dir), seeds, values, mode, as, preview, frame, crop, timeoutMs };
    out = await runRender(job, desktop, timing);
    // The renderer serializes its write errors as text. Recognize Node's error for files in this piece's out folder.
    const match = /^(EPERM|EACCES|EROFS): [^\n]+?, (mkdir|open) '(.+)'$/.exec(out.summary.error ?? "");
    const outputDir = path.join(job.dir, "out");
    if (match && (match[3] === outputDir || match[3].startsWith(outputDir + path.sep))) {
      out.summary.error = writeHint(match[2] === "mkdir" ? match[3] : path.dirname(match[3]));
      out.code = 1;
    }
  } catch (error) {
    out = { summary: failureReply(error), code: error.exitCode ?? 1 };
  }
  if (out.log?.length) process.stderr.write(squash(out.log).join("\n") + "\n");
  // Use the client's wall time even when the renderer measured a shorter time before it stopped.
  const { ok, ...summary } = out.summary;
  delete summary.seconds;
  const seconds = ((performance.now() - startedAt) / 1000).toFixed(1);
  const waited = timing.waitedMs > 2000 ? `,\n "waited": ${(timing.waitedMs / 1000).toFixed(1)}` : "";
  const json = JSON.stringify({ ok, ...summary, ...pingField }, null, 1);
  // Keep timing numeric in JSON while preserving the decimal digit at whole seconds.
  process.stdout.write(json.replace(/\n "ok": (?:true|false)/, `$&,\n "seconds": ${seconds}${waited}`) + "\n");
  process.exitCode = out.code;
}

/** Share the queue and one-shot transports with contact sheets. */
async function runRender(job, desktop, timing) {
  // Both commands and all render flags go through the same job format and renderer.
  if (desktop) {
    // Only the app's separate launcher can submit to its queue. Preserve the old unclaimed-job fallback.
    const queue = process.env.GM_RENDER_QUEUE;
    if (queue && fs.existsSync(queue)) {
      const out = await submitRender(job, queue, { unclaimedMs: 8000, timing });
      if (out) return out;
    }
  } else if (process.env.GM_NO_DAEMON !== "1") {
    const paths = queuePaths();
    checkBrowserOverride();
    if (job.expiresAt === undefined) return queueRender(job, paths, timing);
    // An optional sheet uses an already-running daemon. A cold daemon startup has its own longer budget.
    if (daemonPid(paths)) {
      const out = await submitRender(job, paths.queue, { rendererStopped: () => !daemonPid(paths) });
      if (out) return out;
    }
  }
  return oneShot(job);
}

async function oneShot(job) {
  const { executable, entry, env } = rendererCommand();
  // The job and browser profile belong to this invocation and are removed together.
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "gm-headless-"));
  const jobFile = path.join(temporary, "job.json");
  let result;
  try {
    fs.writeFileSync(jobFile, JSON.stringify(job), { mode: 0o600 });
    const timeout = job.expiresAt === undefined ? Math.ceil(job.timeoutMs + RENDER_GRACE_MS) : job.expiresAt - Date.now();
    if (timeout <= 0) throw new Error("Timed out rendering the candidate sheet");
    // Asynchronous I/O lets the optional weekly ping proceed while the child renders.
    result = await new Promise((resolve) => {
      execFile(executable, [entry, "--headless", jobFile], {
        encoding: "utf8", env: { ...env, GM_HEADLESS_PROFILE: path.join(temporary, "profile") },
        maxBuffer: 64 * 1024 * 1024, timeout: Math.min(timeout, 2_147_483_647),
        killSignal: entry === MAIN ? "SIGKILL" : "SIGTERM", windowsHide: true,
      }, (error, stdout, stderr) => resolve({ error, stdout, stderr }));
    });
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 3 });
  }
  const { error, stdout, stderr } = result;
  const log = stderr.split("\n").filter((line) => /^\[(log|info|warn|error)\]/.test(line));
  if (error?.killed && error.code !== "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
    if (job.expiresAt !== undefined) throw new Error("Timed out rendering the candidate sheet");
    throw missingRenderReply(job.timeoutMs);
  }
  if (error && (!Number.isInteger(error.code) || !stdout.trim())) {
    throw startupError(`The renderer exited with ${error.signal || error.code || error.message}.`);
  }
  return { summary: JSON.parse(stdout), code: error?.code ?? 0, log };
}

/** Try the configured file, an existing workspace, then a private temp folder. */
function appendReport(line) {
  const workspace = path.join(os.homedir(), "DesignMachine");
  const temporary = path.join(os.tmpdir(), `design-machine-${userSuffix()}`);
  const candidates = [
    { file: process.env.GM_REPORTS },
    { file: path.join(workspace, "reports.jsonl"), existingDir: workspace },
    { file: path.join(temporary, "reports.jsonl"), createDir: temporary },
  ];
  for (const { file, existingDir, createDir } of candidates) {
    if (file === undefined) continue;
    try {
      if (existingDir) {
        if (!fs.statSync(existingDir, { throwIfNoEntry: false })?.isDirectory()) continue;
        fs.accessSync(existingDir, fs.constants.W_OK);
      }
      if (createDir) fs.mkdirSync(createDir, { recursive: true, mode: 0o700 });
      const destination = path.resolve(file);
      fs.appendFileSync(destination, line, { mode: 0o600 });
      return destination;
    } catch (error) {
      // A denied workspace write is common in agent sandboxes. Try the next location.
      if (createDir || !["EPERM", "EACCES", "EROFS"].includes(error.code)) throw error;
    }
  }
}

function report() {
  const usage = 'usage: graphic report "<what went wrong>" [--piece <dir>]';
  const message = args.shift();
  if (!message?.trim() || message === "--piece" || message === "--help") die(usage);
  const pieceFlag = flag("piece", null);
  if (pieceFlag === undefined || pieceFlag === "" || args.length) throw new Error(usage);
  const entry = {
    at: new Date().toISOString(), version: studioVersion(),
    message: Array.from(message).slice(0, 2000).join(""), cwd: process.cwd(),
  };
  if (pieceFlag !== null) {
    entry.piece = path.resolve(pieceFlag);
    // Keep only the timing and number of issues from the last saved check report.
    try {
      const { ms, checks } = JSON.parse(fs.readFileSync(path.join(entry.piece, "out", "check.json"), "utf8"));
      entry.last = { ms, problems: checks.filter((check) => check.status !== "pass").length };
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  console.log(JSON.stringify({ ok: true, report: appendReport(JSON.stringify(entry) + "\n") }));
}

// Starting palettes for a new piece, picked by the title's hash so new pieces do not all open on one pairing
// (agents tend to keep the template's colours). Each runs dark to light.
const START_PALETTES = ["teal-paper", "dusk", "dawn-field", "airbrush-scifi", "sand-ink", "electric", "tech-mono", "indigo-orange", "amber-crt"];
const startPalette = (title) => {
  let h = 0;
  for (const ch of String(title)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return START_PALETTES[h % START_PALETTES.length];
};

const TEMPLATE = `/*
 * piece.js — {{TITLE}}
 * Rendered by Design Machine (graphic render <dir>; a review sheet's Tweaks re-render it in the page).
 * g is the engine (see skills/design-machine/API.md); p holds the param values from piece.json "params".
 */
export default async function piece(g, p) {
  const { ctx, w, h } = g;
  // A starting palette only: choose one for the subject (graphic palettes lists them, FUNDAMENTALS.md says how).
  const pal = g.palettes["{{PALETTE}}"].colors;

  // Ground: a vertical gradient from the darkest two colours; the title takes the lightest.
  g.gen.sky([pal[0], pal[1]]);

  // Title, set on the safe area's left edge.
  g.text("title", "{{TITLE}}", {
    x: g.safe.x, y: g.safe.y, w: g.safe.w * 0.8,
    font: "Geist", weight: 600, fit: { min: 40, max: h * 0.18 }, h: h * 0.4,
    leading: 1.0, tracking: -0.03, color: pal[pal.length - 1],
    why: "The title leads; it sits on the margin so the eye starts here.",
  });
}
`;

function create(dir) {
  // A first argument starting with "-" is a flag, not a folder (`graphic new --help` once made a folder named --help).
  if (!dir || dir.startsWith("-")) die("usage: graphic new <dir> [--preset NAME | --size WxH] [--title TEXT] [--gif [--frames N --fps N]] [--tags a,b]\n" +
    "presets: " + Object.keys(PRESETS).join(", ") + " (graphic presets lists their sizes)");
  const preset = flag("preset");
  const sizeFlag = flag("size");
  let size = [1080, 1350];
  if (preset) { if (!PRESETS[preset]) die("unknown preset; see `graphic presets`"); size = PRESETS[preset].slice(0, 2); }
  if (sizeFlag) size = sizeFlag.split("x").map((n) => parseInt(n, 10));
  const title = flag("title", path.basename(path.resolve(dir)));
  const gif = bool("gif");
  const tags = (flag("tags", "") || "").split(",").filter(Boolean);
  if (preset) tags.unshift(preset);
  // Social formats get a 6% margin (feeds crop and overlay their edges); thumbnails and art keep 5%.
  const margin = ["x", "og", "square", "portrait", "story", "header"].includes(preset) ? 0.06 : 0.05;
  const meta = {
    title, size, format: gif ? "gif" : "png", seed: 1, rng: 2, margin, params: [], tags, created: new Date().toISOString(),
  };
  // Default GIF: 50 frames at 12.5 fps, a 4 s loop with 80 ms delays (FUNDAMENTALS: 3 to 6 s, 40 or 80 ms).
  if (gif) { meta.frames = parseInt(flag("frames", "50"), 10); meta.fps = parseFloat(flag("fps", "12.5")); }
  fs.mkdirSync(path.join(dir, "assets"), { recursive: true });
  if (fs.existsSync(path.join(dir, "piece.json"))) die(dir + " already has a piece.json");
  fs.writeFileSync(path.join(dir, "piece.json"), JSON.stringify(meta, null, 2) + "\n");
  fs.writeFileSync(path.join(dir, "piece.js"), TEMPLATE.replaceAll("{{TITLE}}", title.replace(/"/g, '\\"')).replace("{{PALETTE}}", startPalette(title)));
  console.log(JSON.stringify({ ok: true, piece: path.resolve(dir), size, format: meta.format }));
}

/** Read the link itself so a broken link can still be replaced or removed. */
function skillTarget(link) {
  try {
    return path.resolve(path.dirname(link), fs.readlinkSync(link));
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "EINVAL") return null;
    throw error;
  }
}

/** A removal accepts a named Design Machine skill, or a broken link to a former skill folder. */
function isDesignMachineSkill(target) {
  const info = fs.statSync(target, { throwIfNoEntry: false });
  // Broken links from both the original checkout layout and the plugin layout can be removed.
  if (!info) return target.endsWith(path.sep + "skill") || target.endsWith(path.join(path.sep, "skills", "design-machine"));
  if (!info.isDirectory()) return false;
  let md;
  try { md = fs.readFileSync(path.join(target, "SKILL.md"), "utf8"); }
  catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
  const fields = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(md)?.[1];
  return /^name:[ \t]*(?:design-machine|"design-machine"|'design-machine')[ \t]*\r?$/m.test(fields ?? "");
}

/** Manage both agents' links independently so a real file in one location cannot block the other. */
function skill() {
  if (args.length && (args.length !== 1 || !["--install", "--remove"].includes(args[0]))) {
    die("usage: graphic skill [--install | --remove]");
  }
  const target = fs.realpathSync(SKILL_DIR);
  const links = [".claude", ".agents"].map((agent) => {
    const link = path.join(os.homedir(), agent, "skills", "design-machine");
    try {
      if (args[0] === "--install") {
        fs.mkdirSync(path.dirname(link), { recursive: true });
        const existing = fs.lstatSync(link, { throwIfNoEntry: false });
        if (existing && !existing.isSymbolicLink()) {
          throw new Error(`${link} already exists. Move it away and try again.`);
        }
        if (existing) fs.unlinkSync(link);
        fs.symlinkSync(target, link);
      } else if (args[0] === "--remove") {
        const previous = skillTarget(link);
        if (previous && isDesignMachineSkill(previous)) fs.unlinkSync(link);
      }
      const linked = skillTarget(link);
      return { path: link, here: linked !== null && canonicalPath(linked) === target };
    } catch (error) {
      return { path: link, here: false, error: error.message };
    }
  });
  const errors = links.flatMap((link) => link.error ? [link.error] : []);
  console.log(JSON.stringify({ ok: !errors.length, links, ...(errors.length ? { error: errors.join(" ") } : {}) }));
  if (errors.length) process.exitCode = 1;
}

/** Load the review commands that build.mjs bundles from src/sheet/cli.ts. */
function sheetBundle() {
  if (!fs.existsSync(SHEET)) die("Studio not built: run `npm run build` in " + STUDIO);
  return require(SHEET);
}

/** Load the Node image bundle and print a JSON error even when the checkout still needs a build. */
async function image(desktop) {
  let result;
  try {
    const bundle = path.join(STUDIO, "dist", "images.js");
    if (!fs.existsSync(bundle)) throw new Error("Studio not built: run `npm run build` in " + STUDIO);
    const command = require(bundle);
    if (args.length === 1 && args[0] === "--help") {
      console.log(command.IMAGE_USAGE);
      return;
    }
    result = await command.image(args, async (dir, expiresAt) => {
      // Consume the renderer reply here so image stdout remains a single JSON summary.
      const { summary, code } = await runRender({ dir, mode: "render", expiresAt }, desktop);
      if (code !== 0 || !summary.ok) throw new Error(summary.error || "Could not render the candidate sheet");
    });
  } catch (error) {
    result = { ok: false, error: error instanceof Error ? error.message : String(error), tried: [] };
  }
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}

async function dispatch(desktop, pingField) {
  switch (cmd) {
    case "new": create(args.shift()); break;
    case "round": return sheetBundle().round(args, __filename, studioVersion(), pingField);
    case "comments": return sheetBundle().comments(args);
    case "serve": {
      const paths = queuePaths();
      // The helper anchors itself in the inbox. The renderer still starts from the original working directory.
      const cwd = process.cwd();
      return sheetBundle().serve(args, paths.queue, studioVersion(), () => startDaemon(paths, cwd));
    }
    case "migrate": return sheetBundle().migrate(args);
    case "render":
    case "check": return render(args.shift(), cmd, desktop, pingField);
    case "daemon": return daemon();
    case "start": return start();
    case "stop": return stop();
    case "skill": return skill();
    case "image": return image(desktop);
    case "report": report(); break;
    case "ping":
      if (args.length !== 1 || !["on", "off", "status"].includes(args[0])) die("usage: graphic ping on|off|status");
      console.log(JSON.stringify(await ping.answer(args[0])));
      break;
    case "--version":
      console.log(`design-machine ${studioVersion()} (headless edition)`);
      break;
    case "fonts": {
      const list = JSON.parse(fs.readFileSync(path.join(STUDIO, "fonts", "fonts.json"), "utf8"));
      for (const f of list) console.log(`${f.family.padEnd(24)} weight ${f.weight.padEnd(8)} ${f.style}`);
      break;
    }
    case "presets":
      for (const [k, [w, h, d]] of Object.entries(PRESETS)) console.log(`${k.padEnd(10)} ${w}x${h}  ${d}`);
      break;
    case "palettes": {
      // build.mjs writes dist/palettes.json from src/engine/color.ts, so the packaged app needs no sources.
      const list = JSON.parse(fs.readFileSync(path.join(STUDIO, "dist", "palettes.json"), "utf8"));
      for (const [name, v] of Object.entries(list)) console.log(`${name.padEnd(16)} ${JSON.stringify(v.colors)}  ${v.note}`);
      break;
    }
    case "api": process.stdout.write(fs.readFileSync(path.join(SKILL_DIR, "API.md"), "utf8")); break;
    case undefined:
    case "help":
    case "-h":
    case "--help":
      // Reuse the header so the command list and its usage stay in sync.
      process.stdout.write(fs.readFileSync(__filename, "utf8").split("*/")[0].replace(/^\/\*\n/, "").replace(/^ \* ?/gm, "") + "\n");
      break;
    default: die(`Unknown command ${cmd}. Run ${launcherPath()} --help for the command list.`);
  }
}

/** Both the shell launcher and the desktop launcher enter through the same error handler. */
async function run(desktop = false) {
  let pingField = {};
  try {
    if (["render", "check", "round"].includes(cmd)) pingField = ping.activity(studioVersion);
    await dispatch(desktop, pingField);
  } catch (error) {
    console.log(JSON.stringify({ ...failureReply(error), ...pingField }));
    process.exitCode = 1;
  }
}

if (require.main === module) run();
else module.exports = run;
