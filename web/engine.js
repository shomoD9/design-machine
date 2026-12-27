/* Renders element bitmaps and page exports for editor.js, for pictures.js in the renderer, and for engine-check.html. It supplies drawing helpers to workers. */
import { parseColor } from "./colour.js";
import { graphemes, leader, runs, tidy, visualOrder } from "./words.js";
import { KINDS } from "./kinds.js";
export { parseColor };

const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, value) => {
  const t = value === undefined ? clamp(a) : clamp((value - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const map = (value, a, b, low, high) => lerp(low, high, (value - a) / (b - a));

// Scripts that put no space between words. A line may end after any of their letters, so nothing is broken there.
const SPACELESS = /[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Bopo}\p{scx=Thai}\p{scx=Laoo}\p{scx=Khmr}\p{scx=Mymr}\p{scx=Tibt}\uff00-\uffef]/u;
// Whether a line that ends between these two characters breaks something that belongs together. An emoji starts anew.
const inWord = (a, b) => !SPACELESS.test(a) && !SPACELESS.test(b) && (a === "\u200d" || !/\p{Extended_Pictographic}/u.test(b));

// Wrap each hard line separately and measure the whole candidate to account for kerning. `cut` gives the pieces that a part
// of the text is drawn in, each with its pen. Neighbours with the same pen are measured and drawn as one string. `broken` is
// a Set that gets every word that is wider than the line and ends inside it.
export function wrapText(text, width, measure, cut = (from, to) => [{ text: text.slice(from, to) }], broken = null) {
  const lines = [], blank = { parts: [], width: 0 };
  const grow = (line, pieces) => {
    const parts = [...line.parts];
    for (const { pen, text } of pieces) {
      const last = parts.at(-1);
      if (last && last.pen === pen) parts[parts.length - 1] = { pen, text: last.text + text };
      else parts.push({ pen, text });
    }
    let width = 0;
    parts.forEach((part, i) => { width += (part.width ??= measure(part.text, part.pen)) + (i < parts.length - 1 ? part.pen?.gap ?? 0 : 0); });
    return { parts, width };
  };
  let at = 0;
  for (const paragraph of text.split("\n")) {
    let line = blank, end = at;
    const push = last => { lines.push({ ...line, text: line.parts.map(part => part.text).join(""), last }); line = blank; };
    // Safari's engine misses the space after some joined emoji in this split, and finds it with other expressions. Words in
    // designs that exist would move with another way of splitting, so this one stays.
    for (const word of paragraph.trim().split(/[^\S\n]+/u).filter(Boolean)) {
      const from = text.indexOf(word, end), pieces = cut(from, from + word.length);
      if (line.parts.length) {
        // Any white space between two words becomes one space, which looks like the first of it.
        const longer = grow(line, [{ pen: cut(end, end + 1)[0].pen, text: " " }, ...pieces]);
        if (longer.width > width) push(false);
        else line = longer;
      }
      end = from + word.length;
      if (line.parts.length) continue;
      line = grow(blank, pieces);
      if (line.width <= width) continue;
      line = blank;
      let split = false, before = "";
      // Keep the original flat layout, including mark boundaries and the points where it splits a word.
      for (const { pen, text } of pieces) for (const glyph of text) {
        const bit = [{ pen, text: glyph }], longer = grow(line, bit);
        if (line.parts.length && longer.width > width) { push(false); line = grow(blank, bit); if (broken && inWord(before, glyph)) split = true; }
        else line = longer;
        before = glyph;
      }
      if (split) broken.add(word);
    }
    push(true);
    at += paragraph.length + 1;
  }
  return lines;
}

// The fit predicate includes both the wrapped height and the widest line.
export function fitText(maxSize, fits) {
  let low = 0;
  let high = maxSize;
  if (fits(high)) return high;
  for (let i = 0; i < 22; i++) {
    const mid = (low + high) / 2;
    if (fits(mid)) low = mid;
    else high = mid;
  }
  return low;
}

// Coordinate hashing keeps the noise field independent of the order of calls to rnd.
export function seededNoise(seed = 1) {
  let key = 0;
  for (const char of String(seed)) key = Math.imul(key ^ char.codePointAt(0), 16777619);
  let counter = 0;
  const hash = (x, y, z) => {
    let n = key ^ Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77) ^ Math.imul(z, 0xc2b2ae3d);
    n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
    n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const rnd = () => hash(++counter, 0, 0);
  const noise = (x, y, z = 0) => {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const tx = smooth(x - ix), ty = smooth(y - iy), tz = smooth(z - iz);
    const row = (dy, dz) => lerp(hash(ix, iy + dy, iz + dz), hash(ix + 1, iy + dy, iz + dz), tx);
    return 2 * lerp(lerp(row(0, 0), row(1, 0), ty), lerp(row(0, 1), row(1, 1), ty), tz) - 1;
  };
  return { rnd, noise };
}

// Blur straight-alpha RGBA in place with three separable box passes at the requested standard deviation.
export function blurPixels(data, width, height, radius) {
  if (!(radius > 0) || !Number.isFinite(radius) || !width || !height) return;

  // Each pass retains at most a third of the peak alpha at this radius, so six passes round to zero.
  const longestSide = Math.max(width, height);
  if (radius >= 2 * longestSide) {
    data.fill(0);
    return;
  }

  // Blend two normalized odd-width boxes so each pass contributes radius² / 3 to the variance.
  const halfWidth = Math.floor(Math.hypot(radius, 0.5) - 0.5);
  const fraction = (radius * radius - halfWidth * (halfWidth + 1)) / (2 * (halfWidth + 1));
  const edgeWeight = fraction / (2 * halfWidth + 3);
  const innerWeight = (1 - fraction) / (2 * halfWidth + 1) + edgeWeight;
  const line = new Float64Array(longestSide);
  const scratch = new Float64Array(longestSide);

  // Slide each box once along each line. Samples outside the line contribute zero to every pass.
  const blurLines = (plane, length, count, stride, step) => {
    for (let n = 0; n < count; n++) {
      const start = n * step;
      for (let i = 0; i < length; i++) line[i] = plane[start + i * stride];
      let source = line;
      let target = scratch;
      for (let pass = 0; pass < 3; pass++) {
        let sum = 0;
        for (let i = 0; i <= halfWidth && i < length; i++) sum += source[i];
        for (let i = 0; i < length; i++) {
          const left = i - halfWidth - 1;
          const right = i + halfWidth + 1;
          const entering = right < length ? source[right] : 0;
          target[i] = sum * innerWeight + ((left >= 0 ? source[left] : 0) + entering) * edgeWeight;
          sum = sum + entering - (left + 1 >= 0 ? source[left + 1] : 0);
        }
        const previous = source;
        source = target;
        target = previous;
      }
      for (let i = 0; i < length; i++) plane[start + i * stride] = source[i];
    }
  };
  const blurPlane = plane => {
    blurLines(plane, width, height, 1, width);
    blurLines(plane, height, width, width, 1);
  };

  // Keep the original alpha bytes for premultiplication and the blurred alpha unrounded for conversion back.
  const alpha = new Float32Array(width * height);
  const color = new Float32Array(alpha.length);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
  blurPlane(alpha);
  for (let channel = 0; channel < 3; channel++) {
    for (let i = 0; i < color.length; i++) {
      color[i] = data[i * 4 + channel] * data[i * 4 + 3] / 255;
    }
    blurPlane(color);
    for (let i = 0; i < color.length; i++) {
      // Pixels whose alpha rounds to zero have no visible color.
      data[i * 4 + channel] = alpha[i] > 0.5 ? color[i] * 255 / alpha[i] : 0;
    }
  }
  for (let i = 0; i < alpha.length; i++) data[i * 4 + 3] = alpha[i];
}

// A worker scans only four thin strips. An entirely inked edge is a fill, and an effect's unchanged input is inherited.
export function edgeInk(ctx, W, H, before = []) {
  const strips = [[0, 0, W, 1], [W - 1, 0, 1, H], [0, H - 1, W, 1], [0, 0, 1, H]];
  if (before === null) return strips.map(rect => ctx.getImageData(...rect).data);
  return ["top", "right", "bottom", "left"].filter((side, i) => {
    const pixels = ctx.getImageData(...strips[i]).data, old = before[i];
    let empty = false, added = false;
    for (let p = 3; p < pixels.length; p += 4) {
      if (!pixels[p]) empty = true;
      else if (!old || pixels[p] !== old[p] || pixels[p - 1] !== old[p - 1] ||
        pixels[p - 2] !== old[p - 2] || pixels[p - 3] !== old[p - 3]) added = true;
      if (empty && added) return true;
    }
    return false;
  });
}

// Canvas normalizes the shorthand. Read family names after its size and optional line height.
function fontFamilies(css) {
  const list = /(?:^|\s)\d*\.?\d+(?:px|pt|em|rem|%)(?:\s*\/\s*[^\s]+)?\s+(.+)$/i.exec(css)?.[1];
  if (!list) return [];
  const generics = /^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[\w-]+|math|emoji|fangsong)$/i;
  return (list.match(/"[^"]*"|'[^']*'|[^,]+/g) ?? []).map(name => name.trim().replace(/^["']|["']$/g, ""))
    .filter(name => name && !generics.test(name));
}

