/*
 * runtime.ts — runs a piece. Builds the `g` object a piece draws with, calls the piece's
 * render function, records the elements it drew, and runs the rule checks.
 *
 * Used by src/app/render-page.ts (headless renders for the `graphic` CLI) and by the app's
 * stage (src/app/ui/Stage.tsx), so a piece looks the same in both. `initEngine` loads the
 * library fonts once per page; `renderPiece` is called for every render, slider move and drag.
 */

import { makeRng, makeNoise, setRngVersion } from "./rng";
import * as color from "./color";
import { fx, newLayer, Layer, Src } from "./fx";
import { makeGen } from "./gen";
import { layoutText, drawText, fontString, pendingWidths, readyWidths, TextOpts } from "./type";
import { runChecks, safeBox } from "./checks";
import type { Box, Element, GridInfo, PieceMeta, RenderResult } from "./types";

export interface PieceModule { default: (g: any, p: Record<string, any>) => void | Promise<void> }

export interface RenderJob {
  canvas: HTMLCanvasElement;
  meta: PieceMeta;
  mod: PieceModule;
  /** URL of the piece folder, ending in "/". Relative asset paths resolve against it. */
  base: string;
  /** URL prefix for absolute file paths (the app's file protocol). */
  fileBase?: string;
  /** Control values; missing ones fall back to the defaults in meta.params. */
  values?: Record<string, any>;
  frame?: number;
}

let fontsReady: Promise<void> | null = null;
export const loadedFamilies: string[] = [];
// The library list and where its files are served, kept for loading width faces later (loadWidths).
let library: { family: string; file: string; weight: string; style: string }[] = [];
let libraryBase = "";

/**
 * Register the width faces pieces asked for ("Roboto Flex@37.5"): the same file as the library family, with
 * `stretch` set to that width, which makes Chrome draw the variable font at that wdth. Called by renderPiece.
 */
async function loadWidths() {
  const keys = [...pendingWidths];
  pendingWidths.clear();
  await Promise.all(keys.map(async (key) => {
    const at = key.lastIndexOf("@"), fam = key.slice(0, at), n = key.slice(at + 1);
    const files = library.filter((f) => f.family === fam);
    if (!files.length) console.warn(`stretch: ${fam} is not a library font, so a numeric width cannot be set; use a keyword`);
    for (const f of files) {
      try {
        const face = new FontFace(key, `url("${libraryBase}${encodeURIComponent(f.file)}")`, { weight: f.weight, style: f.style, stretch: `${n}%` });
        await face.load();
        (document as any).fonts.add(face);
      } catch (e) { console.warn("width face failed", key, e); }
    }
    readyWidths.add(key);
  }));
}

/** Load every library font as a FontFace. Called once per page before the first render. */
export function initEngine(fontBase: string): Promise<void> {
  if (fontsReady) return fontsReady;
  fontsReady = (async () => {
    const list: { family: string; file: string; weight: string; style: string }[] = await (await fetch(fontBase + "fonts.json")).json();
    library = list;
    libraryBase = fontBase;
    await Promise.all(
      list.map(async (f) => {
        try {
          const face = new FontFace(f.family, `url("${fontBase}${encodeURIComponent(f.file)}")`, { weight: f.weight, style: f.style });
          await face.load();
          (document as any).fonts.add(face);
          if (!loadedFamilies.includes(f.family)) loadedFamilies.push(f.family);
        } catch (e) {
          console.warn("font failed", f.file, e);
        }
      }),
    );
  })();
  return fontsReady;
}

const imageCache = new Map<string, Promise<HTMLImageElement>>();
/** Mirror an image for g.cover / g.contain: "x" flips left-right, "y" top-bottom, "xy" both. */
type Flip = "x" | "y" | "xy";
function drawFlipped(c: CanvasRenderingContext2D, img: Src, x: number, y: number, w: number, h: number, flip?: Flip) {
  if (!flip) { c.drawImage(img as CanvasImageSource, x, y, w, h); return; }
  const fx = flip.includes("x"), fy = flip.includes("y");
  c.save();
  c.translate(fx ? x + w : x, fy ? y + h : y);
  c.scale(fx ? -1 : 1, fy ? -1 : 1);
  c.drawImage(img as CanvasImageSource, 0, 0, w, h);
  c.restore();
}

