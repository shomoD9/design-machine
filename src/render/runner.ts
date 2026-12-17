/*
 * runner.ts runs render jobs, writes their output and serves the file queues for both browser backends.
 * src/main/headless.ts supplies Electron pages for the Mac app and src/render/chrome.ts supplies CDP
 * pages for the standalone CLI. The page bundle returns pixels and checks through either adapter.
 */

import { promises as fs, readFileSync, renameSync, rmSync, utimesSync, watch, writeFileSync } from "node:fs";
import * as path from "node:path";

interface HeadlessJob {
  dir: string;
  seeds?: number[];
  values?: Record<string, any>;
  mode?: "render" | "check";
  as?: string;
  preview?: number;
  frame?: number;
  crop?: [number, number, number, number];
  /** Time allowed for drawing a render or check, excluding time in the queue. */
  timeoutMs?: number;
  /** Contact sheets have a deadline because image downloads succeed independently of their preview. */
  expiresAt?: number;
}
interface RenderResult { summary: any; code: number }
interface Outcome extends RenderResult { log: string[] }

// Each backend supplies the URL layout and page lifecycle for the same browser bundle.
export interface RenderPage {
  evaluate(expression: string): Promise<any>;
  reload(): Promise<RenderPage>;
  destroy(): void;
  isDestroyed(): boolean;
  onConsole(listener: (line: string) => void): () => void;
}
export interface RenderBackend {
  fileBase: string;
  fontBase: string;
  createPage(log?: string[]): Promise<RenderPage>;
  urlPath?(dir: string): string;
}
const expired = (expiresAt?: number) => expiresAt !== undefined && Date.now() >= expiresAt;

/** Draw in the hidden page, with no disk writes even if the page answers after its deadline. */
async function renderJob(page: RenderPage, backend: RenderBackend, job: HeadlessJob) {
  const dir = path.resolve(job.dir);
  let meta: any;
  try {
    meta = JSON.parse(await fs.readFile(path.join(dir, "piece.json"), "utf8"));
  } catch (e: any) {
    throw new Error(`Cannot read ${path.join(dir, "piece.json")}: ${e.message}`);
  }
  const seeds = job.seeds && job.seeds.length ? job.seeds : [meta.seed ?? 1];
  const res = await page.evaluate(
    `gmRender(${JSON.stringify({ dir: backend.urlPath?.(dir) ?? dir, fileBase: backend.fileBase, fontBase: backend.fontBase, seeds, values: job.values, preview: job.preview, frame: job.frame, crop: job.crop })})`,
  );
  return { dir, meta, seeds, res };
}

async function writeRender(job: HeadlessJob, { dir, meta, seeds, res }: Awaited<ReturnType<typeof renderJob>>): Promise<RenderResult> {
  // The contact sheet client removes its piece at the deadline, even if the browser is still drawing.
  if (expired(job.expiresAt)) throw new Error("Timed out rendering the candidate sheet");
  if (res.error) return { summary: { ok: false, error: res.error }, code: 2 };
  const first = res.out[0];
  if (first.result.error) return { summary: { ok: false, error: first.result.error }, code: 2 };

  const outDir = path.join(dir, "out");
  // A bounded job must never recreate its piece directory if the client deletes it during export.
  await fs.mkdir(outDir, { recursive: job.expiresAt === undefined });
  const written: string[] = [];
  const write = async (name: string, b64: string) => {
    const p = path.join(outDir, name);
    await fs.writeFile(p, Buffer.from(b64, "base64"));
    written.push(p);
  };
  if (job.mode !== "check") {
    // `--as NAME` saves a version beside the main image instead of replacing it.
    // `--frame N` writes out/frame-N.png and leaves image.png and image.gif alone.
    const stem = job.as ? job.as.replace(/[^\w.-]+/g, "-") : job.frame !== undefined ? `frame-${job.frame}` : "image";
    await write(stem + ".png", first.png);
    if (first.gif) await write(stem + ".gif", first.gif);
    if (first.jpg) await write(stem + ".jpg", first.jpg);
    if (first.preview) await write(`preview-${job.preview}.png`, first.preview);
    if (first.crop) await write("crop.png", first.crop);
    if (res.out.length > 1) {
      await fs.mkdir(path.join(outDir, "variants"), { recursive: true });
      for (const o of res.out) await write(path.join("variants", `seed-${o.seed}.png`), o.png);
      if (res.sheet) await write("variants.png", res.sheet);
    }
  }
  const r = first.result;
  // `values` and `seed` record what this render was made with (every param: its default, or the --set value), so a
  // review round (src/sheet/round.ts) knows them and its Tweaks start from them.
  const values: Record<string, any> = {};
  for (const p of meta.params ?? []) values[p.id] = p.value;
  Object.assign(values, job.values ?? {});
  await fs.writeFile(path.join(outDir, job.as ? `check-${job.as.replace(/[^\w.-]+/g, "-")}.json` : "check.json"), JSON.stringify({ values, seed: seeds[0], checks: r.checks, elements: r.elements, grids: r.grids, stats: first.stats, ms: r.ms }, null, 1));

  // A short summary for the agent, read after every render: problems in full, elements listed compactly, files
  // with slash-separated paths relative to the program folder, plus any variant errors.
  const problems = r.checks.filter((c: any) => c.status !== "pass").map((c: any) => `${c.status.toUpperCase()} ${c.rule}: ${c.message}`);
  const variantErrors = res.out.filter((o: any) => o.result.error).map((o: any) => `seed ${o.seed}: ${o.result.error}`);
  return {
    code: 0,
    summary: {
      ok: true, ms: r.ms, files: written.map((f) => path.relative(dir, f).split(path.sep).join("/")), problems, stats: first.stats,
      elements: r.elements.map((e: any) => `${e.kind} ${e.id} @${Math.round(e.box.x)},${Math.round(e.box.y)} ${Math.round(e.box.w)}x${Math.round(e.box.h)}${e.size ? " " + Math.round(e.size) + "px" : ""}${e.contrast ? " c" + e.contrast.toFixed(1) : ""}`),
      ...(variantErrors.length ? { variantErrors } : {}),
    },
  };
}