// This bootstrap is serialized into each Blob worker alongside its program and pure helpers.
function workerRuntime(program, firstLine) {
  const Face = self.FontFace, faces = new Map();
  let sealed = false;
  const send = self.postMessage.bind(self);
  self.onmessage = async ({ data: job }) => {
    const { W, H, w, h, p, scale, pad, input, fontFaces = [], inspect } = job;
    for (const [index, { family, src, bytes, weight, style, unicodeRange }] of fontFaces.entries()) {
      const key = JSON.stringify([index, family, src, weight, style, unicodeRange]);
      if (!faces.has(key)) faces.set(key, (async () => {
        const descriptors = { ...(weight && { weight }), ...(style && { style }), ...(unicodeRange && { unicodeRange }) };
        try { self.fonts.add(await new Face(family, bytes ?? fontSource(src), descriptors).load()); }
        catch { return `font unavailable: ${family}`; }
        return "";
      })());
    }
    // A file that turned out to be no typeface is said again with every drawing that goes without it.
    const fontNotes = await Promise.all(faces.values());
    // All later font loads use the captured constructor and accept files only from the main thread.
    if (!sealed) {
      for (const name of ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "importScripts", "indexedDB", "caches",
        "Worker", "SharedWorker", "WebTransport", "BroadcastChannel", "FontFace"]) {
        Object.defineProperty(self, name, { value: undefined, writable: false, configurable: false });
      }
      sealed = true;
    }
    const surface = new OffscreenCanvas(W, H);
    const raw = surface.getContext("2d", { willReadFrequently: true });
    if (input) { raw.drawImage(input, 0, 0); input.close(); }
    const before = inspect && input ? edgeInk(raw, W, H, null) : [];
    raw.setTransform(scale, 0, 0, scale, pad * scale, pad * scale);

    // Send checkpoints on paint calls so a terminated worker can still return some drawn pixels.
    const paint = new Set(["fill", "stroke", "fillRect", "strokeRect", "clearRect", "drawImage",
      "fillText", "strokeText", "putImageData", "reset", "drawFocusIfNeeded"]);
    let scratch;
    let checkpointAt = -Infinity;
    const checkpoint = () => {
      const now = performance.now();
      if (now - checkpointAt < 16) return;
      checkpointAt = now;
      scratch ??= new OffscreenCanvas(W, H);
      const ctx = scratch.getContext("2d");
      ctx.globalCompositeOperation = "copy";
      ctx.drawImage(surface, 0, 0);
      const bitmap = scratch.transferToImageBitmap();
      send({ checkpoint: bitmap }, [bitmap]);
    };
    // Which typefaces the program asks for and which characters it draws or measures decide the font files it is sent.
    const methods = new Map(), assigned = new Set(), families = new Set(), said = new Set();
    const wordy = new Set(["fillText", "strokeText", "measureText"]);
    const ctx = new Proxy(raw, {
      get(target, key) {
        const value = target[key];
        if (typeof value !== "function") return value;
        if (!methods.has(key)) methods.set(key, (...args) => {
          const result = value.apply(target, args);
          if (inspect && wordy.has(key)) for (const char of String(args[0])) said.add(char);
          if (paint.has(key)) checkpoint();
          return result;
        });
        return methods.get(key);
      },
      set(target, key, value) {
        target[key] = value;
        if (inspect && key === "font" && !assigned.has(value)) {
          assigned.add(value);
          for (const name of fontFamilies(target.font)) families.add(name);
        }
        return true;
      },
    });

    // Use a separate pixel for CSS colors the pure parser cannot resolve.
    let colorContext;
    const rgb = color => {
      const parsed = parseColor(color);
      if (parsed) return parsed;
      colorContext ??= new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
      colorContext.clearRect(0, 0, 1, 1);
      colorContext.fillStyle = "transparent";
      colorContext.fillStyle = color;
      colorContext.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = colorContext.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const mix = (a, b, t) => {
      const end = rgb(b);
      const [r, g, b2, alpha] = rgb(a).map((value, i) => lerp(value, end[i], t));
      return `rgba(${r}, ${g}, ${b2}, ${alpha})`;
    };
    const pixels = () => raw.getImageData(0, 0, W, H);
    const put = data => ctx.putImageData(data, 0, 0);
    // Convert page pixels to device pixels and use the existing put helper to checkpoint the result.
    const blur = px => {
      const radius = px * scale;
      if (!(radius > 0) || !Number.isFinite(radius)) return;
      // Chrome's own filter is about fifteen times faster on a full page. Safari has none, so it gets blurPixels.
      const native = new OffscreenCanvas(W, H).getContext("2d");
      if ("filter" in native) {
        native.filter = `blur(${radius}px)`;
        native.drawImage(raw.canvas, 0, 0);
        put(native.getImageData(0, 0, W, H));
        return;
      }
      const image = pixels();
      blurPixels(image.data, W, H, radius);
      put(image);
    };
    const u = { ...seededNoise(p.seed ?? 1), lerp, clamp, smooth, map, rgb, mix, W, H, scale, pad, pixels, put, blur };
    const notes = fontNotes.filter(Boolean);
    try { await program(ctx, w, h, p, u); }
    catch (error) {
      const frames = String(error?.stack ?? "").match(/:\d+:\d+/g) ?? [];
      const line = frames.map(frame => Number(frame.split(":")[1])).find(line => line >= firstLine && line < firstLine + program.toString().split("\n").length - 2);
      notes.push(`${error?.message ?? error}${line ? ` (line ${line - firstLine + 1})` : ""}`);
    }
    if (inspect) {
      const sides = edgeInk(raw, W, H, before);
      if (sides.length) notes.push(`drawing reaches the edge on the ${new Intl.ListFormat("en").format(sides)} and may be cut; "pad" gives it room`);
    }
    const bitmap = surface.transferToImageBitmap();
    send({ bitmap, note: notes.join("; "), families: [...families], said: [...said].join("") }, [bitmap]);
  };
}

