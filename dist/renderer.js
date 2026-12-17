"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/render/chrome.ts
var chrome_exports = {};
__export(chrome_exports, {
  NO_BROWSER: () => NO_BROWSER,
  findBrowser: () => findBrowser,
  localFilePath: () => localFilePath,
  pieceUrlPath: () => pieceUrlPath,
  startFileServer: () => startFileServer
});
module.exports = __toCommonJS(chrome_exports);
var import_node_child_process = require("node:child_process");
var import_node_fs4 = require("node:fs");
var import_node_os2 = require("node:os");
var import_node_path3 = require("node:path");

// src/render/browser-path.ts
var import_node_fs = require("node:fs");
var import_node_os = require("node:os");
var import_node_path = require("node:path");
var NO_BROWSER = "Design Machine draws in Google Chrome, Chromium or Microsoft Edge, and none was found. Install Google Chrome from https://www.google.com/chrome/ and run the command again, or set GM_CHROME to the browser's path.";
function executable(file) {
  try {
    if (!(0, import_node_fs.statSync)(file).isFile()) return false;
    (0, import_node_fs.accessSync)(file, import_node_fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
function list(dir) {
  try {
    return (0, import_node_fs.readdirSync)(dir).sort().reverse();
  } catch {
    return [];
  }
}
var macNames = ["Google Chrome", "Google Chrome Canary", "Chromium", "Microsoft Edge", "Brave Browser"];
var winNames = ["Google/Chrome/Application/chrome.exe", "Microsoft/Edge/Application/msedge.exe", "Chromium/Application/chrome.exe"];
var linuxNames = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "microsoft-edge-stable", "brave-browser"];
function findBrowser({
  platform = process.platform,
  env = process.env,
  home = (0, import_node_os.homedir)(),
  canRun = executable,
  readDir = list
} = {}) {
  const paths = platform === "win32" ? import_node_path.win32 : import_node_path.posix;
  if (env.GM_CHROME !== void 0) {
    const file = paths.resolve(env.GM_CHROME);
    return env.GM_CHROME && canRun(file) ? file : void 0;
  }
  if (platform === "darwin") {
    return ["/Applications", import_node_path.posix.join(home, "Applications")].flatMap((dir) => macNames.map((name) => import_node_path.posix.join(dir, name + ".app", "Contents", "MacOS", name))).find(canRun);
  }
  if (platform === "win32") {
    return [env.ProgramFiles, env["ProgramFiles(x86)"], env.LocalAppData ?? env.LOCALAPPDATA].flatMap((dir) => dir ? winNames.map((name) => import_node_path.win32.join(dir, name)) : []).find(canRun);
  }
  if (platform !== "linux") return void 0;
  const fromPath = linuxNames.flatMap((name) => (env.PATH ?? "").split(import_node_path.posix.delimiter).filter(Boolean).map((dir) => import_node_path.posix.resolve(dir, name))).find(canRun);
  if (fromPath) return fromPath;
  const root = "/opt/pw-browsers";
  return readDir(root).filter((entry) => entry.startsWith("chromium")).flatMap((entry) => {
    const dir = import_node_path.posix.join(root, entry);
    return readDir(dir).filter((name) => name.startsWith("chrome-linux")).map((name) => import_node_path.posix.join(dir, name, "chrome"));
  }).find(canRun);
}

// src/render/cdp-pipe.ts
var import_node_events = require("node:events");
var CdpPipe = class extends import_node_events.EventEmitter {
  constructor(input, output, onClose) {
    super();
    this.input = input;
    output.on("data", (chunk) => this.receive(chunk));
    output.once("end", () => this.close(new Error("Chrome closed its debugging pipe.")));
    for (const pipe of [input, output]) pipe.on("error", (error) => this.close(error));
    this.once("disconnect", onClose);
  }
  nextId = 0;
  pending = /* @__PURE__ */ new Map();
  fragments = [];
  failure;
  get disconnected() {
    return this.failure !== void 0;
  }
  receive(chunk) {
    try {
      let start = 0;
      for (let end = chunk.indexOf(0); end >= 0; end = chunk.indexOf(0, start)) {
        this.fragments.push(chunk.subarray(start, end));
        start = end + 1;
        const { id, method, params, sessionId, error, result } = JSON.parse(Buffer.concat(this.fragments).toString("utf8"));
        this.fragments = [];
        if (id === void 0) this.emit(method, params, sessionId);
        else {
          const request = this.pending.get(id);
          if (error) request?.reject(new Error(error.message));
          else request?.resolve(result);
        }
      }
      if (start < chunk.length) this.fragments.push(chunk.subarray(start));
    } catch (error) {
      this.close(new Error("Invalid Chrome DevTools message", { cause: error }));
    }
  }
  send(method, params = {}, session, signal) {
    if (this.failure) return Promise.reject(this.failure);
    if (signal?.aborted) return Promise.reject(signal.reason);
    const id = ++this.nextId;
    return new Promise((resolve2, reject) => {
      const abort = () => finish(reject, signal.reason);
      const finish = (settle, value) => {
        this.pending.delete(id);
        signal?.removeEventListener("abort", abort);
        settle(value);
      };
      this.pending.set(id, { session, resolve: (value) => finish(resolve2, value), reject: (error) => finish(reject, error) });
      signal?.addEventListener("abort", abort, { once: true });
      this.input.write(JSON.stringify({ id, method, params, sessionId: session }) + "\0");
    });
  }
  /** Drop pending page requests when a target is gone. Late responses have no waiting caller. */
  cancelSession(session) {
    for (const request of this.pending.values()) {
      if (request.session === session) request.reject(new Error("Chrome closed the render page."));
    }
  }
  close(error) {
    if (this.failure) return;
    this.failure = error;
    this.fragments = [];
    for (const request of this.pending.values()) request.reject(error);
    this.emit("disconnect", error);
  }
};

// src/render/file-server.ts
var import_node_crypto = require("node:crypto");
var import_node_fs2 = require("node:fs");
var import_promises = require("node:fs/promises");
var import_node_http = require("node:http");
var import_node_path2 = require("node:path");

// src/render/content-types.ts
var TYPES = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".html": "text/html",
  ".css": "text/css",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".avif": "image/avif"
};

// src/render/file-server.ts
function pieceUrlPath(dir, platform = process.platform) {
  if (platform !== "win32") return dir;
  const slashes = dir.replace(/\\/g, "/");
  return slashes.startsWith("//") ? slashes : "/" + slashes;
}
function decodedPath(raw) {
  try {
    const parts = raw.split("/").map(decodeURIComponent);
    if (parts.some((part) => part === "." || part === ".." || /[\/\\\0]/.test(part))) return void 0;
    return parts.join("/");
  } catch {
    return void 0;
  }
}
function localFilePath(raw, platform = process.platform) {
  const decoded = decodedPath(raw);
  if (!decoded?.startsWith("/")) return void 0;
  if (platform !== "win32") return import_node_path2.posix.normalize(decoded);
  const drive = /^\/[a-z]:\//i.test(decoded);
  if (!drive && !/^\/\/[^/]+\/[^/]+\//.test(decoded)) return void 0;
  const tail = drive ? decoded.slice(4) : decoded.slice(2);
  if (/[<>:"|?*]/.test(tail) || tail.split("/").some((part) => /[ .]$/.test(part))) return void 0;
  const normalized = import_node_path2.win32.normalize(drive ? decoded.slice(1) : decoded);
  return import_node_path2.win32.isAbsolute(normalized) ? normalized : void 0;
}
async function startFileServer(dist, fonts) {
  const paths = process.platform === "win32" ? import_node_path2.win32 : import_node_path2.posix;
  const tokenPath = "/" + (0, import_node_crypto.randomBytes)(24).toString("hex");
  let host;
  const server = (0, import_node_http.createServer)(async (req, res) => {
    const notFound = () => {
      res.writeHead(404, { "cache-control": "no-store" }).end();
    };
    const raw = req.url?.split("?", 1)[0];
    if (req.method !== "GET" || req.headers.host !== host || !raw?.startsWith(tokenPath + "/")) return notFound();
    const route = raw.slice(tokenPath.length).replace(/^\/r[0-9a-z]+(?=\/files\/)/, "");
    let file;
    if (route === "/dist/render.html" || route === "/dist/render.js") {
      file = paths.join(dist, paths.basename(route));
    } else if (route.startsWith("/fonts/")) {
      const name = decodedPath(route.slice("/fonts/".length));
      if (name && !name.startsWith("/") && !name.includes(":")) file = paths.join(fonts, name);
    } else if (route.startsWith("/files/")) {
      file = localFilePath(route.slice("/files".length));
    }
    if (!file) return notFound();
    try {
      const handle = await (0, import_promises.open)(file, import_node_fs2.constants.O_RDONLY | import_node_fs2.constants.O_NONBLOCK);
      let data;
      try {
        if (!(await handle.stat()).isFile()) return notFound();
        data = await handle.readFile();
      } finally {
        await handle.close();
      }
      res.writeHead(200, {
        "content-type": TYPES[paths.extname(file).toLowerCase()] ?? "application/octet-stream",
        "cache-control": "no-store"
      }).end(data);
    } catch {
      notFound();
    }
  });
  await new Promise((resolve2, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve2);
  });
  host = "127.0.0.1:" + server.address().port;
  const base = "http://" + host + tokenPath;
  return {
    pageUrl: base + "/dist/render.html",
    fileBase: base + "/files",
    fontBase: base + "/fonts/",
    // Node 18 keeps idle HTTP connections open after close() unless they are closed explicitly.
    close: () => {
      server.close();
      server.closeAllConnections();
    }
  };
}

// src/render/runner.ts
var import_node_fs3 = require("node:fs");
var path = __toESM(require("node:path"));
var expired = (expiresAt) => expiresAt !== void 0 && Date.now() >= expiresAt;
async function renderJob(page, backend, job) {
  const dir = path.resolve(job.dir);
  let meta;
  try {
    meta = JSON.parse(await import_node_fs3.promises.readFile(path.join(dir, "piece.json"), "utf8"));
  } catch (e) {
    throw new Error(`Cannot read ${path.join(dir, "piece.json")}: ${e.message}`);
  }
  const seeds = job.seeds && job.seeds.length ? job.seeds : [meta.seed ?? 1];
  const res = await page.evaluate(
    `gmRender(${JSON.stringify({ dir: backend.urlPath?.(dir) ?? dir, fileBase: backend.fileBase, fontBase: backend.fontBase, seeds, values: job.values, preview: job.preview, frame: job.frame, crop: job.crop })})`
  );
  return { dir, meta, seeds, res };
}
async function writeRender(job, { dir, meta, seeds, res }) {
  if (expired(job.expiresAt)) throw new Error("Timed out rendering the candidate sheet");
  if (res.error) return { summary: { ok: false, error: res.error }, code: 2 };
  const first = res.out[0];
  if (first.result.error) return { summary: { ok: false, error: first.result.error }, code: 2 };
  const outDir = path.join(dir, "out");
  await import_node_fs3.promises.mkdir(outDir, { recursive: job.expiresAt === void 0 });
  const written = [];
  const write = async (name, b64) => {
    const p = path.join(outDir, name);
    await import_node_fs3.promises.writeFile(p, Buffer.from(b64, "base64"));
    written.push(p);
  };
  if (job.mode !== "check") {
    const stem = job.as ? job.as.replace(/[^\w.-]+/g, "-") : job.frame !== void 0 ? `frame-${job.frame}` : "image";
    await write(stem + ".png", first.png);
    if (first.gif) await write(stem + ".gif", first.gif);
    if (first.jpg) await write(stem + ".jpg", first.jpg);
    if (first.preview) await write(`preview-${job.preview}.png`, first.preview);
    if (first.crop) await write("crop.png", first.crop);
    if (res.out.length > 1) {
      await import_node_fs3.promises.mkdir(path.join(outDir, "variants"), { recursive: true });
      for (const o of res.out) await write(path.join("variants", `seed-${o.seed}.png`), o.png);
      if (res.sheet) await write("variants.png", res.sheet);
    }
  }
  const r = first.result;
  const values = {};
  for (const p of meta.params ?? []) values[p.id] = p.value;
  Object.assign(values, job.values ?? {});
  await import_node_fs3.promises.writeFile(path.join(outDir, job.as ? `check-${job.as.replace(/[^\w.-]+/g, "-")}.json` : "check.json"), JSON.stringify({ values, seed: seeds[0], checks: r.checks, elements: r.elements, grids: r.grids, stats: first.stats, ms: r.ms }, null, 1));
  const problems = r.checks.filter((c) => c.status !== "pass").map((c) => `${c.status.toUpperCase()} ${c.rule}: ${c.message}`);
  const variantErrors = res.out.filter((o) => o.result.error).map((o) => `seed ${o.seed}: ${o.result.error}`);
  return {
    code: 0,
    summary: {
      ok: true,
      ms: r.ms,
      files: written.map((f) => path.relative(dir, f).split(path.sep).join("/")),
      problems,
      stats: first.stats,
      elements: r.elements.map((e) => `${e.kind} ${e.id} @${Math.round(e.box.x)},${Math.round(e.box.y)} ${Math.round(e.box.w)}x${Math.round(e.box.h)}${e.size ? " " + Math.round(e.size) + "px" : ""}${e.contrast ? " c" + e.contrast.toFixed(1) : ""}`),
      ...variantErrors.length ? { variantErrors } : {}
    }
  };
}
async function renderWithLimit(page, backend, job) {
  const { timeoutMs } = job;
  if (timeoutMs === void 0) return writeRender(job, await renderJob(page, backend, job));
  if (!(timeoutMs > 0 && Number.isFinite(timeoutMs))) throw new Error("Invalid render timeoutMs");
  const start = performance.now();
  let timer;
  let drawing;
  try {
    const timeout = new Promise((resolve2) => {
      const check = () => {
        const remaining = timeoutMs - (performance.now() - start);
        if (remaining <= 0) resolve2(null);
        else timer = setTimeout(check, Math.min(Math.ceil(remaining), 2147483647));
      };
      check();
    });
    drawing = await Promise.race([renderJob(page, backend, job), timeout]);
  } finally {
    clearTimeout(timer);
  }
  if (drawing && performance.now() - start < timeoutMs) return writeRender(job, drawing);
  if (!page.isDestroyed()) page.destroy();
  const seconds = Math.round((performance.now() - start) / 100) / 10;
  const error = `The piece was still running after ${timeoutMs / 1e3} s and was stopped. A loop in piece.js probably never ends, or it draws far too many shapes; a normal render takes about a second.`;
  return { summary: { ok: false, error, seconds }, code: 3 };
}
async function runHeadless(jobFile, openBackend) {
  const log = [];
  let result;
  try {
    const job = JSON.parse(await import_node_fs3.promises.readFile(jobFile, "utf8"));
    const backend = await openBackend();
    result = await renderWithLimit(await backend.createPage(log), backend, job);
  } catch (error) {
    result = { summary: { ok: false, error: error instanceof Error ? error.message : String(error) }, code: 2 };
  }
  const { summary, code } = result;
  if (code !== 3 && log.length) process.stderr.write(log.join("\n") + "\n");
  process.stdout.write(JSON.stringify(summary, null, 1) + "\n");
  return code;
}
async function startRenderQueue(dirs, backend, daemon) {
  for (const dir of dirs) await import_node_fs3.promises.mkdir(dir, { recursive: true });
  let lastJobAt = Date.now();
  let page = daemon?.page;
  let pageUsed = false;
  let active;
  let stopping = false;
  const unclaimable = /* @__PURE__ */ new Set();
  const nextJob = async () => {
    const all = [];
    for (const dir of dirs) {
      for (const f of await import_node_fs3.promises.readdir(dir).catch(() => [])) {
        if (f.endsWith(".job.json") && !unclaimable.has(path.join(dir, f))) all.push({ dir, f });
      }
    }
    all.sort((a, b) => a.f.localeCompare(b.f));
    return all[0] ?? null;
  };
  const drain = async () => {
    while (!stopping) {
      const next = await nextJob();
      if (stopping) return;
      if (!next) {
        if (daemon && Date.now() - lastJobAt >= daemon.idleMs) daemon.onIdle();
        return;
      }
      const { dir, f } = next, id = f.replace(/\.job\.json$/, "");
      const jobPath = path.join(dir, id + ".working");
      try {
        await import_node_fs3.promises.rename(path.join(dir, f), jobPath);
      } catch (e) {
        if (e?.code !== "ENOENT") unclaimable.add(path.join(dir, f));
        continue;
      }
      let out;
      let expiresAt;
      const log = [];
      try {
        const job = JSON.parse(await import_node_fs3.promises.readFile(jobPath, "utf8"));
        expiresAt = job.expiresAt;
        if (expired(expiresAt)) throw new Error("Timed out rendering the candidate sheet");
        if (!page || page.isDestroyed()) page = await backend.createPage();
        else if (daemon && pageUsed) page = await page.reload();
        pageUsed = true;
        const unlisten = page.onConsole((line) => log.push(line));
        try {
          const result = await renderWithLimit(page, backend, job);
          out = { ...result, log: result.code === 3 ? [] : log };
        } finally {
          unlisten();
        }
      } catch (e) {
        out = { summary: { ok: false, error: String(e?.message ?? e) }, code: 2, log: [] };
      }
      await import_node_fs3.promises.rm(jobPath, { force: true });
      lastJobAt = Date.now();
      if (expired(expiresAt)) continue;
      const staged = path.join(dir, id + ".tmp");
      const reply = path.join(dir, id + ".out.json");
      await import_node_fs3.promises.writeFile(staged, JSON.stringify(out));
      await import_node_fs3.promises.rename(staged, reply);
      if (expired(expiresAt)) await import_node_fs3.promises.rm(reply, { force: true });
    }
  };
  const poll = () => {
    if (stopping || active) return;
    active = drain().catch((error) => console.error(error)).finally(() => {
      active = void 0;
    });
  };
  const watchers = [];
  for (const dir of dirs) {
    try {
      const watcher = (0, import_node_fs3.watch)(dir, poll);
      watcher.on("error", () => watcher.close());
      watchers.push(watcher);
    } catch {
    }
  }
  const timer = setInterval(poll, 1e3);
  poll();
  return async () => {
    stopping = true;
    clearInterval(timer);
    for (const watcher of watchers) watcher.close();
    await active;
  };
}
async function runQueueDaemon(queue, heartbeat, idleMs, backend, onStop) {
  if (!queue || !heartbeat || !(idleMs > 0 && Number.isFinite(idleMs))) throw new Error("Invalid render daemon arguments");
  await import_node_fs3.promises.mkdir(queue, { recursive: true, mode: 448 });
  const page = await backend.createPage();
  let stopping;
  const shutdown = () => {
    stopping ??= stopQueue().finally(async () => {
      clearInterval(beat);
      process.removeListener("SIGTERM", shutdown);
      process.removeListener("SIGINT", shutdown);
      try {
        await onStop();
      } finally {
        removeHeartbeat();
      }
    });
    return stopping;
  };
  const stopQueue = await startRenderQueue([queue], backend, { page, idleMs, onIdle: shutdown });
  const pid = String(process.pid);
  const staged = heartbeat + "." + pid;
  const removeHeartbeat = () => {
    try {
      if ((0, import_node_fs3.readFileSync)(heartbeat, "utf8") === pid) (0, import_node_fs3.rmSync)(heartbeat);
    } catch {
    }
  };
  try {
    (0, import_node_fs3.writeFileSync)(staged, pid, { mode: 384 });
    (0, import_node_fs3.renameSync)(staged, heartbeat);
  } catch (error) {
    await stopQueue();
    try {
      (0, import_node_fs3.rmSync)(staged, { force: true });
    } catch {
    }
    throw error;
  }
  const beat = setInterval(() => {
    try {
      (0, import_node_fs3.utimesSync)(heartbeat, /* @__PURE__ */ new Date(), /* @__PURE__ */ new Date());
    } catch {
      void shutdown();
    }
    if (process.platform === "win32") {
      try {
        const request = heartbeat + ".stop";
        if ((0, import_node_fs3.readFileSync)(request, "utf8") === pid) {
          (0, import_node_fs3.rmSync)(request, { force: true });
          void shutdown();
        }
      } catch {
      }
    }
  }, 2e3);
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  return { shutdown, removeHeartbeat };
}

// src/render/chrome.ts
function consoleValue(arg) {
  if (typeof arg.value === "string") return arg.value;
  return arg.unserializableValue ?? arg.description ?? String(arg.value);
}
async function launchChrome(onDisconnect) {
  const browserPath = findBrowser();
  if (!browserPath) throw new Error(NO_BROWSER);
  const profile = (0, import_node_fs4.mkdtempSync)(process.env.GM_HEADLESS_PROFILE ? process.env.GM_HEADLESS_PROFILE + "-chrome-" : (0, import_node_path3.join)((0, import_node_os2.tmpdir)(), "gm-chrome-"));
  const removeProfile = () => {
    try {
      (0, import_node_fs4.rmSync)(profile, { recursive: true, force: true, maxRetries: 3 });
    } catch {
    }
  };
  let server;
  try {
    const files = server = await startFileServer(__dirname, (0, import_node_path3.join)(__dirname, "..", "fonts"));
    const flags = [
      "--remote-debugging-pipe",
      "--headless=new",
      "--user-data-dir=" + profile,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      "--hide-scrollbars",
      "--mute-audio",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
      "--disable-extensions",
      // This temporary profile has no need for browser component downloads or sync.
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-sync"
    ];
    if (process.env.GM_CHROME_NO_SANDBOX === "1" || process.platform === "linux" && process.getuid?.() === 0) {
      flags.push("--no-sandbox");
    }
    const child = (0, import_node_child_process.spawn)(browserPath, [...flags, "about:blank"], {
      stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"],
      windowsHide: true
    });
    let diagnostics = "";
    child.stderr.setEncoding("utf8").on("data", (part) => {
      diagnostics = (diagnostics + part).slice(-4096);
    });
    const cdp = new CdpPipe(child.stdio[3], child.stdio[4], (error) => {
      if (!closing) onDisconnect(error);
    });
    const exited = new Promise((resolve2) => {
      child.once("close", (code, signal) => {
        cdp.close(new Error(`Chrome exited with ${signal || code}.`));
        resolve2();
      });
    });
    child.once("error", (error) => cdp.close(error));
    let closing;
    const close = () => closing ??= (async () => {
      const fallback = setTimeout(() => child.kill("SIGKILL"), 1200);
      void cdp.send("Browser.close").catch(() => {
        child.kill();
      });
      files.close();
      try {
        await exited;
      } finally {
        clearTimeout(fallback);
        removeProfile();
      }
    })();
    async function createPage(log) {
      const ready = AbortSignal.timeout(3e4);
      const command = (method, params = {}, session2) => cdp.send(method, params, session2, ready);
      let target;
      let session;
      let destroyed = false;
      const listeners = /* @__PURE__ */ new Set();
      if (log) listeners.add((line) => log.push(line));
      const report = (line) => {
        for (const listener of listeners) listener(line);
      };
      const onConsole = ({ type, args }, id) => {
        if (id !== session) return;
        const level = { debug: "log", log: "log", info: "info", warning: "warn", error: "error", assert: "error" }[type] ?? "log";
        report(`[${level}] ${args.map(consoleValue).join(" ")}`);
      };
      const onException = ({ exceptionDetails }, id) => {
        if (id === session) report("[error] " + exceptionMessage(exceptionDetails));
      };
      const detach = () => {
        destroyed = true;
        cdp.off("Runtime.consoleAPICalled", onConsole);
        cdp.off("Runtime.exceptionThrown", onException);
        cdp.off("Target.detachedFromTarget", onDetach);
        cdp.off("Inspector.targetCrashed", onCrash);
        if (session) cdp.cancelSession(session);
      };
      const finishTarget = () => {
        detach();
        if (target) void cdp.send("Target.closeTarget", { targetId: target }, void 0, AbortSignal.timeout(5e3)).catch(() => {
        });
      };
      const onDetach = ({ sessionId }) => {
        if (sessionId === session) detach();
      };
      const onCrash = (_params, id) => {
        if (id === session) finishTarget();
      };
      const exceptionMessage = (details) => details.exception?.description ?? details.text;
      const evaluate = async (expression, signal) => {
        const reply = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, session, signal);
        if (reply.exceptionDetails) throw new Error(exceptionMessage(reply.exceptionDetails));
        return reply.result.value;
      };
      const page = {
        evaluate: (expression) => evaluate(expression),
        reload: () => {
          finishTarget();
          return createPage();
        },
        destroy: () => {
          if (session) void cdp.send("Runtime.terminateExecution", {}, session).catch(() => {
          });
          finishTarget();
        },
        isDestroyed: () => destroyed,
        onConsole(listener) {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        }
      };
      try {
        ({ targetId: target } = await command("Target.createTarget", { url: "about:blank" }));
        ({ sessionId: session } = await command("Target.attachToTarget", { targetId: target, flatten: true }));
        cdp.on("Runtime.consoleAPICalled", onConsole);
        cdp.on("Runtime.exceptionThrown", onException);
        cdp.on("Target.detachedFromTarget", onDetach);
        cdp.on("Inspector.targetCrashed", onCrash);
        await command("Runtime.enable", {}, session);
        await command("Inspector.enable", {}, session);
        await command("Emulation.setDeviceMetricsOverride", { width: 800, height: 600, deviceScaleFactor: 1, mobile: false }, session);
        await command("Page.enable", {}, session);
        await command("Page.setLifecycleEventsEnabled", { enabled: true }, session);
        const loaded = /* @__PURE__ */ new Set();
        const onLoad = ({ name, loaderId }, id) => {
          if (id === session && name === "load") loaded.add(loaderId);
        };
        cdp.on("Page.lifecycleEvent", onLoad);
        try {
          const { errorText, loaderId } = await command("Page.navigate", { url: files.pageUrl }, session);
          if (errorText) throw new Error(errorText);
          while (!loaded.has(loaderId)) {
            if (destroyed || closing || cdp.disconnected) throw new Error("Chrome closed the render page.");
            ready.throwIfAborted();
            await new Promise((resolve2) => setTimeout(resolve2, 15));
          }
          if (!await evaluate('typeof gmRender === "function"', ready)) throw new Error("Chrome did not load the render script.");
        } finally {
          cdp.off("Page.lifecycleEvent", onLoad);
        }
        return page;
      } catch (error) {
        finishTarget();
        if (cdp.disconnected && child.exitCode === null && !child.signalCode) {
          await Promise.race([exited, new Promise((resolve2) => setTimeout(resolve2, 100))]);
        }
        const status = child.signalCode ?? child.exitCode;
        const reason = status === null ? error.message : `Chrome exited with ${status}.`;
        throw new Error(`Chrome could not open the render page: ${reason}${diagnostics.trim() ? "\n" + diagnostics.trim() : ""}`);
      }
    }
    return { ...files, urlPath: pieceUrlPath, createPage, close };
  } catch (error) {
    server?.close();
    removeProfile();
    throw error;
  }
}
async function main(args) {
  let chrome;
  let daemon;
  let disconnect;
  const onDisconnect = (error) => {
    disconnect = error;
    if (daemon) {
      process.exitCode = 1;
      void daemon.shutdown();
    }
  };
  const open2 = async () => chrome = await launchChrome(onDisconnect);
  const stopStartup = () => {
    void chrome?.close();
  };
  process.once("SIGTERM", stopStartup);
  process.once("SIGINT", stopStartup);
  try {
    if (args[0] === "--headless") process.exitCode = await runHeadless(args[1], open2);
    else if (args[0] === "--queue") {
      daemon = await runQueueDaemon(args[1], args[2], Number(args[3]) * 1e3, await open2(), () => chrome?.close());
      if (disconnect) onDisconnect(disconnect);
    } else throw new Error("Usage: renderer --headless <jobfile> | --queue <queue> <heartbeat> <idle-seconds>");
  } finally {
    process.removeListener("SIGTERM", stopStartup);
    process.removeListener("SIGINT", stopStartup);
    if (!daemon) await chrome?.close();
  }
}
if (require.main === module) {
  void main(process.argv.slice(2)).catch((error) => {
    process.stderr.write((error instanceof Error ? error.message : String(error)) + "\n");
    process.exitCode = 1;
  });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  NO_BROWSER,
  findBrowser,
  localFilePath,
  pieceUrlPath,
  startFileServer
});
