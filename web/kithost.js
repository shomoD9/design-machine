/* What a brand needs only now and then, for JavaScriptCore: the kit of files, the guidelines, a brand from a website, the starter
   brands, and the checks. scripts/host-js.mjs bundles it into kithost.js, beside the host.js that the server always holds. The
   hidden process "desma work" (server/kitwork.blood) and the commands `check` and `export --install` (server/check.blood and
   install.blood) load it when they start and drop it when they end, so the server never carries it. Every method takes and
   gives text. test/kithost.test.js tests it. */
import { blankBrand, fonts, line, packageOf, sections, things, words } from "./brand.js";
import { checkCode, checkDesign, checkSite, say } from "./check.js";
import { createDoc } from "./doc.js";
import { dress } from "./dress.js";
import { guidelines } from "./guidelines.js";
import { kept } from "./ignore.js";
import { KINDS } from "./kinds.js";
import { brandFromSite, iconPlan, install, installPaths, inUse, kitOf } from "./kit.js";
import { readSite } from "./read-site.js";
import { itemsOf, pairs, rolesOf, tokensOf } from "./roles.js";
import { boundsOf } from "./snap.js";
import { USES } from "./uses.js";

const encode = JSON.stringify;
const stored = src => typeof src === "string" && /^\/(?:pictures|files)\/[0-9a-f]{32}\.[a-z0-9]{1,12}$/.test(src);
const isPicture = item => item.type === "image" || item.type === "file" && /^image\//.test(item.data?.mime ?? "");
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* ---- Pictures ---- */

// The server draws a page at a width. One without a ground of its own keeps its transparency.
const drawing = ({ path, width, page, kinds, transparent }) => ({ path, width, page: transparent ? { ...page, bg: "none" } : page, kinds });

// A drawn element, a group or a page as a picture for the guidelines. things.js does the same for the brand's page.
function shown(brand) {
  const kinds = { ...KINDS, ...brand.kinds };
  return itemsOf(brand).flatMap((item, i) => {
    const data = item.data ?? {}, kind = item.type === "kind" && kinds[data.kind];
    let page = null;
    if (item.type === "page" && data.page?.els) page = { ...data.page, id: "p" };
    else if (item.type === "group" && data.els?.length) {
      const box = data.w > 0 && data.h > 0 ? { x: 0, y: 0, w: data.w, h: data.h } : boundsOf(data.els);
      page = { w: box.w, h: box.h, bg: "none", els: data.els.map(el => ({ ...el, x: el.x - box.x, y: el.y - box.y })) };
    } else if (kind?.type === "element") {
      const p = { ...Object.fromEntries(kind.params.map(param => [param.id, param.value])), ...data.p };
      page = { w: 400, h: 400, bg: "none", els: [{ id: "thing", name: line(item.name), kind: data.kind, x: 0, y: 0, w: 400, h: 400, r: 0, o: 1, blend: "normal", fx: [], p }] };
    }
    if (!(page?.w > 0 && page?.h > 0)) return [];
    const k = Math.min(1, 900 / Math.max(page.w, page.h));
    return [{ item, path: `shown/${i}.png`, width: Math.max(1, Math.round(page.w * k)), page: { ...page, id: "p", name: "Page" }, kinds: brand.kinds ?? {} }];
  }).slice(0, 60);
}

/* ---- Typefaces ---- */

// The typefaces that come from Google Fonts, with the weights the brand sets them in.
function families(brand) {
  return fonts(brand).filter(font => !font.files.length).map(({ name }) => {
    const styles = things(itemsOf(brand), "style").map(item => item.data ?? {}).filter(data => words(data.font) === words(name));
    const cuts = new Set(styles.length ? styles.map(data => `${data.italic ? 1 : 0},${parseInt(data.weight) || 400}`) : ["0,400", "0,700"]);
    return { name: words(name), cuts: [...cuts].sort() };
  });
}