function fontSource(src) {
  return /^(url|local)\(/.test(src.trim()) ? src : `url(${JSON.stringify(src)})`;
}

export function buildWorkerSource(code) {
  const header = "\"use strict\";\nconst program = async function(ctx, w, h, p, u) {\n";
  return header + code + "\n};\n" +
    `const clamp = ${clamp}, lerp = ${lerp}, smooth = ${smooth}, map = ${map};\n` +
    `${fontSource}\n${fontFamilies}\n${edgeInk}\n${seededNoise}\n${parseColor}\n${blurPixels}\n(${workerRuntime})(program, 3);\n`;
}

// What a text element says and the looks its words have, before any size is worked out. Each run points at its look, and
// words that look the same share one, so that they are measured together.
function readText(p) {
  const said = String(p.text ?? ""), text = p.upper ? said.toUpperCase() : said;
  let marks = tidy(p.marks, said);
  if (marks.length && text.length !== said.length) {
    // Some letters have two capitals, as ß has SS. Marks count the letters as they were typed, so move them along.
    const at = [];
    let to = 0;
    for (const char of said) {
      for (let i = 0; i < char.length; i++) at.push(to);
      to += char.toUpperCase().length;
    }
    at.push(to);
    marks = marks.map(mark => ({ ...mark, from: at[mark.from], to: at[mark.to] }));
  }
  const base = { ...p, size: p.size ?? 32, weight: p.weight ?? 400, color: p.color ?? "#000" }, looks = [], known = new Map();
  const lookOf = style => {
    const key = JSON.stringify(Object.values(style));
    if (!known.has(key)) {
      known.set(key, looks.length);
      looks.push({ ...style, size: Math.max(0.001, style.size) });
    }
    return known.get(key);
  };
  const pieces = runs(text, marks, base).map(({ from, to, style }) => ({ from, to, look: lookOf(style) }));
  if (!pieces.length) lookOf(base);
  // Fitting scales every size with the largest one that shows. Space on its own does not show.
  const seen = pieces.filter(piece => /\S/u.test(text.slice(piece.from, piece.to))).map(piece => looks[piece.look].size);
  return { text, looks, pieces, largest: seen.length ? seen.reduce((a, b) => Math.max(a, b)) : looks[0].size };
}

const LISTS = new Set(["bullet", "number"]);
const INDENT = 1.3; // The room before the words of a list, in sizes of the line's first character.

// A pen can be put on either the measuring context or the bitmap, so painting can reuse the measured lines.
function penOn(ctx, nativeTrack) {
  let held;
  return pen => {
    if (held === pen) return;
    held = pen;
    ctx.font = pen.css;
    if (nativeTrack) ctx.letterSpacing = `${pen.track}px`;
  };
}

// Lay the text out with its largest size at `target`. Apply tracking in the context when supported and measure the same
// glyph advances as drawing. `take` puts a pen in the context, for measuring here and for drawing after.
function textLayout(ctx, el, words, target, broken = null) {
  const p = el.p ?? {}, { text, looks, pieces, largest } = words;
  const lead = Math.max(0.01, p.lead ?? 1.2), nativeTrack = "letterSpacing" in ctx;
  const pens = looks.map(look => {
    const size = look.size === largest ? target : target === largest ? look.size : look.size * target / largest;
    const track = (p.track ?? 0) * size;
    return { ...look, size, track, gap: nativeTrack ? 0 : track,
      css: `${look.italic ? "italic" : "normal"} ${look.weight} ${Math.max(size, 0.001)}px ${look.font ? `"${String(look.font).replace(/["\\]/g, "")}", ` : ""}sans-serif` };
  });
  const take = penOn(ctx, nativeTrack);
  const measure = (part, pen) => {
    take(pen);
    return !pen.track || nativeTrack ? ctx.measureText(part).width
      : [...part].reduce((width, glyph, i) => width + ctx.measureText(glyph).width + (i ? pen.track : 0), 0);
  };

  // Lines are read from start to end, so the piece an offset falls in is the last one asked for or a near neighbour.
  let near = 0;
  const pieceAt = at => {
    while (near > 0 && pieces[near].from > at) near--;
    while (near < pieces.length - 1 && pieces[near].to <= at) near++;
    return near;
  };
  const cut = (from, to) => {
    const list = [];
    for (let i = pieceAt(from); i < pieces.length && pieces[i].from < to; i++) {
      list.push({ pen: pens[pieces[i].look], text: text.slice(Math.max(from, pieces[i].from), Math.min(to, pieces[i].to)) });
    }
    return list;
  };

  const lines = [];
  let at = 0, count = 0, overhang = 0;
  for (const paragraph of text.split("\n")) {
    // An empty line is as high as the words typed into it would be.
    const first = paragraph.search(/\S/u), from = first < 0 ? leader(text, at) : at + first;
    const pen = pens[from < 0 ? 0 : pieces[pieceAt(from)].look];
    const listed = LISTS.has(p.list) && first >= 0, indent = listed ? pen.size * INDENT : 0, start = at;
    const wrapped = wrapText(paragraph, el.w - indent, measure, (a, b) => cut(start + a, start + b), broken);
    for (const line of wrapped) {
      const tallest = line.parts.reduce((most, part) => part.pen.size > most.size ? part.pen : most, line.parts[0]?.pen ?? pen);
      lines.push({ ...line, indent, pen: tallest });
    }
    if (listed) {
      // A bullet stands at the start of the indent. A number ends one space before the words, and a long one reaches out of the box.
      const mark = p.list === "bullet" ? "•" : `${++count}. `, room = p.list === "bullet" ? indent : measure(mark, pen);
      lines[lines.length - wrapped.length].marker = { text: mark.trim(), pen, room };
      overhang = Math.max(overhang, room - indent);
    }
    at += paragraph.length + 1;
  }

  // A line takes `lead` times its largest size, half of what that adds above its letters and half below. Lines of one size
  // are counted from the first of them, so that rounding does not add up.
  let start = 0, same = 0;
  lines.forEach((line, i) => {
    const { size } = line.pen, before = lines[i - 1];
    if (before && before.pen.size !== size) {
      start = before.top + (before.pen.size * (lead + 1) + size * (lead - 1)) / 2;
      same = 0;
    }
    line.top = start + same++ * (size * lead);
  });
  // A large line after a small one can reach above it when the leading is tight. The whole text then moves down.
  const rise = lines.reduce((top, line) => Math.min(top, line.top), 0);
  for (const line of lines) line.top -= rise;
  const height = lines.reduce((most, line) => Math.max(most, line.top + line.pen.size), 0);
  return { lines, height, target, overhang, broken, tallest: lines.reduce((most, line) => Math.max(most, line.pen.size), 0) };
}

// A string longer than this without a space is an address or a code. Fitted text may break it, because on one line it would
// make all the words small.
const ADDRESS = 40;
// The smallest size the Size control offers. Words are not made smaller than this to stay whole.
const SMALLEST = KINDS.text.params.find(param => param.id === "size").min;
const cutsWord = ({ broken }) => [...broken].some(word => [...word].length <= ADDRESS);

// The layout of a text at its own sizes, or with "Fit to box" at the largest size that fits. `report` asks for the words
// that were broken.
function getTextLayout(ctx, el, report = false) {
  const words = readText(el.p ?? {}), at = (size, broken = null) => textLayout(ctx, el, words, size, broken);
  if (!el.p?.fit) return at(words.largest, report ? new Set() : null);
  const fits = ({ height, lines }) => height <= el.h && lines.every(line => line.indent + line.width <= el.w);
  const layout = at(fitText(el.h, size => fits(at(size))), new Set());
  // Most text has whole words at that size and keeps it. The other becomes smaller until its longest word is on one line.
  if (!cutsWord(layout)) return layout;
  const whole = at(fitText(layout.target, size => { const trial = at(size, new Set()); return fits(trial) && !cutsWord(trial); }), new Set());
  return whole.target < SMALLEST ? layout : whole;
}

// Lines under and through words, in sizes of the words. A line through them runs at half the height of an x.
export const RULE = 0.06, UNDER = 0.1;

// Arc length is the common unit for alignment, spacing and clipping at the end of any of the four curves.
function textPath({ w, h, p }) {
  if (p.curve === "arc") {
    const bend = Number(p.bend ?? 90), angle = clamp(Number.isFinite(bend) ? bend : 90, -360, 360) * Math.PI / 180, radius = w / angle;
    if (Math.abs(angle) < 1e-7) return { length: w, point: d => [d, h / 2, 0] };
    // The arc is as long as the box is wide, and the middle of its height stays in the middle of the box at every bend.
    const top = h / 2 - radius * (1 - Math.cos(angle / 2)) / 2;
    return { length: w, point(d) {
      const t = (d / w - 0.5) * angle;
      return [w / 2 + radius * Math.sin(t), top + radius * (1 - Math.cos(t)), t];
    } };
  }
  if (p.curve === "circle") {
    const radius = Math.min(w, h) / 2, length = 2 * Math.PI * radius;
    return { length, point(d) {
      const t = d / radius;
      return [w / 2 + radius * Math.sin(t), h / 2 - radius * Math.cos(t), t];
    } };
  }
  // The browser measures the other two. The path is on no page, which it does not need for that.
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", p.curve === "path" ? p.along ?? "" :
    `M0 ${h / 2} C${w / 6} ${-h / 10}, ${w / 3} ${-h / 10}, ${w / 2} ${h / 2} S${5 * w / 6} ${h * 1.1}, ${w} ${h / 2}`);
  const length = path.getTotalLength();
  return { length, point(d) {
    const at = path.getPointAtLength(d), a = path.getPointAtLength(clamp(d - 0.15, 0, length)), b = path.getPointAtLength(clamp(d + 0.15, 0, length));
    return [at.x, at.y, Math.atan2(b.y - a.y, b.x - a.x)];
  } };
}

