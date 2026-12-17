/*
 * cli.ts — the review commands and standalone helper for `graphic start`, `stop` and `render`.
 *
 * build.mjs bundles this file to dist/sheet.js (CommonJS, plain Node) for bin/graphic.js. The review files
 * are made by round.ts, and server.ts serves them over HTTP.
 *
 *   graphic round <piece-dir> [sheet.html] [--to app|claude|artifact|connector|browser] [--out <dir>]
 *                                            show a round where the person is:
 *                                            claude   under Claude Code (CLAUDECODE=1) when the app did not start
 *                                                     the agent: a folder for a Claude artifact (artifact.ts) and
 *                                                     what to publish; nothing goes into the piece's rounds/.
 *                                                     The steps fit the Artifact tool, or the claude-artifacts
 *                                                     connector in the Claude desktop app; `artifact` and
 *                                                     `connector` choose one of the two
 *                                            app      snapshot into rounds/<nn>/ and show it on the app's stage
 *                                                     when the app is open (a show request in
 *                                                     /tmp/design-machine-<uid>/show/), otherwise as browser
 *                                            browser  snapshot into rounds/<nn>/ and open a browser tab, starting
 *                                                     `graphic serve` first if none is running
 *   graphic comments <piece-dir>             the latest round's comments and tweaks, as JSON
 *   graphic start | stop                     manage the standalone sheet server and render daemon
 *   graphic serve [--port N]                 the sheet server for browser tabs; stops after 8 idle hours
 *   graphic migrate [--yes | --undo <manifest>]   file the old flat pieces/ into folders (migrate.ts); without
 *                                            --yes it only prints the plan
 *
 * GM_NO_OPEN=1 leaves the browser closed (tests), GM_NO_APP=1 ignores an open app (paths.ts appState).
 */

import * as fs from "fs";
import * as path from "path";
import { randomUUID } from "crypto";
import { spawn, execFile } from "child_process";
import { makeRound, commentsReport } from "./round";
import { artifactRound } from "./artifact";
import { planMigration, describePlan, runMigration, undoMigration } from "./migrate";
import { startSheetServer, sheetUrl } from "./server";
import { appState, askDir, readState, serveStateFile, sharedDir, showDir, workspaceRoot, ServerState } from "./paths";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Use a live process and its state file when the sandbox blocks a loopback ping. */
async function answers(s: ServerState | null): Promise<boolean> {
  if (!s) return false;
  try {
    const r = await fetch(s.url + "/_/ping", { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch (error) {
    const failure = error as NodeJS.ErrnoException & { cause?: NodeJS.ErrnoException };
    return (failure.code === "EPERM" || failure.cause?.code === "EPERM") && readState(serveStateFile())?.pid === s.pid;
  }
}

/** Mark a launch failure so the main CLI can include the user's launcher in its retry instructions. */
function startupError(detail: string) {
  return Object.assign(new Error(detail), { code: "GM_STARTUP" });
}

/** Ask a live helper to exit and wait until it has taken down its state file. */
async function stopServer(s: ServerState): Promise<boolean> {
  try { process.kill(s.pid, "SIGTERM"); }
  catch (error: any) {
    if (error.code === "EPERM") return false;
    if (error.code === "ESRCH") return true;
    throw error;
  }
  const until = Date.now() + 20_000;
  while (readState(serveStateFile())?.pid === s.pid) {
    if (Date.now() >= until) throw new Error("The sheet server did not stop. Run `graphic stop` again after it exits.");
    await sleep(50);
  }
  return true;
}

export async function stopServe() {
  const s = readState(serveStateFile());
  if (s && !await stopServer(s)) throw Object.assign(new Error("Cannot stop the sheet server from this sandbox."), { code: "EPERM" });
}

/** Serialize cold starts and version changes for clients sharing the same state file. */
export async function ensureServe(graphicJs: string, version: string) {
  const current = readState(serveStateFile());
  if (current?.version === version && await answers(current)) return { state: current, already: true };
  const lock = path.join(sharedDir(), "sheet-starting");
  fs.mkdirSync(sharedDir(), { recursive: true, mode: 0o700 });
  const until = Date.now() + 30_000;
  for (;;) {
    try { fs.mkdirSync(lock, { mode: 0o700 }); break; }
    catch (error: any) {
      if (error.code !== "EEXIST") throw error;
      // A crashed launcher may leave a lock. Allow a full stop and restart before recovering it.
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 28_000) fs.rmdirSync(lock); }
      catch (error: any) { if (error.code !== "ENOENT") throw error; }
      if (Date.now() >= until) throw startupError("Timed out waiting for the sheet server startup lock.");
      await sleep(50);
    }
  }
  let child, ready = false;
  try {
    const have = readState(serveStateFile());
    if (have) {
      const good = await answers(have);
      if (good && have.version === version) return { state: have, already: true };
      if (!await stopServer(have)) {
        if (good) return { state: have, already: true };
        throw startupError("The existing sheet server did not answer and could not be stopped.");
      }
    }
    let failure = "";
    child = spawn(process.execPath, [graphicJs, "serve"], {
      detached: true, stdio: "ignore", env: { ...process.env, GM_SERVE_CHILD: "1" },
    });
    child.once("error", (error) => { failure = error.message; });
    child.once("exit", (code, signal) => { failure = `The sheet server exited with ${signal || code}.`; });
    child.unref();
    const readyUntil = Date.now() + 5000;
    while (Date.now() < readyUntil) {
      if (failure) throw startupError(failure);
      const s = readState(serveStateFile());
      if (s && s.pid === child.pid && await answers(s)) {
        ready = true;
        return { state: s, already: false };
      }
      await sleep(100);
    }
    throw startupError("Timed out waiting for the sheet server.");
  } finally {
    if (child && !ready) child.kill();
    fs.rmdirSync(lock);
  }
}

type HelperRequest = { do: "renderer" } | { do: "open"; url: string };

/** Publish an entire request at once so the helper can read it on the first poll. */
function askHelper(request: HelperRequest): string {
  const dir = askDir();
  if (!fs.lstatSync(dir).isDirectory()) throw new Error(`Expected a request folder at ${dir}.`);
  const file = path.join(dir, randomUUID() + ".json");
  const temp = file + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(request), { flag: "wx", mode: 0o600 });
  try { fs.renameSync(temp, file); }
  finally { fs.rmSync(temp, { force: true }); }
  return file;
}

