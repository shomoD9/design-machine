/*
 * fx.ts — surface effects: dither, ASCII, halftone, line screen, gradient maps, grain, CRT and more.
 *
 * Every effect takes a source (a canvas, a layer, or an image) and returns a new layer the same
 * size, so effects chain: `g.fx.grain(g.fx.dither(photo, {...}), {...})`. Exposed to pieces as
 * `g.fx` by runtime.ts. `newLayer` is also used by runtime.ts for `g.layer()` and by gen.ts.
 * Effects run on the CPU over ImageData; at 1080×1350 each one takes a few to a few tens of
 * milliseconds, fast enough for the canvas sliders in the app.
 */

import { rgb, luma, mix, RGB } from "./color";
import { makeRng } from "./rng";

/** A drawing surface: a canvas element with its 2D context attached. */
export type Layer = HTMLCanvasElement & { ctx: CanvasRenderingContext2D; canvas: HTMLCanvasElement };
export type Src = HTMLCanvasElement | HTMLImageElement | ImageBitmap | Layer;

export function newLayer(w: number, h: number): Layer {
  const c = document.createElement("canvas") as Layer;
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  c.ctx = c.getContext("2d", { willReadFrequently: true })!;
  c.canvas = c; // a layer is its own canvas; .canvas is there for code that expects one
  return c;
}

const sizeOf = (src: Src): [number, number] => {
  const s = src as any;
  return [s.naturalWidth || s.width, s.naturalHeight || s.height];
};

/** Copy a source into a fresh layer of the same size (optionally over a solid colour). */
function copy(src: Src, under?: string): Layer {
  const [w, h] = sizeOf(src);
  const L = newLayer(w, h);
  if (under) { L.ctx.fillStyle = under; L.ctx.fillRect(0, 0, w, h); }
  L.ctx.drawImage(src as CanvasImageSource, 0, 0, w, h);
  return L;
}

/** Downsample a source to (w, h) with smoothing, returning its pixels. */
function sample(src: Src, w: number, h: number, under?: string): ImageData {
  const L = newLayer(w, h);
  if (under) { L.ctx.fillStyle = under; L.ctx.fillRect(0, 0, w, h); }
  L.ctx.imageSmoothingEnabled = true;
  L.ctx.imageSmoothingQuality = "high";
  L.ctx.drawImage(src as CanvasImageSource, 0, 0, w, h);
  return L.ctx.getImageData(0, 0, w, h);
}

/** Shared tone controls: brightness and contrast shift the tone, gamma bends it. */
export interface Tone { brightness?: number; contrast?: number; gamma?: number; invert?: boolean }
function toneOf(t: number, o: Tone): number {
  if (o.invert) t = 1 - t;
  t = (t - 0.5) * (1 + (o.contrast ?? 0)) + 0.5 + (o.brightness ?? 0);
  t = Math.min(1, Math.max(0, t));
  if (o.gamma && o.gamma !== 1) t = Math.pow(t, o.gamma);
  return t;
}

// ---------- dither ----------

/** Bayer threshold matrix of size n (2, 4, 8), values in [0, 1). */
function bayer(n: number): number[] {
  let m = [0];
  let size = 1;
  while (size < n) {
    const next = new Array(size * 2 * size * 2);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const v = m[y * size + x] * 4;
        next[y * 2 * size + x] = v;
        next[y * 2 * size + x + size] = v + 2;
        next[(y + size) * 2 * size + x] = v + 3;
        next[(y + size) * 2 * size + x + size] = v + 1;
      }
    m = next;
    size *= 2;
  }
  return m.map((v) => (v + 0.5) / (n * n));
}

/** A 64×64 blue-ish noise threshold map: high-passed white noise, ranked to a uniform spread. */
let BLUE: Float32Array | null = null;
function blueNoise(): Float32Array {
  if (BLUE) return BLUE;
  const N = 64, rng = makeRng(1337);
  const w = new Float32Array(N * N).map(() => rng());
  const hp = new Float32Array(N * N);
  // Subtracting a wrapped 5×5 box blur removes low frequencies, leaving the fine, even grain.
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let s = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) s += w[((y + dy + N) % N) * N + ((x + dx + N) % N)];
      hp[y * N + x] = w[y * N + x] - s / 25;
    }
  const idx = Array.from(hp.keys()).sort((a, b) => hp[a] - hp[b]);
  BLUE = new Float32Array(N * N);
  idx.forEach((i, r) => (BLUE![i] = (r + 0.5) / (N * N)));
  return BLUE;
}

