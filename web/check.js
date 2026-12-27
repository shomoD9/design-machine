/* Finds what is not in a brand: in a design, in source code, or in what was read from a website. It runs only when somebody
   asks, and it states facts: what was found, where, and the nearest thing the brand has. Pure functions: the brand page and
   the `desma check` command call them, in the browser and in the server. The window does not load this file when it opens.
   test/check.test.js tests it. */
import { elementsOf, fonts, line, places, things, words } from "./brand.js";
import { oklab, parseColor, toHex } from "./colour.js";
import { behind, logosOf } from "./dress.js";
import { KINDS } from "./kinds.js";
import { fromOklch, itemsOf, ratioOf, readColor, tokensOf } from "./roles.js";
import { runs } from "./words.js";

/* ---- What the brand has ---- */

// Every colour that counts as the brand's: its items and roles in both modes, the grounds and drawings of its logos, and the
// colours of its type styles. Without a colour item there is nothing to compare with, and the answer is null.
function paletteOf(brand) {
  const { uses, colours } = tokensOf(brand), logos = logosOf(brand);
  if (!colours.length) return null;
  const parts = logos.flatMap(item => elementsOf(item) ?? (item.type === "kind" ? [{ kind: item.data.kind, p: item.data.p }] : []));
  const drawn = places({ els: parts }, { ...KINDS, ...brand.kinds }).map(place => place.value);
  const more = [...drawn, ...logos.map(item => item.data.ground), ...things(itemsOf(brand), "style").map(item => item.data?.color)];
  const all = [...uses, ...colours].flatMap(one => [one.light, one.dark]).concat(more).map(readColor).filter(Boolean);
  // One step of 255 either way is rounding between two ways to write a colour. An exact match, the usual case, is looked up.
  const exact = new Set(all.map(rgba => toHex(rgba))), known = new Map();
  const has = rgb => exact.has(toHex(rgb)) || all.some(own => own.slice(0, 3).every((value, i) => Math.abs(value - rgb[i]) <= 1));
  // The variable of a role is named before the one of the colour that holds it, because it says what the colour is for.
  const near = [...uses.map(use => ({ ...use, name: colours.find(one => one.id === use.id && use.id !== null)?.name ?? use.role })), ...colours]
    .flatMap(({ css, id, name, light, dark }) => [light, dark].map(value => ({ css, id, name, value, lab: oklab(readColor(value)) })));
  return rgb => {
    const key = toHex(rgb);
    if (known.has(key)) return known.get(key);
    const lab = oklab(rgb), away = one => Math.hypot(...lab.map((value, i) => value - one.lab[i])), best = has(rgb) ? null : near.reduce((a, b) => away(b) < away(a) ? b : a);
    known.set(key, best && { near: { id: best.id, name: best.name, value: best.value }, use: best.css, distance: Math.round(away(best) * 1000) / 1000 });
    return known.get(key);
  };
}

const lower = value => words(value).toLowerCase();

// The brand's typefaces, each with the weights its styles and files have. One that states no weight has them all.
function facesOf(brand) {
  const faces = new Map(fonts(brand).map(({ name, files }) => [lower(name), new Set(files.map(file => parseInt(file?.weight)).filter(Boolean))]));
  for (const { data } of things(itemsOf(brand), "style")) if (words(data?.font)) faces.get(lower(data.font))?.add(parseInt(data.weight) || 400);
  return faces.size ? faces : null;
}

/* ---- A design ---- */

// Findings that say the same are one, with a count and the elements. The first element stands in `page`, `id` and `name`.
function collected() {
  const all = new Map();
  return { all, add(key, page, el, facts) {
    const at = { page: page.id, id: el?.id ?? null, name: line(el ? el.name || el.kind : page.name) };
    const one = all.get(key) ?? { type: facts.type, ...at, ...facts, count: 0, els: [] };
    one.count++;
    if (!one.els.some(other => other.id === at.id && other.page === at.page)) one.els.push(at);
    all.set(key, one);
  } };
}

