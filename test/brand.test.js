/* Tests what brands are made of, what designs take from them, and the exported files. test/index.js loads this suite. */
import assert from "node:assert/strict";
import test from "node:test";
import { applyPalette, applyStyles, blankBrand, brandOf, bring, colours, fonts, packageOf, recolour, styles } from "../web/brand.js";
import { oklab, parseColor } from "../web/colour.js";
import { createDoc } from "../web/doc.js";
import { KINDS } from "../web/kinds.js";

const el = (id, kind, p = {}, extra = {}) => ({ id, kind, x: 0, y: 0, w: 20, h: 10, p, fx: [], ...extra });
const page = (els, bg = "#FFFFFF") => ({ id: "p", name: "Page", w: 200, h: 100, bg, els });
const reeds = (code = "ctx.fill();", extra = {}) => ({ id: "reeds", name: "Reeds", type: "element", by: "claude", pad: 0,
  params: [{ id: "ink", label: "Ink", type: "color", value: "#1B1A17" }], code, ...extra });
const src = (n, extension, folder = "pictures") => `/${folder}/${String(n).padStart(32, "0")}.${extension}`;

// A brand with every known type, an invented one, clashing names and names made to break a file, a table or a heading.
function brand() {
  const design = blankBrand('The "Artificer": a\nbuilder\'s devlog 🛠');
  design.kinds = { reeds: reeds() };
  const put = (id, note, ...items) => Object.assign(design.folders.find(folder => folder.id === id), { note, items: items.map((item, i) => ({ id: `${id}-${i}`, ...item })) });
  put("logos", "Use the disc alone under 40 px.", { type: "image", name: "Logo", data: { src: src(1, "svg"), w: 640, h: 160, ground: "#101010" }, note: "For print." },
    { type: "image", name: "Logo", data: { src: src(2, "svg") } }, { type: "image", name: "../../etc/passwd", data: { src: "/pictures/../server.json" } });
  put("colours", "", { type: "color", name: "Ink | dark", data: { value: "#1b1a17" }, note: "Text\nand lines" },
    { type: "color", name: "{Paper}.1", data: { value: "#F3EDDD80" } }, { type: "color", name: "$Paper-.1", data: { value: "#F3EDDD" } }, { type: "color", name: "Odd", data: { value: "color(rec2020 1 0 0)" } });
  put("type", undefined, { type: "style", name: "Headline", data: { font: "Instrument Serif", size: 120, weight: 400, lead: 0.95, track: -0.02 } },
    { type: "style", name: "Label", data: { font: "Hanken Grotesk", size: 24, weight: 600, lead: 1.2, track: 0.1, upper: true, italic: false } },
    { type: "font", name: "Text face", data: { value: "Hanken Grotesk", files: [{ src: src(3, "woff2", "files"), weight: 600, style: "italic" }] } });
  put("voice", undefined, { type: "note", name: "How we sound", data: { text: "# Plain words\n\nSay what it does.\n\nSub\n---\n\n## Never\n\n```\n## not a heading" } },
    { type: "note", name: "About", data: { text: "Notes from a workshop.\n\nMore." } });
  put("graphics", undefined, { type: "kind", name: "Reeds", data: { kind: "reeds" } }, { type: "group", name: "Mark", data: { w: 20, h: 10, els: [el("a", "reeds"), el("b", "shape")] } },
    { type: "motion", name: "Fade in", data: { ms: 200, src: src(4, "mp4", "files") } });
  put("templates", undefined, { type: "page", name: "Cover", data: { page: page([el("t", "text")]) } });
  put("guidelines", undefined, { type: "file", name: "Rules (2026)", data: { src: src(5, "pdf", "files"), file: "Rules.pdf", mime: "application/pdf", size: 10 } });
  return design;
}