/** The helper may start only the renderer it was configured to serve. */
export function askForRenderer(queue: string, version: string): string | null {
  const helper = readState(serveStateFile());
  if (helper?.queue !== queue || helper.version !== version) return null;
  try { return askHelper({ do: "renderer" }); }
  catch { return null; } // Direct startup is still available when requests cannot be sent.
}

/**
 * Where a round goes when --to does not say. An agent the app started reviews on the app's stage: the app gives it
 * GM_APP_AGENT=1 (app.ts), and older apps set GM_WORKSPACE with a GM_RENDER_QUEUE that exists. Any other agent
 * running in Claude Code reviews in Claude, always, even while the app is open. Everything else (Codex in a
 * terminal, say) goes to the app when it is open and to a browser tab when it is not.
 */
function defaultPlace(): "app" | "claude" {
  const e = process.env;
  const appAgent = e.GM_APP_AGENT === "1" || (!!e.GM_WORKSPACE && !!e.GM_RENDER_QUEUE && fs.existsSync(e.GM_RENDER_QUEUE));
  return !appAgent && e.CLAUDECODE === "1" ? "claude" : "app";
}

/**
 * The Claude session's scratchpad, a folder its Artifact tool may publish from:
 * /private/tmp/claude-<uid>/<project>/<CLAUDE_CODE_SESSION_ID>/scratchpad (Claude Code's own layout).
 */
function claudeScratchpad(): string | null {
  const sid = process.env.CLAUDE_CODE_SESSION_ID;
  if (!sid) return null;
  // Unix Claude sessions use UID-based names. Windows callers can supply their scratchpad with --out.
  for (const tmp of process.platform === "win32" ? [] : ["/private/tmp", "/tmp"]) {
    const root = path.join(tmp, `claude-${process.getuid?.() ?? 0}`);
    let projects: string[] = [];
    try { projects = fs.readdirSync(root); } catch { continue; }
    for (const p of projects) {
      const session = path.join(root, p, sid);
      if (fs.existsSync(session)) {
        fs.mkdirSync(path.join(session, "scratchpad"), { recursive: true });
        return path.join(session, "scratchpad");
      }
    }
  }
  return null;
}