// Joined scripts need the shape of the full word. Browser ranges give the visual slices of that shape;
// paint each slice on its own tangent so Arabic and Syriac letters can stay joined as they curve.
function joinGlyphs(ctx, glyphs) {
  const joins = glyph => /[\p{Script=Arabic}\p{Script=Syriac}]/u.test(glyph.text);
  for (let i = 0; i < glyphs.length; i++) {
    const first = glyphs[i];
    if (!joins(first)) continue;
    let end = i + 1;
    while (end < glyphs.length && glyphs[end].font === first.font && joins(glyphs[end])) end++;
    if (end === i + 1) continue;
    const word = glyphs.slice(i, end), text = word.map(glyph => glyph.text).join("");
    const span = document.createElement("span");
    span.dir = "rtl";
    span.style.cssText = "position:absolute;left:-99999px;top:0;white-space:pre;visibility:hidden";
    span.style.font = first.font;
    span.textContent = text;
    document.body.append(span);
    try {
      ctx.font = first.font;
      const metrics = ctx.measureText(text), box = span.getBoundingClientRect(), range = document.createRange();
      const scale = metrics.width / box.width;
      if (!Number.isFinite(scale) || !scale) continue;
      for (const glyph of word) {
        range.setStart(span.firstChild, glyph.index - first.index);
        range.setEnd(span.firstChild, glyph.index - first.index + glyph.text.length);
        const section = range.getBoundingClientRect(), left = (section.left - box.left) * scale, width = section.width * scale;
        // Preserve the word's overhang at its two outside edges.
        const clipLeft = section.left <= box.left + 0.01 ? Math.min(0, -metrics.actualBoundingBoxLeft) : 0;
        const clipRight = section.right >= box.right - 0.01 ? Math.max(width, metrics.actualBoundingBoxRight - left) : width;
        glyph.joined = { text, left, width, clipLeft, clipRight, ascent: metrics.actualBoundingBoxAscent, descent: metrics.actualBoundingBoxDescent };
      }
    } finally { span.remove(); }
    i = end - 1;
  }
}

const curved = ({ p }) => ["arc", "circle", "wave", "path"].includes(p?.curve);

function curveLayout(ctx, el) {
  const path = textPath(el), words = readText(el.p), text = words.text.replace(/\r?\n/g, part => " ".repeat(part.length));
  const { p, w, h } = el;
  // Read styles at grapheme starts, in the same offsets as styled flat text. A space may move the pen without adding ink.
  let part = 0;
  const letters = Array.from(graphemes(text), ({ segment, index }) => {
    while (part + 1 < words.pieces.length && words.pieces[part].to <= index) part++;
    const look = words.looks[words.pieces[part].look], family = look.font ? `"${String(look.font).replace(/["\\]/g, "")}", ` : "";
    const font = `${look.italic ? "italic" : "normal"} ${look.weight} ${look.size}px ${family}sans-serif`;
    return { index, text: segment, look, font };
  });
  if (!text.trim()) return { glyphs: [], pad: 0, w: 0, h: 0 };
  if (!(path.length > 0)) return { glyphs: [], pad: 0, w: 0, h: 0, note: "text path has no length" };
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
  joinGlyphs(ctx, letters);
  const glyphs = visualOrder(letters.map(({ text }) => text)).map(({ at, text }) => ({ ...letters[at], text }));
  let total = 0, height = 0, last;
  for (const glyph of glyphs) {
    const { look, joined } = glyph;
    ctx.font = glyph.font;
    const m = ctx.measureText(glyph.text), width = joined?.width ?? m.width;
    const pair = last?.index + last?.text.length === glyph.index ? last.text + glyph.text
      : glyph.index + glyph.text.length === last?.index ? glyph.text + last.text : "";
    const kern = pair && !joined && !last.joined && last.font === glyph.font ? ctx.measureText(pair).width - last.width - width : 0;
    if (last) total += (p.track ?? 0) * last.look.size + kern;
    glyph.at = total;
    glyph.width = width;
    total += width;
    const thick = look.size * RULE;
    glyph.rules = [
      ...(look.underline ? [look.size * UNDER] : []),
      ...(look.strike ? [-(ctx.measureText("x").actualBoundingBoxAscent + thick) / 2] : []),
    ];
    glyph.bounds = [joined?.clipLeft ?? Math.min(-m.actualBoundingBoxLeft, 0), joined?.clipRight ?? Math.max(m.actualBoundingBoxRight, width),
      Math.min(-(joined?.ascent ?? m.actualBoundingBoxAscent), ...glyph.rules),
      Math.max(joined?.descent ?? m.actualBoundingBoxDescent, ...glyph.rules.map(y => y + thick))];
    height = Math.max(height, look.size);
    last = glyph;
  }
  ctx.restore();
  // "Fit to box" makes the words as large as the curve is long, and no taller than the box, as it does for flat text.
  const k = p.fit && total > 0 ? Math.min(path.length / total, h / height) : 1;
  const missing = total * k - path.length, room = Math.max(0, -missing);
  const start = p.align === "right" ? room : p.align === "center" ? room / 2 : 0;
  const placed = [];
  let pad = 0;
  for (const glyph of glyphs) {
    const end = start + (glyph.at + glyph.width) * k;
    if (end > path.length + 1e-6) break;
    const [x, y, angle] = path.point(end - glyph.width * k / 2);
    const cos = Math.cos(angle), sin = Math.sin(angle), [left, right, top, bottom] = glyph.bounds;
    // Transform the corners of each glyph's ink and rules into element coordinates before allocating a bitmap.
    for (const dx of [left - glyph.width / 2, right - glyph.width / 2]) for (const dy of [top, bottom]) {
      const gx = x + k * (dx * cos - dy * sin), gy = y + k * (dx * sin + dy * cos);
      pad = Math.max(pad, -gx, gx - w, -gy, gy - h);
    }
    placed.push({ ...glyph, x, y, angle });
  }
  return { glyphs: placed, k, pad: Math.ceil(pad + 1), w: total * k, h: height * k,
    note: missing > 0.01 ? `text is ${Math.ceil(missing)} px longer than its curve` : "" };
}

function drawCurve(ctx, layout) {
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
  for (const { x, y, angle, width, text, font, look, joined } of layout.glyphs) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    if (layout.k !== 1) ctx.scale(layout.k, layout.k);
    ctx.font = font;
    ctx.fillStyle = "#000";
    ctx.fillStyle = look.color;
    if (joined) {
      ctx.save();
      ctx.beginPath();
      // The slices of a word reach a little into each other, or a hairline would show where they meet.
      ctx.rect(joined.clipLeft - width / 2 - 0.7, -joined.ascent - 1, joined.clipRight - joined.clipLeft + 1.4, joined.ascent + joined.descent + 2);
      ctx.clip();
      ctx.fillText(joined.text, -width / 2 - joined.left, 0);
      ctx.restore();
    } else ctx.fillText(text, -width / 2, 0);
    ctx.restore();
  }
  drawRules(ctx, layout);
  return layout.note;
}

// The lines under and through curved words. Letters side by side that look the same share one line, which bends where they
// meet, so it has no gaps on the outside of a curve and no see-through colour is laid down twice.
function drawRules(ctx, { glyphs, k }) {
  for (let i = 0, end; i < glyphs.length; i = end) {
    const { look, rules } = glyphs[i];
    end = i + 1;
    while (end < glyphs.length && glyphs[end].look === look) end++;
    ctx.strokeStyle = "#000";
    ctx.strokeStyle = look.color;
    ctx.lineWidth = look.size * RULE * k;
    ctx.lineCap = "butt";
    ctx.lineJoin = "round";
    for (const rule of rules) {
      const down = rule + look.size * RULE / 2;
      const at = ({ x, y, angle }, dx) => [x + k * (dx * Math.cos(angle) - down * Math.sin(angle)), y + k * (dx * Math.sin(angle) + down * Math.cos(angle))];
      ctx.beginPath();
      ctx.moveTo(...at(glyphs[i], -glyphs[i].width / 2));
      for (let j = i + 1; j < end; j++) {
        const [ax, ay] = at(glyphs[j - 1], glyphs[j - 1].width / 2), [bx, by] = at(glyphs[j], -glyphs[j].width / 2);
        ctx.lineTo((ax + bx) / 2, (ay + by) / 2);
      }
      ctx.lineTo(...at(glyphs[end - 1], glyphs[end - 1].width / 2));
      ctx.stroke();
    }
  }
}

