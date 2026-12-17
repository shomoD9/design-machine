/*
 * type.ts — text setting on the canvas: word wrap, auto-fit, balanced lines, tracking, and
 * mixed runs (an accent colour or a second face for words wrapped in *asterisks*).
 *
 * runtime.ts calls `layoutText` and `drawText` from `g.text()`, then registers the result as an
 * element for the canvas and the checks. Text is set from the top of its capitals (y is the cap
 * top), which is how designers align type to a grid.
 */

import type { Box } from "./types";

export interface TextOpts {
  x?: number;
  y?: number;
  /** Box width the text wraps in. */
  w?: number;
  /** Max height for `fit`. */
  h?: number;
  font?: string;
  weight?: number | string;
  style?: "normal" | "italic";
  /**
   * Width of a variable font (Roboto Flex's wdth axis 25-151, Archivo's 62-125): a number (percent of normal
   * width, e.g. 37.5) or a CSS font-stretch keyword: ultra-condensed (50%), extra-condensed (62.5%), condensed
   * (75%), semi-condensed (87.5%), normal, semi-expanded (112.5%), expanded (125%), extra-expanded (150%).
   * Canvas text only takes the keywords, so a number is set with a face registered at that width
   * (`widthFamily`; runtime.ts loads it and re-runs the piece once).
   */
  stretch?: string | number;
  /** Size in px. Ignored when `fit` is set. */
  size?: number;
  /** Largest size between min and max that fits w, h and maxLines. */
  fit?: { min?: number; max?: number };
  color?: string;
  align?: "left" | "center" | "right";
  /** Line height as a multiple of size. */
  leading?: number;
  /** Letter spacing in em (−0.04 tight display, 0.08-0.2 tracked caps). */
  tracking?: number;
  upper?: boolean;
  maxLines?: number;
  /** Even out line lengths (default true for text that wraps). */
  balance?: boolean;
  /** Style for words wrapped in *asterisks*. */
  accent?: { color?: string; font?: string; weight?: number | string; style?: "normal" | "italic" };
  /** Asterisks are ordinary characters, not accent markup ("**** 0300" on a receipt). */
  plain?: boolean;
  /**
   * Keep every space, leading spaces included, and break lines only at "\n": monospace columns, receipts,
   * code. Lines never wrap, so keep them inside `w` yourself.
   */
  pre?: boolean;
}

interface Run { text: string; accent: boolean }
interface Word { runs: Run[]; width: number }
export interface Line { words: Word[]; width: number }

export interface TextLayout {
  size: number;
  lines: Line[];
  lineH: number;
  cap: number;
  box: Box;
  /** Width actually used by the longest line. */
  inkW: number;
}

const STRETCH_WORDS = ["ultra-condensed", "extra-condensed", "condensed", "semi-condensed", "normal", "semi-expanded", "expanded", "extra-expanded", "ultra-expanded"];
/** Width faces a piece asked for that are not registered yet, as "Family@N"; runtime.ts loads them. */
export const pendingWidths = new Set<string>();
/** Width faces registered so far ("Family@N"), for this page. */
export const readyWidths = new Set<string>();

/**
 * The family name to draw a numeric width with: "Roboto Flex" at 37.5 becomes "Roboto Flex@37.5" (rounded to
 * 0.5), a FontFace of the same file registered with that stretch. Notes it as pending when it is not loaded yet.
 */
export function widthFamily(fam: string, stretch: number): string {
  const key = `${fam}@${Math.round(stretch * 2) / 2}`;
  if (!readyWidths.has(key)) pendingWidths.add(key);
  return key;
}

/** The CSS font shorthand for text options at a size. Also used by g.arcText in runtime.ts. */
export const fontString = (o: TextOpts, size: number, accent: boolean) => {
  const a = accent ? o.accent ?? {} : {};
  const style = (accent ? a.style : undefined) ?? o.style ?? "normal";
  const weight = (accent ? a.weight : undefined) ?? o.weight ?? 500;
  let fam = (accent ? a.font : undefined) ?? o.font ?? "Geist";
  // A number or "N%" picks a registered width face; a keyword goes in the shorthand; anything else is dropped
  // with a warning (Chrome rejects the whole font string and silently keeps the previous font).
  let stretch = "";
  const st = o.stretch;
  const num = typeof st === "number" ? st : typeof st === "string" && /^\d+(\.\d+)?%$/.test(st) ? parseFloat(st) : null;
  if (num !== null) fam = widthFamily(fam, num);
  else if (st && st !== "normal") {
    if (typeof st === "string" && STRETCH_WORDS.includes(st)) stretch = ` ${st}`;
    else console.warn(`stretch "${st}" is not a number or a width keyword (${STRETCH_WORDS.join(", ")}); using normal`);
  }
  // CSS shorthand order: style, weight, stretch, size, family.
  return `${style} ${weight}${stretch} ${Math.round(size * 100) / 100}px "${fam}"`;
};

/**
 * Split text into words; *...* marks accent runs, which may sit inside or across words. With `plain` an
 * asterisk is a character; with `pre` spaces are characters too, so each line is one word and keeps its spacing.
 */
function tokenize(str: string, o: TextOpts = {}): Run[][][] {
  // Returns paragraphs → words → runs.
  return str.split("\n").map((para) => {
    const words: Run[][] = [];
    let accent = false, cur: Run[] = [], buf = "";
    const flush = () => { if (buf) { cur.push({ text: buf, accent }); buf = ""; } };
    for (const ch of para) {
      if (ch === "*" && !o.plain) { flush(); accent = !accent; continue; }
      if (ch === " " && !o.pre) { flush(); if (cur.length) words.push(cur); cur = []; continue; }
      buf += ch;
    }
    flush();
    if (cur.length) words.push(cur);
    return words;
  });
}

