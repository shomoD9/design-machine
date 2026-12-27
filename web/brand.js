/* What a brand is made of and what a design can take from it. A brand is a design document whose folders are its sections.
   Pure functions: the editor's Brand panel and the brand page call them, and so does host.js in the server. template.js
   carries a page's kinds the same way. This file loads with the window, so what only a brand's page needs is in roles.js,
   dress.js, check.js and kit.js, which take the small readers from here. */
import { equal } from "./doc.js";
import { oklab, parseColor, toHex } from "./colour.js";
import { strip } from "./words.js";

const SECTIONS = ["Logos", "Colours", "Type", "Voice", "Pictures", "Graphics", "Templates", "Guidelines"];

// What the text kind starts from. A type style that leaves one of these out is drawn with it.
export const PLAIN = { size: 96, weight: 400, lead: 1.05, track: 0 };

export function blankBrand(name) {
  return { v: 1, name, kinds: {}, folders: SECTIONS.map(section => ({ id: section.toLowerCase(), name: section, items: [] })),
    pages: [{ id: "sheet", name: "Brand sheet", w: 1920, h: 1080, bg: "#FFFFFF", els: [] }] };
}

// Agents can store anything, so every reader below takes a missing or odd field as absent.
export const sections = brand => (brand?.folders ?? []).map(folder => ({ ...folder, items: (folder.items ?? []).filter(Boolean) }));
export const words = value => typeof value === "string" ? value.trim() : "";
export const things = (items, type) => items.filter(item => item.type === type);
const number = (value, other) => Number.isFinite(parseFloat(value)) ? parseFloat(value) : other;

export function typeOf(data) {
  return { font: words(data.font), size: number(data.size, PLAIN.size), weight: number(data.weight, PLAIN.weight),
    lead: number(data.lead, PLAIN.lead), track: number(data.track, PLAIN.track), upper: !!data.upper, italic: !!data.italic };
}

export function colours(brand) {
  return sections(brand).map(({ id, name, items }) => ({ id, name,
    colours: things(items, "color").filter(item => words(item.data?.value))
      .map(item => ({ id: item.id, name: item.name, value: item.data.value, note: item.note ?? "" })) }))
    .filter(palette => palette.colours.length);
}

export function styles(brand) {
  return things(sections(brand).flatMap(folder => folder.items), "style");
}

// Two items can hold the files of one typeface, so files collect under the font's name.
export function fonts(brand) {
  const all = new Map(), items = sections(brand).flatMap(folder => folder.items);
  const add = (name, files) => {
    if (!words(name)) return;
    if (!all.has(name)) all.set(name, { name, files: [] });
    if (Array.isArray(files)) all.get(name).files.push(...files);
  };
  things(items, "font").forEach(item => add(item.data?.value, item.data?.files));
  things(items, "style").forEach(item => add(item.data?.font));
  return [...all.values()];
}

/* ---- Taking an item from one design to another ---- */

export const elementsOf = item => item.type === "group" ? item.data?.els : item.type === "page" ? item.data?.page?.els : null;

// Every kind an item draws with, effects included, in the order it needs them.
function kindIds(item) {
  const els = (elementsOf(item) ?? []).flatMap(el => [el.kind, ...(el.fx ?? []).map(fx => fx.kind)]);
  return [...new Set(item.type === "kind" ? [item.data?.kind] : els)].filter(id => typeof id === "string");
}

// The kinds a person or an agent wrote. The editor supplies the rest wherever the item goes.
export function ownKinds(item, design) {
  return kindIds(item).filter(id => Object.hasOwn(design.kinds ?? {}, id) && design.kinds[id].by !== "machine")
    .map(id => design.kinds[id]);
}

// Names and authors can differ. These are the parts that change what is drawn.
const sameKind = (a, b) => a.type === b.type && a.code === b.code && equal(a.params ?? [], b.params ?? []) && equal(a.pad ?? 0, b.pad ?? 0);