test("a new brand has a sheet, eight empty sections and no kinds, and every reader answers for it", () => {
  const blank = blankBrand("Quiet");
  assert.equal(blank.name, "Quiet");
  assert.deepEqual(blank.kinds, {});
  assert.deepEqual(blank.pages, [{ id: "sheet", name: "Brand sheet", w: 1920, h: 1080, bg: "#FFFFFF", els: [] }]);
  assert.deepEqual(blank.folders.map(({ id, name, items }) => [id, name, items.length]), [["logos", "Logos", 0], ["colours", "Colours", 0],
    ["type", "Type", 0], ["voice", "Voice", 0], ["pictures", "Pictures", 0], ["graphics", "Graphics", 0], ["templates", "Templates", 0], ["guidelines", "Guidelines", 0]]);
  // The second is a design with no folders at all, as an older record can be.
  for (const empty of [blank, { ...blank, folders: undefined, name: "" }]) {
    assert.deepEqual([colours(empty), styles(empty), fonts(empty)], [[], [], []]);
    assert.deepEqual(brandOf({ design: empty }), { colours: [], font: null, logo: null, things: 0 });
    assert.deepEqual(applyPalette(page([el("a", "text")]), KINDS, colours(empty).flatMap(p => p.colours)), []);
    assert.deepEqual(applyStyles(page([el("a", "text")]), styles(empty)), []);
    assert.deepEqual(recolour({ ...empty, kinds: KINDS }, "#123456", "#654321"), []);
    const files = packageOf(empty);
    assert.deepEqual(files.map(file => file.path), ["BRAND.md", "brand.tokens.json", "brand.json"]);
    assert.deepEqual(JSON.parse(files[1].text), {});
  }
});

test("palettes, styles, fonts and the list summary read a brand in its own order", () => {
  const design = brand();
  design.folders.push({ id: "print", name: "Print inks", items: [{ id: "red", type: "color", name: "Red", data: { value: "#FF0000" } }] });
  assert.deepEqual(colours(design).map(({ id, name, colours: list }) => [id, name, list.length]), [["colours", "Colours", 4], ["print", "Print inks", 1]]);
  assert.deepEqual(colours(design)[0].colours[0], { id: "colours-0", name: "Ink | dark", value: "#1b1a17", note: "Text\nand lines" });
  assert.deepEqual(styles(design).map(style => style.name), ["Headline", "Label"]);
  assert.deepEqual(fonts(design).map(({ name, files }) => [name, files.length]), [["Hanken Grotesk", 1], ["Instrument Serif", 0]]);
  const summary = brandOf({ design });
  assert.deepEqual(summary, { colours: ["#1b1a17", "#F3EDDD80", "#F3EDDD", "color(rec2020 1 0 0)", "#FF0000"], font: "Hanken Grotesk",
    logo: { src: src(1, "svg"), ground: "#101010" }, things: 18 });
  // A drawn logo is shown by the thumbnail its page keeps, and a picture that is no logo never stands in for one.
  design.folders[0].items = [{ id: "m", type: "kind", name: "Mark", data: { kind: "bloom", ground: "#101010" } }];
  assert.deepEqual(brandOf({ design }).logo, { src: "thumb", ground: "#101010" });
  design.folders[0].items = [];
  design.folders[4].items = [{ id: "x", type: "image", name: "Photo", data: { src: src(9, "png") } }];
  assert.equal(brandOf({ design }).logo, null);
});

test("bringing an item carries its kinds, renames clashes, reuses earlier copies and leaves its inputs alone", () => {
  const blurry = { id: "soft", name: "Soft", type: "effect", by: "you", params: [], code: "u.blur(3);" };
  const from = createDoc({ ...brand(), kinds: { ...KINDS, reeds: reeds(), soft: blurry } }).state;
  const group = { id: "g", type: "group", name: "Mark", data: { w: 1, h: 1, els: [el("a", "reeds", {}, { fx: [{ id: "f", kind: "soft", on: true, p: {} }, { id: "h", kind: "grain", on: true, p: {} }] }), el("b", "text")] } };
  const empty = { kinds: { ...KINDS } };
  const first = bring(group, from, empty);
  assert.deepEqual(first.ops.map(op => [op.op, op.kind.id]), [["kind.set", "reeds"], ["kind.set", "soft"]]);
  assert.equal(first.item, group);

  // A different program under the same id stays as it is, and the one brought in takes the next free id.
  const other = { kinds: { ...KINDS, reeds: reeds("ctx.stroke();"), "reeds-2": reeds("ctx.clip();"), soft: { ...blurry, name: "Other name" } } };
  const second = bring(group, from, other);
  assert.deepEqual(second.ops.map(op => op.kind.id), ["reeds-3"]);
  assert.deepEqual(second.item.data.els.map(e => [e.kind, e.fx.map(fx => fx.kind)]), [["reeds-3", ["soft", "grain"]], ["text", []]]);
  assert.equal(group.data.els[0].kind, "reeds");
  const later = { kinds: { ...other.kinds, "reeds-3": second.ops[0].kind } };
  assert.deepEqual(bring(group, from, later).ops, []);
  assert.equal(bring(group, from, later).item.data.els[0].kind, "reeds-3");

  // Kinds, pages, a type clash, and items that draw nothing.
  const kindItem = { type: "kind", data: { kind: "reeds" } }, whole = { type: "page", data: { page: page([el("a", "reeds")]) } };
  assert.equal(bring(kindItem, from, other).item.data.kind, "reeds-3");
  assert.equal(bring(whole, from, other).item.data.page.els[0].kind, "reeds-3");
  assert.equal(bring(kindItem, from, { kinds: { reeds: reeds("ctx.fill();", { type: "effect" }) } }).ops[0].kind.id, "reeds-2");
  for (const item of [{ type: "kind", data: { kind: "text" } }, { type: "color", data: { value: "#fff" } }, { type: "motion" }, { type: "group" }, { type: "page", data: {} }, { type: "kind", data: { kind: "gone" } }]) {
    assert.deepEqual(bring(item, from, empty), { ops: [], item });
  }
  // The operations are ones a design accepts, and the item can then be drawn there.
  const to = createDoc({ v: 1, name: "To", kinds: other.kinds, folders: [], pages: [page([])] });
  const results = to.apply([...second.ops, ...second.item.data.els.map(e => ({ op: "add", page: "p", el: e }))]);
  assert.ok(results.every(result => result.ok), JSON.stringify(results));
});

