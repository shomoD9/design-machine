/* Tests the files a design leaves as (web/export.js), what an agent is told about a page (web/pictures.js), and the history,
   undo and refusals of the server's host. test/index.js loads this suite. The real drawing is covered by scripts/server-smoke.sh. */
import assert from "node:assert/strict";
import test from "node:test";

// ui.js listens for clicks and keys as soon as it is loaded, which is all it needs here.
globalThis.addEventListener ??= () => {};
const kept = globalThis.document;
globalThis.document = { addEventListener() {}, head: { append() {} }, fonts: { load: async () => [], add() {} }, createElement: () => ({ style: {}, setAttribute() {}, append() {} }) };
const { clean, exportFile } = await import("../web/export.js");
const { draw, factsOf, sheetOf, LARGEST } = await import("../web/pictures.js");
globalThis.document = kept;

// A canvas that knows its size and what was drawn, and becomes a file that says so.
function canvas(w = 0, h = 0) {
  const ctx = { font: "", fillStyle: "", measureText: (text) => ({ width: text.length * (ctx.font.includes("Missing") ? 1 : ctx.font.includes('"') ? 2 : 1) }), fillRect() {}, fillText(text) { c.said.push(text); }, drawImage(from, x, y, tw, th) { c.drawn.push([x, y, tw, th]); } };
  const c = { width: w, height: h, said: [], drawn: [], getContext: () => ctx, toBlob: (done, type, quality) => done(new Blob([`${type} ${c.width}x${c.height} ${quality ?? ""}`], { type })) };
  ctx.canvas = c;
  return c;
}
const page = (id, w = 100, h = 200, els = [], more = {}) => ({ id, name: id.toUpperCase(), w, h, bg: "#112233", els, ...more });
const design = (...pages) => ({ name: "A / design", kinds: {}, pages });

test("a design leaves as one picture, one PDF, or a zip of pictures, and the pages go one after another", async () => {
  const seen = [], paint = async (p, k) => { seen.push([p.id, p.bg, k]); return canvas(p.w * k, p.h * k); };
  const make = (pages, how) => exportFile(design(...pages), pages, how, paint);
  const one = await make([page("a")], { type: "png", k: 2 });
  assert.equal(one.name, "A design A.png");
  assert.match(await one.data.text(), /^image\/png 200x400/);
  assert.equal((await make([page("a")], { type: "png", clear: true })).data.type, "image/png");
  // JPEG and PDF have no clear parts, so a page without a background becomes white there and stays clear in a PNG.
  const bare = page("b", 100, 200, [], { bg: "none" });
  await make([bare], { type: "jpg" }); await make([bare], { type: "png" }); await make([page("a")], { type: "jpg", clear: true });
  assert.deepEqual(seen.map(([, bg]) => bg), ["#112233", "none", "#FFFFFF", "none", "#112233"]);
  const both = await make([page("a"), page("b", 50, 50)], { type: "png" });
  assert.equal(both.name, "A design.zip");
  const text = await both.data.text();
  assert.ok(text.startsWith("PK") && text.includes("1 A.png") && text.includes("2 B.png"));
  // An agent that asks for a zip gets one, also with a single page. The Download button gives the picture itself.
  assert.equal((await make([page("a")], { type: "png", packed: true })).name, "A design A.zip");
  const paper = await make([page("a"), page("b")], { type: "pdf" });
  assert.equal(paper.name, "A design.pdf");
  assert.match(await paper.data.text(), /^%PDF/);
  assert.equal(clean("  Käse/№ 1  "), "Käse 1");
  assert.equal(clean("///"), "design");
});

test("the facts name every note and every visible text, one to a line", () => {
  const p = page("a", 1000, 1000, [
    { id: "top", x: 0, y: 0, w: 400, h: 100, r: 0 }, { id: "low", x: 0, y: 800, w: 400, h: 100, r: 0 }, { id: "turned", x: 0, y: 300, w: 400, h: 20, r: 90 }]);
  const texts = [{ id: "top", lines: 1, w: 120.2, h: 40 }, { id: "low", lines: 3, w: 399.5, h: 130 }, { id: "turned", lines: 1, w: 10, h: 10 }];
  assert.deepEqual(factsOf(p, [{ id: "low", note: "text overflows by 30 px; first\nsecond" }], texts), [
    "note low text overflows by 30 px", "note low first second",
    "text top 1 line 121x40 in 400x100", "text low 3 lines 400x130 in 400x100", "text turned 1 line 10x10 in 400x20"]);
  // A crop leaves out the texts it does not show. The turned one stands upright and reaches up into it.
  assert.deepEqual(factsOf(p, [], texts, { x: 150, y: 0, w: 100, h: 150 }), ["text top 1 line 121x40 in 400x100", "text turned 1 line 10x10 in 400x20"]);
});