export function bring(item, from, to) {
  const ops = [], renamed = new Map(), taken = new Map(Object.entries(to.kinds ?? {}));
  for (const kind of ownKinds(item, from)) {
    // Stop at a free id or at the copy an earlier visit left, so bringing an item twice adds nothing.
    let id = kind.id, n = 2;
    while (taken.has(id) && !sameKind(taken.get(id), kind)) id = `${kind.id}-${n++}`;
    if (id !== kind.id) renamed.set(kind.id, id);
    if (taken.has(id)) continue;
    const next = { ...kind, id };
    taken.set(id, next);
    ops.push({ op: "kind.set", kind: next });
  }
  if (!renamed.size) return { ops, item };
  const swap = id => renamed.get(id) ?? id;
  const els = elementsOf(item)?.map(el => ({ ...el, kind: swap(el.kind),
    ...(el.fx && { fx: el.fx.map(fx => ({ ...fx, kind: swap(fx.kind) })) }) }));
  const data = item.type === "kind" ? { ...item.data, kind: swap(item.data.kind) }
    : item.type === "group" ? { ...item.data, els } : { ...item.data, page: { ...item.data.page, els } };
  return { ops, item: { ...item, data } };
}

/* ---- Colours on a page ---- */

// Every place a page keeps a colour: its background, each colour control of its elements and their effects, and the styled
// words of a text, where `mark` is the mark's place in the list. An element that has never set a control shows the
// control's own value. "none" and fully transparent are not colours in use.
export function places(page, kinds) {
  const list = [];
  const add = (el, key, value, mark) => {
    const rgba = typeof value === "string" && parseColor(value);
    if (rgba && rgba[3] > 0) list.push({ el, key, mark, value, rgb: rgba.slice(0, 3), alpha: rgba[3], opaque: toHex(rgba), locked: !!el?.lock });
  };
  const read = (el, id, p, path) => {
    for (const param of (Object.hasOwn(kinds, id) && kinds[id].params) || []) {
      if (param.type === "color") add(el, `${path}${param.id}`, p?.[param.id] ?? param.value);
    }
  };
  add(null, "bg", page.bg);
  for (const el of page.els) {
    read(el, el.kind, el.p, "p.");
    if (el.kind === "text" && Array.isArray(el.p?.marks)) el.p.marks.forEach((mark, i) => add(el, "p.marks", mark?.color, i));
    for (const fx of el.fx ?? []) read(el, fx.kind, fx.p, `fx.${fx.id}.p.`);
  }
  return list;
}

// Put a solid colour in place of another and keep the first one's alpha. A six-digit value stays as its author wrote it.
function paint(value, alpha) {
  const solid = /^#[0-9a-f]{6}$/i.test(value) ? value : toHex(parseColor(value));
  return alpha < 1 ? solid + toHex([0, 0, 0], alpha).slice(7) : solid;
}

// One operation for the page and one for each element, leaving out whatever already has its colour.
function repaint(page, list, pick) {
  const sets = new Map();
  for (const place of list) {
    const value = place.locked ? place.value : paint(pick(place), place.alpha);
    if (value === place.value) continue;
    if (!sets.has(place.el)) sets.set(place.el, {});
    const set = sets.get(place.el);
    if (place.mark === undefined) set[place.key] = value;
    // A list of marks is set whole, with every colour that changes in it.
    else set["p.marks"] = (set["p.marks"] ?? place.el.p.marks).map((mark, i) => i === place.mark ? { ...mark, color: value } : mark);
  }
  return [...sets].map(([el, set]) => el ? { op: "set", id: el.id, set } : { op: "page.set", id: page.id, set });
}

const opaque = value => {
  const rgba = parseColor(value);
  return rgba && toHex(rgba);
};

// Where a design uses one colour, whatever its case or alpha. The server counts these before and after a change.
export function colourUses(design, colour) {
  const wanted = opaque(colour);
  return design.pages.flatMap(page => places(page, design.kinds ?? {}).filter(place => place.opaque === wanted)
    .map(({ el, key, value, locked }) => ({ page: page.id, id: el?.id ?? null, key, value, locked })));
}

export function recolour(design, from, to) {
  const wanted = opaque(from);
  if (!wanted || !opaque(to)) return [];
  return design.pages.map(page => ({ page: page.id,
    ops: repaint(page, places(page, design.kinds ?? {}).filter(place => place.opaque === wanted), () => to) }))
    .filter(({ ops }) => ops.length);
}

/* ---- Moving a page onto a palette ---- */

const WHOLE = 6000; // Up to this many assignments, all of them are scored and sorted.
const TURNS = 48;   // Past it, a search finds this many good ones, and turns wrap round those.

export function applyPalette(page, kinds, values, turn = 0) {
  const palette = [];
  for (const value of values) {
    const solid = opaque(value);
    if (solid && !palette.some(entry => entry.solid === solid)) palette.push({ solid, value });
  }
  const list = places(page, kinds).filter(place => !place.locked);
  const used = [...new Set(list.map(place => place.opaque))];
  if (!palette.length || !used.length) return [];
  const order = assignments(used, palette.map(entry => entry.solid));
  const chosen = order[((turn % order.length) + order.length) % order.length];
  return repaint(page, list, place => palette[chosen[used.indexOf(place.opaque)]].value);
}

