/*
 * param-value.ts — labels numeric piece parameters for the Tweaks sliders in src/sheet/controls.tsx.
 * The sheet runtime runs these controls in the app, the standalone browser sheet and Claude artifacts.
 */

import type { Param } from "../engine/types";

/**
 * Use a parameter's declared unit first. A fractional slider confined to 0–1 reads as a percentage.
 * A whole-number step displays an integer, and a fractional step displays up to two decimals.
 */
export function formatValue(p: Param, v: number): string {
  const min = p.min ?? 0, max = p.max ?? 1;
  const step = p.step ?? (max - min > 10 ? 1 : 0.01);
  const unit = p.unit;
  if (unit) return `${+v.toFixed(step < 1 ? 2 : 0)}${unit === "%" || unit === "°" ? "" : " "}${unit}`;
  if (min >= 0 && max <= 1 && step < 1) return `${Math.round(v * 100)}%`;
  return String(+v.toFixed(step < 1 ? 2 : 0));
}