/** Stop the page if it overruns. Only a drawing that wins the race can enter the file writer. */
async function renderWithLimit(page: RenderPage, backend: RenderBackend, job: HeadlessJob): Promise<RenderResult> {
  const { timeoutMs } = job;
  // Contact sheets and jobs from older clients keep their existing transport rules.
  if (timeoutMs === undefined) return writeRender(job, await renderJob(page, backend, job));
  if (!(timeoutMs > 0 && Number.isFinite(timeoutMs))) throw new Error("Invalid render timeoutMs");
  const start = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let drawing: Awaited<ReturnType<typeof renderJob>> | null;
  try {
    const timeout = new Promise<null>((resolve) => {
      const check = () => {
        const remaining = timeoutMs - (performance.now() - start);
        if (remaining <= 0) resolve(null);
        // Node turns a delay above its timer range into 1 ms. Check long overrides in chunks.
        else timer = setTimeout(check, Math.min(Math.ceil(remaining), 2_147_483_647));
      };
      check();
    });
    drawing = await Promise.race([renderJob(page, backend, job), timeout]);
  } finally {
    clearTimeout(timer);
  }
  if (drawing && performance.now() - start < timeoutMs) return writeRender(job, drawing);

  // A synchronous loop cannot be interrupted by reloading. The next job gets a fresh page.
  if (!page.isDestroyed()) page.destroy();
  const seconds = Math.round((performance.now() - start) / 100) / 10;
  const error = `The piece was still running after ${timeoutMs / 1000} s and was stopped. A loop in piece.js probably never ends, or it draws far too many shapes; a normal render takes about a second.`;
  return { summary: { ok: false, error, seconds }, code: 3 };
}

export async function runHeadless(jobFile: string, openBackend: () => Promise<RenderBackend>) {
  const log: string[] = [];
  let result: RenderResult;
  // Opening the backend here gives startup failures the same JSON reply as a failed drawing.
  try {
    const job: HeadlessJob = JSON.parse(await fs.readFile(jobFile, "utf8"));
    const backend = await openBackend();
    result = await renderWithLimit(await backend.createPage(log), backend, job);
  }
  catch (error) { result = { summary: { ok: false, error: error instanceof Error ? error.message : String(error) }, code: 2 }; }
  const { summary, code } = result;
  if (code !== 3 && log.length) process.stderr.write(log.join("\n") + "\n");
  process.stdout.write(JSON.stringify(summary, null, 1) + "\n");
  return code;
}

/**
 * Render queue for the CLI daemon and the Mac app. bin/graphic writes `<id>.job.json` into `dir`; this renders it
 * and writes `<id>.out.json` ({summary, code, log}); bin/graphic prints that and removes both files.
 */