// Lists assignments from used colours to palette colours, best first. Each is an array of palette indices.
//
// The score is the spread of the lightness changes: when every colour gets lighter by the same amount the spread is zero,
// and both the order and the spacing of the lightnesses are kept. The average change counts a quarter as much, so that a
// page with one colour, or a palette with many, lands near the lightness it had. Scores within a thousandth of
// the lightness scale are ties, and the assignment with the nearer hues wins those.
function assignments(used, palette) {
  const from = used.map(hex => oklab(parseColor(hex))), to = palette.map(hex => oklab(parseColor(hex)));
  const m = from.length, n = to.length, distinct = n >= m;
  const shift = from.map(a => to.map(b => b[0] - a[0]));
  const hue = from.map(a => to.map(b => Math.hypot(a[1] - b[1], a[2] - b[2])));
  const score = map => {
    let sum = 0, squares = 0, away = 0;
    for (let i = 0; i < m; i++) {
      const d = shift[i][map[i]];
      sum += d;
      squares += d * d;
      away += hue[i][map[i]];
    }
    const mean = sum / m, spread = Math.max(0, squares / m - mean * mean);
    return { map, tier: Math.round(Math.sqrt(spread + mean * mean / 16) * 1000), away };
  };
  const better = (a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (Math.abs(a.away - b.away) > 1e-9) return a.away - b.away;
    const i = a.map.findIndex((value, at) => value !== b.map[at]);
    return i < 0 ? 0 : a.map[i] - b.map[i];
  };

  let total = 1;
  for (let i = 0; i < m && total <= WHOLE; i++) total *= distinct ? n - i : n;
  if (total <= WHOLE) {
    const all = [], map = [], taken = new Set();
    const fill = i => {
      if (i === m) { all.push(score([...map])); return; }
      for (let j = 0; j < n; j++) {
        if (distinct && taken.has(j)) continue;
        map[i] = j;
        taken.add(j);
        fill(i + 1);
        taken.delete(j);
      }
    };
    fill(0);
    return all.sort(better).map(({ map }) => map);
  }

  // With more, the list is approximate. Start from the best match at each overall shift in lightness, then keep taking the
  // best assignment found so far and adding the ones a single swap or replacement away from it.
  const seen = new Set(), open = [], found = [];
  const add = map => {
    const key = map.join();
    if (seen.has(key)) return;
    seen.add(key);
    open.push(score(map));
  };
  const dark = list => list.map((_, i) => i).sort((a, b) => list[a][0] - list[b][0] || a - b);
  const rows = dark(from), columns = dark(to);
  for (let step = -20; step <= 20; step++) add(match(shift, rows, columns, step / 20, distinct));
  while (open.length && found.length < TURNS) {
    let at = 0;
    for (let i = 1; i < open.length; i++) if (better(open[i], open[at]) < 0) at = i;
    const best = open[at];
    open[at] = open.at(-1);
    open.pop();
    found.push(best);
    const { map } = best, spare = distinct ? columns.filter(j => !map.includes(j)) : columns;
    for (let i = 0; i < m; i++) {
      for (const j of spare) if (j !== map[i]) add(map.with(i, j));
      for (let k = i + 1; k < m; k++) if (map[i] !== map[k]) add(map.with(i, map[k]).with(k, map[i]));
    }
  }
  return found.sort(better).map(({ map }) => map);
}

// The closest match when every colour should change in lightness by `aim`. Rows and columns run from dark to light. Colours
// that need separate palette colours are matched in that order, which is the closest such match there is.
function match(shift, rows, columns, aim, distinct) {
  const cost = (i, j) => (shift[rows[i]][columns[j]] - aim) ** 2, map = [];
  if (!distinct) {
    rows.forEach((row, i) => { map[row] = columns.reduce((best, _, j) => cost(i, j) < cost(i, best) ? j : best, 0); });
    return map.map(j => columns[j]);
  }
  // least[i][j] is the cost of the first i colours within the first j palette colours.
  const least = [new Array(columns.length + 1).fill(0)];
  for (let i = 1; i <= rows.length; i++) {
    least[i] = new Array(columns.length + 1).fill(Infinity);
    for (let j = i; j <= columns.length; j++) least[i][j] = Math.min(least[i][j - 1], least[i - 1][j - 1] + cost(i - 1, j - 1));
  }
  for (let i = rows.length, j = columns.length; i > 0; j--) {
    if (j > i && least[i][j] === least[i][j - 1]) continue;
    map[rows[--i]] = columns[j - 1];
  }
  return map;
}