export function checkDesign(design, brand = null) {
  const kinds = { ...KINDS, ...design.kinds }, palette = brand && paletteOf(brand), faces = brand && facesOf(brand), { all, add } = collected(), low = [];
  for (const page of design.pages ?? []) {
    const shown = { ...page, els: page.els.filter(el => !el.hide).map(el => ({ ...el, fx: (el.fx ?? []).filter(fx => fx.on !== false) })) };
    if (palette) for (const { el, rgb, opaque } of places(shown, kinds)) {
      const other = palette(rgb);
      if (other) add(`colour ${opaque}`, page, el, { type: "colour", value: opaque, near: other.near, distance: other.distance });
    }
    for (const el of shown.els.filter(one => one.kind === "text" && words(one.p?.text))) {
      const base = Object.fromEntries(kinds.text.params.map(param => [param.id, el.p[param.id] ?? param.value]));
      const parts = runs(el.p.text, el.p.marks, base).filter(part => part.text.trim());
      if (faces) for (const { style } of parts) {
        const own = faces.get(lower(style.font));
        if (!own && words(style.font)) add(`typeface ${lower(style.font)}`, page, el, { type: "typeface", font: words(style.font) });
        else if (own?.size && !own.has(style.weight)) add(`weight ${lower(style.font)} ${style.weight}`, page, el, { type: "weight", font: words(style.font), weight: style.weight, has: [...own].sort((a, b) => a - b) });
      }
      const back = behind(shown, el, kinds);
      if (!back) { add("unknown", page, el, { type: "unknown" }); continue; }
      // Words that fill their box have no stated size, so theirs is worked out from the room there is for each letter.
      const filled = base.fit && Math.min(el.h, Math.sqrt(el.w * el.h / (el.p.text.length * 0.55 * base.lead)));
      const failing = parts.map(({ style }) => {
        const rgba = parseColor(style.color), size = Math.round((filled || style.size) * 10) / 10, needs = size >= 24 || size >= 18.66 && style.weight >= 700 ? 3 : 4.5;
        return rgba && { ratio: ratioOf([...rgba.slice(0, 3), rgba[3] * (el.o ?? 1)], back), needs, fore: toHex(rgba, rgba[3]), back: toHex(back.map(Math.round)), size, weight: style.weight };
      }).filter(one => one && one.ratio < one.needs).sort((a, b) => a.ratio - b.ratio)[0];
      if (failing) low.push({ type: "contrast", page: page.id, id: el.id, name: line(el.name) || "Text", ...failing });
    }
  }
  return [...all.values()].sort((a, b) => b.count - a.count).concat(low);
}

/* ---- A website ---- */

// `read` is the record that kit.js makes a brand from. `share` is the part of the page a colour covers, from 0 to 1.
export function checkSite(read, brand) {
  const palette = paletteOf(brand), faces = facesOf(brand), page = words(read?.address), found = [];
  for (const [mode, list] of [["light", read?.colours], ["dark", read?.darkColours]]) for (const { value, share = 0, uses = [] } of palette && Array.isArray(list) ? list : []) {
    const rgba = readColor(value), other = rgba?.[3] && palette(rgba.slice(0, 3));
    if (other) found.push({ type: "colour", page, id: null, name: uses.join(", "), mode, value: toHex(rgba, rgba[3]), share, near: other.near, distance: other.distance });
  }
  found.sort((a, b) => b.share - a.share);
  for (const { family, role } of faces && Array.isArray(read?.fonts) ? read.fonts : []) {
    if (words(family) && !faces.has(lower(family))) found.push({ type: "typeface", page, id: null, name: words(role), font: words(family) });
  }
  return found;
}

/* ---- Source code ---- */

// parseColor knows a dozen names. These are the others that turn up in style sheets. CSS has a hundred more, which are not found.
const CSS_NAMES = new Map(`aqua 00ffff beige f5f5dc brown a52a2a chocolate d2691e coral ff7f50 crimson dc143c darkblue 00008b darkgray a9a9a9 darkgreen 006400
  darkorange ff8c00 darkred 8b0000 deeppink ff1493 dodgerblue 1e90ff firebrick b22222 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc gold ffd700 hotpink ff69b4
  indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lightblue add8e6 lightgray d3d3d3 lime 00ff00 limegreen 32cd32 maroon 800000 navy 000080 olive 808000
  pink ffc0cb plum dda0dd royalblue 4169e1 salmon fa8072 seagreen 2e8b57 silver c0c0c0 skyblue 87ceeb slategray 708090 steelblue 4682b4 tan d2b48c teal 008080
  tomato ff6347 turquoise 40e0d0 violet ee82ee whitesmoke f5f5f5`.match(/[a-z]+ \w{6}/g).map(pair => pair.split(" ")));
const named = word => parseColor(CSS_NAMES.has(word) ? `#${CSS_NAMES.get(word)}` : word);
const NAME = new RegExp(`(?<![\\w$@#.-])(?:${[...CSS_NAMES.keys()].join("|")}|red|green|blue|yellow|cyan|magenta|gr[ae]y|orange|purple|rebeccapurple)(?![\\w(-])`, "gi");