/** A value flag: removes `--name value` from args and returns the value. */
function take(args: string[], name: string): string | undefined {
  const i = args.indexOf("--" + name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  if (!v || v.startsWith("--")) throw new Error(`--${name} needs a value`);
  args.splice(i, 2);
  return v;
}

export async function round(args: string[], graphicJs: string, version: string, extra = {}) {
  args = [...args];
  const to = take(args, "to") ?? defaultPlace();
  const out = take(args, "out");
  if (!["app", "claude", "artifact", "connector", "browser"].includes(to)) throw new Error("--to takes app, claude, artifact, connector or browser");
  const dir = args[0];
  if (!dir || dir.startsWith("-")) throw new Error("usage: graphic round <piece-dir> [sheet.html] [--to app|claude|browser] [--out <dir>]");
  const sheet = args[1] && !args[1].startsWith("-") ? args[1] : null;

  if (to !== "app" && to !== "browser") {
    // The Claude desktop app publishes through its claude-artifacts connector, Claude Code through its Artifact tool.
    const connector = to === "connector" || (to === "claude" && process.env.CLAUDE_CODE_ENTRYPOINT === "claude-desktop");
    // Find the folder first, so a missing one never leaves half a round behind.
    const base = out ?? claudeScratchpad();
    if (!base) throw new Error("No Claude scratchpad found for this session. Run again with --out <a folder in your scratchpad or working directory>.");
    const r = artifactRound(dir, sheet, base, path.resolve(__dirname, ".."));
    const description = "Design Machine review sheet: mark, comment on and tweak each design.";
    const handOver = "Give the person the link, ask for comments in one line, and end the message there.";
    const steps = connector ? {
      // The connector takes each file's own path, has no description, and sets the database in a call of its own.
      // `mode` only means something for an artifact that exists, so the first round goes without it.
      publish: {
        title: r.title, icon: "palette", ...(r.n > 1 ? { mode: "replace" } : {}),
        files: ["index.html", ...r.files].map((f) => ({ as: f, path: path.join(r.dir, f) })),
      },
      next: "Publish it with the claude-artifacts tool publish_files, passing `publish` as given" + (r.n > 1
        ? " plus the artifact's slug and base_version, so the link stays the same; this round's files replace the last round's. " +
          "If this piece has no artifact yet, leave out `mode`, slug and base_version, and afterwards call "
        : ". Then call ") + "declare_capabilities with {\"db\": {}}, which is what saves comments. " +
        `${handOver} When they reply, read ` +
        `the comments with db_list: the slug, and collection "${r.collection}" (one document per design they marked, wrote ` +
        "on or tweaked). If your tool is called Artifact, run this again with --to artifact. With neither, use --to browser.",
    } : {
      publish: {
        file_path: path.join(r.dir, "index.html"), root: r.dir, files: r.files.map((f) => ({ path: f })),
        capabilities: { db: {} }, icon: "palette", description,
      },
      next: "Publish it with the Artifact tool, passing `publish` as given; the same file_path every round keeps one link. " +
        `${handOver} When they reply, read the comments with ArtifactData: action "list" on that artifact's url, collection ` +
        `"${r.collection}" (one document per design they marked, wrote on or tweaked). If your tool is called publish_files, ` +
        "run this again with --to connector. With neither, use --to browser.",
    };
    print({ ok: true, round: r.n, where: "claude", ...steps, ...(r.note ? { note: r.note } : {}), artefacts: r.artefacts.map((a) => a.id), ...extra });
    return;
  }

  const app = to === "app" ? appState() : null;
  const abs = path.resolve(dir);
  const comments = `When they reply, run \`graphic comments ${shellPath(abs)}\`.`;
  // The app's stage shows only pieces in its own workspace; anything else opens in a browser tab.
  if (app && (abs === app.root || abs.startsWith(app.root + path.sep))) {
    // The app shows it on its stage beside the piece's chat (app.ts watches this folder) and deletes the request.
    const made = makeRound(dir, sheet);
    fs.mkdirSync(showDir(), { recursive: true });
    const req = path.join(showDir(), `${Date.now()}-${process.pid}.json`);
    fs.writeFileSync(req + ".tmp", JSON.stringify({ piece: path.resolve(dir), n: made.n }));
    fs.renameSync(req + ".tmp", req);
    const next = `It is on Design Machine's stage. Ask for comments in one line and end the message there. ${comments}`;
    print({ ok: true, round: made.n, where: "app", url: sheetUrl(app.url, made.dir), artefacts: made.round.artefacts.map((a) => a.id), next, ...extra });
    return;
  }
  // A failure to get a server must leave the piece's round number available for the retry.
  const { state: s } = await ensureServe(graphicJs, version);
  const made = makeRound(dir, sheet);
  const url = sheetUrl(s.url, made.dir);
  let opened = "";
  if (process.env.GM_NO_OPEN !== "1" && s.queue !== undefined) {
    try {
      askHelper({ do: "open", url });
      opened = "The sheet is open in the person's browser. ";
    } catch {} // The review link still works if the inbox is unavailable.
  }
  // A server from before the request folder can still serve a link when it cannot be replaced.
  const next = opened + "Give them this url as the link (not sheet.html, which has no comment controls), " +
    `ask for comments in one line, and end the message there. ${comments}`;
  print({ ok: true, round: made.n, where: "browser", url, artefacts: made.round.artefacts.map((a) => a.id), next, ...extra });
}

export function comments(args: string[]) {
  const dir = args[0];
  if (!dir || dir.startsWith("-")) throw new Error("usage: graphic comments <piece-dir>");
  print(commentsReport(dir));
}

/** Read only a small, fresh regular file. A writer in the sandbox can place any kind of entry here. */
function takeRequest(file: string, active: () => void): HelperRequest | undefined {
  let fd: number | undefined;
  let request: HelperRequest | undefined;
  let removed = false;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || Date.now() - stat.mtimeMs > 30_000 || stat.size > 16_384) return;
    // Bound the read even if the writer extends the file after fstat.
    const buf = Buffer.alloc(16_385);
    const size = fs.readSync(fd, buf, 0, buf.length, 0);
    if (size > 16_384) return;
    active();
    request = JSON.parse(buf.toString("utf8", 0, size));
  } catch {
    return;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    // Act only if this helper removed the file. Another helper may have picked it up first.
    try { fs.unlinkSync(file); removed = true; } catch {}
  }
  return removed ? request : undefined;
}

