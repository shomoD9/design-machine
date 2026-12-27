/* Reads and writes colours. engine.js copies parseColor into its workers, and brand.js uses it to move designs onto a
   palette, in the browser and in the server's JavaScriptCore. roles.js and check.js measure contrast with the last part. */
// parseColor also runs as copied source in a worker, which supplies a function of this name.
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));

// Parse numeric sRGB and HSL colors without needing a canvas.
export function parseColor(color) {
  const named = { transparent: "#0000", black: "#000", white: "#fff", red: "#f00", green: "#008000",
    blue: "#00f", yellow: "#ff0", cyan: "#0ff", magenta: "#f0f", gray: "#808080", grey: "#808080",
    orange: "#ffa500", purple: "#800080", rebeccapurple: "#663399" };
  let value = String(color).trim().toLowerCase();
  if (Object.hasOwn(named, value)) value = named[value];
  if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(value)) {
    let hex = value.slice(1);
    if (hex.length <= 4) hex = [...hex].map(c => c + c).join("");
    const bytes = hex.match(/../g).map(byte => Number.parseInt(byte, 16));
    return [bytes[0], bytes[1], bytes[2], (bytes[3] ?? 255) / 255];
  }
  const match = /^(rgb|hsl)a?\((.*)\)$/.exec(value);
  if (!match) return null;
  const parts = match[2].trim().split(/[,/\s]+/);
  if (parts.length < 3 || parts.length > 4) return null;
  const numbers = parts.map((part, i) => {
    const token = match[1] === "hsl" && i === 0 ? part.replace(/(?:turn|grad|rad|deg)$/, "") : part.replace(/%$/, "");
    return token ? Number(token) : NaN;
  });
  if (numbers.some(n => !Number.isFinite(n))) return null;
  const percent = (n, unit) => n * (unit.endsWith("%") ? 0.01 : 1);
  const alpha = clamp(percent(numbers[3] ?? 1, parts[3] ?? ""));
  if (match[1] === "rgb") {
    return [...numbers.slice(0, 3).map((n, i) => Math.round(clamp(parts[i].endsWith("%") ? n / 100 * 255 : n, 0, 255))), alpha];
  }
  const angle = parts[0].endsWith("turn") ? numbers[0] * 360 : parts[0].endsWith("grad") ? numbers[0] * 0.9
    : parts[0].endsWith("rad") ? numbers[0] * 180 / Math.PI : numbers[0];
  const h = ((angle % 360) + 360) % 360 / 30;
  const s = clamp(numbers[1] / 100);
  const l = clamp(numbers[2] / 100);
  const channel = offset => {
    const k = (offset + h) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [channel(0), channel(8), channel(4), alpha];
}

// Six digits for the colour and two more for an alpha below 1.
export function toHex([r, g, b], alpha = 1) {
  const bytes = alpha < 1 ? [r, g, b, alpha * 255] : [r, g, b];
  return `#${bytes.map(byte => Math.round(byte).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

// Björn Ottosson's OKLab, where equal steps of L look like equal steps of lightness.
export function oklab(rgb) {
  const [r, g, b] = rgb.map(byte => {
    const c = byte / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

// What a colour with alpha looks like on a solid one. It keeps its fractions, because rounding would change a ratio.
export const over = ([r, g, b, alpha = 1], back) => [r, g, b].map((value, i) => value * alpha + back[i] * (1 - alpha));

const luminance = rgb => {
  const [r, g, b] = rgb.map(byte => byte / 255 <= 0.04045 ? byte / 255 / 12.92 : ((byte / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

// The contrast ratio of WCAG 2.1, from 1 to 21, of two colours as text or as the numbers parseColor gives. Alpha in `a` is
// composited over `b`, and `b` itself lies on white. A colour that cannot be read has no ratio, which is null.
export function contrast(a, b) {
  const [fore, back] = [a, b].map(colour => typeof colour === "string" ? parseColor(colour) : colour);
  if (!fore || !back) return null;
  const ground = over(back, [255, 255, 255]), one = luminance(over(fore, ground)), other = luminance(ground);
  return (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05);
}