const lightness = hex => oklab(parseColor(hex))[0];
const painted = (start, ops) => {
  const doc = createDoc({ v: 1, name: "D", kinds: KINDS, folders: [], pages: [start] });
  assert.ok(doc.apply(ops).every(result => result.ok));
  return doc.state.pages[0];
};

test("a palette keeps the order of lightness, never merges colours it has room for, and keeps alpha, none and locks", () => {
  const start = page([el("dark", "text", { color: "#1b1a17", size: 90 }), el("mid", "shape", { fill: "#C8452B80", stroke: "none" }),
    el("same", "text", { color: "#1B1A17" }), el("default", "line"), el("locked", "text", { color: "#00FF00" }, { lock: true }),
    el("fx", "image", { src: "" }, { fx: [{ id: "s", kind: "duotone", on: true, p: { dark: "#1B1A17" } }] })], "#F3EDDD");
  const kinds = { ...KINDS, duotone: { ...KINDS.duotone, params: KINDS.duotone.params.filter(p => p.id !== "light") } };
  const ops = applyPalette(start, kinds, ["#FEE715", "#FFFFFF", "#101820", "not a colour", "#ffffff"]);
  const next = painted(start, ops), byId = id => next.els.find(e => e.id === id);
  assert.equal(next.bg, "#FFFFFF");
  assert.deepEqual([byId("dark").p.color, byId("same").p.color, byId("default").p.color, byId("fx").fx[0].p.dark], Array(4).fill("#101820"));
  assert.deepEqual([byId("mid").p.fill, byId("mid").p.stroke, byId("locked").p.color], ["#FEE71580", "none", "#00FF00"]);
  assert.deepEqual(applyPalette(next, kinds, ["#FEE715", "#FFFFFF", "#101820"]), [], "a page already on the palette needs nothing");
  assert.deepEqual(applyPalette(start, KINDS, []), []);
  assert.deepEqual(applyPalette(page([], "none"), KINDS, ["#FFFFFF"]), []);
  // Fewer palette colours than used ones: some have to share.
  const two = painted(start, applyPalette(start, kinds, ["#000000", "#FFFFFF"]));
  assert.deepEqual([two.bg, two.els[0].p.color], ["#FFFFFF", "#000000"]);
});

const hexes = (n, seed) => {
  let state = seed;
  const next = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
  return [...new Set(Array.from({ length: n * 2 }, () => `#${Array.from({ length: 3 }, () => Math.floor(next() * 256).toString(16).padStart(2, "0")).join("")}`.toUpperCase()))].slice(0, n);
};
const pageOf = list => page(list.slice(1).map((color, i) => el(`e${i}`, "shape", { fill: color, stroke: "none" })), list[0]);
const landed = (start, ops) => { const next = painted(start, ops); return [next.bg, ...next.els.map(e => e.p.fill)]; };