/** Results of g.memo, kept across renders in the same page (the app's canvas). */
const memoCache = new Map<string, { deps: string; value: any }>();
/** Forget cached images and memo results (the editor calls this when a piece's files change; the render page before every CLI render). */
export function clearImageCache() { imageCache.clear(); memoCache.clear(); }

function loadImage(url: string): Promise<HTMLImageElement> {
  let p = imageCache.get(url);
  if (!p) {
    p = new Promise((res, rej) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => res(img);
      img.onerror = () => rej(new Error("Could not load image " + url));
      img.src = url;
    });
    imageCache.set(url, p);
  }
  return p;
}

/** Values for each control: the passed value, else the default stored in piece.json. */
export function paramValues(meta: PieceMeta, values?: Record<string, any>): Record<string, any> {
  const p: Record<string, any> = {};
  for (const prm of meta.params ?? []) p[prm.id] = prm.value;
  return { ...p, ...(values ?? {}) };
}

/**
 * Render a piece once. If it asked for numeric text widths that are not loaded yet, load them and render again,
 * so the result is always drawn with the right faces (the first pass fell back to another font).
 */
export async function renderPiece(job: RenderJob): Promise<RenderResult> {
  // Hold the piece's console output from the first pass: if it is re-run, only the second pass's lines print.
  const held: [string, any[]][] = [];
  const orig: Record<string, (...a: any[]) => void> = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  for (const k of Object.keys(orig)) (console as any)[k] = (...a: any[]) => held.push([k, a]);
  let r: RenderResult;
  try { r = await renderOnce(job); } finally { Object.assign(console, orig); }
  if (!pendingWidths.size) { for (const [k, a] of held) orig[k](...a); return r; }
  await loadWidths();
  return renderOnce(job);
}

