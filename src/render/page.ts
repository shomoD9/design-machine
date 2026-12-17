/*
 * page.ts — the hidden page that renders pieces for the headless `graphic` CLI.
 *
 * Chrome (chrome.ts) and Electron (src/main/headless.ts) load render.html and call
 * `window.gmRender(job)`. The shared runner writes its base64 images and checks to the piece's out/ folder. In the app's render queue the
 * page stays open between jobs, so each job clears the engine's caches first.
 */

import { initEngine, clearImageCache } from "../engine/runtime";
import { renderAll } from "../engine/export";
import type { PieceMeta } from "../engine/types";

interface Job {
  preview?: number;
  dir: string;
  fileBase: string;
  fontBase: string;
  seeds: number[];
  values?: Record<string, any>;
  stillOnly?: boolean;
  /** Render this one frame of a GIF piece as the PNG, with no GIF (graphic render --frame N). */
  frame?: number;
  /** Also return this region of the first seed at full size: [x, y, w, h] (graphic render --crop). */
  crop?: [number, number, number, number];
}

/**
 * The numbers skills/design-machine/FUNDAMENTALS.md asks agents to check, measured on the finished still: `black` is the
 * share of pixels at #000000 (light-on-black pieces want 0.70 or more), `bright` the share with luminance
 * above 0.9, and `texture` the standard deviation of luminance minus its 2 px box blur (0.03 to 0.10 reads
 * as printed; under 0.03 looks like plastic, over 0.12 like noise). headless.ts adds them to the summary.
 */
function imageStats(canvas: HTMLCanvasElement) {
  const w = canvas.width, h = canvas.height;
  const d = canvas.getContext("2d")!.getImageData(0, 0, w, h).data;
  const L = new Float32Array(w * h);
  let black = 0, bright = 0;
  for (let i = 0, j = 0; j < L.length; i += 4, j++) {
    const y = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
    L[j] = y;
    if (d[i] === 0 && d[i + 1] === 0 && d[i + 2] === 0) black++;
    if (y > 0.9) bright++;
  }
  // Separable 5-tap box blur (radius 2), edges clamped.
  const r = 2, tmp = new Float32Array(L.length), blur = new Float32Array(L.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += L[y * w + Math.min(w - 1, Math.max(0, x + k))];
    tmp[y * w + x] = s / (2 * r + 1);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[Math.min(h - 1, Math.max(0, y + k)) * w + x];
    blur[y * w + x] = s / (2 * r + 1);
  }
  let sum = 0, sum2 = 0;
  for (let j = 0; j < L.length; j++) { const v = L[j] - blur[j]; sum += v; sum2 += v * v; }
  const n = L.length, mean = sum / n;
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return { black: round(black / n), bright: round(bright / n), texture: round(Math.sqrt(Math.max(0, sum2 / n - mean * mean))) };
}

/** Change the module URL for the piece and every relative import it loads. Both file handlers ignore the fresh part. */
let imports = 0;
function freshHost(url: string) {
  const fresh = `r${Date.now().toString(36)}${(imports++).toString(36)}`;
  if (url.startsWith("gmfile:")) return url.replace(/^gmfile:\/\/[^/]+/, `gmfile://${fresh}`);
  return url.replace(/^(https?:\/\/[^/]+\/[^/]+)/, `$1/${fresh}`);
}

(window as any).gmRender = async (job: Job) => {
  await initEngine(job.fontBase);
  // The app's render queue keeps this page open across `graphic render` calls. Each call starts with empty
  // image and g.memo caches, so an edited piece.js or a replaced asset is never drawn from a stale cache.
  clearImageCache();
  const base = job.fileBase + job.dir.split("/").map(encodeURIComponent).join("/") + "/";
  const meta: PieceMeta = await (await fetch(base + "piece.json")).json();
  let mod: any;
  try {
    // Relative helpers resolve through the same fresh URL prefix, so editing a helper also drops
    // the old module from a long-lived page's import cache.
    mod = await import(/* @vite-ignore */ freshHost(base) + "piece.js");
  } catch (e: any) {
    return { error: "piece.js failed to load: " + (e?.stack || e?.message || e) };
  }
  const canvas = document.createElement("canvas");
  const out: any[] = [];
  for (const seed of job.seeds) {
    const m = { ...meta, seed, ...(job.stillOnly ? { format: "png" as const } : {}) };
    const enc: any = await renderAll({ canvas, meta: m, mod, base, fileBase: job.fileBase, values: job.values }, { frame: job.frame });
    // JPEG beside the PNG when piece.json asks for one (frame 0, re-rendered so it is the still).
    if (meta.jpeg && !enc.gif) enc.jpg = canvas.toDataURL("image/jpeg", meta.jpeg).split(",")[1];
    // A small copy at the size people will see it (a YouTube thumbnail is about 160 px wide in lists).
    if (job.preview) {
      const s = document.createElement("canvas");
      s.width = job.preview; s.height = Math.round((job.preview * canvas.height) / canvas.width);
      const sc = s.getContext("2d")!;
      sc.imageSmoothingQuality = "high";
      sc.drawImage(canvas, 0, 0, s.width, s.height);
      enc.preview = s.toDataURL("image/png").split(",")[1];
    }
    // A region at full size, so an agent can inspect small type and fine texture the whole image hides.
    if (job.crop && out.length === 0) {
      const [cx, cy, cw, ch] = job.crop.map((v) => Math.max(0, Math.round(v)));
      const k = document.createElement("canvas");
      k.width = Math.max(1, Math.min(cw, canvas.width - cx)); k.height = Math.max(1, Math.min(ch, canvas.height - cy));
      k.getContext("2d")!.drawImage(canvas, cx, cy, k.width, k.height, 0, 0, k.width, k.height);
      enc.crop = k.toDataURL("image/png").split(",")[1];
    }
    // Measure the first seed only; variants are for comparing ideas.
    out.push({ seed, ...enc, ...(out.length === 0 ? { stats: imageStats(canvas) } : {}) });
  }
  // With several seeds, also draw a labelled contact sheet so the agent can compare them at once.
  let sheet: string | undefined;
  if (out.length > 1) {
    const [w, h] = meta.size;
    const cols = Math.min(out.length, 3), rows = Math.ceil(out.length / cols);
    const cw = 480, ch = Math.round((cw * h) / w), pad = 24, lab = 28;
    const s = document.createElement("canvas");
    s.width = cols * cw + (cols + 1) * pad;
    s.height = rows * (ch + lab) + (rows + 1) * pad;
    const c = s.getContext("2d")!;
    c.fillStyle = "#1b1b1b";
    c.fillRect(0, 0, s.width, s.height);
    for (let i = 0; i < out.length; i++) {
      const img = new Image();
      img.src = "data:image/png;base64," + out[i].png;
      await img.decode();
      const x = pad + (i % cols) * (cw + pad), y = pad + Math.floor(i / cols) * (ch + lab + pad);
      c.drawImage(img, x, y + lab, cw, ch);
      c.fillStyle = "#bdbdbd";
      c.font = '500 16px "Geist Mono"';
      c.fillText("seed " + out[i].seed, x, y + 18);
    }
    sheet = s.toDataURL("image/png").split(",")[1];
  }
  return { meta, out, sheet };
};
(window as any).gmReady = true;