export interface DitherOpts extends Tone {
  method?: "bayer2" | "bayer4" | "bayer8" | "floyd" | "atkinson" | "blue";
  /** Dark tones take ink, light tones take paper. */
  ink?: string;
  paper?: string;
  /** Colours ordered dark to light; replaces ink/paper for multi-level dithers. */
  palette?: string[];
  /** With ink/paper only: number of tone steps (2 = pure ink and paper; 3+ adds mixed inks between). */
  levels?: number;
  /** Pixel size: 1 is fine, 3-6 gives the chunky screen look. */
  scale?: number;
  /** Keep the source's transparency instead of filling it with paper. */
  keepAlpha?: boolean;
  /** Make the lightest ink (the paper) transparent, so only the ink dots remain to draw over another ground. */
  clearPaper?: boolean;
  /**
   * "tone" (default) maps brightness onto the palette, which must run dark to light. "color" gives each pixel
   * the nearest palette colour, in any order, so a photo keeps its hues in a fixed set of inks (pixel art).
   */
  match?: "tone" | "color";
}

/** Nearest-colour dither for `match: "color"`: fills `out` with palette indices. */
function ditherByColor(d: Uint8ClampedArray, sw: number, sh: number, pal: RGB[], method: string, out: Uint8Array) {
  const nearest = (r: number, g: number, b: number) => {
    let best = 0, bd = Infinity;
    for (let k = 0; k < pal.length; k++) {
      // Weighted RGB distance: green counts most, as the eye does.
      const dr = r - pal[k][0], dg = g - pal[k][1], db = b - pal[k][2];
      const dist = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
      if (dist < bd) { bd = dist; best = k; }
    }
    return best;
  };
  if (method === "floyd" || method === "atkinson") {
    // Error diffusion per channel.
    const v = new Float32Array(sw * sh * 3);
    for (let i = 0; i < sw * sh; i++) { v[i * 3] = d[i * 4]; v[i * 3 + 1] = d[i * 4 + 1]; v[i * 3 + 2] = d[i * 4 + 2]; }
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++) {
        const i = y * sw + x;
        const q = nearest(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]);
        out[i] = q;
        const e = [v[i * 3] - pal[q][0], v[i * 3 + 1] - pal[q][1], v[i * 3 + 2] - pal[q][2]];
        const add = (dx: number, dy: number, f: number) => {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || xx >= sw || yy >= sh) return;
          const j = (yy * sw + xx) * 3;
          v[j] += e[0] * f; v[j + 1] += e[1] * f; v[j + 2] += e[2] * f;
        };
        if (method === "floyd") { add(1, 0, 7 / 16); add(-1, 1, 3 / 16); add(0, 1, 5 / 16); add(1, 1, 1 / 16); }
        else { add(1, 0, 1 / 8); add(2, 0, 1 / 8); add(-1, 1, 1 / 8); add(0, 1, 1 / 8); add(1, 1, 1 / 8); add(0, 2, 1 / 8); }
      }
  } else {
    // Ordered: nudge each pixel by the threshold map before picking the nearest ink.
    const n = method === "bayer2" ? 2 : method === "bayer8" ? 8 : 4;
    const m = method === "blue" ? blueNoise() : bayer(n);
    const mn = method === "blue" ? 64 : n;
    const spread = 255 / Math.max(2, pal.length - 1);
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++) {
        const i = y * sw + x, off = (m[(y % mn) * mn + (x % mn)] - 0.5) * spread;
        out[i] = nearest(d[i * 4] + off, d[i * 4 + 1] + off, d[i * 4 + 2] + off);
      }
  }
}