async function renderOnce(job: RenderJob): Promise<RenderResult> {
  const t0 = performance.now();
  const { meta, canvas } = job;
  const [W, H] = meta.size;
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.filter = "none";
  ctx.clearRect(0, 0, W, H);

  const seed = meta.seed ?? 1;
  // Seed mixing: version 2 for pieces made by `graphic new` since 2026-11-26, version 1 for older ones (rng.ts).
  setRngVersion(meta.rng ?? 1);
  const frames = meta.format === "gif" ? meta.frames ?? 48 : 1;
  const frame = job.frame ?? 0;
  const moves = meta.moves ?? {};
  const elements: Element[] = [];
  const grids: GridInfo = { x: [], y: [] };
  const short = Math.min(W, H);
  const safe = safeBox(meta);

  const resolve = (path: string) => {
    if (/^(https?|data|blob|gmfile):/.test(path)) return path;
    if (path.startsWith("/")) return (job.fileBase ?? "file://") + path.split("/").map(encodeURIComponent).join("/");
    return new URL(path, job.base).toString();
  };

  /** Contrast of a colour against the pixels in a box, as the 10th percentile (90% of the area passes). */
  // Turning elements. `turnedBounds` is the axis-aligned box a box covers once turned `deg` degrees about its
  // centre (what the checks and the canvas selection use); `turned` runs a draw call with the context turned.
  const turnedBounds = (b: Box, deg: number): Box => {
    if (!deg) return b;
    const t = (deg * Math.PI) / 180, cs = Math.abs(Math.cos(t)), sn = Math.abs(Math.sin(t));
    const w = b.w * cs + b.h * sn, h = b.w * sn + b.h * cs;
    return { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h };
  };
  const turned = (c: CanvasRenderingContext2D, b: Box, deg: number, draw: () => void) => {
    if (!deg) return draw();
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    c.save(); c.translate(cx, cy); c.rotate((deg * Math.PI) / 180); c.translate(-cx, -cy);
    draw();
    c.restore();
  };

  const contrastUnder = (c: CanvasRenderingContext2D, b: Box, colors: string[], id = "") => {
    // A box with NaN or Infinity used to crash inside getImageData with "Value is not of type 'long'", which
    // tells an agent nothing. Name the element and the bad numbers instead (headless climb, 5 Dec).
    if (![b.x, b.y, b.w, b.h].every(Number.isFinite)) {
      throw new Error(`text ${JSON.stringify(id)} has a box that is not a number (x ${b.x}, y ${b.y}, w ${b.w}, h ${b.h}); check the x, y, w, size and font you passed`);
    }
    const x = Math.max(0, Math.floor(b.x)), y = Math.max(0, Math.floor(b.y));
    const w = Math.min(W - x, Math.ceil(b.w)), h = Math.min(H - y, Math.ceil(b.h));
    if (w <= 0 || h <= 0) return undefined;
    const d = c.getImageData(x, y, w, h).data;
    const stride = Math.max(1, Math.floor(Math.sqrt((w * h) / 4000)));
    const lums: number[] = [];
    for (let yy = 0; yy < h; yy += stride)
      for (let xx = 0; xx < w; xx += stride) {
        const i = (yy * w + xx) * 4;
        if (d[i + 3] < 16) continue;
        lums.push(color.lumRGB(d[i], d[i + 1], d[i + 2]));
      }
    if (!lums.length) return undefined;
    let worst = 21;
    for (const col of colors) {
      const lt = color.lum(col);
      const cs = lums.map((l) => color.contrastLum(lt, l)).sort((a, b) => a - b);
      worst = Math.min(worst, cs[Math.floor(cs.length * 0.1)]);
    }
    return worst;
  };

  const rand = makeRng(seed);
  const noise = makeNoise(seed);

  const g: any = {
    w: W, h: H, canvas, ctx, seed, frame, frames, fps: meta.fps ?? 24,
    /** Loop time in [0, 1): frame / frames. 0 for still images. */
    t: frames > 1 ? frame / frames : 0,
    short, safe, margin: safe.x,
    rand,
    rng: (n = 0) => makeRng(seed * 1009 + n),
    noise,
    fbm: noise.fbm,
    color, palettes: color.palettes,
    fx,
    gen: makeGen(ctx, W, H, seed),
    /** A blank layer, the size of the canvas unless w and h are given. Full-size layers keep dither grids aligned. */
    layer: (w = W, h = H): Layer => newLayer(w, h),
    /** Box from fractions of the canvas: g.frac(0.1, 0.2, 0.5, 0.3). */
    frac: (x: number, y: number, w: number, h: number): Box => ({ x: x * W, y: y * H, w: w * W, h: h * H }),
    fill: (c: string, target: CanvasRenderingContext2D = ctx) => { target.save(); target.fillStyle = c; target.fillRect(0, 0, W, H); target.restore(); },
    /** Draw a layer or image onto the main canvas (or opts.ctx). */
    draw: (src: Src, o: { x?: number; y?: number; w?: number; h?: number; alpha?: number; blend?: GlobalCompositeOperation; ctx?: CanvasRenderingContext2D } = {}) => {
      const c = o.ctx ?? ctx;
      c.save();
      c.globalAlpha = o.alpha ?? 1;
      if (o.blend) c.globalCompositeOperation = o.blend;
      const s = src as any;
      c.drawImage(src as CanvasImageSource, o.x ?? 0, o.y ?? 0, o.w ?? s.width ?? W, o.h ?? s.height ?? H);
      c.restore();
    },
    image: (path: string) => loadImage(resolve(path)),
    /** Load a font file from the piece's assets under a family name. */
    font: async (path: string, family: string, desc: FontFaceDescriptors = {}) => {
      const face = new FontFace(family, `url("${resolve(path)}")`, desc);
      await face.load();
      (document as any).fonts.add(face);
    },
    /** Draw an image covering a box (cropped to fill), like CSS object-fit: cover. */
    cover: (img: Src, box: Box = { x: 0, y: 0, w: W, h: H }, o: { focus?: [number, number]; zoom?: number; flip?: Flip; ctx?: CanvasRenderingContext2D } = {}) => {
      const c = o.ctx ?? ctx, s = img as any;
      const iw = s.naturalWidth || s.width, ih = s.naturalHeight || s.height;
      const k = Math.max(box.w / iw, box.h / ih) * (o.zoom ?? 1);
      const dw = iw * k, dh = ih * k;
      const [fx0, fy0] = o.focus ?? [0.5, 0.5];
      const dx = box.x + (box.w - dw) * fx0, dy = box.y + (box.h - dh) * fy0;
      c.save();
      c.beginPath();
      c.rect(box.x, box.y, box.w, box.h);
      c.clip();
      drawFlipped(c, img, dx, dy, dw, dh, o.flip);
      c.restore();
    },
    /** Draw an image fitted inside a box without cropping. Returns the drawn box. */
    contain: (img: Src, box: Box, o: { align?: [number, number]; flip?: Flip; ctx?: CanvasRenderingContext2D } = {}): Box => {
      const c = o.ctx ?? ctx, s = img as any;
      const iw = s.naturalWidth || s.width, ih = s.naturalHeight || s.height;
      const k = Math.min(box.w / iw, box.h / ih);
      const dw = iw * k, dh = ih * k;
      const [ax, ay] = o.align ?? [0.5, 0.5];
      const r = { x: box.x + (box.w - dw) * ax, y: box.y + (box.h - dh) * ay, w: dw, h: dh };
      drawFlipped(c, img, r.x, r.y, r.w, r.h, o.flip);
      return r;
    },
    /**
     * Set text. id names the element for the canvas and the checks; `why` is the note the canvas
     * shows. Returns the laid-out box (after any drag offset).
     */
    text: (id: string, str: string, o: TextOpts & { why?: string; role?: Element["role"]; ctx?: CanvasRenderingContext2D; movable?: boolean; bleed?: boolean; ornament?: boolean; anchor?: "top" | "middle" | "bottom"; group?: string; rotate?: number } = {}) => {
      const c = o.ctx ?? ctx;
      let L = layoutText(c, str, o, W);
      // anchor: y names the block's top (default), middle or bottom; re-lay out at the shifted y.
      if (o.anchor === "middle" || o.anchor === "bottom") {
        const shift = o.anchor === "middle" ? L.box.h / 2 : L.box.h;
        o = { ...o, y: (o.y ?? 0) - shift, size: L.size, fit: undefined };
        L = layoutText(c, str, o, W);
      }
      // Elements in one group move together when dragged in the canvas.
      const [dx, dy] = moves[o.group ?? id] ?? [0, 0];
      const laid = { x: L.box.x + dx, y: L.box.y + dy, w: L.box.w, h: L.box.h };
      // rotate turns the block about its centre; the recorded box is the turned block's bounds.
      const deg = o.rotate ?? 0, box = turnedBounds(laid, deg);
      const cols = [o.color ?? "#000"];
      if (!o.plain && str.includes("*") && o.accent?.color) cols.push(o.accent.color);
      // Measure what is behind the text before drawing it.
      const contrast = contrastUnder(c, box, cols, id);
      turned(c, laid, deg, () => drawText(c, L, o, W, dx, dy));
      elements.push({
        id, kind: "text", box, movable: o.movable ?? true, why: o.why, text: o.plain ? str : str.replace(/\*/g, ""),
        size: Math.round(L.size * 10) / 10, font: o.font ?? "Geist", color: o.color, role: o.role, contrast, bleed: o.bleed, ornament: o.ornament, group: o.group,
        rotate: deg || undefined,
      });
      return { ...box, size: L.size, lines: L.lines.length };
    },
    /** Lay out text without drawing it: {x, y, w, h, size, lines, cap}. Same options as g.text. */
    measure: (str: string, o: TextOpts = {}) => {
      const L = layoutText(o as any && (o as any).ctx ? (o as any).ctx : ctx, str, o, W);
      return { ...L.box, size: L.size, lines: L.lines.length, cap: L.cap, lineH: L.lineH };
    },
    /** Draw a movable non-text element (image, mark, shape) in a box. draw(ctx, box) does the drawing. */
    place: (id: string, box: Box, draw: (c: CanvasRenderingContext2D, b: Box) => void, o: { why?: string; kind?: "image" | "mark"; movable?: boolean; bleed?: boolean; ctx?: CanvasRenderingContext2D; group?: string; rotate?: number } = {}) => {
      const [dx, dy] = moves[o.group ?? id] ?? [0, 0];
      const b = { x: box.x + dx, y: box.y + dy, w: box.w, h: box.h };
      // rotate turns the drawing about the box centre; draw() still works in the unturned box.
      const deg = o.rotate ?? 0, c = o.ctx ?? ctx;
      turned(c, b, deg, () => draw(c, b));
      const bounds = turnedBounds(b, deg);
      elements.push({ id, kind: o.kind ?? "mark", box: bounds, movable: o.movable ?? true, why: o.why, bleed: o.bleed ?? true, group: o.group, rotate: deg || undefined });
      return b;
    },
    /**
     * Set one line of text along a circle. r is the radius of the letters' middle (half cap height), at is
     * the angle of the text's centre in degrees clockwise from the top (0 top, 90 right, 180 bottom). Text
     * reads clockwise with its tops outward; flip: true reads anticlockwise with tops inward, so text at the
     * bottom of a badge stays upright. Set top and bottom lines on the same r to share one ring.
     * Returns { from, to } in degrees and the cap height.
     */
    arcText: (id: string, str: string, o: { cx: number; cy: number; r: number; at?: number; size?: number; font?: string; weight?: number | string; style?: "normal" | "italic"; stretch?: string | number; color?: string; tracking?: number; flip?: boolean; why?: string; role?: Element["role"]; ctx?: CanvasRenderingContext2D; movable?: boolean; group?: string }) => {
      const c = o.ctx ?? ctx, size = o.size ?? 24;
      const [dx, dy] = moves[o.group ?? id] ?? [0, 0];
      const cx = o.cx + dx, cy = o.cy + dy;
      c.save();
      c.font = fontString(o as TextOpts, size, false);
      c.letterSpacing = "0px";
      c.textBaseline = "alphabetic";
      const cap = c.measureText("H").actualBoundingBoxAscent || size * 0.7;
      const track = (o.tracking ?? 0) * size;
      const chars = [...str];
      const widths = chars.map((ch) => c.measureText(ch).width);
      const total = widths.reduce((a, w) => a + w, 0) + track * Math.max(0, chars.length - 1);
      // Baseline radius: tops outward means the baseline sits half a cap inside r, tops inward half a cap outside.
      const rb = o.flip ? o.r + cap / 2 : o.r - cap / 2;
      const span = total / rb; // radians the line covers on the baseline circle
      const dir = o.flip ? -1 : 1;
      const at = ((o.at ?? (o.flip ? 180 : 0)) * Math.PI) / 180;
      let a = at - (dir * span) / 2;
      const parts: Box[] = [];
      // Measure contrast over the glyph boxes before drawing (a box per glyph, from its centre point).
      const glyphs = chars.map((ch, i) => {
        const mid = a + (dir * (widths[i] / 2)) / rb;
        a += (dir * (widths[i] + track)) / rb;
        const px = cx + o.r * Math.sin(mid), py = cy - o.r * Math.cos(mid);
        const s = Math.max(widths[i], cap);
        parts.push({ x: px - s / 2, y: py - s / 2, w: s, h: s });
        return { ch, mid, w: widths[i] };
      });
      const xs = parts.flatMap((p) => [p.x, p.x + p.w]), ys = parts.flatMap((p) => [p.y, p.y + p.h]);
      const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
      const contrast = Math.min(...parts.map((p) => contrastUnder(c, p, [o.color ?? "#000"], id) ?? 21));
      c.fillStyle = o.color ?? "#000";
      for (const gl of glyphs) {
        if (gl.ch === " ") continue;
        c.save();
        c.translate(cx + rb * Math.sin(gl.mid), cy - rb * Math.cos(gl.mid));
        c.rotate(gl.mid + (o.flip ? Math.PI : 0));
        c.fillText(gl.ch, -gl.w / 2, 0);
        c.restore();
      }
      c.restore();
      elements.push({
        id, kind: "text", box, parts, movable: o.movable ?? true, why: o.why, text: str, size: Math.round(size * 10) / 10,
        font: o.font ?? "Geist", color: o.color, role: o.role, contrast, group: o.group,
      });
      const deg = (x: number) => Math.round(((x * 180) / Math.PI) * 10) / 10;
      return { from: deg(at - (dir * span) / 2), to: deg(at + (dir * span) / 2), cap };
    },
    /**
     * Reuse a slow result (an effect on a photo, a big generated layer) until its deps change. deps is any
     * JSON value listing the control values the step reads; seed and size are added automatically. Returns
     * whatever fn returns (a promise stays a promise).
     */
    memo: (key: string, deps: any, fn: () => any) => {
      const k = job.base + "|" + key;
      const d = JSON.stringify([deps, seed, W, H]);
      const hit = memoCache.get(k);
      if (hit && hit.deps === d) return hit.value;
      const value = fn();
      memoCache.set(k, { deps: d, value });
      return value;
    },
    /** Attach a note to an element after the fact. */
    note: (id: string, why: string) => { const e = elements.find((x) => x.id === id); if (e) e.why = why; },
    /**
     * A column grid inside the safe area (or opts.box). col(i, span) gives {x, w}; row(i, span)
     * gives {y, h}. The canvas snaps dragged elements to its lines.
     */
    grid: (o: { cols?: number; rows?: number; gutter?: number; box?: Box } = {}) => {
      const b = o.box ?? safe, cols = o.cols ?? 12, rows = o.rows ?? 0, gut = o.gutter ?? Math.round(short * 0.02);
      const cw = (b.w - gut * (cols - 1)) / cols;
      const rh = rows ? (b.h - gut * (rows - 1)) / rows : 0;
      for (let i = 0; i < cols; i++) grids.x.push(b.x + i * (cw + gut), b.x + i * (cw + gut) + cw);
      for (let i = 0; i < rows; i++) grids.y.push(b.y + i * (rh + gut), b.y + i * (rh + gut) + rh);
      return {
        box: b, gutter: gut, colW: cw, rowH: rh,
        col: (i: number, span = 1) => ({ x: b.x + i * (cw + gut), w: span * cw + (span - 1) * gut }),
        row: (i: number, span = 1) => ({ y: b.y + i * (rh + gut), h: span * rh + (span - 1) * gut }),
      };
    },
    ease: {
      inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
      out: (t: number) => 1 - Math.pow(1 - t, 3),
      in: (t: number) => t * t * t,
      /** 0 → 1 → 0 over one loop: smooth back-and-forth motion for GIFs. */
      pingpong: (t: number) => 0.5 - 0.5 * Math.cos(t * Math.PI * 2),
    },
    lerp: (a: number, b: number, t: number) => a + (b - a) * t,
    clamp: (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v)),
    map: (v: number, a: number, b: number, c: number, d: number) => c + ((v - a) / (b - a)) * (d - c),
  };

  const p = paramValues(meta, job.values);
  g.p = p;
  let error: string | undefined;
  try {
    await job.mod.default(g, p);
  } catch (e: any) {
    error = (e && (e.stack || e.message)) || String(e);
  }
  const checks = error ? [] : runChecks(meta, elements);
  return { size: [W, H], elements, checks, grids, ms: Math.round(performance.now() - t0), error };
}