test("turns run from best to worst, all differ, and wrap round", () => {
  for (const [used, given, total] of [[3, 3, 6], [3, 4, 24], [4, 3, 81], [1, 5, 5], [2, 1, 1]]) {
    const start = pageOf(hexes(used, 7)), palette = hexes(given, 99);
    const seen = new Set(), spreads = [];
    for (let turn = 0; turn < total; turn++) {
      const now = landed(start, applyPalette(start, KINDS, palette, turn));
      seen.add(now.join());
      if (given >= used) assert.equal(new Set(now).size, used);
      const shifts = now.map((hex, i) => lightness(hex) - lightness([start.bg, ...start.els.map(e => e.p.fill)][i]));
      const mean = shifts.reduce((a, b) => a + b) / used;
      spreads.push(Math.sqrt(shifts.reduce((sum, d) => sum + (d - mean) ** 2, 0) / used + mean * mean / 16));
    }
    assert.equal(seen.size, total, `${used} colours on ${given}`);
    spreads.forEach((value, i) => i && assert.ok(value >= spreads[i - 1] - 0.0011, `turn ${i} of ${used} on ${given}`));
    assert.deepEqual(applyPalette(start, KINDS, palette, total), applyPalette(start, KINDS, palette, 0));
    assert.deepEqual(applyPalette(start, KINDS, palette, -1), applyPalette(start, KINDS, palette, total - 1));
  }
});

test("12 colours on a palette of 12 keep their order, give 24 different turns, and take under 50 ms for a typical turn", t => {
  for (const [used, given] of [[12, 12], [12, 20], [12, 4], [9, 9]]) {
    const start = pageOf(hexes(used, 3)), palette = hexes(given, 41), seen = new Set();
    const took = [];
    for (let turn = 0; turn < 24; turn++) {
      const at = performance.now(), ops = applyPalette(start, KINDS, palette, turn);
      took.push(performance.now() - at);
      seen.add(landed(start, ops).join());
    }
    assert.equal(seen.size, 24);
    const before = [start.bg, ...start.els.map(e => e.p.fill)], after = landed(start, applyPalette(start, KINDS, palette));
    if (given >= used) assert.equal(new Set(after).size, used);
    const rank = before.map((_, i) => i).sort((a, b) => lightness(before[a]) - lightness(before[b]));
    // A pair can only swap where its lightnesses are so close that hue decides.
    rank.forEach((i, k) => rank.slice(0, k).forEach(j => {
      if (lightness(before[i]) - lightness(before[j]) > 0.03) assert.ok(lightness(after[i]) >= lightness(after[j]) - 0.04, `${before[j]} and ${before[i]}`);
    }));
    // The middle one, because the first turn also compiles the code and any turn can wait for other programs on a busy Mac.
    const typical = took.sort((a, b) => a - b)[12];
    t.diagnostic(`${used} colours on ${given}: typical turn ${typical.toFixed(1)} ms`);
    assert.ok(typical < 50, `${typical} ms`);
  }
});

test("type styles go by rank of size and leave size, place, colour and locked text alone", () => {
  const list = [{ type: "style", data: { font: "Small", size: 20, weight: 500, lead: 1.4, track: 0.01, upper: true, italic: true } },
    { type: "style", data: { font: "Large", size: 140, lead: 0.9 } }, { type: "style", data: { font: "Middle", size: 60, lead: 1 } }, { type: "style", data: { font: "Again", size: 60 } }];
  const text = (id, size, extra) => el(id, "text", { size, font: "Old", color: "#123456", weight: 900, lead: 2, track: 0.3, upper: true, italic: false }, extra);
  const start = page([text("a", 200, { lock: true }), text("b", 90), text("c", 30), text("d", 32), text("e", 90), el("shape", "shape")]);
  const next = painted(start, applyStyles(start, list)), at = id => next.els.find(e => e.id === id);
  // The sizes are 200, 90, 32 and 30, so the locked one holds the first rank.
  assert.deepEqual(["a", "b", "c", "d", "e"].map(id => at(id).p.font), ["Old", "Middle", "Small", "Middle", "Middle"]);
  assert.deepEqual(at("c").p, { ...at("c").p, size: 30, color: "#123456", weight: 500, lead: 1.4, track: 0.01, upper: true, italic: true });
  assert.deepEqual([at("b").p.weight, at("b").p.track, at("b").p.upper, at("b").x], [400, 0, false, 0]);
  assert.deepEqual(applyStyles(next, list), []);
  const alone = page([text("x", 40)]);
  assert.equal(applyStyles(alone, list)[0].set["p.font"], "Large");
  assert.deepEqual(applyStyles(page([el("shape", "shape")]), list), []);
});