export function dither(src: Src, o: DitherOpts = {}): Layer {
  const [w, h] = sizeOf(src);
  const scale = Math.max(1, o.scale ?? 2);
  const sw = Math.ceil(w / scale), sh = Math.ceil(h / scale);
  const ink = o.ink ?? "#0b0b0b", paper = o.paper ?? "#f2f0eb";
  const steps = Math.max(2, o.levels ?? 2);
  const pal: RGB[] = (o.palette ?? Array.from({ length: steps }, (_, i) => mix(ink, paper, i / (steps - 1)))).map(rgb);
  // Tone dithering maps dark pixels to the first ink, so the palette must run dark to light; sort it rather
  // than invert the image when it is given the other way round (match: "color" keeps the given order).
  if (o.match !== "color") pal.sort((a, b) => luma(a[0], a[1], a[2]) - luma(b[0], b[1], b[2]));
  const N = pal.length;
  const lightest = pal[N - 1];
  const img = sample(src, sw, sh, o.keepAlpha ? undefined : (o.palette ? `rgb(${lightest[0]},${lightest[1]},${lightest[2]})` : o.paper ?? "#f2f0eb"));
  const d = img.data;
  const t = new Float32Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) t[i] = toneOf(luma(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]), o);
  const out = new Uint8Array(sw * sh); // chosen palette index per pixel
  const method = o.method ?? "bayer4";

  if (o.match === "color" && o.palette) {
    ditherByColor(d, sw, sh, pal, method, out);
  } else if (method === "floyd" || method === "atkinson") {
    // Error diffusion: quantise each pixel, push the rounding error to unvisited neighbours.
    const v = t.map((x) => x * (N - 1));
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++) {
        const i = y * sw + x;
        const q = Math.max(0, Math.min(N - 1, Math.round(v[i])));
        out[i] = q;
        const e = v[i] - q;
        const add = (dx: number, dy: number, f: number) => {
          const xx = x + dx, yy = y + dy;
          if (xx >= 0 && xx < sw && yy < sh) v[yy * sw + xx] += e * f;
        };
        if (method === "floyd") {
          add(1, 0, 7 / 16); add(-1, 1, 3 / 16); add(0, 1, 5 / 16); add(1, 1, 1 / 16);
        } else {
          // Atkinson spreads only 6/8 of the error, which keeps highlights and shadows clean.
          add(1, 0, 1 / 8); add(2, 0, 1 / 8); add(-1, 1, 1 / 8); add(0, 1, 1 / 8); add(1, 1, 1 / 8); add(0, 2, 1 / 8);
        }
      }
  } else {
    // Ordered dither: compare the fractional tone between two palette steps with a threshold map.
    const n = method === "bayer2" ? 2 : method === "bayer8" ? 8 : 4;
    const m = method === "blue" ? blueNoise() : bayer(n);
    const mn = method === "blue" ? 64 : n;
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++) {
        const i = y * sw + x;
        const v = t[i] * (N - 1);
        const base = Math.min(N - 2, Math.floor(v));
        const frac = v - base;
        out[i] = Math.max(0, base + (frac > m[(y % mn) * mn + (x % mn)] ? 1 : 0));
      }
  }

  for (let i = 0; i < sw * sh; i++) {
    const c = pal[out[i]];
    d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2];
    if (o.clearPaper && out[i] === N - 1) d[i * 4 + 3] = 0;
    else if (o.keepAlpha) d[i * 4 + 3] = d[i * 4 + 3] > 127 ? 255 : 0;
    else d[i * 4 + 3] = 255;
  }
  const small = newLayer(sw, sh);
  small.ctx.putImageData(img, 0, 0);
  const L = newLayer(w, h);
  L.ctx.imageSmoothingEnabled = false; // keep hard pixel edges when scaling up
  L.ctx.drawImage(small, 0, 0, sw * scale, sh * scale);
  return L;
}

// ---------- ASCII ----------

export interface AsciiOpts extends Tone {
  /** Cell height in px; cell width is 0.6 of it (a monospace advance). */
  cell?: number;
  /** Characters from sparse to dense. Dark tones get dense characters. */
  chars?: string;
  font?: string;
  weight?: number;
  ink?: string;
  paper?: string | null;
  /** "mono" draws every character in ink; "source" uses the colour under each cell. */
  color?: "mono" | "source";
}

export function ascii(src: Src, o: AsciiOpts = {}): Layer {
  const [w, h] = sizeOf(src);
  const ch = Math.max(4, o.cell ?? 14);
  const cw = ch * 0.6;
  const cols = Math.ceil(w / cw), rows = Math.ceil(h / ch);
  const chars = o.chars ?? " .:-=+*#%@";
  const img = sample(src, cols, rows, o.paper ?? undefined);
  const d = img.data;
  const L = newLayer(w, h);
  const c = L.ctx;
  if (o.paper !== null) { c.fillStyle = o.paper ?? "#0b0b0b"; c.fillRect(0, 0, w, h); }
  c.font = `${o.weight ?? 500} ${ch}px "${o.font ?? "JetBrains Mono"}"`;
  c.textBaseline = "top";
  const ink = o.ink ?? "#e9e6df";
  // Dense characters carry more ink; on a dark paper with light ink, light tones are the "inked" ones.
  const darkPaper = o.paper != null && luma(...rgb(o.paper ?? "#0b0b0b")) < 0.5;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const i = (y * cols + x) * 4;
      if (d[i + 3] < 20) continue;
      let t = toneOf(luma(d[i], d[i + 1], d[i + 2]), o);
      const inked = darkPaper ? t : 1 - t;
      const k = Math.round(inked * (chars.length - 1));
      const glyph = chars[k];
      if (!glyph || glyph === " ") continue;
      c.fillStyle = o.color === "source" ? `rgb(${d[i]},${d[i + 1]},${d[i + 2]})` : ink;
      c.fillText(glyph, x * cw, y * ch);
    }
  return L;
}

// ---------- halftone ----------

export interface HalftoneOpts extends Tone {
  cell?: number;
  angle?: number;
  shape?: "dot" | "line" | "square" | "cross";
  ink?: string;
  paper?: string | null;
  /** Scales dot size; above 1 the dots merge sooner in the shadows. */
  gain?: number;
}