function drawText(ctx, el, layout) {
  const p = el.p ?? {};
  const { lines, height, broken } = layout, nativeTrack = "letterSpacing" in ctx, take = penOn(ctx, nativeTrack);
  const offset = p.valign === "bottom" ? el.h - height : p.valign === "middle" ? (el.h - height) / 2 : 0;
  ctx.textBaseline = "alphabetic";
  const baselines = new Map();
  const baselineOf = pen => {
    if (!baselines.has(pen)) {
      take(pen);
      const metrics = ctx.measureText("Mg");
      const ascent = metrics.fontBoundingBoxAscent ?? metrics.actualBoundingBoxAscent;
      const descent = metrics.fontBoundingBoxDescent ?? metrics.actualBoundingBoxDescent;
      baselines.set(pen, (pen.size + ascent - descent) / 2);
    }
    return baselines.get(pen);
  };
  // The canvas ignores a colour it cannot read and would keep the last one, so black goes first.
  const ink = pen => { ctx.fillStyle = "#000"; ctx.fillStyle = pen.color; };
  let overflow = 0;
  const paint = (text, x, y) => {
    ctx.fillText(text, x, y);
    if (!/\S/u.test(text)) return;
    const m = ctx.measureText(text);
    overflow = Math.max(overflow, (m.actualBoundingBoxAscent ?? 0) - y, y + (m.actualBoundingBoxDescent ?? 0) - el.h);
  };
  for (const line of lines) {
    const width = el.w - line.indent;
    let x = line.indent + (p.align === "right" ? width - line.width : p.align === "center" ? (width - line.width) / 2 : 0);
    // Every run on the line stands on the baseline of its largest one.
    const y = offset + baselineOf(line.pen) + line.top;
    if (line.marker) {
      take(line.marker.pen);
      ink(line.marker.pen);
      paint(line.marker.text, x - line.marker.room, y);
    }
    const spaces = line.text.split(" ").length - 1;
    const extra = p.align === "justify" && !line.last && spaces ? (width - line.width) / spaces : 0;
    const rules = [];
    for (const { pen, text, width } of line.parts) {
      const from = x;
      take(pen);
      ink(pen);
      if ((!pen.track || nativeTrack) && !extra) {
        paint(text, x, y);
        x += width + pen.gap;
      } else for (const run of nativeTrack ? text.match(/\s|\S+\s?/gu) : [...text]) {
        paint(run, x, y);
        x += ctx.measureText(run).width + pen.gap + (run.endsWith(" ") ? extra : 0);
      }
      // One line runs on under neighbours that share its height and colour, so no seam shows between them.
      for (const kind of ["underline", "strike"]) {
        if (!pen[kind]) continue;
        const before = rules.findLast(rule => rule.kind === kind);
        if (before?.to === from && before.pen.size === pen.size && before.pen.color === pen.color) before.to = x;
        else rules.push({ kind, pen, from, to: x });
      }
    }
    for (const { kind, pen, from, to } of rules) {
      take(pen);
      ink(pen);
      const thick = pen.size * RULE;
      const top = kind === "underline" ? pen.size * UNDER : -(ctx.measureText("x").actualBoundingBoxAscent + thick) / 2;
      ctx.fillRect(from, y + top, to - from, thick);
      overflow = Math.max(overflow, -(y + top), y + top + thick - el.h);
    }
  }
  // Three words are enough to see what happened, and a very long one is named by its beginning.
  const short = word => word.length > 60 ? `${[...word].slice(0, 40).join("")}…` : word;
  const notes = [...broken ?? []].slice(0, 3).map(word => `${JSON.stringify(short(word))} is wider than its box and was broken`);
  if (overflow > 1) notes.push(`text overflows by ${Math.ceil(overflow)} px`);
  return notes.join("; ");
}

function dash(value) {
  if (value === "dashed") return [8, 5];
  if (value === "dotted") return [1, 4];
  const parts = (Array.isArray(value) ? value : String(value ?? "").split(/[,\s]+/)).map(Number);
  return parts.every(n => Number.isFinite(n) && n >= 0) ? parts : [];
}

function paintPath(ctx, path, p, rule = "nonzero") {
  if (p.fill !== "none") { ctx.fillStyle = p.fill ?? "#000"; ctx.fill(path, rule); }
  if (p.stroke && p.stroke !== "none" && (p.strokeW ?? 1) > 0) {
    ctx.strokeStyle = p.stroke;
    ctx.lineWidth = p.strokeW ?? 1;
    ctx.setLineDash(dash(p.dash));
    ctx.stroke(path);
  }
}

function boxPath(w, h, radius = 0, ellipse = false) {
  const path = new Path2D();
  if (ellipse) path.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else path.roundRect(0, 0, w, h, clamp(radius, 0, Math.min(w, h) / 2));
  return path;
}

// Straight sides on a flat foot under a half-round top. In a box too low for the half circle, the top is squashed.
function archPath(w, h) {
  const path = new Path2D();
  const top = Math.min(w / 2, h);
  path.moveTo(0, h);
  path.lineTo(0, top);
  path.ellipse(w / 2, top, w / 2, top, 0, Math.PI, Math.PI * 2);
  path.lineTo(w, h);
  path.closePath();
  return path;
}

// The left half runs from the dip over its round top and down to the point, and the right half goes back up the same way.
// The curves meet where they are level or upright, so the heart touches all four sides of its box.
function heartPath(w, h) {
  const path = new Path2D();
  const curve = (...at) => path.bezierCurveTo(...at.map((value, i) => value * (i % 2 ? h : w)));
  path.moveTo(w / 2, h * 0.22);
  curve(0.45, 0.09, 0.36, 0, 0.26, 0);
  curve(0.11, 0, 0, 0.13, 0, 0.3);
  curve(0, 0.56, 0.3, 0.76, 0.5, 1);
  curve(0.7, 0.76, 1, 0.56, 1, 0.3);
  curve(1, 0.13, 0.89, 0, 0.74, 0);
  curve(0.64, 0, 0.55, 0.09, 0.5, 0.22);
  path.closePath();
  return path;
}

// An outline runs to a sharp corner below the heart's point, further out than its own half width. This is how far, in widths.
// Past ten times the half width the canvas cuts the corner off, which leaves the half width.
function heartTip(w, h) {
  const sharp = Math.hypot(0.2 * w, 0.24 * h) / (0.2 * w);
  return sharp > 10 ? 0.5 : sharp / 2;
}

// The outline of every shape. A picture's mask uses the same outlines as the Shape element.
function shapePath(w, h, p) {
  const shape = p.shape ?? "rect";
  if (shape === "rect" || shape === "ellipse") return boxPath(w, h, p.radius, shape === "ellipse");
  if (shape === "arch") return archPath(w, h);
  if (shape === "heart") return heartPath(w, h);
  const path = new Path2D();
  const start = (p.start ?? -90) * Math.PI / 180;
  const inner = clamp(p.inner ?? 0.5);
  const point = (angle, factor = 1) => [w / 2 * (1 + Math.cos(angle) * factor), h / 2 * (1 + Math.sin(angle) * factor)];
  if (shape === "arc" || shape === "ring") {
    const sweep = clamp(p.sweep ?? (shape === "arc" ? 270 : 360), -360, 360);
    const end = start + sweep * Math.PI / 180;
    path.ellipse(w / 2, h / 2, w / 2, h / 2, 0, start, end, sweep < 0);
    if (shape === "ring") {
      path.lineTo(...point(end, inner));
      if (inner > 0) path.ellipse(w / 2, h / 2, w / 2 * inner, h / 2 * inner, 0, end, start, sweep >= 0);
      path.closePath();
    }
  } else {
    const sides = shape === "triangle" ? 3 : shape === "diamond" ? 4 : clamp(Math.round(p.sides ?? 5), 3, 1024);
    const count = shape === "star" ? sides * 2 : sides;
    path.moveTo(...point(start));
    for (let i = 1; i < count; i++) path.lineTo(...point(start + i * Math.PI * 2 / count, shape === "star" && i % 2 ? inner : 1));
    path.closePath();
  }
  return path;
}

function drawShape(ctx, { w, h, p = {} }) {
  paintPath(ctx, shapePath(w, h, p), p);
}

// Attach heads in tangent space so a bent line points along its curve at both ends.
function drawLine(ctx, { w, h, p = {} }) {
  const bend = p.bend ?? 0;
  const width = p.width ?? 1;
  if (width <= 0) return;
  const y = h / 2;
  ctx.strokeStyle = ctx.fillStyle = p.color ?? "#000";
  ctx.lineWidth = width;
  ctx.lineCap = p.cap ?? "butt";
  ctx.setLineDash(dash(p.dash));
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.quadraticCurveTo(w / 2, y + bend * 2, w, y);
  ctx.stroke();
  ctx.setLineDash([]);
  const angle = Math.atan2(-4 * bend, w);
  for (const [head, x, direction] of [[p.headStart, 0, Math.PI - angle], [p.headEnd, w, angle]]) {
    if (!head || head === "none") continue;
    const size = Math.max(6, width * 3);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(direction);
    ctx.beginPath();
    if (head === "circle" || head === "dot") ctx.arc(-size / 2, 0, size / 2, 0, 2 * Math.PI);
    else {
      ctx.moveTo(-size, -size / 2);
      ctx.lineTo(0, 0);
      ctx.lineTo(-size, size / 2);
      if (head === "diamond") ctx.lineTo(-size * 2, 0);
    }
    if (head === "open") ctx.stroke();
    else ctx.fill();
    ctx.restore();
  }
}

function drawPath(ctx, { w, h, p = {} }) {
  const path = new Path2D();
  path.addPath(new Path2D(p.d ?? ""), new DOMMatrix().scale(w / (p.vw || w), h / (p.vh || h)));
  paintPath(ctx, path, p, p.rule === "evenodd" ? "evenodd" : "nonzero");
}

