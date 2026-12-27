/* Styles on part of a text. A mark is { from, to, ...style }, with offsets in UTF-16 units into the element's `p.text`.
   Pure functions without a DOM. doc.js keeps the marks of a document in order with mark, shift, tidy, find and snap.
   engine.js draws from runs and leader, and a curved text from graphemes and visualOrder as well. brand.js and wear.js call
   strip, fit.js reads the sizes, and the interface asks styleAt what a selection looks like. test/words.test.js tests them. */

// Every key a mark can carry. Each one is also a control of the text element, which gives the words without a mark their look.
export const STYLE_KEYS = ["font", "size", "weight", "italic", "color", "underline", "strike"];
const SWITCHES = new Set(["italic", "underline", "strike"]);

// Offsets stay in UTF-16, including when a visible letter is an accent sequence or a joined emoji.
let segmenter;
export function graphemes(text) {
  segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  return segmenter.segment(text);
}

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;
const MIRROR = { "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "<": ">", ">": "<", "«": "»", "»": "«" };
// How the letters of one line stand from left to right when Hebrew or Arabic is among them: an array of { at, text }, where
// `at` is a letter's place in the list it came in and a bracket faces the way its words run. This is the part of Unicode's
// bidirectional algorithm that a line without direction marks needs. A canvas does it by itself for a string, but a curved
// text is drawn letter by letter.
export function visualOrder(letters) {
  if (!letters.some(text => RTL.test(text))) return letters.map((text, at) => ({ at, text }));
  const kinds = letters.map(text => /^\p{Nd}/u.test(text) ? "n" : RTL.test(text) ? "r" : /\p{L}/u.test(text) ? "l" : "");
  const base = kinds.find(kind => kind === "l" || kind === "r") ?? "l";
  // A point inside a number and a sign beside it belong to the number. A number after left-to-right words is one of them.
  for (let i = 0; i < kinds.length; i++) {
    const beside = kinds[i - 1] === "n" || kinds[i + 1] === "n", inside = kinds[i - 1] === "n" && kinds[i + 1] === "n";
    if (!kinds[i] && (inside ? /^[.,:/+-]$/ : beside ? /^[%‰°#\p{Sc}]$/u : /^$/).test(letters[i])) kinds[i] = "n";
  }
  for (let i = 0, strong = base; i < kinds.length; i++) {
    if (kinds[i] === "n") { if (strong === "l") kinds[i] = "l"; } else if (kinds[i]) strong = kinds[i];
  }
  // Spaces and signs go with their neighbours when both run the same way, and with the line when they do not.
  const way = i => kinds[i] === "n" ? "r" : kinds[i] ?? base;
  for (let i = 0; i < kinds.length; i++) {
    if (kinds[i]) continue;
    let end = i;
    while (kinds[end] === "") end++;
    const same = way(i - 1) === way(end) ? way(end) : base;
    while (i < end) kinds[i++] = same;
  }
  const levels = kinds.map(kind => kind === "r" ? 1 : kind === "l" && base === "l" ? 0 : 2);
  const order = letters.map((text, at) => ({ at, text: levels[at] === 1 ? MIRROR[text] ?? text : text }));
  // Turn the inner runs around first, then everything that runs from right to left.
  for (const level of [2, 1]) {
    for (let i = 0; i < order.length; i++) {
      let end = i;
      while (end < order.length && levels[order[end].at] >= level) end++;
      if (end > i) order.splice(i, end - i, ...order.slice(i, end).reverse());
      i = Math.max(i, end);
    }
  }
  return order;
}

const pick = (one, keys) => Object.fromEntries(keys.filter(key => one[key] != null).map(key => [key, one[key]]));
const styleOf = one => pick(one, STYLE_KEYS);
const same = (a, b) => STYLE_KEYS.every(key => a[key] === b[key]);

// Join touching neighbours that look the same, and drop marks that hold no characters or no style.
function joined(marks) {
  const list = [];
  for (const mark of marks) {
    if (mark.from >= mark.to || STYLE_KEYS.every(key => mark[key] === undefined)) continue;
    const last = list.at(-1);
    if (last && last.to === mark.from && same(last, mark)) list[list.length - 1] = { ...last, to: mark.to };
    else list.push(mark);
  }
  return list;
}

export function mark(marks, from, to, set) {
  if (!(from < to)) return joined(marks);
  // null takes a key away, so the words show the element's own value again.
  const dress = style => styleOf({ ...style, ...set });
  const next = [];
  let bare = from; // where the part of the range without a mark begins
  for (const old of marks) {
    const style = styleOf(old), start = Math.max(old.from, from), end = Math.min(old.to, to);
    if (start >= end) {
      // Fill the bare part before going past the range.
      if (old.from >= to && bare < to) { next.push({ from: bare, to, ...dress({}) }); bare = to; }
      next.push(old);
      continue;
    }
    if (old.from < from) next.push({ from: old.from, to: from, ...style });
    if (bare < start) next.push({ from: bare, to: start, ...dress({}) });
    next.push({ from: start, to: end, ...dress(style) });
    if (old.to > to) next.push({ from: to, to: old.to, ...style });
    bare = end;
  }
  if (bare < to) next.push({ from: bare, to, ...dress({}) });
  return joined(next);
}

const high = code => code >= 0xd800 && code <= 0xdbff;
const low = code => code >= 0xdc00 && code <= 0xdfff;
const splits = (text, at) => at > 0 && at < text.length && high(text.charCodeAt(at - 1)) && low(text.charCodeAt(at));

// Whole offsets inside the text, moved outward where one falls between the halves of a surrogate pair.
export function snap(text, from, to) {
  const inside = at => Math.max(0, Math.min(text.length, Math.trunc(at)));
  let start = inside(from), end = inside(to);
  if (splits(text, start)) start--;
  if (splits(text, end)) end++;
  return { from: start, to: end };
}

// Put marks from outside into the shape every function here expects. Where two overlap, the later one in the list wins.
// Anything that is no mark is left out, because the renderer also reads files that were written by hand.
export function tidy(marks, text) {
  const list = (Array.isArray(marks) ? marks : []).filter(one => one && Number.isFinite(one.from) && Number.isFinite(one.to))
    .map(one => ({ ...snap(text, one.from, one.to), ...styleOf(one) }));
  if (list.every((one, i) => !i || list[i - 1].to <= one.from)) return joined(list);
  return list.reduce((all, one) => mark(all, one.from, one.to, styleOf(one)), []);
}

// The character whose look typed text continues: the one before `at`, or the one after it at the start of a line. A new
// line at the very end has nothing after it, so it continues from its line break. Empty text has none, which is -1.
export function leader(text, at) {
  const starts = at === 0 || text[at - 1] === "\n";
  return starts && at < text.length ? at : at - 1;
}

export function shift(marks, before, after) {
  if (before === after || !marks.length) return joined(marks);
  // What changed lies between the longest common start and the longest common end.
  const most = Math.min(before.length, after.length);
  let start = 0, end = 0;
  while (start < most && before[start] === after[start]) start++;
  if (splits(before, start) || splits(after, start)) start--;
  while (end < most - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  if (splits(before, before.length - end) || splits(after, after.length - end)) end--;
  // Taking "two " out of "one two three" can also be read as taking out "wo t", which would leave the style of one t on the
  // other. Where something was only put in or only taken out, read it from the start of a word if that is possible.
  if (start + end === most) {
    const longer = before.length > after.length ? before : after, length = longer.length - most;
    let word = start;
    while (word > 0 && /\S/u.test(longer[word - 1]) && longer[word - 1] === longer[word + length - 1]) word--;
    if (word === 0 || /\s/u.test(longer[word - 1])) { end += start - word; start = word; }
  }

  const cut = before.length - end, grown = after.length - end, by = after.length - before.length;
  const kept = marks.flatMap(one => [{ ...one, to: Math.min(one.to, start) },
    { ...one, from: Math.max(one.from, cut) + by, to: one.to + by }]).filter(one => one.from < one.to);
  if (grown > start) {
    // Read the neighbour from the text as it is now without the new part, so a replaced word's own style does not count.
    const at = leader(before.slice(0, start) + before.slice(cut), start), source = at < start ? at : at + cut - start;
    const style = at >= 0 && marks.find(one => one.from <= source && source < one.to);
    if (style) kept.push({ ...style, from: start, to: grown });
  }
  return joined(kept.sort((a, b) => a.from - b.from));
}

// Every style key of an element's own look. A design from before underline and strike-through has no value for them.
function whole(style, base) {
  return Object.fromEntries(STYLE_KEYS.map(key => [key, style[key] ?? base?.[key] ?? (SWITCHES.has(key) ? false : undefined)]));
}

export function runs(text, marks, base) {
  const list = [];
  const add = (from, to, style) => {
    if (from >= to) return;
    const full = whole(style, base), last = list.at(-1);
    // A mark that repeats the element's own value changes nothing, so its words stay in one run with their neighbours.
    if (last && same(last.style, full)) { last.to = to; last.text = text.slice(last.from, to); }
    else list.push({ from, to, text: text.slice(from, to), style: full });
  };
  let at = 0;
  for (const one of tidy(marks, text)) {
    add(at, one.from, {});
    add(one.from, one.to, one);
    at = one.to;
  }
  add(at, text.length, {});
  return list;
}

export function styleAt(text, marks, base, from, to) {
  const range = snap(text, Math.min(from, to), Math.max(from, to));
  if (range.from === range.to) {
    const at = leader(text, range.from);
    if (at < 0) return whole({}, base);
    range.from = at;
    range.to = at + 1;
  }
  const seen = runs(text, marks, base).filter(run => run.from < range.to && run.to > range.from).map(run => run.style);
  return Object.fromEntries(STYLE_KEYS.map(key => [key, seen.every(style => style[key] === seen[0][key]) ? seen[0][key] : undefined]));
}

export function strip(marks, keys) {
  return joined(marks.map(({ from, to, ...style }) => ({ from, to, ...pick(style, STYLE_KEYS.filter(key => !keys.includes(key))) })));
}

export function find(text, words, nth = 1) {
  if (!words || !Number.isInteger(nth) || nth < 1) return null;
  let from = -words.length;
  for (let i = 0; i < nth; i++) {
    from = text.indexOf(words, from + words.length);
    if (from < 0) return null;
  }
  return { from, to: from + words.length };
}