test("recolouring compares without case, keeps alpha and skips locked elements", () => {
  const second = { ...page([el("d", "shape", { fill: "#fff", stroke: "#1b1a1700" }), el("e", "line", {}, { fx: [{ id: "s", kind: "shadow", on: true, p: { ink: "#1B1A1766" } }] })]), id: "q" };
  const design = { kinds: KINDS, pages: [page([el("a", "text", { color: "#1b1a17" }), el("b", "text", { color: "#1B1A17" }, { lock: true })], "#1B1A17"), second] };
  assert.deepEqual(recolour(design, "#1B1a17", "#ff0000"), [
    { page: "p", ops: [{ op: "page.set", id: "p", set: { bg: "#ff0000" } }, { op: "set", id: "a", set: { "p.color": "#ff0000" } }] },
    { page: "q", ops: [{ op: "set", id: "e", set: { "p.color": "#ff0000", "fx.s.p.ink": "#ff000066" } }] },
  ]);
  assert.deepEqual(recolour(design, "#1B1A17", "#1b1a17").flatMap(({ ops }) => ops.map(op => op.set)), [{ bg: "#1b1a17" }, { "p.color": "#1b1a17", "fx.s.p.ink": "#1b1a1766" }]);
  assert.deepEqual(recolour(design, "#ABCDEF", "#000000"), []);
});

// Front matter lines are JSON strings after the key, so the test can read them without a YAML parser. The smoke test uses one.
const matter = text => text.split("---\n")[1].split("\n").filter(Boolean);
test("the package names every file once, stays inside its folder and only copies uploads", () => {
  const files = packageOf(brand()), at = path => files.find(file => file.path === path);
  assert.deepEqual(files.map(file => file.path), ["BRAND.md", "brand.tokens.json", "brand.json",
    "assets/logos/logo.svg", "assets/logos/logo-2.svg", "assets/type/text-face-600-italic.woff2", "elements/reeds.json", "elements/mark.json",
    "assets/graphics/fade-in.mp4", "other/fade-in.json", "templates/cover.json", "assets/guidelines/rules-2026.pdf"]);
  assert.deepEqual(at("assets/logos/logo-2.svg"), { path: "assets/logos/logo-2.svg", copy: src(2, "svg") });
  assert.ok(files.every(file => (file.copy === undefined) !== (file.text === undefined)));
  assert.deepEqual(JSON.parse(at("brand.json").text), JSON.parse(JSON.stringify(brand())));
  assert.deepEqual(Object.keys(JSON.parse(at("elements/mark.json").text).kinds), ["reeds"]);
  assert.equal(JSON.parse(at("other/fade-in.json").text).data.ms, 200);
  const record = { v: 1, id: "brand--x", design: brand() };
  assert.deepEqual(JSON.parse(packageOf(record.design, record)[2].text).id, "brand--x");
});

test("BRAND.md has valid front matter and one heading for each section, whatever the names and notes hold", () => {
  const design = brand();
  design.folders.push({ id: "more", name: "Logos", items: [] }, { id: "odd", name: "## Loud\n## twice", note: "Title\n===", items: [] }, { id: "none", name: "", items: [] });
  const { text } = packageOf(design)[0], lines = matter(text);
  assert.equal(JSON.parse(lines[0].slice(6)), 'The "Artificer": a builder\'s devlog 🛠');
  assert.equal(JSON.parse(lines[1].slice(13)), "Notes from a workshop.");
  assert.deepEqual(lines.slice(2, 8), ["colors:", '  "ink-dark": "#1B1A17"', '  "paper-1": "#F3EDDD80"', '  "paper-1-2": "#F3EDDD"', '  "odd": "color(rec2020 1 0 0)"', "typography:"]);
  assert.deepEqual(lines.slice(8, 14), ['  "headline":', '    fontFamily: "Instrument Serif"', "    fontWeight: 400", "    lineHeight: 0.95", '    fontSize: "120px"', '    letterSpacing: "-0.02em"']);

  // Drop code blocks the way a Markdown reader does, then look at what is left of the headings.
  const outside = text.replace(/^```[\s\S]*?^```$/gm, "").split("\n");
  assert.deepEqual(outside.filter(row => /^## /.test(row)), ["## Logos", "## Colours", "## Type", "## Voice", "## Pictures", "## Graphics", "## Templates",
    "## Guidelines", "## Logos 2", "## ## Loud ## twice", "## Section"]);
  assert.ok(!outside.slice(outside.indexOf("# The \"Artificer\": a builder's devlog 🛠")).some((row, i, all) => /^(-+|=+)$/.test(row) && all[i - 1]));
  for (const part of ["Use the disc alone under 40 px.", "- [Logo](assets/logos/logo.svg) (640 by 160, on #101010): For print.", "| Ink \\| dark | #1B1A17 | Text and lines |",
    "| Label | Hanken Grotesk | 24 px | 600 | 1.2 | 0.1 em | yes |  |  |  |", "[600 italic](assets/type/text-face-600-italic.woff2)", "#### Plain words", "##### Sub", "##### Never", "## not a heading", "#### Title",
    "- [Fade in](other/fade-in.json) (motion, [file](assets/graphics/fade-in.mp4))", "- [Rules (2026)](assets/guidelines/rules-2026.pdf)", "- ../../etc/passwd"]) assert.ok(text.includes(part), part);
});