// The shapes a picture can be cut to, each at the settings a new Shape element has. Anything else leaves the whole frame,
// with its corners rounded by `radius`.
const masks = new Set(["ellipse", "triangle", "diamond", "star", "polygon", "arch", "heart"]);

// An SVG has no pixels of its own, so an image element holds it and the canvas draws it sharp at any size.
async function vector(blob) {
  const url = URL.createObjectURL(blob), image = new Image(); image.src = url;
  try { await image.decode(); } finally { URL.revokeObjectURL(url); }
  image.width = image.naturalWidth || 512; image.height = image.naturalHeight || 512; return image;
}

async function drawImage(ctx, { w, h, p = {} }) {
  if (!p.src) return "image has no source";
  let image;
  try {
    const url = new URL(p.src, document.baseURI);
    const inline = url.protocol === "data:" || url.protocol === "blob:";
    if (!inline && (url.origin !== location.origin || !["http:", "https:"].includes(url.protocol))) {
      return "image URL is outside this origin";
    }
    const response = await fetch(url, { mode: "same-origin" });
    if (!response.ok) throw new Error("image request failed");
    const blob = await response.blob();
    image = blob.type.startsWith("image/svg") ? await vector(blob) : await createImageBitmap(blob);
    const fit = p.fit ?? "cover";
    const ratio = (fit === "contain" ? Math.min : Math.max)(w / image.width, h / image.height);
    const zoom = Math.max(0.001, p.zoom ?? 1);
    const dw = (fit === "stretch" ? w : image.width * ratio) * zoom;
    const dh = (fit === "stretch" ? h : image.height * ratio) * zoom;
    ctx.clip(shapePath(w, h, { shape: masks.has(p.mask) ? p.mask : "rect", radius: p.radius }));
    ctx.drawImage(image, (w - dw) * clamp(p.px ?? 0.5), (h - dh) * clamp(p.py ?? 0.5), dw, dh);
    return "";
  } catch { return "image could not be loaded"; }
  finally { image?.close?.(); }
}

const builtins = { text: drawText, shape: drawShape, line: drawLine, path: drawPath, image: drawImage };
const customProgram = kind => kind?.code && KINDS[kind.id]?.code !== kind.code;

function programParams(kind, p) {
  return { ...Object.fromEntries((kind?.params ?? []).map(param => [param.id, param.value])), ...p };
}

function programPad(kind, p) {
  const value = typeof kind?.pad === "string" ? p[kind.pad] : kind?.pad;
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

// Use one scale for both axes, even when only one side hits the bitmap cap.
function raster(w, h, requested) {
  const scale = Math.min(requested, 4096 / Math.max(w, h));
  return { scale, W: clamp(Math.round(w * scale), 1, 4096), H: clamp(Math.round(h * scale), 1, 4096) };
}

function canvasOf(W, H) {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  return canvas;
}

const fontFiles = new Map(), googleFamilies = new Map(), localFamilies = new Map();
const FONT_WAIT_MS = 5500, FONT_RETRY_MS = 30000;

// Until this time Google counts as out of reach, so a page with ten typefaces and no network waits once and not ten times.
// pictures.js says so too when the typefaces of the built-in texts did not come.
let quietUntil = 0;
const quiet = () => Date.now() < quietUntil;
export function fontsOutOfReach() { quietUntil = Date.now() + FONT_RETRY_MS; }

// One copy of a font file for the whole page. A file that did not come is asked for again the next time.
function readFontFile(src, signal) {
  if (!fontFiles.has(src)) fontFiles.set(src, fetch(src, { signal, redirect: "error" }).then(file => {
    if (!file.ok) throw new Error("font file unavailable");
    return file.arrayBuffer();
  }).catch(error => { fontFiles.delete(src); throw error; }));
  return fontFiles.get(src);
}

// The faces Google has for a family, each with the address of its file and the characters in it. The page asks for them and
// the program does not. The answer is null when there is no such family, and that is not asked again for a while.
function googleFamily(name, signal) {
  const cached = googleFamilies.get(name);
  if (cached && cached.until > Date.now()) return cached.ready;
  if (quiet()) return null;
  const entry = { until: Infinity };
  entry.ready = (async () => {
    const family = encodeURIComponent(name).replace(/%20/g, "+");
    for (const axes of [":ital,wght@0,100..900;1,100..900", ":wght@100..900",
      ":ital,wght@0,400;0,700;1,400;1,700", ":wght@400;700", ":ital@0;1", ""]) {
      // A family can refuse an axis combination with a response that the browser hides under CORS.
      const css = await fetch(`https://fonts.googleapis.com/css2?family=${family}${axes}&display=swap`, { signal, redirect: "error" })
        .then(response => response.ok ? response.text() : "").catch(() => "");
      if (signal.aborted) { fontsOutOfReach(); break; }
      const faces = sheetFaces(css, name, /url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/);
      if (faces.length) return faces;
    }
    entry.until = Date.now() + FONT_RETRY_MS;
    return null;
  })();
  googleFamilies.set(name, entry);
  return entry.ready;
}

// The stylesheet describes the same faces from either source. Each loader accepts only its own file addresses.
function sheetFaces(css, family, address) {
  const faces = [];
  for (const [, rule] of css.matchAll(/@font-face\s*\{([^}]+)\}/g)) {
    const src = address.exec(rule)?.[1];
    if (!src) continue;
    const get = key => new RegExp(`(?:^|;)\\s*${key}:\\s*([^;]+)`).exec(rule)?.[1].trim();
    faces.push({ family, src, weight: get("font-weight"), style: get("font-style"), unicodeRange: get("unicode-range") });
  }
  return faces;
}