export function halftone(src: Src, o: HalftoneOpts = {}): Layer {
  const [w, h] = sizeOf(src);
  const cell = Math.max(2, o.cell ?? 10);
  const a = ((o.angle ?? 45) * Math.PI) / 180;
  const img = sample(src, w, h, o.paper ?? "#ffffff");
  const d = img.data;
  const L = newLayer(w, h);
  const c = L.ctx;
  if (o.paper !== null) { c.fillStyle = o.paper ?? "#f2f0eb"; c.fillRect(0, 0, w, h); }
  c.fillStyle = o.ink ?? "#0b0b0b";
  const gain = o.gain ?? 1;
  const cos = Math.cos(a), sin = Math.sin(a);
  // Walk a rotated grid big enough to cover the canvas diagonal.
  const R = Math.hypot(w, h) / 2, cx = w / 2, cy = h / 2;
  c.beginPath();
  for (let v = -R; v <= R; v += cell)
    for (let u = -R; u <= R; u += cell) {
      const x = cx + u * cos - v * sin, y = cy + u * sin + v * cos;
      if (x < -cell || y < -cell || x > w + cell || y > h + cell) continue;
      const px = Math.min(w - 1, Math.max(0, Math.round(x))), py = Math.min(h - 1, Math.max(0, Math.round(y)));
      const i = (py * w + px) * 4;
      const dark = 1 - toneOf(luma(d[i], d[i + 1], d[i + 2]), o);
      if (dark <= 0.01) continue;
      if (o.shape === "line") {
        const th = cell * Math.min(1, dark * gain);
        // A short rotated bar per cell; neighbouring bars join into one swelling line.
        c.moveTo(x - (cell / 2) * cos + (th / 2) * sin, y - (cell / 2) * sin - (th / 2) * cos);
        c.lineTo(x + (cell / 2) * cos + (th / 2) * sin, y + (cell / 2) * sin - (th / 2) * cos);
        c.lineTo(x + (cell / 2) * cos - (th / 2) * sin, y + (cell / 2) * sin + (th / 2) * cos);
        c.lineTo(x - (cell / 2) * cos - (th / 2) * sin, y - (cell / 2) * sin + (th / 2) * cos);
        c.closePath();
      } else if (o.shape === "square") {
        const s = cell * Math.min(1, Math.sqrt(dark) * gain);
        c.rect(x - s / 2, y - s / 2, s, s);
      } else if (o.shape === "cross") {
        const s = cell * Math.min(1, Math.sqrt(dark) * gain), t = s * 0.34;
        c.rect(x - s / 2, y - t / 2, s, t);
        c.rect(x - t / 2, y - s / 2, t, s);
      } else {
        // Dot area tracks darkness; 0.71 of the cell is the radius where dots touch.
        const r = cell * 0.71 * Math.sqrt(dark) * gain;
        c.moveTo(x + r, y);
        c.arc(x, y, r, 0, Math.PI * 2);
      }
    }
  c.fill();
  return L;
}

// ---------- line screen (engraving) ----------

export interface LineScreenOpts extends Tone {
  spacing?: number;
  angle?: number;
  /** Wave amplitude in px; gives the engraved lines a hand-cut ripple. */
  wave?: number;
  ink?: string;
  paper?: string | null;
}

export function lineScreen(src: Src, o: LineScreenOpts = {}): Layer {
  const [w, h] = sizeOf(src);
  const sp = Math.max(2, o.spacing ?? 6);
  const a = ((o.angle ?? 0) * Math.PI) / 180;
  const img = sample(src, w, h, "#ffffff");
  const d = img.data;
  const L = newLayer(w, h);
  const c = L.ctx;
  if (o.paper !== null) { c.fillStyle = o.paper ?? "#f2f0eb"; c.fillRect(0, 0, w, h); }
  c.fillStyle = o.ink ?? "#0b0b0b";
  const cos = Math.cos(a), sin = Math.sin(a);
  const R = Math.hypot(w, h) / 2, cx = w / 2, cy = h / 2;
  const step = 2;
  const wave = o.wave ?? 0;
  const tone = (x: number, y: number) => {
    const px = Math.min(w - 1, Math.max(0, Math.round(x))), py = Math.min(h - 1, Math.max(0, Math.round(y)));
    const i = (py * w + px) * 4;
    return 1 - toneOf(luma(d[i], d[i + 1], d[i + 2]), o);
  };
  for (let v = -R; v <= R; v += sp) {
    // Each line is one polygon: its top edge forward, its bottom edge back, thickness from tone.
    const top: number[] = [], bot: number[] = [];
    for (let u = -R; u <= R; u += step) {
      // Phase moves mostly along the line, so neighbouring lines ripple together instead of beating into moire.
      const off = wave ? Math.sin(u * 0.012 + v * 0.0015) * wave : 0;
      const x = cx + u * cos - (v + off) * sin, y = cy + u * sin + (v + off) * cos;
      const th = sp * 0.95 * tone(x, y);
      top.push(x + (th / 2) * sin, y - (th / 2) * cos);
      bot.push(x - (th / 2) * sin, y + (th / 2) * cos);
    }
    c.beginPath();
    c.moveTo(top[0], top[1]);
    for (let i = 2; i < top.length; i += 2) c.lineTo(top[i], top[i + 1]);
    for (let i = bot.length - 2; i >= 0; i -= 2) c.lineTo(bot[i], bot[i + 1]);
    c.closePath();
    c.fill();
  }
  return L;
}