function measure(ctx: CanvasRenderingContext2D, o: TextOpts, size: number, runs: Run[]): number {
  let w = 0;
  ctx.letterSpacing = `${(o.tracking ?? 0) * size}px`;
  for (const r of runs) {
    ctx.font = fontString(o, size, r.accent);
    w += ctx.measureText(o.upper ? r.text.toUpperCase() : r.text).width;
  }
  return w;
}

function wrap(ctx: CanvasRenderingContext2D, o: TextOpts, size: number, width: number, paras: Run[][][]): Line[] {
  ctx.font = fontString(o, size, false);
  ctx.letterSpacing = `${(o.tracking ?? 0) * size}px`;
  const space = ctx.measureText(" ").width;
  const lines: Line[] = [];
  for (const para of paras) {
    let line: Line = { words: [], width: 0 };
    for (const runs of para) {
      const word: Word = { runs, width: measure(ctx, o, size, runs) };
      const add = line.words.length ? space + word.width : word.width;
      if (line.words.length && line.width + add > width) {
        lines.push(line);
        line = { words: [word], width: word.width };
      } else {
        line.words.push(word);
        line.width += add;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Lay out text: choose a size (fixed or fitted), wrap, optionally balance, and measure the box. */
export function layoutText(ctx: CanvasRenderingContext2D, str: string, o: TextOpts, W: number): TextLayout {
  const paras = tokenize(str, o);
  const width = o.w ?? W;
  const leading = o.leading ?? 1.15;
  const fits = (size: number) => {
    const lines = wrap(ctx, o, size, width, paras);
    const tooWide = lines.some((l) => l.width > width + 0.5);
    const tooMany = o.maxLines ? lines.length > o.maxLines : false;
    const height = size * 0.72 + (lines.length - 1) * size * leading + size * 0.22;
    const tooTall = o.h ? height > o.h : false;
    return { ok: !tooWide && !tooMany && !tooTall, lines };
  };

  let size = o.size ?? 48;
  if (o.fit) {
    // Binary search the largest size that fits; sizes are whole pixels.
    let lo = Math.floor(o.fit.min ?? 12), hi = Math.ceil(o.fit.max ?? 400);
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (fits(mid).ok) lo = mid; else hi = mid - 1;
    }
    size = lo;
  }
  let lines = wrap(ctx, o, size, width, paras);

  // Balance: find the narrowest wrap width that keeps the same line count, so lines come out even.
  if ((o.balance ?? true) && lines.length > 1) {
    const n = lines.length;
    let lo = width * 0.4, hi = width;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (wrap(ctx, o, size, mid, paras).length <= n) hi = mid; else lo = mid;
    }
    lines = wrap(ctx, o, size, hi, paras);
  }

  // Cap height from the font itself, so the box top sits on the capitals.
  ctx.font = fontString(o, size, false);
  ctx.letterSpacing = "0px";
  const cap = ctx.measureText("H").actualBoundingBoxAscent || size * 0.7;
  const lineH = size * leading;
  const inkW = Math.max(...lines.map((l) => l.width));
  const x0 = o.x ?? 0, y0 = o.y ?? 0;
  const bx = o.align === "center" ? x0 + (width - inkW) / 2 : o.align === "right" ? x0 + width - inkW : x0;
  // The box ends at the last line's real descenders (none for "TITLE", some for "graphic"), so text set on the
  // bottom margin is not flagged for empty descender space.
  const last = lines[lines.length - 1];
  let descent = 0;
  for (const word of last?.words ?? []) for (const r of word.runs) {
    ctx.font = fontString(o, size, r.accent);
    descent = Math.max(descent, ctx.measureText(o.upper ? r.text.toUpperCase() : r.text).actualBoundingBoxDescent || 0);
  }
  const box = { x: bx, y: y0, w: inkW, h: cap + (lines.length - 1) * lineH + Math.max(0, descent) };
  return { size, lines, lineH, cap, box, inkW };
}

/** Draw a laid-out text block. Offsets (dx, dy) come from canvas drags. */
export function drawText(ctx: CanvasRenderingContext2D, L: TextLayout, o: TextOpts, W: number, dx = 0, dy = 0) {
  const width = o.w ?? W;
  const x0 = (o.x ?? 0) + dx, y0 = (o.y ?? 0) + dy;
  ctx.save();
  ctx.textBaseline = "alphabetic";
  ctx.letterSpacing = `${(o.tracking ?? 0) * L.size}px`;
  ctx.font = fontString(o, L.size, false);
  const space = ctx.measureText(" ").width;
  L.lines.forEach((line, i) => {
    const base = y0 + L.cap + i * L.lineH;
    let x = o.align === "center" ? x0 + (width - line.width) / 2 : o.align === "right" ? x0 + width - line.width : x0;
    line.words.forEach((word, wi) => {
      if (wi) x += space;
      for (const r of word.runs) {
        ctx.font = fontString(o, L.size, r.accent);
        ctx.fillStyle = r.accent ? o.accent?.color ?? o.color ?? "#000" : o.color ?? "#000";
        const t = o.upper ? r.text.toUpperCase() : r.text;
        ctx.fillText(t, x, base);
        x += ctx.measureText(t).width;
      }
    });
  });
  ctx.restore();
}