function localFamily(name, signal) {
  if (!localFamilies.has(name)) {
    const ready = fetch(`/api/fonts?family=${encodeURIComponent(name)}`, { signal, redirect: "error" }).then(async reply => {
      if (reply.status === 404) return [];
      if (!reply.ok) return null;
      const faces = sheetFaces(await reply.text(), name, /url\(\s*["']?(\/api\/fonts\/file\/[a-f0-9]{64}\.woff2)["']?\s*\)/);
      return faces.length ? faces : null;
    }).catch(() => null).then(faces => {
      // The server remembers absence itself. Only successful sheets stay here for the page's lifetime.
      if (!faces?.length) localFamilies.delete(name);
      return faces;
    });
    localFamilies.set(name, ready);
  }
  return localFamilies.get(name);
}

// Whether a file with this `unicode-range` holds one of the characters.
export function covers(range, said) {
  if (!range) return true;
  const spans = range.split(",").map(part => {
    const [from, to = from] = part.trim().replace(/^U\+/i, "").split("-");
    return [parseInt(from.replace(/\?/g, "0"), 16), parseInt(to.replace(/\?/g, "F"), 16)];
  });
  return [...said].some(char => spans.some(([from, to]) => char.codePointAt(0) >= from && char.codePointAt(0) <= to));
}

// The files of a family that hold the characters in `said`. A Chinese or Japanese family comes in over a hundred of them.
async function googleFont(name, said, serverFonts) {
  const signal = AbortSignal.timeout(FONT_WAIT_MS);
  const matching = family => family.filter(face => covers(face.unicodeRange, said));
  const read = faces => Promise.all(faces.map(async face => ({ ...face, bytes: await readFontFile(face.src, signal) })));
  if (serverFonts) {
    // A timeout from Google must not prevent other families from being read off this Mac.
    const local = await localFamily(name, signal);
    if (local?.length === 0) return null;
    if (local) {
      try { return await read(matching(local)); }
      catch { localFamilies.delete(name); }
    }
  }
  if (!/^[\p{L}\p{N} _.-]{1,100}$/u.test(name) || signal.aborted) return null;
  const family = await googleFamily(name, signal);
  const faces = family && matching(family);
  if (!faces || (quiet() && !faces.every(face => fontFiles.has(face.src)))) return null;
  try { return await read(faces); }
  catch {
    if (signal.aborted) fontsOutOfReach();
    return null;
  }
}

// A family that the machine already supplies needs no download.
function localFont(ctx, family) {
  if (Array.from(document.fonts?.values?.() ?? []).some(face => face.family.replace(/^["']|["']$/g, "").toLowerCase() === family.toLowerCase())) return false;
  const before = ctx.font, quote = JSON.stringify(family), sample = "mmmmmmllliiWQ@& 0123";
  const width = names => { ctx.font = `40px ${names}`; return ctx.measureText(sample).width; };
  const found = ["monospace", "serif", "sans-serif"].some(plain => width(`${quote}, ${plain}`) !== width(plain));
  ctx.font = before;
  return found;
}

const faceId = ({ family, src, weight, style, unicodeRange }) => JSON.stringify([family, src, weight, style, unicodeRange]);

let workerRealm;
function canvasWorker() {
  // Blob workers inherit this document's policy. The page can look up a typeface, but program code cannot load resources.
  // The frame's page is written in place, because Safari's engine does not load a frame while other windows cover this one,
  // and every drawing program would wait until the window is seen.
  if (!workerRealm) {
    const frame = document.createElement("iframe");
    frame.hidden = true;
    frame.title = "Canvas workers";
    document.body.append(frame);
    const inside = frame.contentDocument;
    inside.open();
    inside.write(`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; worker-src blob:">`);
    inside.close();
    workerRealm = frame.contentWindow.Worker;
  }
  return workerRealm;
}

// Workers are keyed by both kind and source and process one invocation at a time.
// macOS gives a window that other windows cover the least of the processor, and a drawing of half a second can take ten there. An
// agent's change is mostly made while its chat covers this window. So a patient pool lets a program run this many limits longer
// for as long as the page is hidden.
const PATIENCE = 14;
function workerPool(timeLimit, patient) {
  const workers = new Map();
  let disposed = false, age = 0;
  const retire = slot => {
    slot.worker?.terminate();
    if (slot.url) URL.revokeObjectURL(slot.url);
    workers.delete(slot.key);
  };
  return {
    async run(kind, job, input, extra, remaining, until) {
      const WorkerClass = await canvasWorker();
      if (disposed) { input?.close(); return null; }
      const key = JSON.stringify([kind.id, kind.code]);
      let slot = workers.get(key);
      if (!slot) {
        slot = { key, tail: Promise.resolve(), fonts: new Set() };
        workers.set(key, slot);
      }
      const run = slot.tail.then(() => new Promise(resolve => {
        if (!workers.has(key) || workers.get(key) !== slot) {
          resolve(null);
          return;
        }
        const room = Math.min(remaining, until - performance.now());
        if (room <= 0) { input?.close(); resolve({ skipped: true }); return; }
        let checkpoint;
        let timer, waited = 0;
        const finish = (result, failed = false) => {
          clearTimeout(timer);
          checkpoint?.close();
          slot.finish = null;
          if (failed) retire(slot);
          resolve(waited && result ? { ...result, waited } : result);
        };
        slot.finish = () => finish({ note: "renderer disposed" }, true);
        try {
          let fresh = [];
          // A worker can keep a fallback font in its canvas cache after seeing a family once. Start a new worker
          // when its face registry changes, so the faces are installed before its first canvas uses them.
          if (!slot.worker || slot.age !== age || extra.some(face => !slot.fonts.has(faceId(face)))) {
            slot.worker?.terminate();
            slot.url ??= URL.createObjectURL(new Blob([buildWorkerSource(kind.code)], { type: "text/javascript" }));
            slot.worker = new WorkerClass(slot.url);
            slot.fonts = new Set(extra.map(faceId));
            slot.age = age;
            fresh = extra;
          }
          slot.worker.onmessage = ({ data }) => {
            if (data.checkpoint) { checkpoint?.close(); checkpoint = data.checkpoint; }
            else finish(data);
          };
          slot.worker.onerror = event => {
            event.preventDefault();
            const line = event.lineno >= 3 ? ` (line ${Math.min(event.lineno - 2, kind.code.split("\n").length)})` : "";
            finish({ note: `${event.message || "worker error"}${line}` }, true);
          };
          slot.worker.onmessageerror = () => finish({ note: "worker message could not be read" }, true);
          const budgeted = room < remaining;
          const stop = () => {
            if (patient && document.hidden && waited < PATIENCE * room) { waited += room; timer = setTimeout(stop, room); return; }
            const bitmap = checkpoint;
            checkpoint = null;
            finish({ bitmap, ...(budgeted ? { skipped: true } : { stopped: true, note: `stopped after ${Math.round((timeLimit + waited) / 100) / 10} s` }) }, true);
          };
          timer = setTimeout(stop, room);
          // The host has already read these files. The worker receives their bytes without the host addresses.
          const fontFaces = fresh.map(({ src, ...face }) => face.bytes ? face : { ...face, src });
          slot.worker.postMessage({ ...job, fontFaces, input }, input ? [input] : []);
        } catch (error) {
          input?.close();
          finish({ note: error.message }, true);
        }
      }));
      slot.tail = run;
      const result = await run;
      // A queued invocation retries against a fresh worker if the previous worker was retired.
      if (result === null && !disposed) return this.run(kind, job, input, extra, remaining, until);
      if (result === null) input?.close();
      return result;
    },
    // The same names may mean other typefaces from here on. A program that is running keeps its own, and the next run starts afresh.
    renew() { age++; },
    dispose() {
      disposed = true;
      for (const slot of workers.values()) {
        if (slot.finish) slot.finish();
        else retire(slot);
      }
    },
  };
}

export function createEngine({ fontFaces = [], timeLimit = 4000, patient = false, serverFonts = false,
  programFont = (name, said) => googleFont(name, said, serverFonts) } = {}) {
  const pool = workerPool(timeLimit, patient);
  const pending = new Map();
  const measure = canvasOf(1, 1).getContext("2d");
  const seenFaces = new Map(), machineFaces = new Set(), brandFaces = new Map();
  let disposed = false;
  const mainFonts = Promise.all(fontFaces.map(async ({ family, src, ...options }) => {
    try { document.fonts.add(await new FontFace(family, fontSource(src), options).load()); }
    catch { return `font unavailable: ${family}`; }
    return "";
  }));
  const supplied = new Map(fontFaces.map(face => [face.family, fontFaces.filter(item => item.family === face.family)]));

  // Bound pending font requests by the drawing's remaining time as well as the font broker's own timeout.
  const within = async (work, until) => {
    if (until === Infinity) return work;
    let timer;
    try {
      return await Promise.race([work, new Promise(done => { timer = setTimeout(() => done(null), Math.max(0, until - performance.now())); })]);
    } finally { clearTimeout(timer); }
  };

  async function draw(el, kinds, requested, budget) {
    const start = performance.now();
    const notes = [];
    const kind = Object.hasOwn(kinds, el.kind) ? kinds[el.kind] : undefined;
    let stopped = false; // A program ran out of time, so the picture is not what the settings ask for.
    const leftOut = id => `custom program ${id} left out after the 20 s drawing limit`;
    if (customProgram(kind) && budget?.remaining <= 0) return { note: leftOut(kind.id) };
    const p = programParams(kind, el.p);
    const model = { ...el, p };
    const effects = [];
    for (const fx of el.fx ?? []) {
      if (fx.on === false) continue;
      const effect = Object.hasOwn(kinds, fx.kind) ? kinds[fx.kind] : undefined;
      if (effect?.type !== "effect" || !effect.code) { notes.push(`missing effect: ${fx.kind}`); continue; }
      effects.push({ kind: effect, p: programParams(effect, fx.p) });
    }
    let intrinsic = 0;
    let text, curve;
    if (!kind?.code) {
      if (el.kind === "text") {
        notes.push(...(await mainFonts).filter(Boolean));
        if (curved(model)) {
          curve = curveLayout(measure, model);
          intrinsic = curve.pad;
        } else {
          text = getTextLayout(measure, model, true);
          // Text that is taller than its box runs past it, so the picture gets room for every line and no words are lost. The
          // usual margin holds a tenth of a line.
          const over = text.height - el.h;
          intrinsic = Math.ceil(text.tallest * 0.35 + text.overhang + (over > text.tallest * 0.1 ? over : 0));
        }
      }
      if (["shape", "path"].includes(el.kind) && p.stroke && p.stroke !== "none") {
        intrinsic = Math.ceil((p.strokeW ?? 1) * (el.kind === "shape" && p.shape === "heart" ? heartTip(el.w, el.h) : 0.5));
      }
      if (el.kind === "line") {
        const heads = [p.headStart, p.headEnd].some(head => head && head !== "none");
        intrinsic = Math.ceil(Math.max(0, Math.abs(p.bend ?? 0) - el.h / 2) + (heads ? Math.max(6, (p.width ?? 1) * 3) : (p.width ?? 1) / 2));
      }
    }
    const pad = Math.max(intrinsic, programPad(kind, p)) +
      effects.reduce((sum, fx) => sum + programPad(fx.kind, fx.p), 0);
    const { w, h } = el;
    const { W, H, scale } = raster(w + pad * 2, h + pad * 2, requested);
    const canvas = canvasOf(W, H);
    const ctx = canvas.getContext("2d");
    if (disposed) return null;

    // Keep each completed stage on the main canvas so a failed effect preserves its input.
    const run = async (stage, params, hasInput) => {
      const inspect = customProgram(stage), started = performance.now(), until = inspect && budget ? started + budget.remaining : Infinity;
      let remaining = timeLimit, result;
      const missed = new Set();
      // Retain successful discoveries for this source, including if its worker had to be replaced.
      const key = JSON.stringify([stage.id, stage.code]);
      if (inspect && !seenFaces.has(key)) seenFaces.set(key, new Map());
      const seen = seenFaces.get(key);
      // Find the files of these families for the characters in `said`. The answer is whether any of them is new to the program.
      const collect = async (names, said) => {
        let changed = false;
        await Promise.all([...new Set(names)].map(async name => {
          if (typeof name !== "string" || !name || missed.has(name)) return;
          const held = seen.get(name), owned = brandFaces.get(name) ?? supplied.get(name);
          if (held && (owned || [...said].every(char => held.said.has(char)))) return;
          if (!held && !owned && (machineFaces.has(name) || localFont(measure, name))) { machineFaces.add(name); return; }
          const work = owned ? Promise.all(owned.map(async face => {
            const src = new URL(face.src, document.baseURI).href;
            return { ...face, src, bytes: await readFontFile(src, AbortSignal.timeout(FONT_WAIT_MS)) };
          })).catch(() => null) : programFont(name, said);
          const faces = await within(work, until);
          if (!faces) { missed.add(name); return; }
          const old = held?.faces ?? [], had = new Set(old.map(faceId)), fresh = faces.filter(face => !had.has(faceId(face)));
          seen.set(name, { faces: [...old, ...fresh], said: new Set([...(held?.said ?? []), ...said]) });
          if (fresh.length) changed = true;
        }));
        return changed;
      };
      try {
        // The families in its controls are known before it runs, and the words it draws are often in the controls as well.
        if (inspect && started < until) await collect((stage.params ?? []).filter(param => param.type === "font").map(param => params[param.id]),
          `a${Object.values(params).filter(value => typeof value === "string" && value.length < 2000).join("")}`);
        // The first invocation tells us about dynamically assigned fonts. Keep that frame if the font or the budget runs out.
        // Restore the same effect input on a redraw; the preceding stage is still on the main canvas.
        do {
          if (disposed) break;
          if (performance.now() >= until) { result = { ...result, skipped: true }; break; }
          const input = hasInput ? await createImageBitmap(canvas) : null;
          if (disposed) { input?.close(); break; }
          const at = performance.now();
          const next = await pool.run(stage, { W, H, w, h, p: params, scale, pad, inspect }, input,
            inspect ? [...seen.values()].flatMap(({ faces }) => faces) : [], remaining, until);
          if (result?.bitmap && !next?.bitmap && (next?.skipped || next?.note)) {
            // A timed-out redraw still has the fallback bitmap from its first pass.
            result = { ...next, bitmap: result.bitmap };
            break;
          }
          result?.bitmap?.close();
          result = next;
          remaining -= performance.now() - at - (next?.waited ?? 0);
          if (next?.stopped) stopped = true;
        } while (inspect && remaining > 0 && result?.families?.length && await collect(result.families, result.said || "a"));
      } finally {
        if (inspect && budget) budget.remaining = Math.max(0, budget.remaining - (performance.now() - started));
      }
      if (result?.bitmap) {
        ctx.clearRect(0, 0, W, H);
        ctx.drawImage(result.bitmap, 0, 0);
        result.bitmap.close();
      }
      if (result?.note) notes.push(result.note);
      for (const name of missed) notes.push(`font unavailable: ${name}`);
      if (result?.skipped) notes.push(result.bitmap ? `custom program ${stage.id} did not finish before the 20 s drawing limit` : leftOut(stage.id));
    };
    if (kind?.code) await run(kind, p, false);
    else if (Object.hasOwn(builtins, el.kind)) {
      ctx.save();
      ctx.setTransform(scale, 0, 0, scale, pad * scale, pad * scale);
      try {
        const note = curve ? drawCurve(ctx, curve) : await builtins[el.kind](ctx, model, text);
        if (note) notes.push(note);
      } catch (error) { notes.push(error.message); }
      finally { ctx.restore(); }
    } else notes.push(`missing kind: ${el.kind}`);
    for (const fx of effects) {
      if (disposed) break;
      await run(fx.kind, fx.p, true);
    }
    if (disposed) return null;
    const bitmap = await createImageBitmap(canvas);
    if (disposed) { bitmap.close(); return null; }
    return { bitmap, pad, ms: performance.now() - start, stopped, note: [...new Set(notes)].join("; ") };
  }

  return {
    render(el, kinds, scale = 1) {
      if (disposed) return Promise.resolve(null);
      pending.get(el.id)?.(null);
      // Start on the next microtask to coalesce waiting requests without blocking other kinds.
      return new Promise((resolve, reject) => {
        pending.set(el.id, resolve);
        queueMicrotask(() => {
          if (pending.get(el.id) !== resolve) return;
          pending.delete(el.id);
          draw(el, kinds, scale).then(resolve, reject);
        });
      });
    },
    // `crop` is a part of the page in page pixels. It is drawn at the scale asked for, so a small part comes out sharp.
    async exportPage(page, kinds, requested = 1, crop = null, budget) {
      const { W, H, scale } = raster(crop?.w ?? page.w, crop?.h ?? page.h, requested);
      const canvas = canvasOf(W, H);
      const ctx = canvas.getContext("2d");
      ctx.scale(scale, scale);
      if (crop) ctx.translate(-crop.x, -crop.y);
      if (page.bg && page.bg !== "none") {
        ctx.fillStyle = page.bg;
        ctx.fillRect(0, 0, page.w, page.h);
      }
      // What the renderer has to say about each element travels with the picture.
      canvas.notes = [];
      // Composite in paint order using design dimensions, including when a bitmap was capped.
      for (const el of page.els) {
        if (el.hide) continue;
        const result = await draw(el, kinds, scale, budget);
        if (!result) continue;
        const { bitmap, pad } = result;
        if (result.note) canvas.notes.push({ id: el.id, note: result.note });
        if (!bitmap) continue;
        ctx.save();
        ctx.translate(el.x + el.w / 2, el.y + el.h / 2);
        ctx.rotate((el.r ?? 0) * Math.PI / 180);
        ctx.globalAlpha = el.o ?? 1;
        ctx.globalCompositeOperation = !el.blend || el.blend === "normal" ? "source-over" : el.blend;
        ctx.drawImage(bitmap, -el.w / 2 - pad, -el.h / 2 - pad, el.w + 2 * pad, el.h + 2 * pad);
        ctx.restore();
        bitmap.close();
      }
      return canvas;
    },
    // How the words of every visible text come out: the number of lines and how much room they take. pictures.js tells an agent.
    texts(page, kinds) {
      return page.els.filter(el => !el.hide && el.kind === "text" && !kinds.text?.code).map(el => {
        const model = { ...el, p: programParams(kinds.text, el.p) };
        if (curved(model)) {
          const { w, h } = curveLayout(measure, model);
          return { id: el.id, lines: 1, w, h };
        }
        const { lines, height } = getTextLayout(measure, model);
        return { id: el.id, lines: lines.length, w: lines.reduce((most, line) => Math.max(most, line.indent + line.width), 0), h: height };
      });
    },
    // The interface gives a text box the height of its words. The box of a curved text shapes the curve instead, so it stays.
    textHeight(el) { return curved(el) ? el.h : getTextLayout(measure, el).height; },
    // How much "Fit to box" enlarges the sizes a text asks for. typing.js draws its editable copy with it.
    textScale(el) { return el.p?.fit ? getTextLayout(measure, el).target / readText(el.p).largest : 1; },
    // The typefaces a brand keeps as files, for custom programs. draw.js calls this with the ones it registers for the
    // built-in text. The list is { name, files }, as fonts() in brand.js answers it.
    useBrandFonts(fonts) {
      // Cached bytes outlive a design. Name-to-file resolutions do not, since another brand may use the same name.
      const previous = JSON.stringify([...brandFaces]);
      brandFaces.clear();
      for (const { name, files } of fonts) brandFaces.set(name, files.map(file => ({
        family: name, src: new URL(file.src, document.baseURI).href, weight: String(file.weight ?? 400), style: file.style ?? "normal",
      })));
      if (previous !== JSON.stringify([...brandFaces])) {
        seenFaces.clear();
        pool.renew();
      }
    },
    dispose() {
      disposed = true;
      for (const resolve of pending.values()) resolve(null);
      pending.clear();
      pool.dispose();
    },
  };
}