// ---------- tone and colour maps ----------

/** Map tone to colours. Stops are colours spaced evenly, or [position, colour] pairs. */
export function gradientMap(src: Src, stops: (string | [number, string])[], o: Tone = {}): Layer {
  const L = copy(src);
  const [w, h] = [L.width, L.height];
  const st = stops.map((s, i) => (Array.isArray(s) ? s : [i / Math.max(1, stops.length - 1), s])) as [number, string][];
  const lut = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let k = 0;
    while (k < st.length - 2 && t > st[k + 1][0]) k++;
    const [p0, c0] = st[k], [p1, c1] = st[Math.min(k + 1, st.length - 1)];
    const f = p1 > p0 ? Math.min(1, Math.max(0, (t - p0) / (p1 - p0))) : 0;
    const A = rgb(c0), B = rgb(c1);
    lut[i * 3] = A[0] + (B[0] - A[0]) * f;
    lut[i * 3 + 1] = A[1] + (B[1] - A[1]) * f;
    lut[i * 3 + 2] = A[2] + (B[2] - A[2]) * f;
  }
  const img = L.ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const k = Math.round(toneOf(luma(d[i], d[i + 1], d[i + 2]), o) * 255) * 3;
    d[i] = lut[k]; d[i + 1] = lut[k + 1]; d[i + 2] = lut[k + 2];
  }
  L.ctx.putImageData(img, 0, 0);
  return L;
}

/** duotone(src, dark, light) or duotone(src, { dark, light, ...tone }). */
export function duotone(src: Src, dark: string | (Tone & { dark: string; light: string }), light?: string, o: Tone = {}): Layer {
  if (typeof dark === "object") return gradientMap(src, [dark.dark, dark.light], dark);
  return gradientMap(src, [dark, light ?? "#ffffff"], o);
}

export function posterize(src: Src, levels = 4): Layer {
  const L = copy(src);
  const img = L.ctx.getImageData(0, 0, L.width, L.height);
  const d = img.data, q = 255 / Math.max(1, levels - 1);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = Math.round(d[i] / q) * q; d[i + 1] = Math.round(d[i + 1] / q) * q; d[i + 2] = Math.round(d[i + 2] / q) * q;
  }
  L.ctx.putImageData(img, 0, 0);
  return L;
}

export function threshold(src: Src, o: Tone & { at?: number; ink?: string; paper?: string } = {}): Layer {
  const L = copy(src);
  const img = L.ctx.getImageData(0, 0, L.width, L.height);
  const d = img.data, ink = rgb(o.ink ?? "#0b0b0b"), paper = rgb(o.paper ?? "#f2f0eb"), at = o.at ?? 0.5;
  for (let i = 0; i < d.length; i += 4) {
    const c = toneOf(luma(d[i], d[i + 1], d[i + 2]), o) < at ? ink : paper;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
  }
  L.ctx.putImageData(img, 0, 0);
  return L;
}

export function pixelate(src: Src, size = 8): Layer {
  const [w, h] = sizeOf(src);
  const sw = Math.ceil(w / size), sh = Math.ceil(h / size);
  const small = newLayer(sw, sh);
  small.ctx.drawImage(src as CanvasImageSource, 0, 0, sw, sh);
  const L = newLayer(w, h);
  L.ctx.imageSmoothingEnabled = false;
  L.ctx.drawImage(small, 0, 0, sw * size, sh * size);
  return L;
}

// ---------- film and screen ----------

export interface GrainOpts { amount?: number; size?: number; mono?: boolean; seed?: number }

/** Add film grain. amount 0.04-0.12 is subtle to strong; size > 1 makes softer, larger grain. */
export function grain(src: Src, o: GrainOpts = {}): Layer {
  const L = copy(src);
  const [w, h] = [L.width, L.height];
  const size = Math.max(1, o.size ?? 1);
  const gw = Math.ceil(w / size), gh = Math.ceil(h / size);
  const rng = makeRng(o.seed ?? 7);
  const amp = (o.amount ?? 0.07) * 255;
  const n = new Float32Array(gw * gh * 3);
  for (let i = 0; i < n.length; i += 3) {
    const a = rng.gauss() * amp;
    n[i] = a;
    n[i + 1] = o.mono === false ? rng.gauss() * amp : a;
    n[i + 2] = o.mono === false ? rng.gauss() * amp : a;
  }
  const img = L.ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (Math.floor(y / size) * gw + Math.floor(x / size)) * 3;
      const i = (y * w + x) * 4;
      d[i] += n[k]; d[i + 1] += n[k + 1]; d[i + 2] += n[k + 2];
    }
  L.ctx.putImageData(img, 0, 0);
  return L;
}

