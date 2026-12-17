/*
 * types.ts — the shapes shared by the engine, the headless CLI and the app.
 *
 * PieceMeta is piece.json. Param is one canvas control the agent exposes. Element is one thing
 * a piece drew that the canvas can select (text, image, mark). Check is one rule result.
 * Used by runtime.ts, checks.ts, type.ts, src/cli/*, and the app (src/app/*).
 */

export interface Box { x: number; y: number; w: number; h: number }

export type ParamType = "range" | "color" | "select" | "toggle" | "text";

export interface Param {
  id: string;
  label: string;
  type: ParamType;
  value?: any;
  min?: number;
  max?: number;
  step?: number;
  options?: (string | { value: string; label: string })[];
  /** Controls with the same group sit together in the inspector. */
  group?: string;
  /** One sentence the inspector shows under the control. */
  help?: string;
  /** Unit shown after a range's value in the inspector ("px", "°", "%", "s"). Without one, a 0-1 range shows as a percent. */
  unit?: string;
}

export interface PieceMeta {
  title: string;
  brief?: string;
  size: [number, number];
  format?: "png" | "gif";
  frames?: number;
  fps?: number;
  /**
   * GIF only: the frame that becomes image.png and is checked and measured. A frame number, or a share of
   * the loop between 0 and 1 (0.5 is the middle). Default 0.
   */
  cover?: number;
  /** GIF only: colours per frame, 2-256 (default 256). Fewer colours make smaller files. */
  colors?: number;
  /** Seed mixing version (rng.ts). `graphic new` writes 2; pieces without it use 1 and render as before. */
  rng?: number;
  seed?: number;
  /** Canvas controls. Empty on a first pass; the agent fills them when the piece is promoted. */
  params?: Param[];
  /** Offsets in px the user dragged elements by, keyed by element id. */
  moves?: Record<string, [number, number]>;
  editable?: boolean;
  /** Free tags: format ("thumbnail", "carousel-slide"), recipes used ("dither", "tech-mono"). */
  tags?: string[];
  /** Also write out/image.jpg at this quality (0-1), for photographic pieces that must stay small. */
  jpeg?: number;
  /** Safe margin as a share of the short side (default 0.05). */
  margin?: number;
  created?: string;
}

export interface Element {
  id: string;
  kind: "text" | "image" | "mark";
  box: Box;
  movable: boolean;
  why?: string;
  text?: string;
  size?: number;
  font?: string;
  color?: string;
  role?: "display" | "text" | "small";
  /** Contrast of the text against what was behind it when it was drawn (10th percentile). */
  contrast?: number;
  /** Elements that may sit outside the safe area (full-bleed images, edge marks). */
  bleed?: boolean;
  /** Elements sharing a group move together in the canvas (moves are keyed by the group). */
  group?: string;
  /** Glyphs used as marks (quote marks, bullets, big numerals): no collision, size or type-count rules. */
  ornament?: boolean;
  /** Degrees the element was turned about its centre; `box` is then the turned element's bounds. */
  rotate?: number;
  /**
   * Smaller boxes that cover the element more tightly than `box` (one per glyph for g.arcText). The
   * collision check measures overlap on these when present, so text set round a circle does not
   * count the empty middle of its bounds.
   */
  parts?: Box[];
}

export interface Check {
  rule: string;
  status: "pass" | "warn" | "fail";
  element?: string;
  message: string;
  /** One sentence on why the rule exists; the canvas shows it. */
  why: string;
}

export interface GridInfo { x: number[]; y: number[] }

export interface RenderResult {
  size: [number, number];
  elements: Element[];
  checks: Check[];
  grids: GridInfo;
  ms: number;
  error?: string;
}