/* ---- Moving a page onto the brand's type ---- */

export function applyStyles(page, list) {
  const texts = page.els.filter(el => el.kind === "text");
  // Locked text still counts toward which size is the largest on the page.
  const sizes = [...new Set(texts.map(el => el.p?.size ?? PLAIN.size))].sort((a, b) => b - a);
  const ranks = [];
  for (const style of list.filter(item => item?.data).map(item => typeOf(item.data)).sort((a, b) => b.size - a.size)) {
    if (!ranks.some(rank => rank.size === style.size)) ranks.push(style);
  }
  if (!ranks.length) return [];
  return texts.filter(el => !el.lock).flatMap(el => {
    const at = sizes.indexOf(el.p?.size ?? PLAIN.size) / Math.max(1, sizes.length - 1);
    const { size: _, ...style } = ranks[Math.round(at * (ranks.length - 1))];
    // A style with no typeface leaves the text in the one it has.
    const set = Object.fromEntries(Object.entries(style).filter(([key, value]) => value !== "" && el.p?.[key] !== value)
      .map(([key, value]) => [`p.${key}`, value]));
    // Styled words keep their colour, slant and lines, and take the page's type like the words around them.
    const marks = el.p?.marks?.length ? strip(el.p.marks, ["font", "size", "weight"]) : [];
    if (el.p?.marks?.length && !equal(marks, el.p.marks)) set["p.marks"] = marks;
    return Object.keys(set).length ? [{ op: "set", id: el.id, set }] : [];
  });
}

/* ---- The list and the exported folder ---- */

// `record` is what the server keeps on disk: the design with its name, comments and time around it.
export function brandOf(record) {
  const all = sections(record.design), items = all.flatMap(folder => folder.items);
  // The first logo stands for the brand. One that is drawn has no file, so the brand's page keeps a picture of it as the thumbnail.
  const logo = (all.find(folder => folder.id === "logos")?.items ?? [])
    .find(item => item.type === "image" ? words(item.data?.src) : ["kind", "group", "page"].includes(item.type));
  return {
    colours: colours(record.design).flatMap(palette => palette.colours.map(colour => colour.value)).slice(0, 6),
    font: fonts(record.design)[0]?.name ?? null,
    logo: logo ? { src: logo.type === "image" ? logo.data.src : "thumb", ground: words(logo.data.ground) || null } : null,
    things: items.length,
  };
}

// Only the server's own upload addresses are ever copied, so an item's src cannot name another file on the Mac.
const stored = src => typeof src === "string" && /^\/(?:pictures|files)\/[0-9a-f]{32}\.[a-z0-9]{1,12}$/.test(src);

// Names as file names and front matter keys: a to z, digits and hyphens. A name with none of those falls back to `other`.
export const plain = (name, other) => String(name ?? "").normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-")
  .replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "") || other;

// Hands out names that no earlier call had. Mac folders ignore case, so the comparison does too.
export function namer() {
  const taken = new Set();
  return (name, make = n => n < 2 ? name : `${name}-${n}`) => {
    let n = 1;
    while (taken.has(make(n).toLowerCase())) n++;
    taken.add(make(n).toLowerCase());
    return make(n);
  };
}

