/*
 * checks.ts — the objective design rules, run after every render.
 *
 * runtime.ts calls `runChecks` with the elements a piece registered; the CLI prints the result
 * and writes it to out/check.json, and the app shows each check with its `why` sentence and
 * uses them to flag a drag that breaks a rule. Taste is the owner's; these rules only cover
 * what can be measured: legibility, contrast, collisions, the safe area and type discipline.
 */

import type { Box, Check, Element, PieceMeta } from "./types";

export const RULES = {
  contrast: "Text that does not stand off its background is skipped or misread, most of all on a phone in daylight.",
  minSize: "Type below this size turns to texture when the image is shown at its usual viewing size.",
  thumbSize: "A YouTube thumbnail is seen about 160 px wide; words with capitals under 9% of the height cannot be read there.",
  thumbWords: "At 160 px wide a viewer reads about four words; more turns the thumbnail into a paragraph.",
  thumbCorner: "YouTube covers the bottom-right corner with the video length; anything there is hidden.",
  safe: "Platforms crop edges and overlay buttons; keeping text inside the margin keeps it whole and calm.",
  collision: "Overlapping words read as a mistake and slow the eye down.",
  sizes: "Each extra type size weakens the hierarchy; three sizes are enough for almost any piece.",
  families: "Two type families plus one mono give contrast; a third family usually adds noise.",
  bounds: "Anything outside the canvas is lost in export.",
};

const inter = (a: Box, b: Box) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
};

export function safeBox(meta: PieceMeta): Box {
  const [w, h] = meta.size;
  const m = Math.round(Math.min(w, h) * (meta.margin ?? 0.05));
  return { x: m, y: m, w: w - 2 * m, h: h - 2 * m };
}

// Sizes of the social and screen formats (presets and FUNDAMENTALS.md's table). Anything else at 1800 px or
// more on the long side, or tagged "print" or "poster", is treated as print, which is seen full size or zoomed.
const SCREEN_SIZES = ["1280x720", "1600x900", "1200x675", "1200x630", "1080x1080", "1080x1350", "1080x1920", "1456x816", "1200x600", "1200x400", "2560x1600"];
export function isPrint(meta: PieceMeta): boolean {
  const [w, h] = meta.size, tags = meta.tags ?? [];
  if (tags.includes("print") || tags.includes("poster")) return true;
  return !SCREEN_SIZES.includes(`${w}x${h}`) && Math.max(w, h) >= 1800;
}

export function isThumbnail(meta: PieceMeta): boolean {
  const [w, h] = meta.size;
  return (meta.tags ?? []).includes("thumbnail") || (w === 1280 && h === 720);
}