test("the description is the first text of a note, and a note of headings alone gives its heading", () => {
  const described = text => {
    const design = blankBrand("D");
    design.folders[3].items = [{ id: "n", type: "note", name: "Tone", data: { text } }];
    return JSON.parse(matter(packageOf(design)[0].text)[1].slice(13));
  };
  assert.equal(described("## Plain words\r\n\r\nSay what\r\nit does.\r\n\r\nMore."), "Say what it does.");
  assert.equal(described("## Plain words\n### Second"), "Plain words");
  assert.equal(described("Quote \"this\": # and that"), "Quote \"this\": # and that");
});

test("the token file follows the Design Tokens format", () => {
  const tokens = JSON.parse(packageOf(brand())[1].text);
  assert.deepEqual(Object.keys(tokens), ["Colours", "Type"]);
  assert.deepEqual(tokens.Colours, {
    "Ink | dark": { $type: "color", $value: { colorSpace: "srgb", components: [0.1059, 0.102, 0.0902], alpha: 1, hex: "#1b1a17" }, $description: "Text\nand lines" },
    "-Paper--1": { $type: "color", $value: { colorSpace: "srgb", components: [0.9529, 0.9294, 0.8667], alpha: 0.502, hex: "#f3eddd" } },
    "Paper--1": { $type: "color", $value: { colorSpace: "srgb", components: [0.9529, 0.9294, 0.8667], alpha: 1, hex: "#f3eddd" } },
  });
  assert.deepEqual(tokens.Type.Headline, { $type: "typography", $value: { fontFamily: "Instrument Serif", fontWeight: 400, lineHeight: 0.95,
    fontSize: { value: 120, unit: "px" }, letterSpacing: { value: -2.4, unit: "px" } } });
  assert.deepEqual(tokens.Type["Text face"], { $type: "fontFamily", $value: "Hanken Grotesk" });

  // Clashing names stay apart, and a name that JavaScript treats specially is still a name.
  const design = blankBrand("Names"), names = ["Ink", "ink", "Ink", "__proto__", "", "$", "🎨"];
  design.folders[1].items = names.map((name, i) => ({ id: `${i}`, type: "color", name, data: { value: "#000000" } }));
  const made = Object.keys(JSON.parse(packageOf(design)[1].text).Colours);
  assert.equal(made.length, names.length);
  assert.ok(made.every(name => !/^\$|[{}.]/.test(name)) && made.includes("__proto__") && made.includes("🎨"));
  assert.equal(new Set(matter(packageOf(design)[0].text).filter(row => /^ {2}"/.test(row)).map(row => row.split(":")[0])).size, names.length);
});

// A template is no use without its pictures, so the folder holds them under the address the template names.
test("an exported brand holds the pictures its templates, groups and brand sheet show", () => {
  const src = (n) => `/pictures/${String(n).repeat(32)}.png`, el = (n) => ({ id: `e${n}`, kind: "image", p: { src: src(n) } }), design = blankBrand("Kit");
  design.pages[0].els.push(el(1));
  design.folders[0].items.push({ id: "logo", type: "image", name: "Logo", data: { src: src(3) } });
  design.folders[6].items.push({ id: "cover", type: "page", name: "Cover", data: { page: { id: "p", w: 10, h: 10, els: [el(2), el(3), { ...el(4), p: { src: "https://example.com/a.png" } }] } } });
  assert.deepEqual(packageOf(design).filter(file => file.path.startsWith("assets/used")), [1, 2].map(n => ({ path: `assets/used${src(n)}`, copy: src(n) })));
});