/** Use both the raw prefix and the normalized URL so a path cannot escape the server's token. */
function openOwnSheet(base: string, url: unknown) {
  if (typeof url !== "string" || !url.startsWith(base + "/")) return;
  let normalized: string;
  try { normalized = new URL(url).href; } catch { return; }
  if (!normalized.startsWith(base + "/")) return;
  const opener = sheetOpener(normalized);
  if (opener) execFile(opener.file, opener.args, opener.options ?? {}, () => {});
}

/** Keep shell metacharacters out of cmd's command line. Only a validated local URL reaches this helper. */
export function sheetOpener(url: string, platform = process.platform) {
  if (platform === "darwin") return { file: "/usr/bin/open", args: [url] };
  if (platform === "linux") return { file: "xdg-open", args: [url] };
  if (platform === "win32" && !/["\r\n]/.test(url)) {
    // cmd expands the variable inside quotes once. Disable delayed expansion so ! in a URL stays literal.
    return {
      file: "cmd.exe", args: ["/d", "/v:off", "/s", "/c", 'start "" "%DM_REVIEW_URL%"'],
      options: { windowsVerbatimArguments: true, env: { ...process.env, DM_REVIEW_URL: url } },
    };
  }
}

/** Quote paths agents may paste into a shell, keeping ordinary paths easy to read. */
function shellPath(p: string): string {
  return /^[\w/.-]+$/.test(p) ? p : "'" + p.replace(/'/g, "'\\''") + "'";
}

export async function serve(args: string[], queue: string, version: string, startRenderer: () => Promise<unknown>) {
  const i = args.indexOf("--port");
  const port = i >= 0 ? parseInt(args[i + 1], 10) : 0;
  const studio = path.resolve(__dirname, "..");
  let last = Date.now();
  const active = () => { last = Date.now(); };
  const dir = path.resolve(askDir());
  const stateFile = path.resolve(serveStateFile());
  const root = workspaceRoot();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const inbox = fs.lstatSync(dir);
  if (!inbox.isDirectory()) throw new Error(`Expected a request folder at ${dir}.`);
  // Resolve request names from the directory itself. Replacing its pathname cannot redirect file operations.
  process.chdir(dir);
  const isInbox = (stat: fs.Stats) => stat.isDirectory() && stat.dev === inbox.dev && stat.ino === inbox.ino;
  if (!isInbox(fs.statSync("."))) throw new Error(`The request folder at ${dir} was replaced. Run \`graphic start\` again.`);
  const s = await startSheetServer({ root, studio, port, onRequest: active }).catch((error: NodeJS.ErrnoException) => {
    throw error.code === "EPERM" || error.code === "EACCES" ? startupError(error.message) : error;
  });
  const state: ServerState = { url: s.url, token: s.token, port: s.port, pid: process.pid, root, version, queue };
  const temp = stateFile + `.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(state), { flag: "wx", mode: 0o600 });
    fs.renameSync(temp, stateFile);
  } catch (error) {
    s.close();
    throw error;
  } finally {
    fs.rmSync(temp, { force: true });
  }

  let starting: Promise<unknown> | undefined;
  const poll = setInterval(() => {
    let files: string[];
    try {
      if (!isInbox(fs.lstatSync(dir))) return;
      files = fs.readdirSync(".");
    } catch { return; }
    for (const name of files) {
      if (!name.endsWith(".json")) continue;
      const request = takeRequest(name, active);
      if (request?.do === "open") openOwnSheet(s.url, request.url);
      if (request?.do === "renderer" && !starting) {
        // The CLI supplies the queue and startup routine. Request contents never supply either.
        starting = startRenderer().catch(() => {}).finally(() => { starting = undefined; });
      }
    }
  }, 250);
  const bye = async () => {
    clearInterval(poll);
    clearInterval(idle);
    s.close();
    // Let an accepted renderer request settle so `graphic stop` can see and stop its daemon.
    await starting;
    // Remove the state file only if it is still ours (a newer serve may have replaced it).
    try { if (JSON.parse(fs.readFileSync(stateFile, "utf8")).pid === process.pid) fs.rmSync(stateFile); } catch {}
    process.exit(0);
  };
  process.on("SIGINT", bye);
  process.on("SIGTERM", bye);
  const idle = setInterval(() => { if (Date.now() - last > 8 * 3600 * 1000) void bye(); }, 60 * 1000);
  if (process.env.GM_SERVE_CHILD !== "1") console.log(`Sheet server at ${s.url}/ (Ctrl-C stops it)`);
}

export function migrate(args: string[]) {
  const i = args.indexOf("--workspace");
  const ws = i >= 0 ? path.resolve(args[i + 1]) : workspaceRoot();
  const u = args.indexOf("--undo");
  if (u >= 0) { print({ ok: true, undone: undoMigration(path.resolve(args[u + 1])) }); return; }
  const plan = planMigration(ws);
  if (args.includes("--json")) { print(plan); return; }
  if (!args.includes("--yes")) { process.stdout.write(describePlan(plan) + "\n"); return; }
  const manifest = runMigration(plan);
  print({ ok: true, pieces: plan.pieces.length, folders: plan.folders.map((f) => f.name), manifest, undo: `graphic migrate --workspace "${ws}" --undo "${manifest}"` });
}

/** Print a result as JSON, one level per line, with small objects (an artifact's file entries) kept on one line. */
function print(v: unknown) {
  const text = JSON.stringify(v, null, 1).replace(/\{\n\s*("path": "[^"\n]*")\n\s*\}/g, "{$1}");
  process.stdout.write(text + "\n");
}