export function blur(src: Src, radius = 8): Layer {
  const [w, h] = sizeOf(src);
  const L = newLayer(w, h);
  L.ctx.filter = `blur(${radius}px)`;
  L.ctx.drawImage(src as CanvasImageSource, 0, 0);
  L.ctx.filter = "none";
  return L;
}

export interface AdjustOpts { brightness?: number; contrast?: number; saturation?: number; hue?: number; gamma?: number }

/** Brightness, contrast and saturation are multipliers around 1; hue is degrees; gamma bends tone. */
export function adjust(src: Src, o: AdjustOpts = {}): Layer {
  const [w, h] = sizeOf(src);
  const L = newLayer(w, h);
  L.ctx.filter = `brightness(${o.brightness ?? 1}) contrast(${o.contrast ?? 1}) saturate(${o.saturation ?? 1}) hue-rotate(${o.hue ?? 0}deg)`;
  L.ctx.drawImage(src as CanvasImageSource, 0, 0, w, h);
  L.ctx.filter = "none";
  if (o.gamma && o.gamma !== 1) {
    const img = L.ctx.getImageData(0, 0, w, h), d = img.data;
    const lut = new Uint8ClampedArray(256).map((_, i) => 255 * Math.pow(i / 255, o.gamma!));
    for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
    L.ctx.putImageData(img, 0, 0);
  }
  return L;
}

/** Split red and blue channels sideways by offset px. */
export function chromatic(src: Src, offset = 2): Layer {
  const L = copy(src);
  const [w, h] = [L.width, L.height];
  const img = L.ctx.getImageData(0, 0, w, h), s = new Uint8ClampedArray(img.data), d = img.data;
  const o = Math.round(offset);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const xr = Math.min(w - 1, Math.max(0, x - o)), xb = Math.min(w - 1, Math.max(0, x + o));
      d[i] = s[(y * w + xr) * 4];
      d[i + 2] = s[(y * w + xb) * 4 + 2];
    }
  L.ctx.putImageData(img, 0, 0);
  return L;
}

export interface CrtOpts { scan?: number; strength?: number; aberration?: number; vignette?: number }

/** Scanlines every `scan` px, channel split, and a soft vignette. */
export function crt(src: Src, o: CrtOpts = {}): Layer {
  const L = (o.aberration ?? 1.5) > 0 ? chromatic(src, o.aberration ?? 1.5) : copy(src);
  const [w, h] = [L.width, L.height];
  const scan = Math.max(2, o.scan ?? 3), k = o.strength ?? 0.28;
  const c = L.ctx;
  c.fillStyle = `rgba(0,0,0,${k})`;
  for (let y = 0; y < h; y += scan) c.fillRect(0, y, w, Math.max(1, scan / 3));
  const vg = o.vignette ?? 0.35;
  if (vg > 0) {
    const g = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.6);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, `rgba(0,0,0,${vg})`);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }
  return L;
}

export interface GlowOpts { radius?: number; strength?: number; threshold?: number }

/** Bloom: blur the bright parts and add them back with a screen blend. */
export function glow(src: Src, o: GlowOpts = {}): Layer {
  const base = copy(src);
  const [w, h] = [base.width, base.height];
  const bright = copy(src);
  const img = bright.ctx.getImageData(0, 0, w, h), d = img.data, th = (o.threshold ?? 0.6) * 255;
  for (let i = 0; i < d.length; i += 4) {
    const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (v < th) { d[i] = d[i + 1] = d[i + 2] = 0; }
  }
  bright.ctx.putImageData(img, 0, 0);
  const b = blur(bright, o.radius ?? 24);
  base.ctx.globalCompositeOperation = "screen";
  base.ctx.globalAlpha = Math.min(1, o.strength ?? 0.8);
  base.ctx.drawImage(b, 0, 0);
  base.ctx.globalAlpha = 1;
  base.ctx.globalCompositeOperation = "source-over";
  return base;
}

export function invert(src: Src): Layer {
  const L = copy(src);
  const img = L.ctx.getImageData(0, 0, L.width, L.height), d = img.data;
  for (let i = 0; i < d.length; i += 4) { d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2]; }
  L.ctx.putImageData(img, 0, 0);
  return L;
}

/** Paint every visible pixel of src one flat colour, keeping its alpha: a cut-out printed in a single ink. */
export function fill(src: Src, color: string): Layer {
  const L = copy(src);
  L.ctx.globalCompositeOperation = "source-in";
  L.ctx.fillStyle = color;
  L.ctx.fillRect(0, 0, L.width, L.height);
  L.ctx.globalCompositeOperation = "source-over";
  return L;
}