export async function startRenderQueue(dirs: string[], backend: RenderBackend, daemon?: {
  page: RenderPage; idleMs: number; onIdle: () => void;
}) {
  for (const dir of dirs) await fs.mkdir(dir, { recursive: true });
  let lastJobAt = Date.now();
  let page = daemon?.page;
  let pageUsed = false;
  let active: Promise<void> | undefined;
  let stopping = false;
  const unclaimable = new Set<string>(); // jobs whose rename failed for a reason other than a rival claim
  // The oldest job across all queue folders goes first; job ids start with a timestamp.
  const nextJob = async (): Promise<{ dir: string; f: string } | null> => {
    const all: { dir: string; f: string }[] = [];
    for (const dir of dirs) {
      for (const f of await fs.readdir(dir).catch(() => [] as string[])) {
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
        // Idle time starts after the last job completes and is checked only with an empty queue.
        if (daemon && Date.now() - lastJobAt >= daemon.idleMs) daemon.onIdle();
        return;
      }
      const { dir, f } = next, id = f.replace(/\.job\.json$/, "");
      // The rename is the claim. It lets clients tell whether a job is safe to retry.
      const jobPath = path.join(dir, id + ".working");
      try { await fs.rename(path.join(dir, f), jobPath); } catch (e: any) {
        if (e?.code !== "ENOENT") unclaimable.add(path.join(dir, f));
        continue;
      }
      let out: Outcome;
      let expiresAt: number | undefined;
      const log: string[] = [];
      try {
        const job: HeadlessJob = JSON.parse(await fs.readFile(jobPath, "utf8"));
        expiresAt = job.expiresAt;
        if (expired(expiresAt)) throw new Error("Timed out rendering the candidate sheet");
        if (!page || page.isDestroyed()) page = await backend.createPage();
        // The daemon keeps its browser warm and starts each job with fresh page state.
        else if (daemon && pageUsed) page = await page.reload();
        pageUsed = true;
        const unlisten = page.onConsole((line) => log.push(line));
        try {
          const result = await renderWithLimit(page, backend, job);
          out = { ...result, log: result.code === 3 ? [] : log };
        } finally {
          unlisten();
        }
      } catch (e: any) {
        out = { summary: { ok: false, error: String(e?.message ?? e) }, code: 2, log: [] };
      }
      await fs.rm(jobPath, { force: true });
      lastJobAt = Date.now();
      // The client has stopped polling expired jobs. Leave no reply behind for the next caller.
      if (expired(expiresAt)) continue;
      // Write then rename, so the CLI never reads a half-written result.
      const staged = path.join(dir, id + ".tmp");
      const reply = path.join(dir, id + ".out.json");
      await fs.writeFile(staged, JSON.stringify(out));
      await fs.rename(staged, reply);
      if (expired(expiresAt)) await fs.rm(reply, { force: true });
    }
  };
  const poll = () => {
    if (stopping || active) return;
    active = drain().catch((error) => console.error(error)).finally(() => { active = undefined; });
  };
  const watchers: ReturnType<typeof watch>[] = [];
  for (const dir of dirs) {
    // The periodic scan also serves systems that deny directory watches.
    try {
      const watcher = watch(dir, poll);
      watcher.on("error", () => watcher.close());
      watchers.push(watcher);
    } catch {}
  }
  const timer = setInterval(poll, 1000);
  poll();
  // Stop claiming work and let an already claimed job publish its result.
  return async () => {
    stopping = true;
    clearInterval(timer);
    for (const watcher of watchers) watcher.close();
    await active;
  };
}

/** Warm the renderer before publishing its PID. The adapter supplies the process shutdown action. */
export async function runQueueDaemon(queue: string, heartbeat: string, idleMs: number, backend: RenderBackend, onStop: () => void | Promise<void>) {
  if (!queue || !heartbeat || !(idleMs > 0 && Number.isFinite(idleMs))) throw new Error("Invalid render daemon arguments");
  await fs.mkdir(queue, { recursive: true, mode: 0o700 });
  const page = await backend.createPage();
  let stopping: Promise<void> | undefined;
  const shutdown = () => {
    stopping ??= stopQueue().finally(async () => {
      clearInterval(beat);
      process.removeListener("SIGTERM", shutdown);
      process.removeListener("SIGINT", shutdown);
      try { await onStop(); }
      finally { removeHeartbeat(); }
    });
    return stopping;
  };
  const stopQueue = await startRenderQueue([queue], backend, { page, idleMs, onIdle: shutdown });

  // Publish a complete PID atomically, and leave a successor's heartbeat alone during cleanup.
  const pid = String(process.pid);
  const staged = heartbeat + "." + pid;
  const removeHeartbeat = () => {
    try { if (readFileSync(heartbeat, "utf8") === pid) rmSync(heartbeat); } catch {}
  };
  try {
    writeFileSync(staged, pid, { mode: 0o600 });
    renameSync(staged, heartbeat);
  } catch (error) {
    await stopQueue();
    try { rmSync(staged, { force: true }); } catch {}
    throw error;
  }
  const beat = setInterval(() => {
    try { utimesSync(heartbeat, new Date(), new Date()); }
    catch { void shutdown(); }
    // Windows terminates a process on SIGTERM. A stop file lets the daemon finish a claimed job
    // and dispose of Chrome and its profile itself. The PID keeps stale requests harmless.
    if (process.platform === "win32") {
      try {
        const request = heartbeat + ".stop";
        if (readFileSync(request, "utf8") === pid) {
          rmSync(request, { force: true });
          void shutdown();
        }
      } catch {}
    }
  }, 2000);
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  return { shutdown, removeHeartbeat };
}
