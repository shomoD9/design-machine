/*
 * color.ts — colour maths and the curated palette library.
 *
 * Used by runtime.ts (exposed as `g.color` and `g.palettes`), by fx.ts (ink/paper mapping in
 * dither, halftone, gradient maps), and by checks.ts (WCAG contrast under text).
 * Colours are hex strings everywhere a piece sees them; RGB triples (0-255) are used internally.
 */

export type RGB = [number, number, number];

/** Parse "#rgb", "#rrggbb" or "rgb(r,g,b)" into an RGB triple. Unknown input becomes black. */
export function rgb(c: string): RGB {
  if (!c) return [0, 0, 0];
  c = c.trim();
  if (c[0] === "#") {
    let h = c.slice(1);
    if (h.length === 3 || h.length === 4) h = h.slice(0, 3).split("").map((x) => x + x).join("");
    const n = parseInt(h.slice(0, 6), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const [r, g, b] = m[1].split(",").map((x) => parseFloat(x));
    return [r, g, b];
  }
  return [0, 0, 0];
}

export function hex([r, g, b]: RGB): string {
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return "#" + h(r) + h(g) + h(b);
}

/** Linear mix of two colours; t = 0 gives a, t = 1 gives b. */
export function mix(a: string, b: string, t: number): string {
  const A = rgb(a), B = rgb(b);
  return hex([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
}

/** CSS rgba() string for a hex colour at alpha a. */
export function alpha(c: string, a: number): string {
  const [r, g, b] = rgb(c);
  return `rgba(${r},${g},${b},${a})`;
}

const lin = (v: number) => {
  v /= 255;
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};

/** WCAG relative luminance in [0, 1] from RGB. */
export function lumRGB(r: number, g: number, b: number): number {
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function lum(c: string): number {
  const [r, g, b] = rgb(c);
  return lumRGB(r, g, b);
}

/** WCAG contrast ratio between two relative luminances (1 to 21). */
export function contrastLum(a: number, b: number): number {
  const hi = Math.max(a, b), lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

export function contrast(a: string, b: string): number {
  return contrastLum(lum(a), lum(b));
}

/** Perceived brightness in [0, 1] (Rec. 601 luma); used by the surfaces to map tone. */
export function luma(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/** Lighten (amt > 0) or darken (amt < 0) toward white or black. */
export function shade(c: string, amt: number): string {
  return amt >= 0 ? mix(c, "#ffffff", amt) : mix(c, "#000000", -amt);
}

/**
 * Curated palettes. Each lists colours from darkest to lightest where that order matters
 * (gradient maps and multi-level dithers read them in order). Names describe the look.
 */
export const palettes: Record<string, { colors: string[]; note: string }> = {
  "indigo-orange": { colors: ["#151a45", "#2b3a8c", "#f26a3d", "#f2ead8"], note: "Two inks: ultramarine with a warm orange on cream." },
  "indigo-cream": { colors: ["#10154a", "#2c39c9", "#efe6d2"], note: "One blue ink on warm paper." },
  "riso-pink-blue": { colors: ["#0078bf", "#ff48b0", "#f7f2e8"], note: "Riso blue and fluorescent pink overprinting on off-white." },
  "riso-red-teal": { colors: ["#00838a", "#ff4c3b", "#f4efe6"], note: "Riso teal and bright red." },
  "mono-ink": { colors: ["#0b0b0b", "#f2f0eb"], note: "Black ink on off-white paper." },
  "mono-night": { colors: ["#050505", "#e9e6df"], note: "Light on black." },
  "tech-mono": { colors: ["#0a0a0a", "#1c1c1c", "#8a8a8a", "#f4f4f2"], note: "Near-black, graphite, mid grey, paper white: Perplexity and Linear style monochrome." },
  "teal-paper": { colors: ["#0f2a2e", "#1f6f6a", "#cfe3dc", "#f5f1e8"], note: "Deep teal to pale paper." },
  "terminal-green": { colors: ["#020a04", "#0e3a17", "#38ff6a", "#d8ffe0"], note: "Phosphor green on black." },
  "amber-crt": { colors: ["#0a0602", "#3a2205", "#ffb000", "#ffe9b8"], note: "Amber phosphor." },
  "dusk": { colors: ["#1a1030", "#4b2a6b", "#d9577a", "#ffb37a", "#ffe8c2"], note: "Violet night to apricot sky: luminous landscapes." },
  "dawn-field": { colors: ["#1d3b2a", "#5f8f4e", "#e8d9a8", "#f7c6a5", "#fff6e9"], note: "Green hills, pale gold light." },
  "airbrush-scifi": { colors: ["#0c1033", "#2a3f9d", "#e2416f", "#ff9e4a", "#ffe08a"], note: "1970s paperback sci-fi: navy, magenta, orange, yellow." },
  "signal-red": { colors: ["#111111", "#e6261f", "#f3f0e8"], note: "Black, one red, paper: Swiss and brutalist posters." },
  "electric": { colors: ["#000000", "#3d00ff", "#00e0ff", "#ffffff"], note: "Black with electric violet and cyan: launch gradients." },
  "sand-ink": { colors: ["#1e1b16", "#7a6a55", "#d9c7a7", "#f3ece0"], note: "Warm greys and sand: editorial calm." },
};