/** Keep src only where mask has alpha (or, with `luminance`, where the mask is light). */
export function mask(src: Src, m: Src, o: { luminance?: boolean } = {}): Layer {
  const L = copy(src);
  let M: Src = m;
  if (o.luminance) {
    const ml = copy(m);
    const img = ml.ctx.getImageData(0, 0, ml.width, ml.height), d = img.data;
    for (let i = 0; i < d.length; i += 4) { d[i + 3] = luma(d[i], d[i + 1], d[i + 2]) * 255; }
    ml.ctx.putImageData(img, 0, 0);
    M = ml;
  }
  L.ctx.globalCompositeOperation = "destination-in";
  L.ctx.drawImage(M as CanvasImageSource, 0, 0, L.width, L.height);
  L.ctx.globalCompositeOperation = "source-over";
  return L;
}


/**
 * Cut a subject off a plain backdrop: pixels close to `color` (default: the average of the four corners) become
 * transparent. `tolerance` is the colour distance (0-1) that counts as backdrop; `soften` feathers the edge.
 */
export function key(src: Src, o: { color?: string; tolerance?: number; soften?: number } = {}): Layer {
  const L = copy(src);
  const [w, h] = [L.width, L.height];
  const img = L.ctx.getImageData(0, 0, w, h), d = img.data;
  let bg: RGB;
  if (o.color) bg = rgb(o.color);
  else {
    // Average a 4 px patch at each corner: museum and product photos sit on an even backdrop.
    let r = 0, g = 0, b = 0, n = 0;
    for (const [cx, cy] of [[0, 0], [w - 4, 0], [0, h - 4], [w - 4, h - 4]])
      for (let y = cy; y < cy + 4; y++) for (let x = cx; x < cx + 4; x++) { const i = (y * w + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
    bg = [r / n, g / n, b / n];
  }
  const tol = (o.tolerance ?? 0.12) * 441.7, soft = Math.max(1, (o.soften ?? 0.05) * 441.7);
  for (let i = 0; i < d.length; i += 4) {
    const dist = Math.hypot(d[i] - bg[0], d[i + 1] - bg[1], d[i + 2] - bg[2]);
    d[i + 3] = Math.round(d[i + 3] * Math.min(1, Math.max(0, (dist - tol) / soft)));
  }
  L.ctx.putImageData(img, 0, 0);
  return L;
}

/**
 * Cut a subject out of a photo on a plain backdrop by flood-filling from the image border: only backdrop
 * connected to the edge goes transparent, so light areas inside the subject stay. `tolerance` is the colour
 * distance (0-1) from the border colour that still counts as backdrop; `feather` softens the edge in px;
 * `choke` shrinks the matte by px to remove a halo.
 *
 * `edges` (0-1, default 0.5) changes how the fill grows. Outlines become a wall: a pixel whose local contrast
 * (Sobel gradient of luminance, after a 1 px blur) is above the threshold stops the fill even when its colour
 * is close to the backdrop, which keeps pale objects on pale backdrops (silver tools on grey card, marble on
 * plaster). The fill also grows pixel to pixel (each step may change colour a little), so a backdrop that
 * shades from light to dark goes in one pass; it starts from border pixels within `tolerance` of the border
 * colour and may reach pixels a little further (1.2x). Higher `edges` makes fainter outlines count. 0 is the old
 * behaviour: one colour, no walls. `holes: true` also clears backdrop enclosed by the subject (the inside of a saw frame, the
 * gap between compass legs): any enclosed region of backdrop colour larger than `minHole` (share of the image,
 * default 0.0004) goes transparent.
 */
export function cutout(src: Src, o: { tolerance?: number; feather?: number; choke?: number; color?: string; edges?: number; holes?: boolean; minHole?: number } = {}): Layer {
  const L = copy(src);
  const [w, h] = [L.width, L.height];
  const img = L.ctx.getImageData(0, 0, w, h), d = img.data;
  let bg: RGB;
  if (o.color) bg = rgb(o.color);
  else {
    // Median-ish border colour: average of border pixels.
    let r = 0, g = 0, b = 0, n = 0;
    const add = (x: number, y: number) => { const i = (y * w + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; };
    for (let x = 0; x < w; x += 4) { add(x, 0); add(x, h - 1); }
    for (let y = 0; y < h; y += 4) { add(0, y); add(w - 1, y); }
    bg = [r / n, g / n, b / n];
  }
  const tol = (o.tolerance ?? 0.14) * 441.7;
  // Edge wall: gradient magnitude of a lightly blurred luminance, 0..1. Threshold falls as `edges` rises.
  const edges = o.edges ?? 0.5;
  let wall: Uint8Array | null = null;
  if (edges > 0) {
    const lum = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) lum[i] = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
    // 3x3 box blur so paper grain and JPEG noise do not read as outlines.
    const bl = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sum = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && xx < w && yy >= 0 && yy < h) { sum += lum[yy * w + xx]; n++; }
      }
      bl[y * w + x] = sum / n;
    }
    const thr = 0.02 + (1 - edges) * 0.16;
    wall = new Uint8Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = bl[i - w + 1] + 2 * bl[i + 1] + bl[i + w + 1] - bl[i - w - 1] - 2 * bl[i - 1] - bl[i + w - 1];
      const gy = bl[i + w - 1] + 2 * bl[i + w] + bl[i + w + 1] - bl[i - w - 1] - 2 * bl[i - w] - bl[i - w + 1];
      if (Math.hypot(gx, gy) / 4 > thr) wall[i] = 1;
    }
  }
  const distBg = (i: number) => Math.hypot(d[i * 4] - bg[0], d[i * 4 + 1] - bg[1], d[i * 4 + 2] - bg[2]);
  // Without walls: backdrop is anything within tol of the border colour. With walls: not a wall pixel, within
  // 1.2 x tol, and reached in small colour steps (0.015 per pixel). Both numbers were tuned on two hard Met
  // photos, silver tools on grey card and a marble bust on a graded grey backdrop (2026-11-26); looser values
  // let the fill run into smooth marble.
  const guard = wall ? tol * 1.2 : tol;
  const isBg = (i: number) => (!wall || !wall[i]) && distBg(i) <= guard;
  const step = 0.015 * 441.7;
  const near = (i: number, j: number) => !wall || Math.hypot(d[i * 4] - d[j * 4], d[i * 4 + 1] - d[j * 4 + 1], d[i * 4 + 2] - d[j * 4 + 2]) <= step;
  const out = new Uint8Array(w * h); // 1 = backdrop
  const stack: number[] = [];
  const seed = (i: number) => { if (!out[i] && isBg(i) && distBg(i) <= tol) { out[i] = 1; stack.push(i); } };
  const grow = (from: number, i: number) => { if (!out[i] && isBg(i) && near(from, i)) { out[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop()!, x = i % w, y = (i / w) | 0;
    if (x > 0) grow(i, i - 1); if (x < w - 1) grow(i, i + 1); if (y > 0) grow(i, i - w); if (y < h - 1) grow(i, i + w);
  }
  // Wall pixels of backdrop colour that touch the cleared backdrop are its edge, not the subject's: clear
  // them too (two passes), so the walls do not leave a one-pixel halo.
  if (wall) for (let pass = 0; pass < 2; pass++) {
    const add: number[] = [];
    for (let i = 0; i < w * h; i++) {
      if (out[i] || !wall[i] || distBg(i) > tol) continue;
      const x = i % w;
      if ((x > 0 && out[i - 1]) || (x < w - 1 && out[i + 1]) || (i >= w && out[i - w]) || (i < w * h - w && out[i + w])) add.push(i);
    }
    for (const i of add) out[i] = 1;
  }
  if (o.holes) {
    // Enclosed backdrop: label each remaining backdrop-coloured region; big enough ones are cleared too.
    const minArea = (o.minHole ?? 0.0004) * w * h;
    const seen = new Uint8Array(w * h);
    for (let s0 = 0; s0 < w * h; s0++) {
      if (out[s0] || seen[s0] || !isBg(s0) || distBg(s0) > tol) continue;
      const region: number[] = [s0];
      seen[s0] = 1;
      for (let k = 0; k < region.length; k++) {
        const i = region[k], x = i % w, y = (i / w) | 0;
        for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
          if (j >= 0 && !seen[j] && !out[j] && isBg(j) && near(i, j)) { seen[j] = 1; region.push(j); }
        }
      }
      if (region.length >= minArea) for (const i of region) out[i] = 1;
    }
  }
  // Matte: 255 for subject, 0 for backdrop; choke and feather on a small canvas pass.
  const m = newLayer(w, h);
  const mi = m.ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { const v = out[i] ? 0 : 255; mi.data[i * 4] = mi.data[i * 4 + 1] = mi.data[i * 4 + 2] = 255; mi.data[i * 4 + 3] = v; }
  m.ctx.putImageData(mi, 0, 0);
  let matte: Layer = m;
  const choke = o.choke ?? 1, feather = o.feather ?? 1;
  if (choke > 0 || feather > 0) {
    const b = newLayer(w, h);
    b.ctx.filter = `blur(${Math.max(0.5, feather + choke)}px)`;
    b.ctx.drawImage(m, 0, 0);
    b.ctx.filter = "none";
    // Re-threshold the blurred alpha: a higher cut point chokes, the ramp width feathers.
    const bi = b.ctx.getImageData(0, 0, w, h), bd = bi.data;
    const cut = 128 + Math.min(100, choke * 40), ramp = Math.max(1, feather * 40);
    for (let i = 3; i < bd.length; i += 4) bd[i] = Math.max(0, Math.min(255, ((bd[i] - cut) / ramp) * 255 + 128));
    b.ctx.putImageData(bi, 0, 0);
    matte = b;
  }
  L.ctx.globalCompositeOperation = "destination-in";
  L.ctx.drawImage(matte, 0, 0);
  L.ctx.globalCompositeOperation = "source-over";
  return L;
}

export const fx = {
  dither, ascii, halftone, lineScreen, gradientMap, duotone, posterize, threshold, pixelate,
  grain, blur, adjust, chromatic, crt, glow, invert, fill, mask, key, cutout,
};
