/*
 * gen.ts — procedural generators: sky gradients, mountain ridges, hills, light pools, stars,
 * flow-field lines, noise fields and clouds.
 *
 * runtime.ts binds these to the piece's canvas, seed and size and exposes them as `g.gen.*`.
 * Each takes a target context (defaults to the main canvas) and an options object, and draws
 * in place. They are deterministic for a given seed so a slider change redraws the same world.
 */

import { rgb, alpha } from "./color";
import { makeNoise, makeRng, Noise } from "./rng";

export interface Box { x: number; y: number; w: number; h: number }

type Stop = string | [number, string];
const stopsOf = (stops: Stop[]) => stops.map((s, i) => (Array.isArray(s) ? s : [i / Math.max(1, stops.length - 1), s])) as [number, string][];

export interface RidgeOpts {
  /** Baseline height as a share of canvas height (0 top, 1 bottom). */
  base?: number;
  /** Peak amplitude as a share of canvas height. */
  amp?: number;
  /** Roughly how many large features across the width. */
  freq?: number;
  octaves?: number;
  /** Octave gain: 0.3 smooth, 0.6 craggy. */
  rough?: number;
  /** Ridged noise gives sharp peaks. */
  sharp?: boolean;
  color?: string | CanvasGradient;
  seed?: number;
  ctx?: CanvasRenderingContext2D;
  /** Shift the noise sideways (animate it with g.t for parallax). */
  shift?: number;
}