test("pages share a sheet at one scale, inside the largest canvas", () => {
  const six = sheetOf(Array.from({ length: 6 }, (_, i) => page(`p${i}`, 1080, 1350)), 1200);
  assert.equal(six.cells.length, 6);
  assert.equal(new Set(six.cells.map((c) => c.w)).size, 1);
  assert.equal(new Set(six.cells.map((c) => c.at)).size, 2);
  for (const c of six.cells) assert.ok(c.x >= 0 && c.x + c.w <= six.W && c.y + c.h <= six.H);
  assert.ok(Math.abs(six.H / six.W - 1) < 0.3);
  // Pages of different sizes keep their proportions to each other, and very tall ones still fit.
  const mixed = sheetOf([page("a", 1000, 1000), page("b", 500, 250)], 800);
  assert.ok(Math.abs(mixed.cells[1].w / mixed.cells[0].w - 0.5) < 0.02);
  const tall = sheetOf([page("a", 100, 8000), page("b", 100, 8000)], 4096);
  assert.ok(tall.H <= LARGEST && tall.W <= LARGEST);
  assert.equal(sheetOf(Array.from({ length: 200 }, (_, i) => page(`p${i}`)), 1200).cells.length, 200);
});

test("a request draws a page, a crop, a sheet or a file, and says what it is", async () => {
  const asked = [], engine = {
    async exportPage(p, kinds, k, crop) { asked.push([p.id, k, crop]); const c = canvas(Math.round((crop?.w ?? p.w) * k), Math.round((crop?.h ?? p.h) * k)); c.notes = p.id === "a" ? [{ id: "t", note: "text overflows by 4 px" }] : []; return c; },
    texts: (p) => p.els.filter((el) => el.kind === "text").map((el) => ({ id: el.id, lines: 1, w: 10, h: 10 })),
  };
  const a = page("a", 100, 200, [{ id: "t", kind: "text", x: 0, y: 0, w: 50, h: 20, p: { text: "Hi", font: "Missing" } }]), b = page("b", 100, 100);
  // Google answers nothing here, so the typeface is reported and the picture still comes.
  const old = [globalThis.document, globalThis.fetch]; globalThis.document = { head: { append() {} }, fonts: { load: async () => [] }, createElement: () => ({ setAttribute() {}, addEventListener() {}, append() {}, remove() {}, style: {} }) };
  const run = (job) => draw({ design: design(a, b), fonts: [], ...job }, { engine, wait: 1, canvas });
  try {
    const whole = await run({ do: "picture", page: "a", width: 400, crop: null });
    assert.equal(whole.type, "image/png");
    assert.deepEqual(whole.facts, ["page a 100x200, picture 400x800", "note t font unavailable: Missing", "note t text overflows by 4 px", "text t 1 line 10x10 in 50x20"]);
    // A typeface that did not come is not waited for a second time right away.
    let timers = 0; const later = globalThis.setTimeout; globalThis.setTimeout = (fn, ms) => { if (ms === 1) timers++; return later(fn, ms); };
    try { const start = Date.now(); await run({ do: "picture", page: "a", width: 400, crop: null }); assert.ok(Date.now() - start < 500 && timers === 1); } finally { globalThis.setTimeout = later; }
    const part = await run({ do: "picture", page: "a", width: 300, crop: [60, 100, 30, 20] });
    assert.equal(part.facts[0], "page a 100x200, crop 60,100,30,20, picture 300x200");
    assert.deepEqual(asked.at(-1), ["a", 10, { x: 60, y: 100, w: 30, h: 20 }]);
    assert.ok(!part.facts.some((l) => l.startsWith("text ")));
    const sheet = await run({ do: "picture", page: "all", width: 1000, crop: null });
    assert.match(sheet.facts[0], /^sheet 1000x\d+, 2 pages$/);
    assert.ok(sheet.facts.some((l) => l.startsWith("page b 100x100, number 2, picture ")));
    // A file to keep comes with the notes and without the measures of every text.
    const file = await run({ do: "export", type: "pdf", scale: 1, clear: false, page: null });
    assert.equal(file.type, "application/pdf");
    assert.deepEqual(file.facts, ["page a 100x200, picture 100x200", "note t font unavailable: Missing", "note t text overflows by 4 px", "page b 100x100, picture 100x100"]);
    assert.equal((await run({ do: "export", type: "zip", scale: 1, clear: true, page: "b" })).type, "application/zip");
    await assert.rejects(run({ do: "picture", page: "z", width: 10 }), /Page is missing/);
    await assert.rejects(run({ do: "picture", page: "a", width: 10, crop: [500, 500, 10, 10] }), /outside the page, which is 100x200/);
  } finally { [globalThis.document, globalThis.fetch] = old; }
});
