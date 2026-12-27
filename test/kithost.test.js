/* Exercises the second JavaScriptCore bundle in a bare VM: a brand from a website, the kit, the guidelines, the starters, the
   checks and an install, as server/kitwork.blood, check.blood and install.blood call them. test/index.js loads this suite. */
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import vm from "node:vm";

const json = JSON.stringify, src = (n, extension = "png", folder = "pictures") => `/${folder}/${String(n).padStart(32, "0")}.${extension}`;
const context = vm.createContext({});
vm.runInContext(execFileSync(process.execPath, ["scripts/host-js.mjs", "kithost"], { encoding: "utf8" }), context);
const { host } = context, ask = (method, ...args) => JSON.parse(host[method](...args.map(arg => typeof arg === "string" ? arg : json(arg))));
const site = name => JSON.parse(readFileSync(`test/fixtures/sites/${name}.json`, "utf8"));

const item = (id, type, name, data, note = "") => ({ id, type, name, data, note });
const record = (folders, more = {}) => ({ v: 1, id: "brand--ink-1", name: "Ink", at: 5, rev: 2, comments: [], design: { v: 1, name: "Ink", kinds: {}, pages: [{ id: "sheet", name: "Sheet", w: 100, h: 100, bg: "#FFFFFF", els: [] }],
  folders: Object.entries(folders).map(([id, items]) => ({ id, name: id, note: "", items })), ...more } });
const ink = record({ logos: [item("l", "image", "Logo", { src: src(1, "svg"), w: 200, h: 100 })], colours: [item("c", "color", "Primary", { value: "#C8452B", dark: "#E98A75" })],
  type: [item("s", "style", "Heading", { font: "Text Face", size: 90, weight: 600 }), item("b", "style", "Body", { font: "Instrument Sans", size: 18, weight: 400 }), item("f", "font", "Text Face", { value: "Text Face", files: [{ src: src(2, "woff2", "files"), weight: "600", style: "normal" }] })],
  voice: [item("t", "note", "Tagline", { text: "Say <b>it</b> plainly" })], graphics: [item("g", "group", "Dots", { w: 40, h: 20, els: [{ id: "d", kind: "shape", x: 0, y: 0, w: 40, h: 20, r: 0, o: 1, fx: [], p: { fill: "#000000" } }] })] });