// Google refuses a weight that a typeface has not got, so simpler questions stand behind the exact one.
function sheets({ name, cuts }) {
  const at = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, "+")}`;
  return [`${at}:ital,wght@${cuts.join(";")}`, `${at}:wght@${[...new Set(cuts.map(cut => cut.slice(2)))].sort((a, b) => a - b).join(";")}`, `${at}:wght@400;700`, at];
}

// The blocks of a style sheet from Google that hold letters of this text. There is one for each script.
function blocks(css, text) {
  const signs = [...new Set(text)].map(sign => sign.codePointAt(0));
  return [...String(css).matchAll(/@font-face\s*\{([^}]*)\}/g)].flatMap(([, block]) => {
    const url = /url\((https:\/\/fonts\.gstatic\.com\/[^)\s"']+)\)/.exec(block)?.[1], range = /unicode-range:\s*([^;]+)/.exec(block)?.[1];
    const reach = range?.split(",").map(part => part.trim().slice(2).split("-")).map(([from, to = from]) => [parseInt(from.replace(/\?/g, "0"), 16), parseInt(to.replace(/\?/g, "F"), 16)]);
    if (!url || reach && !signs.some(sign => reach.some(([from, to]) => sign >= from && sign <= to))) return [];
    const get = name => new RegExp(`${name}:\\s*([^;]+)`).exec(block)?.[1].trim();
    return [{ url, weight: get("font-weight") ?? "400", style: get("font-style") ?? "normal", range }];
  });
}

/* ---- A website ---- */

const web = src => typeof src === "string" && /^https?:\/\//i.test(src);
const fetched = src => web(src) || typeof src === "string" && /^data:image\//i.test(src);
const list = value => (Array.isArray(value) ? value : []).filter(Boolean);

// Why an SVG is not kept, or nothing. A picture that can run something is refused whole, because what is left of it after a
// repair is no longer the site's logo.
function unsafe(svg) {
  const text = String(svg).replace(/&#(?:x([0-9a-f]+)|(\d+));?/gi, (whole, hex, ten) => { const n = hex ? parseInt(hex, 16) : Number(ten); return n < 0x110000 ? String.fromCodePoint(n) : whole; });
  if (/<(?:[\w.-]+:)?(?:script|handler|listener)\b|[\s"'/]on[a-z]+\s*=|javascript\s*:/i.test(text.replace(/&(?:tab|newline);|[\u0000-\u0008]/gi, ""))) return "it has a script in it";
  if (/<(?:[\w.-]+:)?(?:foreignObject|iframe|embed|object|audio|video)\b|<!ENTITY|<!DOCTYPE[^>]*\[|data:(?:text|application)\//i.test(text)) return "it has more than a drawing in it";
  return "";
}

// What to fetch for a page that was read: at most six logos, eight pictures and twelve font files.
function wants(read) {
  const seen = new Set(), files = [], take = (use, src, most) => {
    if (!fetched(src) || seen.has(src) || files.filter(file => file.use === use).length >= most) return;
    seen.add(src);
    files.push({ url: src, use, font: use === "font" });
  };
  list(read.logos).forEach(logo => take("logo", logo.src, 6));
  list(read.pictures).forEach(one => take("picture", one.src, 8));
  // Two files of each typeface before a third of any.
  const all = list(read.fonts).filter(font => !font.google).map(font => list(font.files));
  for (let i = 0; i < 12; i++) all.forEach(files => take("font", files[i], 12));
  return { files, svgs: list(read.logos).map(logo => words(logo.svg)).filter(Boolean) };
}

/* The brand of a website, whole. `kept` says what became of each file: { files: { address: { src, face } or { error } },
   svgs: [{ src } or { error }] }. What could not be kept is named in the notes and stays out of the brand. */
function brandOfSite(read, name, kept, late) {
  const notes = [], svgs = [...kept.svgs], at = src => kept.files[src] ?? { error: "It was not asked for." };
  if (late) notes.push("The page did not finish loading in 12 seconds. What was there by then was read.");
  const settle = (what, one, got) => {
    if (got.src) return [{ ...one, src: got.src, svg: null }];
    notes.push(`${what} was left out: ${got.error}`);
    return [];
  };
  const logos = list(read.logos).flatMap(logo => words(logo.svg) ? settle("A logo", logo, svgs.shift() ?? { error: "It is missing." }) : fetched(logo.src) ? settle("A logo", logo, at(logo.src)) : []);
  const pictures = list(read.pictures).filter(one => web(one.src) && kept.files[one.src]).flatMap(one => settle("A picture", one, at(one.src)));
  const doc = createDoc({ ...blankBrand(""), kinds: KINDS });
  const ops = brandFromSite({ ...read, logos, pictures }, name);

  // The typefaces that are the site's own files. Which weight a file holds is what the file says.
  const own = new Map();
  for (const font of list(read.fonts).filter(font => !font.google && words(font.family))) {
    const cuts = own.get(words(font.family)) ?? new Map();
    for (const url of list(font.files).filter(web)) {
      const got = at(url), face = got.face;
      if (!got.src) { if (kept.files[url] && !cuts.has(url)) notes.push(`A font file of ${line(font.family)} was left out: ${got.error}`); cuts.set(url, null); continue; }
      const key = `${face.weight} ${face.italic}`, before = cuts.get(key);
      if (!before || !before.latin && face.latin) cuts.set(key, { src: got.src, weight: face.weight, style: face.italic ? "italic" : "normal", latin: face.latin, open: face.open });
    }
    own.set(words(font.family), cuts);
  }
  for (const [family, cuts] of own) {
    const files = [...cuts.values()].filter(Boolean);
    if (!files.length) continue;
    const open = files.every(file => file.open), says = open ? "The files are from the website and name the SIL Open Font License." : "The files are from the website, and their licence is unknown.";
    ops.push({ op: "item.add", folder: "type", item: { type: "font", name: family, data: { value: family, files: files.map(({ src, weight, style }) => ({ src, weight, style })) }, note: says } });
    notes.push(`${family}: ${plural(files.length, "font file")} stored. ${open ? "The files name the SIL Open Font License." : "The licence is unknown, so ask before you use the typeface elsewhere."}`);
  }
  const refused = doc.apply(ops, { by: "you" }).find(result => !result.ok);
  if (refused) throw new Error(`The brand could not be filled: ${refused.error}`);
  const design = { ...doc.state, kinds: {} }, items = sections(design).flatMap(folder => folder.items), count = type => things(items, type).length;
  // A few words in black, grey and white is what a page that shuts readers out looks like, and an empty one.
  const coloured = things(items, "color").some(({ data }) => !/^#(..)\1\1$/i.test(data.value));
  if (!logos.length && !pictures.length && !coloured && !things(items, "font").some(({ data }) => data.files?.length)) return { error: "That page has nothing to make a brand from. It may not let programs read it." };
  // What the brand holds: a picture that a page names twice is one.
  const shelf = id => things(sections(design).filter(folder => folder.id === id).flatMap(folder => folder.items), "image").length;
  const found = [[shelf("logos"), "logo"], [count("color"), "colour"], [count("style"), "type style"], [count("font"), "typeface with files", "typefaces with files"], [shelf("images"), "picture"], [count("note"), "note"]]
    .filter(([n]) => n).map(([n, one, many]) => plural(n, one, many));
  return { name: design.name || "Untitled brand", design, found, notes: [...notes, ...list(read.notes).map(line)] };
}

/* ---- What the server's process and the commands call ---- */

const designOf = text => { const value = JSON.parse(text); return value.design ?? value; };

globalThis.host = {
  // The text of the reader, which runs in the page.
  reader() { return String(readSite); },
  wants(read) { return encode(wants(JSON.parse(read))); },
  unsafe(svg) { return unsafe(svg); },
  site(read, name, rest) {
    const { late, ...kept } = JSON.parse(rest);
    return encode(brandOfSite(JSON.parse(read), name, kept, late));
  },

  // Everything to draw for a kit, or for the guidelines alone, and the style sheets to ask Google Fonts for.
  plan(record, only) {
    const brand = designOf(record), uses = USES.flatMap(use => inUse(brand, [use]));
    return encode({ draw: [...(only === "guidelines" ? [] : iconPlan(brand)), ...uses, ...shown(brand)].map(drawing), sheets: families(brand).map(family => ({ name: family.name, tries: sheets(family) })) });
  },
  // `drawn` lists the pictures that were made. What only the guidelines show is no part of the kit.
  kit(record, drawn) {
    const whole = JSON.parse(record), files = kitOf(whole.design, whole, JSON.parse(drawn).filter(path => !path.startsWith("shown/")));
    // The names an export from before the kit gave its files, which may be replaced as well.
    return encode({ files, before: packageOf(whole.design, whole).map(file => file.path) });
  },
  /* The guidelines in pieces: words of the page, and between them what the caller puts in as a data URL: an upload (`src`), a
     drawn picture (`path`) or a font file (`url`). `css` holds what Google answered, [{ name, css }]. */
  guidelines(record, drawn, css) {
    const brand = designOf(record), have = new Set(JSON.parse(drawn)), roles = rolesOf(brand), parts = [], salt = `x${Math.random().toString(36).slice(2, 12)}x`;
    const mark = part => `${salt}${parts.push(part) - 1}${salt}`, slots = shown(brand);
    const picture = item => {
      if (isPicture(item)) return stored(item.data?.src) ? mark({ src: item.data.src }) : /^data:image\//.test(item.data?.src ?? "") ? item.data.src : null;
      const slot = slots.find(one => one.item === item);
      return slot && have.has(slot.path) ? mark({ path: slot.path }) : null;
    };
    const uses = USES.flatMap(use => {
      const made = inUse(brand, [use]).map(one => one.path).filter(path => have.has(path));
      const light = made.find(path => !path.endsWith("-dark.png")) ?? made[0], dark = made.find(path => path !== light);
      return light ? [{ name: use.name, w: use.page.w, h: use.page.h, light: mark({ path: light }), dark: dark && mark({ path: dark }) }] : [];
    });
    const plainly = name => words(name).replace(/[^\p{L}\p{N} _-]/gu, ""), text = JSON.stringify([brand.name, brand.folders, "Aa0123456789"]);
    const rule = (name, { weight = "400", style = "normal", range }, address) => `@font-face{font-family:'${plainly(name)}';font-weight:${/^[\d ]+$/.test(weight) ? weight : 400};font-style:${style === "italic" ? "italic" : "normal"};src:url(${address})${range ? `;unicode-range:${range.replace(/[^\w\s,+?-]/g, "")}` : ""}}`;
    const faces = [...fonts(brand).flatMap(({ name, files }) => files.filter(file => stored(file?.src)).map(file => rule(name, { weight: String(file.weight ?? 400), style: file.style }, mark({ src: file.src })))),
      ...JSON.parse(css).flatMap(({ name, css: sheet }) => blocks(sheet, text).slice(0, 24).map(face => rule(name, face, mark({ url: face.url }))))].join("\n");
    const { native } = roles, dark = Object.fromEntries(native === "light" ? tokensOf(brand, roles).colours.filter(one => !one.proposed).map(one => [one.id, one.dark]) : []);
    const html = guidelines({ ...brand, folders: sections(brand).map(folder => ({ ...folder, items: folder.items.map(item => ({ ...item, name: line(item.name) || "Untitled", data: item.data ?? {} })) })) },
      { roles, pairs: pairs(brand, roles), dark, picture: item => picture(itemsOf(brand).find(one => one.id === item.id) ?? item), uses, fonts: faces });
    return encode(html.split(salt).map((piece, i) => i % 2 ? parts[Number(piece)] : { text: piece }).filter(piece => piece.text !== ""));
  },

  // A starter as it is stored: a brand document, or a record with one in it. `card` is the page its picture shows.
  starter(text) {
    const design = designOf(text);
    if (!Array.isArray(design?.folders) || !Array.isArray(design.pages) || !words(design.name)) throw new Error("That starter is no brand.");
    const { page, kinds } = dress(USES.find(use => use.id === "slide").page, design);
    return encode({ name: line(design.name), design, card: { width: 720, page, kinds } });
  },

  // The answers of the checks are lists of findings, and `say` puts one into words.
  checkDesign(design, brand) { return encode(checkDesign(designOf(design), brand ? designOf(brand) : null)); },
  checkFiles(files, brand) { return encode(checkCode(JSON.parse(files), designOf(brand))); },
  checkSite(read, brand) { return encode(checkSite(JSON.parse(read), designOf(brand))); },
  say(findings) { return say(JSON.parse(findings)); },
  kept(ignores, entries) { return encode(kept(JSON.parse(ignores), JSON.parse(entries))); },

  // Into a codebase. `kit` is the exported files, { path, text } or { path, copy, sum }.
  paths(kit, record) { return encode(installPaths(JSON.parse(kit), record)); },
  install(existing, kit) { return encode(install(JSON.parse(existing), JSON.parse(kit))); },
};