const round = value => Math.round(value * 1e4) / 1e4;
export const line = value => String(value ?? "").replace(/\s+/g, " ").trim();
const cell = value => line(value).replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
export const table = (heads, rows) => [heads, heads.map(() => "---"), ...rows.map(row => row.map(cell))].map(row => `| ${row.join(" | ")} |`).join("\n");
// A JSON string is also a YAML double-quoted one, once the few characters YAML calls unprintable are escaped.
export const quote = value => JSON.stringify(String(value ?? "")).replace(/[\u007f-\u009f\u2028\u2029\ufeff]/g, ch => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`);
export const json = value => `${JSON.stringify(value, null, 2)}\n`;

// A note keeps all its words. Its headings move below the section's own, and a code block left open is closed, so that the
// next section still starts where it should.
function nested(text) {
  const out = [];
  let fence = null;
  for (const row of String(text ?? "").replace(/\r\n?/g, "\n").trim().split("\n")) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(row)?.[1];
    if (fence) {
      if (mark?.startsWith(fence) && !row.trim().slice(mark.length)) fence = null;
      out.push(row);
      continue;
    }
    if (mark) fence = mark;
    const heading = /^ {0,3}(#{1,6})(?=\s|$)/.exec(row);
    const under = /^ {0,3}(=+|-+)\s*$/.exec(row);
    if (heading) out.push("#".repeat(Math.min(6, heading[1].length + 3)) + row.trimStart().slice(heading[1].length));
    // A row of = or - under a paragraph makes a heading of it.
    else if (under && /^ {0,3}(?![#>|]|[*+-]\s|\d+[.)]\s)\S/.test(out.at(-1) ?? "")) out.push(`${under[1][0] === "=" ? "####" : "#####"} ${out.pop().trim()}`);
    else out.push(row);
  }
  if (fence) out.push(fence);
  return out.join("\n");
}

// The first note called About, Description or Overview, or else the first note there is. Its first paragraph of text is taken,
// or its heading when it has nothing else.
export function describe(brand) {
  const notes = things(sections(brand).flatMap(folder => folder.items), "note").filter(item => words(item.data?.text));
  const note = notes.find(item => /^(about|description|overview)$/i.test(words(item.name))) ?? notes[0];
  if (!note) return "";
  const rows = note.data.text.replace(/\r\n?/g, "\n").trim(), text = rows.replace(/^ {0,3}#{1,6}(\s.*)?$/gm, "").trim();
  return line(text ? text.split(/\n\s*\n/)[0] : rows.replace(/^#+\s*/, "").split("\n")[0]);
}

// Every file of an exported brand, as text to write or a stored upload to copy. `record` is what brand.json holds. kitOf in
// kit.js makes the finished kit out of this list.
export function packageOf(brand, record = brand) {
  const files = [], place = namer(), heading = namer(), folderName = namer();
  const colorKeys = namer(), typeKeys = namer(), groupNames = namer(), front = { colors: [], typography: [] }, tokens = [];
  const put = (folder, name, extension, content) => {
    const path = place(`${folder}/${name}`, n => `${folder}/${name}${n < 2 ? "" : `-${n}`}.${extension}`);
    files.push({ path, ...content });
    return path;
  };
  const tokenName = (name, other) => line(name).replace(/^\$+/, "").replace(/[{}.]/g, "-").trim() || other;

  const body = sections(brand).map(folder => {
    const folderPath = `assets/${folderName(plain(folder.name, "section"))}`, tokenOf = namer(), group = [], parts = [];
    const note = value => words(value) ? { $description: value.trim() } : {};
    const token = (item, type, value, other) => group.push([tokenOf(tokenName(item.name, other)), { $type: type, $value: value, ...note(item.note) }]);
    // Keeps an item's own upload and says where, or passes a web address through.
    const keep = (item, src, suffix = "") => stored(src)
      ? put(folderPath, plain(item.name, plain(item.type, "item")) + suffix, src.split(".")[1], { copy: src })
      : /^https?:\/\//.test(src ?? "") ? src : null;
    const link = (label, path) => path ? `[${line(label).replace(/[[\]\\]/g, "\\$&") || "Untitled"}](${path.replace(/[\s()<>]/g, ch => `%${ch.charCodeAt(0).toString(16)}`)})` : line(label) || "Untitled";
    const palette = [], type = [], faces = [], rest = [], notes = [];

    for (const item of folder.items) {
      const data = item.data ?? {}, name = line(item.name) || "Untitled";
      if (item.type === "color") {
        const rgba = parseColor(data.value), hex = rgba ? toHex(rgba, rgba[3]) : words(data.value);
        palette.push([name, hex, item.note]);
        if (!hex) continue;
        front.colors.push([colorKeys(plain(item.name, "colour")), hex]);
        // A colour this editor cannot read as sRGB stays in the front matter and has no token.
        if (rgba) token(item, "color", { colorSpace: "srgb", components: rgba.slice(0, 3).map(byte => round(byte / 255)),
          alpha: round(rgba[3]), hex: toHex(rgba).toLowerCase() }, "colour");
      } else if (item.type === "style") {
        const { font, size, weight, lead, track } = typeOf(data);
        const traits = { fontFamily: font, fontWeight: weight, lineHeight: lead };
        type.push([name, font, `${size} px`, weight, lead, `${track} em`, data.upper ? "yes" : "", data.italic ? "yes" : "", data.color, item.note]);
        front.typography.push([typeKeys(plain(item.name, "style")), { ...traits, fontSize: `${size}px`, letterSpacing: `${track}em` }]);
        token(item, "typography", { ...traits, fontSize: { value: size, unit: "px" },
          letterSpacing: { value: round(track * size), unit: "px" } }, "style");
      } else if (item.type === "font") {
        const links = (Array.isArray(data.files) ? data.files : []).filter(Boolean).map(file => {
          const suffix = [file.weight, file.style !== "normal" && file.style].filter(Boolean).map(part => `-${plain(part, "")}`).join("");
          return link([file.weight, file.style].filter(Boolean).join(" ") || "File", keep(item, file.src, suffix));
        });
        faces.push([name, words(data.value), links.join(", "), item.note]);
        if (words(data.value)) token(item, "fontFamily", data.value, "font");
      } else if (item.type === "note") {
        notes.push([`### ${name}`, nested(data.text), nested(item.note)].filter(Boolean).join("\n\n"));
      } else {
        const known = ["image", "file"].includes(item.type);
        const asset = keep(item, data.src);
        // Drawn things carry the kinds they need, so one file is enough to use them again.
        const whole = known ? null : put({ page: "templates", kind: "elements", group: "elements" }[item.type] ?? "other",
          plain(item.name, plain(item.type, "item")), "json", { text: json({ ...item, kinds: Object.fromEntries(ownKinds(item, brand).map(kind => [kind.id, kind])) }) });
        const facts = [!known && line(item.type), asset && !known && link("file", asset),
          Number(data.w) > 0 && Number(data.h) > 0 && `${round(data.w)} by ${round(data.h)}`, data.ground && `on ${line(data.ground)}`].filter(Boolean).join(", ");
        // A longer note continues under its item as an indented block.
        const more = nested(item.note).replace(/\n(?=.)/g, "\n  ");
        rest.push(`- ${link(name, whole ?? asset)}${facts ? ` (${facts})` : ""}${more ? `: ${more}` : ""}`);
      }
    }

    if (words(folder.note)) parts.push(nested(folder.note));
    if (palette.length) parts.push(table(["Name", "Hex", "Note"], palette));
    if (type.length) parts.push(table(["Name", "Font", "Size", "Weight", "Line height", "Letter spacing", "Capitals", "Italic", "Colour", "Note"], type));
    if (faces.length) parts.push(table(["Name", "Font", "Files", "Note"], faces));
    if (rest.length) parts.push(rest.join("\n"));
    parts.push(...notes);
    if (group.length) tokens.push([groupNames(tokenName(folder.name, "Section")), { ...note(folder.note), ...Object.fromEntries(group) }]);
    // A repeated heading makes a DESIGN.md invalid, so a second "Logos" is headed "Logos 2".
    const title = line(folder.name) || "Section";
    return [`## ${heading(title, n => n < 2 ? title : `${title} ${n}`)}`, ...parts].join("\n\n");
  });

  // Pictures that only a template, a group or the brand sheet shows. They keep the name their src has, so it still finds them.
  const drawn = [...(brand.pages ?? []).flatMap(page => page.els ?? []), ...sections(brand).flatMap(folder => folder.items).flatMap(item => elementsOf(item) ?? [])];
  const had = new Set(files.map(file => file.copy));
  for (const src of new Set(drawn.map(el => el.p?.src))) if (stored(src) && !had.has(src)) files.push({ path: `assets/used${src}`, copy: src });

  const title = line(brand.name) || "Untitled brand";
  const map = (key, entries, write) => entries.length ? [`${key}:`, ...entries.flatMap(write)] : [`${key}: {}`];
  const matter = ["---", `name: ${quote(title)}`, `description: ${quote(describe(brand))}`,
    ...map("colors", front.colors, ([key, value]) => [`  ${quote(key)}: ${quote(value)}`]),
    ...map("typography", front.typography, ([key, traits]) => [`  ${quote(key)}:`,
      ...Object.entries(traits).map(([trait, value]) => `    ${trait}: ${typeof value === "number" ? value : quote(value)}`)]), "---"];
  return [
    { path: "BRAND.md", text: `${[matter.join("\n"), `# ${title}`, ...body].join("\n\n")}\n` },
    { path: "brand.tokens.json", text: json(Object.fromEntries(tokens)) },
    { path: "brand.json", text: json(record) },
    ...files,
  ];
}