test("a website that was read becomes a brand with only what could be stored", () => {
  const read = site("light"), wanted = ask("wants", read);
  assert.ok(wanted.files.every(file => /^(https?:|data:image)/.test(file.url)));
  const files = Object.fromEntries(wanted.files.map((file, i) => [file.url, file.font ? { src: src(i, "woff2", "files"), face: { weight: "400 700", italic: false, latin: true, open: false } } : { src: src(i) }]));
  const made = ask("site", read, "Mine", { files, svgs: wanted.svgs.map((_, i) => ({ src: src(90 + i, "svg") })), late: true });
  assert.equal(made.name, "Mine");
  const items = made.design.folders.flatMap(folder => folder.items);
  assert.ok(items.some(one => one.type === "color") && items.some(one => one.type === "style"));
  // No address of the website is left where a file belongs, and what is quoted says so.
  assert.ok(items.filter(one => one.type === "image").every(one => /^\/pictures\//.test(one.data.src)));
  assert.ok(items.filter(one => one.type === "note" && one.name !== "Website").every(one => /Quoted from the website/.test(one.note)));
  assert.match(made.notes[0], /did not finish loading/);
  assert.ok(made.found.length > 1);
  // Without its files the brand has the same colours and no pictures, and each one is named.
  const bare = ask("site", read, "", { files: Object.fromEntries(wanted.files.map(file => [file.url, { error: "It did not arrive in time." }])), svgs: wanted.svgs.map(() => ({ error: "it has a script in it" })), late: false });
  assert.equal(bare.design.folders.flatMap(folder => folder.items).filter(one => one.type === "image").length, 0);
  assert.equal(bare.notes.filter(note => /was left out/.test(note)).length >= wanted.svgs.length, true);
});

test("a font file from a website is stored with what it holds and an open question about its licence", () => {
  const read = { name: "Shop", colours: [{ value: "#C8452B", share: 1, uses: ["background"] }], fonts: [{ family: "Shop Sans", role: "body", size: 16, weight: 400, google: false, files: ["https://a.test/1", "https://a.test/2", "https://a.test/3"] }, { family: "Inter", role: "heading", google: true, files: ["https://fonts.gstatic.com/x"] }] };
  assert.deepEqual(ask("wants", read).files.map(file => file.url), ["https://a.test/1", "https://a.test/2", "https://a.test/3"]);
  const face = (weight, latin) => ({ weight, italic: false, latin, open: false });
  const made = ask("site", read, "", { files: { "https://a.test/1": { src: src(1, "woff2", "files"), face: face("400", false) }, "https://a.test/2": { src: src(2, "woff2", "files"), face: face("400", true) }, "https://a.test/3": { error: "It is no font file." } }, svgs: [] });
  const font = made.design.folders.flatMap(folder => folder.items).find(one => one.type === "font");
  // Of two files with one weight, the one with Latin letters is taken.
  assert.deepEqual(font.data, { value: "Shop Sans", files: [{ src: src(2, "woff2", "files"), weight: "400", style: "normal" }] });
  assert.match(made.notes.join("\n"), /Shop Sans: 1 font file stored\. The licence is unknown/);
  assert.match(made.notes.join("\n"), /was left out: It is no font file/);
});

test("a page with nothing on it gives an error and never an empty brand", () => {
  assert.match(ask("site", { address: "https://a.test/", name: "a", colours: [{ value: "#FFFFFF", share: 1, uses: ["background"] }, { value: "#000000", share: 0.01, uses: ["text"] }] }, "", { files: {}, svgs: [] }).error, /nothing to make a brand from/);
});

test("an SVG that can run something is refused", () => {
  const svg = inside => `<svg xmlns="http://www.w3.org/2000/svg">${inside}</svg>`;
  for (const bad of ["<script>1</script>", "<svg:script>1</svg:script>", "<g onload='a()'/>", "<g\nONCLICK = 'a()'/>", "<a href='java&#115;cript:a()'/>", "<a href='java&Tab;script:a()'/>"]) assert.match(host.unsafe(svg(bad)), /script/, bad);
  for (const bad of ["<foreignObject/>", "<image href='data:text/html,x'/>"]) assert.match(host.unsafe(svg(bad)), /more than a drawing/, bad);
  assert.match(host.unsafe('<!DOCTYPE svg [<!ENTITY a "b">]><svg/>'), /more than a drawing/);
  assert.equal(host.unsafe(svg("<path d='M0 0'/><text>One song</text>")), "");
});

test("the plan has every picture once, and the kit names the ones that were drawn", () => {
  const { draw, sheets } = ask("plan", ink, "kit"), paths = draw.map(one => one.path);
  assert.equal(new Set(paths).size, paths.length);
  assert.ok(paths.includes("logos/logo-512.png") && paths.includes("icons/favicon-16.png") && paths.includes("shown/6.png"));
  assert.equal(draw.find(one => one.path === "logos/logo-512.png").page.bg, "none");
  assert.notEqual(draw.find(one => one.path === "logos/logo-on-ground.png").page.bg, "none");
  // Only a typeface without files is asked for at Google, at the weights the brand has.
  assert.deepEqual(sheets.map(sheet => sheet.name), ["Instrument Sans"]);
  assert.match(sheets[0].tries[0], /family=Instrument\+Sans:ital,wght@0,400$/);
  assert.equal(ask("plan", ink, "guidelines").draw.some(one => one.path.startsWith("logos/")), false);
  const { files, before } = ask("kit", ink, paths);
  assert.deepEqual(before.slice(0, 3), ["BRAND.md", "brand.tokens.json", "brand.json"]);
  assert.deepEqual(files.map(file => file.path).slice(0, 4), ["DESIGN.md", "brand.tokens.json", "brand.json", "tokens.css"]);
  assert.deepEqual(JSON.parse(files.find(file => file.path === "brand.json").text), ink);
  assert.ok(!files.some(file => file.text?.includes("shown/")));
});

test("the guidelines come in pieces, and everything they show is one of them", () => {
  const drawn = ask("plan", ink, "guidelines").draw.map(one => one.path);
  const css = [{ name: "Instrument Sans", css: "/* cyrillic */\n@font-face { font-family: 'Instrument Sans'; font-weight: 400; src: url(https://fonts.gstatic.com/s/a.woff2) format('woff2'); unicode-range: U+0400-04FF; }\n@font-face { font-family: 'Instrument Sans'; font-style: normal; font-weight: 400; src: url(https://fonts.gstatic.com/s/b.woff2) format('woff2'); unicode-range: U+0000-00FF, U+20??; }" }];
  const pieces = ask("guidelines", ink, drawn, css), text = pieces.map(piece => piece.text ?? "[data]").join("");
  assert.ok(pieces.some(piece => piece.src === src(1, "svg")) && pieces.some(piece => piece.src === src(2, "woff2", "files")) && pieces.some(piece => piece.path === "shown/6.png"));
  assert.deepEqual(pieces.filter(piece => piece.url).map(piece => piece.url), ["https://fonts.gstatic.com/s/b.woff2"]);
  assert.match(text, /srcset="\[data\]" media="\(prefers-color-scheme: dark\)"/);
  assert.match(text, /Say &lt;b&gt;it&lt;\/b&gt; plainly/);
  assert.doesNotMatch(text, /src="(?!\[data\])/);
  // An address on the web is no part of a file that opens anywhere.
  const far = record({ pictures: [item("p", "image", "Far", { src: "https://a.test/x.png" })] });
  assert.doesNotMatch(json(ask("guidelines", far, [], [])), /a\.test/);
});

test("the starters are brands under 150 KB with a page to show", () => {
  const folder = "web/starter-brands", names = existsSync(folder) ? readdirSync(folder).filter(name => name.endsWith(".json")) : [];
  assert.ok(names.reduce((sum, name) => sum + statSync(`${folder}/${name}`).size, 0) < 150000);
  for (const text of [json(ink), json(ink.design), ...names.map(name => readFileSync(`${folder}/${name}`, "utf8"))]) {
    const { name, design, card } = ask("starter", text);
    assert.ok(name && design.folders.length && card.page.els.length);
  }
  assert.throws(() => host.starter("{}"), /no brand/);
});

test("the checks and an install answer through the bundle", () => {
  const found = ask("checkFiles", [{ path: "a.css", text: "a { color: #C8462B; background: #00AA55 }" }], ink);
  assert.deepEqual(found.map(one => one.found), ["#00AA55"]);
  assert.match(host.say(json(found)), /Colours outside the brand: 1/);
  assert.equal(host.say("[]"), "Nothing found.");
  assert.ok(Array.isArray(ask("checkDesign", ink.design, "")) && ask("checkSite", site("light"), ink).length);
  const kit = [...ask("kit", ink, []).files, { path: "guidelines.pdf", copy: "guidelines.pdf", sum: "abc" }];
  assert.ok(ask("paths", kit, "").includes("brand/desma.json"));
  const { write } = ask("install", {}, kit), put = Object.fromEntries(write.map(file => [file.path, file.text ?? true]));
  assert.ok(put["brand/tokens.css"] && put["brand/guidelines.pdf"] && put["AGENTS.md"]);
  assert.deepEqual(ask("install", put, kit), { write: [], keep: [], notes: [] });
});