export function runChecks(meta: PieceMeta, elements: Element[]): Check[] {
  const out: Check[] = [];
  const [W, H] = meta.size;
  const short = Math.min(W, H);
  const safe = safeBox(meta);
  const texts = elements.filter((e) => e.kind === "text" && !e.ornament);
  const ornaments = elements.filter((e) => e.kind === "text" && e.ornament);

  // Ornaments still need to stand off their ground.
  for (const e of ornaments) {
    if (e.contrast != null && e.contrast < 3) {
      out.push({ rule: "contrast", element: e.id, status: e.contrast >= 2.4 ? "warn" : "fail", message: `${e.id}: contrast ${e.contrast.toFixed(1)}:1 (needs 3:1)`, why: RULES.contrast });
    }
  }

  for (const e of texts) {
    const size = e.size ?? 0;
    const display = e.role === "display" || size >= short * 0.045;
    // Contrast: 3:1 for display type, 4.5:1 for everything else (WCAG AA).
    if (e.contrast != null) {
      const need = display && !isThumbnail(meta) ? 3 : 4.5;
      const ok = e.contrast >= need;
      out.push({
        rule: "contrast", element: e.id, status: ok ? "pass" : e.contrast >= need * 0.8 ? "warn" : "fail",
        message: `${e.id}: contrast ${e.contrast.toFixed(1)}:1 (needs ${need}:1)`, why: RULES.contrast,
      });
    }
    // Size floor, from FUNDAMENTALS.md's format table (cap height is about 0.7 x size): thumbnails a cap of 9% of
    // h; print a cap of 0.7% of h (size 1% of h); screen formats 1.4% of the short side.
    const floor = isThumbnail(meta) ? (H * 0.09) / 0.7 : isPrint(meta) ? H * 0.01 : short * 0.014;
    if (size < floor - 0.05) {
      // One decimal, so a 22 px label under a 22.4 px floor does not read as "22 is below 22".
      const fmt = (v: number) => (Math.round(v * 10) / 10).toString();
      out.push({
        rule: isThumbnail(meta) ? "thumb-size" : "min-size", element: e.id, status: isThumbnail(meta) ? "warn" : "fail",
        message: `${e.id}: ${fmt(size)} px is below ${fmt(floor)} px (${isThumbnail(meta) ? "thumbnail: 12.8% of h" : isPrint(meta) ? "print: 1% of h" : "1.4% of the short side"})`,
        why: isThumbnail(meta) ? RULES.thumbSize : RULES.minSize,
      });
    }
  }

  for (const e of elements) {
    const b = e.box;
    if (b.x + b.w < 0 || b.y + b.h < 0 || b.x > W || b.y > H) {
      out.push({ rule: "bounds", element: e.id, status: "fail", message: `${e.id} is outside the canvas`, why: RULES.bounds });
      continue;
    }
    if (e.kind === "text" && !e.bleed) {
      const tol = 1;
      const inside = b.x >= safe.x - tol && b.y >= safe.y - tol && b.x + b.w <= safe.x + safe.w + tol && b.y + b.h <= safe.y + safe.h + tol;
      if (!inside) out.push({ rule: "safe-area", element: e.id, status: "warn", message: `${e.id} crosses the safe margin`, why: RULES.safe });
    }
  }

  // Collisions between text blocks: more than 2% of the smaller block overlapping.
  for (let i = 0; i < texts.length; i++)
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i], b = texts[j];
      // Arc text brings one box per glyph (parts); measure overlap on those when either side has them.
      const pa = a.parts ?? [a.box], pb = b.parts ?? [b.box];
      let ov = 0;
      for (const x of pa) for (const y of pb) ov += inter(x, y);
      if (ov > 0.02 * Math.min(a.box.w * a.box.h, b.box.w * b.box.h)) {
        out.push({ rule: "collision", element: a.id, status: "fail", message: `${a.id} overlaps ${b.id}`, why: RULES.collision });
      }
    }

  if (isThumbnail(meta)) {
    const words = texts.map((e) => (e.text ?? "").split(/\s+/).filter(Boolean).length).reduce((a, b) => a + b, 0);
    if (words > 4) out.push({ rule: "thumb-words", status: "warn", message: `${words} words on a thumbnail`, why: RULES.thumbWords });
    // The duration badge sits in the bottom-right 18% x 14%.
    const badge = { x: W * 0.82, y: H * 0.86, w: W * 0.18, h: H * 0.14 };
    for (const e of [...texts, ...elements.filter((x) => x.kind !== "text" && !x.bleed)]) {
      if (inter(e.box, badge) > 0) out.push({ rule: "thumb-corner", element: e.id, status: "warn", message: `${e.id} reaches the video-length corner`, why: RULES.thumbCorner });
    }
  }

  // FUNDAMENTALS.md: at most 3 type sizes, 4 on a dense sheet (taken here as 8 or more elements: text blocks,
  // images and marks, so a sticker sheet of placed stickers counts).
  const sizes = new Set(texts.map((e) => Math.round((e.size ?? 0) / 2) * 2));
  const maxSizes = elements.length >= 8 ? 4 : 3;
  if (sizes.size > maxSizes) out.push({ rule: "type-sizes", status: "warn", message: `${sizes.size} type sizes (${maxSizes} allowed)`, why: RULES.sizes });
  // FUNDAMENTALS.md: at most two families plus one mono, so three faces in all, of which at most two are not
  // monospaced. A face whose name says Mono counts as a mono (screen looks may use two monos and nothing else).
  const fams = new Set(texts.map((e) => e.font).filter(Boolean) as string[]);
  const others = [...fams].filter((f) => !/mono/i.test(f));
  if (others.length > 2 || fams.size > 3) out.push({ rule: "families", status: "warn", message: `${fams.size} type families: ${[...fams].join(", ")} (2 plus a mono allowed)`, why: RULES.families });

  if (!out.some((c) => c.status !== "pass")) out.push({ rule: "all", status: "pass", message: "All rules pass", why: "" });
  return out;
}