// The hue of each of Tailwind's colours, in degrees of OKLCH. The rest follows from the step, near enough to name a neighbour.
const HUES = { red: 25, orange: 47, amber: 70, yellow: 86, lime: 130, green: 149, emerald: 163, teal: 183, cyan: 215, sky: 237, blue: 260, indigo: 277, violet: 293,
  purple: 303, fuchsia: 322, pink: 354, rose: 16, slate: null, gray: null, zinc: null, neutral: null, stone: null };
const tailwind = (family, step) => fromOklch([0.98 - step * 0.00063, HUES[family] === null ? 0.01 : 0.2 * Math.min(1, step / 450), (HUES[family] ?? 257) * Math.PI / 180]);
const CLASS = new RegExp(`(?<![\\w-])((?:bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|from|via|to|fill|stroke|shadow|accent|caret|divide|outline|decoration|placeholder)-)(${Object.keys(HUES).join("|")})-(\\d{2,3})(?![\\w-])`, "g");

const VALUE = /#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})(?![\w-])|\b(?:rgb|hsl)a?\([^()]*\)|\boklch\([^()]*\)/gi;
// A `#` is a colour after a colon, a quote, a bracket or a comma. "Issue #123" and this.#add are none.
const BEFORE = /[:=(,[_"'`]\s*$|[:=][^;{}"'`<>]*$/;
const COLOUR_RULE = /(?<![\w-])(?:[\w-]*color|background(?:-image)?|border(?:-\w+)*|fill|stroke|outline|[\w-]*shadow|--[\w-]+|\$[\w-]+)["']?\s*[:=]\s*\{?["'`]?([^;{}"'`<>\n]+)/gi;
const STRING = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/, COMMENT = /<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|(?<![:(\\])\/\/[^\n]*/;
const COMMENTS = new RegExp(`${STRING.source}|${COMMENT.source}`, "g");
// Addresses, links, ids and the selectors a script asks for.
const LINKS = /\burl\([^)]*\)|https?:\/\/[^\s"'`)<>]+|\b(?:href|id|hash|anchor|for|src|action)["']?\s*[:=]\s*\{?(["'`])[^"'`\n]*\1|\bto=\{?(["'`])[^"'`\n]*\2|(?:querySelector(?:All)?|closest|matches|getElementById|\$)\(\s*(["'`])[^"'`\n]*\3/gi;
const blank = text => text.replace(/[^\n]/g, " ");

const FAMILY = /(?:font-family|fontFamily["']?|--font(?!-(?:feature|variation))[\w-]*)\s*[:=]\s*(\{[^{}]*\}|\[[^\]]*\]|[^;{}\n]+)/g, NEXT_FONT = /import\s*\{([^}]*)\}\s*from\s*["']next\/font\/google["']/g;
const GENERIC = /^(|inherit|initial|unset|serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-.*|-apple-system|blinkmacsystemfont|var\(.*|.*[$<>().].*|[\d.].*|normal|bold)$/i;

/* `files` is a list of { path, text }: style sheets, markup, components and Tailwind configs. Each finding has the place, what
   stands there, and in `use` the nearest variable of tokens.css. One for a Tailwind class has the class to match in `class`. */
export function checkCode(files, brand) {
  const palette = paletteOf(brand), faces = facesOf(brand), found = [], textFont = "--brand-font-body";
  for (const { path, text } of files) {
    const source = String(text ?? "").replace(COMMENTS, whole => /^["']/.test(whole) ? whole : blank(whole)), code = source.replace(LINKS, blank), here = [];
    const add = (at, what, facts) => here.push({ at, found: what, ...facts });
    const colour = (at, what, rgba, type = "colour", prefix = null) => {
      // Black, white and what cannot be seen belong to no brand.
      if (!rgba || !rgba[3] && rgba.length > 3 || rgba.slice(0, 3).every(value => value === rgba[0]) && [0, 255].includes(rgba[0])) return;
      const other = palette(rgba.slice(0, 3));
      if (other) add(at, what, { type, use: other.use, ...(prefix && { class: `${prefix}${other.use.slice(2)}` }) });
    };
    if (palette) {
      for (const match of code.matchAll(VALUE)) {
        if (match[0][0] === "#") {
          // What stands before a `{` is a selector.
          const next = /[{};"'`<]/.exec(code.slice(match.index, match.index + 300))?.[0];
          if (next === "{" || /[\w&]/.test(code[match.index - 1] ?? "") && code[match.index - 1] !== "_" || !BEFORE.test(code.slice(Math.max(0, match.index - 300), match.index))) continue;
        }
        colour(match.index, match[0], readColor(match[0]));
      }
      for (const rule of code.matchAll(COLOUR_RULE)) for (const word of rule[1].matchAll(NAME)) colour(rule.index + rule[0].length - rule[1].length + word.index, word[0], named(word[0].toLowerCase()));
      for (const match of code.matchAll(CLASS)) colour(match.index, match[0], tailwind(match[2], Number(match[3])), "class", match[1]);
    }
    if (faces) {
      const judge = (at, stack) => {
        const first = stack.replace(/^[\s["'`{]+/, "").split(/[,"'`\]]/)[0].trim();
        if (!GENERIC.test(first) && !faces.has(first.toLowerCase())) add(at + stack.indexOf(first), first, { type: "typeface", use: textFont });
      };
      for (const match of code.matchAll(FAMILY)) {
        const at = match.index + match[0].length - match[1].length, custom = match[0].startsWith("--");
        // A Tailwind config lists a stack for each name.
        if (match[1][0] === "{") for (const one of match[1].matchAll(/:\s*(\[[^\]]*\]|["'`][^\n]*)/g)) judge(at + one.index + one[0].length - one[1].length, one[1]);
        // In a script a name without quotes is a variable. Of the variables of a style sheet, only one with a stack is a typeface.
        else if (match[0].startsWith("fontFamily") ? /^\[?\s*["'`]/.test(match[1]) : !custom || /["',]/.test(match[1])) judge(at, match[1]);
      }
      for (const match of source.matchAll(NEXT_FONT)) for (const one of match[1].matchAll(/([A-Z]\w*)(?:\s+as\s+\w+)?/g)) {
        const font = one[1].replace(/_/g, " ");
        if (!faces.has(font.toLowerCase())) add(match.index + match[0].indexOf(match[1]) + one.index, font, { type: "typeface", use: textFont });
      }
    }
    // Lines and columns count from 1, as editors do.
    let row = 1, start = 0;
    for (const { at, ...facts } of here.sort((a, b) => a.at - b.at)) {
      for (let next = code.indexOf("\n", start); next >= 0 && next < at; next = code.indexOf("\n", start)) { row++; start = next + 1; }
      found.push({ path, line: row, column: at - start + 1, ...facts });
    }
  }
  return found;
}

/* ---- In words ---- */

const HEADS = { colour: "Colours outside the brand", class: "Tailwind colours outside the brand", typeface: "Typefaces outside the brand", weight: "Weights outside the brand",
  contrast: "Text with low contrast", unknown: "Text over a picture, a gradient or an edge, where contrast cannot be measured" };
const LINES = 60;

function sentence(one) {
  if (one.path) return `${one.path}:${one.line}:${one.column}  ${one.found}  nearest: ${one.class ?? one.use}`;
  const where = one.els ? ` in ${one.els.slice(0, 3).map(el => el.name).join(", ")}${one.els.length > 3 ? ` and ${one.els.length - 3} more` : ""}` : one.name ? ` in ${one.name}` : "";
  if (one.type === "colour") return `${one.value}${one.share === undefined ? `, ${one.count} times` : `, ${Math.round(one.share * 1000) / 10}% of the page`}${where}. Nearest: ${one.near.name} ${one.near.value}, distance ${one.distance}`;
  if (one.type === "contrast") return `${one.name}: ${one.fore} on ${one.back} is ${one.ratio.toFixed(2)}, and AA asks for ${one.needs} at ${one.size} px`;
  if (one.type === "weight") return `${one.font} ${one.weight}, ${one.count} times${where}. The brand has ${one.has.join(", ")}`;
  return one.type === "typeface" ? `${one.font}${one.count ? `, ${one.count} times` : ""}${where}` : `${one.count} ${one.count === 1 ? "text" : "texts"}${where}`;
}

// What a command prints: a heading for each kind of finding, at most 60 lines, and a count of what did not fit.
export function say(findings) {
  if (!findings.length) return "Nothing found.";
  const groups = Object.keys(HEADS).map(type => [type, findings.filter(one => one.type === type)]).filter(([, list]) => list.length), out = [];
  let room = LINES - groups.length - 1, left = 0;
  groups.sort((a, b) => a[1].length - b[1].length).forEach(([type, list], i) => {
    // Short groups are listed whole, and the long ones share what they leave.
    const take = Math.min(list.length, Math.floor(room / (groups.length - i)));
    room -= take;
    left += list.length - take;
    out.push([type, [`${HEADS[type]}: ${list.reduce((sum, one) => sum + (type === "unknown" ? one.count : 1), 0)}`, ...list.slice(0, take).map(one => `  ${sentence(one)}`)]]);
  });
  const order = Object.keys(HEADS);
  return [...out.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).flatMap(([, rows]) => rows), ...(left ? [`${left} more are left out.`] : [])].join("\n");
}