export function makeGen(main: CanvasRenderingContext2D, W: number, H: number, seed: number) {
  const full: Box = { x: 0, y: 0, w: W, h: H };
  const noiseFor = (s?: number): Noise => makeNoise(seed * 7919 + (s ?? 0));

  /** A linear gradient fill. angle 90 runs top to bottom; 0 runs left to right. */
  function sky(stops: Stop[], o: { angle?: number; box?: Box; ctx?: CanvasRenderingContext2D } = {}) {
    const c = o.ctx ?? main, b = o.box ?? full;
    const a = ((o.angle ?? 90) * Math.PI) / 180;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const r = (Math.abs(b.w * Math.cos(a)) + Math.abs(b.h * Math.sin(a))) / 2;
    const g = c.createLinearGradient(cx - Math.cos(a) * r, cy - Math.sin(a) * r, cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    for (const [p, col] of stopsOf(stops)) g.addColorStop(Math.min(1, Math.max(0, p)), col);
    c.fillStyle = g;
    c.fillRect(b.x, b.y, b.w, b.h);
  }


  /** A mountain silhouette filled to the bottom of the canvas. Returns the top edge as points. */
  function ridge(o: RidgeOpts = {}): [number, number][] {
    const c = o.ctx ?? main, n = noiseFor(o.seed ?? 1);
    const base = (o.base ?? 0.62) * H, amp = (o.amp ?? 0.22) * H, freq = o.freq ?? 2.2;
    const pts: [number, number][] = [];
    const step = Math.max(1, W / 600);
    for (let x = 0; x <= W + step; x += step) {
      const u = (x / W) * freq + (o.shift ?? 0);
      let v = n.fbm(u, 0.37, { octaves: o.octaves ?? 6, gain: o.rough ?? 0.5 });
      if (o.sharp) v = 1 - Math.abs(v) * 2; // ridged: creases at zero crossings become peaks
      pts.push([x, base - v * amp]);
    }
    c.beginPath();
    c.moveTo(0, H + 2);
    for (const [x, y] of pts) c.lineTo(x, y);
    c.lineTo(W + 2, H + 2);
    c.closePath();
    c.fillStyle = o.color ?? "#1a1a1a";
    c.fill();
    return pts;
  }

  /** Smooth rolling hills: a ridge with few octaves and low roughness. */
  function hills(o: RidgeOpts = {}) {
    return ridge({ octaves: 2, rough: 0.35, freq: 1.2, amp: 0.12, ...o });
  }

  /** A pool of light: a radial gradient added with a screen blend. */
  function glow(o: { x?: number; y?: number; r?: number; color?: string; strength?: number; ctx?: CanvasRenderingContext2D } = {}) {
    const c = o.ctx ?? main;
    const x = o.x ?? W / 2, y = o.y ?? H / 2, r = o.r ?? Math.min(W, H) * 0.4;
    const col = o.color ?? "#fff3d6", s = o.strength ?? 0.9;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, alpha(col, s));
    g.addColorStop(0.35, alpha(col, s * 0.45));
    g.addColorStop(1, alpha(col, 0));
    c.save();
    c.globalCompositeOperation = "screen";
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
    c.restore();
  }

  /** Scattered stars: small dots with a few brighter ones. */
  function stars(o: { count?: number; color?: string; size?: [number, number]; box?: Box; seed?: number; ctx?: CanvasRenderingContext2D } = {}) {
    const c = o.ctx ?? main, b = o.box ?? full, rng = makeRng(seed * 31 + (o.seed ?? 3));
    const [s0, s1] = o.size ?? [0.6, 2.2];
    c.fillStyle = o.color ?? "#ffffff";
    for (let i = 0; i < (o.count ?? 300); i++) {
      const x = b.x + rng() * b.w, y = b.y + rng() * b.h;
      const r = s0 + Math.pow(rng(), 6) * (s1 - s0); // most stars are tiny; a few are large
      c.globalAlpha = 0.35 + rng() * 0.65;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
  }

  /** Flow-field lines: particles traced along noise angles. Good for light-on-black and textures. */
  function flow(o: {
    count?: number; steps?: number; step?: number; scale?: number; color?: string | string[];
    width?: number; alpha?: number; box?: Box; seed?: number; turn?: number; ctx?: CanvasRenderingContext2D;
  } = {}) {
    const c = o.ctx ?? main, b = o.box ?? full, n = noiseFor(o.seed ?? 5), rng = makeRng(seed * 13 + (o.seed ?? 5));
    const cols = Array.isArray(o.color) ? o.color : [o.color ?? "#ffffff"];
    const scale = o.scale ?? 0.0025, step = o.step ?? 2, steps = o.steps ?? 120, turn = o.turn ?? 2.5;
    c.lineWidth = o.width ?? 1;
    c.lineCap = "round";
    c.globalAlpha = o.alpha ?? 0.5;
    for (let i = 0; i < (o.count ?? 800); i++) {
      let x = b.x + rng() * b.w, y = b.y + rng() * b.h;
      c.strokeStyle = cols[i % cols.length];
      c.beginPath();
      c.moveTo(x, y);
      for (let s = 0; s < steps; s++) {
        const a = n(x * scale, y * scale) * Math.PI * turn;
        x += Math.cos(a) * step;
        y += Math.sin(a) * step;
        if (x < b.x || y < b.y || x > b.x + b.w || y > b.y + b.h) break;
        c.lineTo(x, y);
      }
      c.stroke();
    }
    c.globalAlpha = 1;
  }

  /** A noise texture blending between colours; drawn at half resolution and scaled up smooth. */
  function noiseField(o: { scale?: number; colors?: string[]; octaves?: number; seed?: number; contrast?: number; box?: Box; ctx?: CanvasRenderingContext2D; z?: number } = {}) {
    const c = o.ctx ?? main, b = o.box ?? full, n = noiseFor(o.seed ?? 9);
    const cols = (o.colors ?? ["#111111", "#eeeeee"]).map(rgb);
    const sw = Math.ceil(b.w / 2), sh = Math.ceil(b.h / 2);
    const img = new ImageData(sw, sh), d = img.data;
    const scale = (o.scale ?? 0.004) * 2, k = o.contrast ?? 1;
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++) {
        let v = n.fbm(x * scale, y * scale, { octaves: o.octaves ?? 4, z: o.z ?? 0 }) * k * 0.5 + 0.5;
        v = Math.min(0.9999, Math.max(0, v)) * (cols.length - 1);
        const i0 = Math.floor(v), f = v - i0, A = cols[i0], B = cols[Math.min(cols.length - 1, i0 + 1)];
        const i = (y * sw + x) * 4;
        d[i] = A[0] + (B[0] - A[0]) * f; d[i + 1] = A[1] + (B[1] - A[1]) * f; d[i + 2] = A[2] + (B[2] - A[2]) * f; d[i + 3] = 255;
      }
    const t = document.createElement("canvas");
    t.width = sw; t.height = sh;
    t.getContext("2d")!.putImageData(img, 0, 0);
    c.drawImage(t, b.x, b.y, b.w, b.h);
  }

  /** Soft clouds: noise thresholded into alpha, in one colour. cover 0-1 sets how much sky they take. */
  function clouds(o: { color?: string; cover?: number; scale?: number; box?: Box; seed?: number; softness?: number; ctx?: CanvasRenderingContext2D; shift?: number } = {}) {
    const c = o.ctx ?? main, b = o.box ?? { x: 0, y: 0, w: W, h: H * 0.5 }, n = noiseFor(o.seed ?? 11);
    const [r, g, bl] = rgb(o.color ?? "#ffffff");
    const sw = Math.ceil(b.w / 3), sh = Math.ceil(b.h / 3);
    const img = new ImageData(sw, sh), d = img.data;
    const scale = (o.scale ?? 0.0035) * 3, cover = o.cover ?? 0.4, soft = o.softness ?? 0.18;
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++) {
        const v = n.fbm(x * scale * 0.6 + (o.shift ?? 0), y * scale * 1.6, { octaves: 5 }) * 0.5 + 0.5;
        const a = Math.min(1, Math.max(0, (v - (1 - cover)) / soft));
        const i = (y * sw + x) * 4;
        d[i] = r; d[i + 1] = g; d[i + 2] = bl; d[i + 3] = a * 255;
      }
    const t = document.createElement("canvas");
    t.width = sw; t.height = sh;
    t.getContext("2d")!.putImageData(img, 0, 0);
    c.drawImage(t, b.x, b.y, b.w, b.h);
  }

  /** Call fn at count seeded points inside a box. */
  function scatter(count: number, fn: (x: number, y: number, i: number, rnd: ReturnType<typeof makeRng>) => void, o: { box?: Box; seed?: number } = {}) {
    const b = o.box ?? full, rng = makeRng(seed * 17 + (o.seed ?? 2));
    for (let i = 0; i < count; i++) fn(b.x + rng() * b.w, b.y + rng() * b.h, i, rng);
  }

  /**
   * Contour lines (isolines) of a height function: topographic maps, depth charts, op-art bands. fn(x, y)
   * returns a height for a canvas point; it is sampled every `step` px over `box` (default the canvas), and
   * marching squares traces each level. Returns one entry per level, each with its polylines in canvas px
   * (closed ones repeat the first point); nothing is drawn. `smooth` passes of Chaikin smoothing (default 2)
   * round the grid steps off. With `levels` a number, that many levels are spread evenly between the sampled
   * minimum and maximum.
   */
  function contours(fn: (x: number, y: number) => number, o: { levels?: number | number[]; step?: number; box?: Box; smooth?: number } = {}) {
    const b = o.box ?? full, st = Math.max(2, o.step ?? 6);
    const nx = Math.ceil(b.w / st) + 1, ny = Math.ceil(b.h / st) + 1;
    const v = new Float32Array(nx * ny);
    let lo = Infinity, hi = -Infinity;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const z = fn(b.x + i * st, b.y + j * st);
      v[j * nx + i] = z;
      if (z < lo) lo = z;
      if (z > hi) hi = z;
    }
    const count = typeof o.levels === "number" ? o.levels : 10;
    const levels = Array.isArray(o.levels) ? o.levels : Array.from({ length: count }, (_, k) => lo + ((k + 1) * (hi - lo)) / (count + 1));
    const out: { level: number; lines: [number, number][][] }[] = [];
    for (const L of levels) {
      // Segments per cell, with endpoints keyed by the grid edge they sit on, so they can be chained.
      const segs: [string, string][] = [];
      const pts = new Map<string, [number, number]>();
      const edgePoint = (i0: number, j0: number, i1: number, j1: number) => {
        const key = i0 < i1 || j0 < j1 ? `${i0},${j0},${i1},${j1}` : `${i1},${j1},${i0},${j0}`;
        if (!pts.has(key)) {
          const a = v[j0 * nx + i0], c = v[j1 * nx + i1], t = a === c ? 0.5 : (L - a) / (c - a);
          pts.set(key, [b.x + (i0 + (i1 - i0) * t) * st, b.y + (j0 + (j1 - j0) * t) * st]);
        }
        return key;
      };
      for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const a = v[j * nx + i] > L ? 1 : 0, bb = v[j * nx + i + 1] > L ? 2 : 0;
        const c = v[(j + 1) * nx + i + 1] > L ? 4 : 0, d = v[(j + 1) * nx + i] > L ? 8 : 0;
        const k = a | bb | c | d;
        if (k === 0 || k === 15) continue;
        const T = () => edgePoint(i, j, i + 1, j), R = () => edgePoint(i + 1, j, i + 1, j + 1);
        const B = () => edgePoint(i, j + 1, i + 1, j + 1), Lf = () => edgePoint(i, j, i, j + 1);
        const table: Record<number, (() => string)[][]> = {
          1: [[Lf, T]], 2: [[T, R]], 3: [[Lf, R]], 4: [[R, B]], 5: [[Lf, T], [R, B]], 6: [[T, B]], 7: [[Lf, B]],
          8: [[B, Lf]], 9: [[B, T]], 10: [[T, R], [B, Lf]], 11: [[B, R]], 12: [[R, Lf]], 13: [[R, T]], 14: [[T, Lf]],
        };
        for (const [p, q] of table[k]) segs.push([p(), q()]);
      }
      // Chain segments that share endpoints into polylines.
      const ends = new Map<string, number[]>();
      segs.forEach(([p, q], n) => { for (const e of [p, q]) (ends.get(e) ?? ends.set(e, []).get(e)!).push(n); });
      const used = new Uint8Array(segs.length);
      const lines: [number, number][][] = [];
      for (let n = 0; n < segs.length; n++) {
        if (used[n]) continue;
        used[n] = 1;
        const chain = [segs[n][0], segs[n][1]];
        for (const dir of [1, -1]) {
          for (;;) {
            const tip = dir === 1 ? chain[chain.length - 1] : chain[0];
            const next = (ends.get(tip) ?? []).find((m) => !used[m]);
            if (next === undefined) break;
            used[next] = 1;
            const [p, q] = segs[next], other = p === tip ? q : p;
            if (dir === 1) chain.push(other); else chain.unshift(other);
          }
        }
        let line = chain.map((key) => pts.get(key)!);
        const closed = chain[0] === chain[chain.length - 1];
        for (let s2 = 0; s2 < (o.smooth ?? 2) && line.length > 2; s2++) {
          const sm: [number, number][] = closed ? [] : [line[0]];
          const last = closed ? line.length - 1 : line.length - 1;
          for (let m = 0; m < last; m++) {
            const [x0, y0] = line[m], [x1, y1] = line[m + 1];
            sm.push([x0 * 0.75 + x1 * 0.25, y0 * 0.75 + y1 * 0.25], [x0 * 0.25 + x1 * 0.75, y0 * 0.25 + y1 * 0.75]);
          }
          if (closed) sm.push(sm[0]); else sm.push(line[line.length - 1]);
          line = sm;
        }
        lines.push(line);
      }
      out.push({ level: L, lines });
    }
    return out;
  }

  return { sky, ridge, hills, glow, stars, flow, noiseField, clouds, scatter, contours };
}
