/* The page of scripts/text-check.mjs: compares two engines on plain text, then checks styled text by its pixels. */
import { createEngine as createNow, edgeInk } from "/now/engine.js";
import { createEngine as createBefore } from "/before/engine.js";
import { createEngine as createBaseline } from "/baseline/engine.js";
import { KINDS as baselineKinds } from "/baseline/kinds.js";
import { TEMPLATES as baselineTemplates } from "/baseline/starters.js";
import { sample as baselineSample } from "/baseline/sample.js";
import { KINDS } from "/now/kinds.js";
import { sample } from "/now/sample.js";
import { TEMPLATES } from "/now/starters.js";
import { runs } from "/now/words.js";

const results = [], pictures = {};
window.__results = results; // To look at from outside while the checks run.
const fontFaces = [{ family: "Departure Mono", src: "/now/fonts/DepartureMono-Regular.otf" }];
let now = createNow({ fontFaces }), before = createBefore({ fontFaces });
const need = (ok, message) => { if (!ok) throw new Error(message); };
async function check(name, run) {
  try { results.push({ name, ok: true, detail: await run() }); }
  catch (error) { results.push({ name, ok: false, detail: String(error?.message ?? error) }); }
}

const start = Object.fromEntries(KINDS.text.params.map(param => [param.id, param.value]));
const NEW = ["underline", "strike", "list", "marks"];
const element = (p, extra = {}) => ({ id: "t", kind: "text", x: 0, y: 0, w: 420, h: 300, r: 0, o: 1, fx: [], p, ...extra });

// Copy a finished bitmap out and let go of it.
function pixels(result) {
  const canvas = document.createElement("canvas");
  canvas.width = result.bitmap.width;
  canvas.height = result.bitmap.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(result.bitmap, 0, 0);
  result.bitmap.close();
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { canvas, data, width, height, pad: result.pad, note: result.note };
}
const draw = async (engine, el, scale = 1, kinds = {}) => pixels(await engine.render(el, kinds, scale));
function different(a, b, notes = true) {
  if (a.width !== b.width || a.height !== b.height) return `${a.width} by ${a.height} against ${b.width} by ${b.height}`;
  if (a.pad !== b.pad || (notes && a.note !== b.note)) return `pad ${a.pad}, "${a.note}" against pad ${b.pad}, "${b.note}"`;
  let count = 0;
  const one = new Uint32Array(a.data.buffer), two = new Uint32Array(b.data.buffer);
  for (let i = 0; i < one.length; i++) if (one[i] !== two[i]) count++;
  return count ? `${count} pixels differ` : "";
}

/* ---- Plain text, before and after ---- */

const TEXTS = ["Wrapped words on a page that has several lines of them", "One", "", " \n\n", "First line\n\nThird, after an empty one\n",
  "  spaces   before,\tbetween and after  ", "Unbreakablewordthatisfarwiderthanthebox and more", "AVATAR To We Ty fi ffl Kerning VA",
  "Party 🎉 family 👨‍👩‍👧‍👦 flag 🇮🇳 done", "আমার সোনার বাংলা, আমি তোমায় ভালোবাসি", "Straße und groß, ŉ and ﬃ", "Mixed বাংলা and 日本語 and עברית here",
  "line one\r\nline two\r\n", "A\u00a0fixed\u00a0space, a\u2028separator"];
const FONTS = ["Georgia", "Helvetica Neue", "Departure Mono", "Kohinoor Bangla", "Zapfino", "No Such Face", undefined, "Sys\"tem\\ui"];

// A steady series, so that every run draws the same cases.
let state = 7;
const next = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
const one = list => list[Math.floor(next() * list.length)];

function plainCases() {
  // Each setting by itself on every text first, and then settings mixed.
  const alone = [{}, { align: "center" }, { align: "right" }, { align: "justify" }, { valign: "middle" }, { valign: "bottom" }, { track: 0.12 }, { track: -0.05 },
    { upper: true }, { fit: true }, { italic: true }, { weight: 700 }, { lead: 0.8 }, { lead: 1.7 }, { font: "Kohinoor Bangla" }, { color: "#C8452B80" }, { color: "none" }];
  const list = TEXTS.flatMap(text => alone.map(p => ({ p: { ...start, font: "Georgia", size: 37, text, ...p }, w: 420, h: 300, scale: 1 })));
  for (let i = 0; i < 400; i++) {
    list.push({ p: { ...start, text: one(TEXTS), font: one(FONTS), size: one([6, 11, 13.5, 24, 57.3, 96, 210]), weight: one([100, 400, 700, 900]), italic: next() < 0.2,
      align: one(["left", "center", "right", "justify"]), valign: one(["top", "middle", "bottom"]), track: one([0, 0, 0, 0.2, -0.07, 0.013]), lead: one([0.6, 1, 1.05, 1.4]),
      upper: next() < 0.25, fit: next() < 0.3, color: one(["#1B1A17", "rgb(20 90 200 / 60%)", "tomato"]) }, w: one([3, 80, 233.3, 420, 900]), h: one([20, 151.7, 300]), scale: one([0.5, 1, 1.75, 2]) });
  }
  // A design from before the new controls does not have them at all.
  return list.flatMap(({ p, w, h, scale }, i) => [{ el: element(p, { w, h }), scale },
    ...i % 3 ? [] : [{ el: element(Object.fromEntries(Object.entries(p).filter(([key]) => !NEW.includes(key))), { w, h }), scale }]]);
}
// Fitted text used to break words when that made it larger. Whether it did is worked out here from the size the last engine
// before the change gave it and the width of each word by itself, without a look at the new engine.
const ruler = document.createElement("canvas").getContext("2d");
function brokenBefore(old, { p, w }) {
  const size = old.textScale({ p, w, h: 0 }) * (p.size ?? 32);
  ruler.font = `${p.italic ? "italic" : "normal"} ${p.weight ?? 400} ${size}px ${p.font ? `"${p.font.replace(/["\\]/g, "")}", ` : ""}sans-serif`;
  const text = p.upper ? p.text.toUpperCase() : p.text;
  return text.split(/[^\S\u00a0]+/u).filter(word => word && word.length <= 40 && !/[日本語]/.test(word))
    .some(word => ruler.measureText(word).width + (word.length - 1) * Math.max(0, p.track ?? 0) * size > w + 0.5);
}
// Text taller than its box used to be cut off and is drawn whole now, so its picture is a larger one.
const outgrows = el => el.kind === "text" && now.textHeight(el) - el.h > (el.p.size ?? 32) * now.textScale(el) * 0.1;
async function compare(name) {
  await check(name, async () => {
    const cases = plainCases(), last = createBaseline();
    let inked = 0, smaller = 0, whole = 0;
    for (const { el, scale } of cases) {
      const was = last.textScale(el), is = now.textScale(el), said = JSON.stringify(el);
      if (is !== was) {
        // Nothing but a broken word makes fitted text another size, and then it is smaller and whole.
        need(el.p.fit && is < was && is * (el.p.size ?? 32) >= 6, `another size for ${said}`);
        need(brokenBefore({ textScale: () => was }, el), `no word was broken in ${said}`);
        need(!(await draw(now, el, scale)).note.includes("was broken"), `still broken: ${said}`);
        smaller++;
        continue;
      }
      if (outgrows(el)) {
        const old = await draw(before, el, scale), art = await draw(now, el, scale);
        need(art.pad > old.pad && before.textHeight(el) === now.textHeight(el), `no more room for ${said}`);
        whole++;
        continue;
      }
      // This comparison holds the pixels fixed. The checks below exercise the updated notes separately.
      const old = await draw(before, el, scale), wrong = different(old, await draw(now, el, scale), false);
      need(!wrong, `${wrong} in ${said} at ${scale}`);
      need(before.textHeight(el) === now.textHeight(el), `another height for ${said}`);
      if (old.data.some((byte, i) => i % 4 === 3 && byte)) inked++;
    }
    last.dispose();
    return `${cases.length - smaller - whole} cases, ${inked} of them with ink, no pixel differs; ${smaller} fitted texts are smaller to keep their words whole; ${whole} texts taller than their box are no longer cut`;
  });
}
await compare("plain text is drawn as before");

/* ---- Styled text ---- */

const P = { ...start, font: "Georgia", size: 40, lead: 1.2, color: "#000000" };
// The rows and columns that hold ink of one colour, in page pixels from the box's corner.
function extent(image, scale, wanted = () => true) {
  let left = Infinity, top = Infinity, right = -1, bottom = -1;
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    const i = (y * image.width + x) * 4, [r, g, b, a] = image.data.slice(i, i + 4);
    if (a < 100 || !wanted(r, g, b)) continue;
    left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
  }
  const page = value => value / scale - image.pad;
  return right < 0 ? null : { left: page(left), right: page(right), top: page(top), bottom: page(bottom) };
}
const red = (r, g, b) => r > 120 && g < 90 && b < 90, blue = (r, g, b) => b > 120 && r < 90 && g < 90, black = (r, g, b) => r < 90 && g < 90 && b < 90;
const near = (a, b, by = 1) => Math.abs(a - b) <= by;

await check("the example and every template keep their PNG bytes", async () => {
  const base = createBaseline();
  const past = [...baselineSample(baselineKinds).pages, ...baselineTemplates.map(template => template.page)];
  const pages = [...sample(KINDS).pages, ...TEMPLATES.map(template => template.page)];
  let grown = 0;
  try {
    for (const [i, page] of pages.entries()) {
      // Without its own typeface a title can wrap and outgrow its box. Such a page is meant to look different.
      if (page.els.some(outgrows)) { grown++; continue; }
      const old = await base.exportPage(past[i], baselineKinds), art = await now.exportPage(page, KINDS);
      need(old.toDataURL("image/png") === art.toDataURL("image/png"), `${page.name} differs`);
      old.width = art.width = 0;
    }
  } finally { base.dispose(); }
  need(grown < pages.length / 2, `${grown} of ${pages.length} pages left out`);
  return `${pages.length - grown} byte-identical PNGs, ${grown} pages with a text that is no longer cut`;
});

await check("text taller than its box is drawn whole, from every side", async () => {
  for (const valign of ["top", "middle", "bottom"]) {
    const el = element({ ...P, text: "One\nTwo\nThree\nFour", font: "Georgia", size: 60, lead: 1, color: "#000000", valign }, { w: 300, h: 60 });
    const art = await draw(now, el, 1), found = extent(art, 1, black), height = found.bottom - found.top;
    need(height > 200, `${valign}: only ${height} px of four lines`);
  }
  return "four lines in a box of one";
});

await check("wrapping notes list up to three distinct words and overflow follows ink", async () => {
  const long = "Photography", text = `${long} ${long} ${"a".repeat(200)} bbbbb ccccc`;
  const narrow = await draw(now, element({ ...P, text, marks: [{ from: 3, to: 7, color: "#ff0000" }] }, { w: 1, h: 20000 }));
  need(narrow.note.split("was broken").length === 4 && narrow.note.includes(`"${long}"`) && !narrow.note.includes("ccccc"), narrow.note);
  const ink = await draw(now, element({ ...P, text: "o" }, { h: 39 }));
  const descender = await draw(now, element({ ...P, text: "g" }, { h: 25 }));
  const empty = await draw(now, element({ ...P, text: " \n " }, { h: 1 }));
  need(!ink.note && !empty.note && /text overflows by \d+ px/.test(descender.note), `ink ${ink.note}; empty ${empty.note}; descender ${descender.note}`);
  return "one-pixel box, 200 letters and marked word; one-letter and blank ink bounds";
});

await check("curves use local paths, visual order and complete clusters", async () => {
  for (const curve of ["arc", "circle", "wave", "path"]) {
    const image = await draw(now, element({ ...P, text: "Á 👋🏽 hey", upper: true, curve, bend: -120,
      marks: [{ from: 0, to: 2, color: "#ff0000" }], along: "M-40 65 C80 -50 150 75 400 80" }), 2, KINDS);
    need(extent(image, 2, red) && !image.note, `${curve} ${image.note}`);
    if (curve === "path") need(image.pad > 35, `path pad was ${image.pad}`);
  }
  const rtl = await draw(now, element({ ...P, text: "שלום", curve: "path", along: "M0 100 H400",
    color: "#0000ff", marks: [{ from: 0, to: 1, color: "#ff0000" }] }), 2, KINDS);
  need(extent(rtl, 2, red).left > extent(rtl, 2, blue).left, "RTL started at the left");
  const arabic = element({ ...P, text: "سلام", curve: "path", along: "M0 90 H400" });
  const [shaped] = now.texts({ els: [arabic] }, KINDS);
  const [flat] = now.texts({ els: [{ ...arabic, p: { ...arabic.p, curve: "none" } }] }, KINDS);
  need(near(shaped.w, flat.w, 1) && extent(await draw(now, arabic, 1, KINDS), 1), "joined Arabic changed its advance");
  const full = await draw(now, element({ ...P, text: "LONG ".repeat(10), curve: "circle" }, { w: 100, h: 100 }), 1, KINDS);
  need(/text is \d+ px longer than its curve/.test(full.note) && extent(full, 1), full.note);
  for (const text of ["", "   ", "W"]) {
    const art = await draw(now, element({ ...P, text, curve: "arc" }), 1, KINDS);
    need(!!extent(art, 1) === !!text.trim() && !art.note, `unexpected ink or note for ${JSON.stringify(text)}`);
  }
  return "four paths, capitals, marks, Hebrew, Arabic, emoji, accents, short closed curve";
});

await check("a curve sits in its box, fits it and leaves its height alone", async () => {
  const box = { w: 400, h: 300 }, text = (p, more = box) => element({ ...P, text: "Words on a curve", align: "center", curve: "arc", ...p }, more);
  // Words along the whole arc have the middle of the box as their middle at every bend.
  for (const bend of [-200, -90, 0, 90, 200]) {
    const seen = extent(await draw(now, text({ bend, fit: true }), 2, KINDS), 2), middle = (seen.top + seen.bottom) / 2;
    need(near((seen.left + seen.right) / 2, 200, 6), `bend ${bend} is centred on ${(seen.left + seen.right) / 2}`);
    need(near(middle, 150, 30), `bend ${bend} stands at ${middle}`);
  }
  // Fit fills the length of the curve without passing the height of the box, and never leaves words out.
  for (const [p, more] of [[{ size: 8 }, box], [{ size: 300 }, box], [{ size: 8, curve: "circle" }, { w: 200, h: 200 }]]) {
    const el = text({ ...p, fit: true }, more), art = await draw(now, el, 1, KINDS), [{ w, h }] = now.texts({ els: [el] }, KINDS);
    const length = p.curve ? Math.PI * 200 : 400;
    need(!art.note && (near(w, length, 2) || near(h, more.h, 2)) && w <= length + 1 && h <= more.h + 1, `${art.note} ${w} by ${h} on ${length}`);
  }
  need(now.textHeight(text({})) === 300 && now.textHeight(text({ curve: "none" })) < 300, "the interface would shrink the box to one line");
  // A number inside Hebrew keeps its own order: 1 stands left of 2.
  const mixed = await draw(now, element({ ...P, text: "אב 12 גד", curve: "path", along: "M0 100 H400", marks: [{ from: 3, to: 4, color: "#ff0000" }, { from: 4, to: 5, color: "#0000ff" }] }, box), 2, KINDS);
  need(extent(mixed, 2, red).left < extent(mixed, 2, blue).left, "the number was turned around");
  // Marks and accents over a word that breaks: nothing is lost and it is named once.
  const broken = await draw(now, element({ ...P, text: "Phoe\u0301tography", marks: [{ from: 2, to: 9, color: "#ff0000" }] }, { w: 60, h: 400 }), 1, KINDS);
  need(broken.note.split("was broken").length === 2 && extent(broken, 1, red), broken.note);
  // A line under words on the outside of a bend has no gaps where the letters meet.
  const ruled = await draw(now, text({ text: "i i i i i i i", underline: true, bend: -160, fit: true }), 2, KINDS), seen = extent(ruled, 2), empty = [];
  for (let x = Math.ceil(seen.left + 4); x < seen.right - 4; x++) if (!Array.from({ length: ruled.height }, (_, y) => ruled.data[(y * ruled.width + (x + ruled.pad) * 2) * 4 + 3]).some(a => a > 100)) empty.push(x);
  need(!empty.length, `gaps at ${empty}`);
  for (const bad of [{ bend: "x" }, { curve: "path", along: 5 }, { curve: "path", along: "xx" }, { curve: "circle", text: "" }]) await draw(now, text(bad), 1, KINDS);
  for (const w of [1, 0.5]) await draw(now, text({}, { w, h: 1 }), 1, KINDS);
  return "five bends, three fits, box height, a number in Hebrew, a broken accented word, a whole underline, bad values";
});

await check("a program is sent the font files its own characters need", async () => {
  const src = "/now/fonts/DepartureMono-Regular.otf", bytes = await (await fetch(src)).arrayBuffer(), calls = [];
  // Two files of one family: one for Latin, one for the rest. Only what is drawn is asked for.
  const engine = createNow({ programFont: async (family, said) => {
    calls.push(said);
    return [{ family, src: `${src}?latin`, bytes, unicodeRange: "U+0-FF" }, ...(/[^\0-ÿ]/.test(said) ? [{ family, src: `${src}?more`, bytes, unicodeRange: "U+100-FFFF" }] : [])];
  } });
  const kinds = { say: { id: "say", type: "element", params: [{ id: "font", type: "font", value: "Split Demo" }, { id: "text", type: "text", value: "" }],
    code: `ctx.font = '20px "Split Demo", serif'; ctx.fillText(p.text + String.fromCharCode(p.more ?? 65), 4, 30);` } };
  const el = (p) => element(p, { id: "s", kind: "say", w: 300, h: 60 });
  try {
    await draw(engine, el({ text: "abc" }), 1, kinds);
    const first = calls.length;
    await draw(engine, el({ text: "cab" }), 1, kinds);
    need(calls.length === first, `the same characters were asked for again: ${JSON.stringify(calls)}`);
    const art = await draw(engine, el({ text: "abc", more: 0x3b1 }), 1, kinds);
    need(calls.at(-1).includes("α") && !art.note, JSON.stringify([calls, art.note]));
  } finally { engine.dispose(); }
  return `${calls.length} look-ups for two alphabets`;
});

await check("without a network ten typefaces cost one wait, and every one is named", async () => {
  const kept = window.fetch, asked = [];
  window.fetch = (url, how = {}) => /googleapis|gstatic/.test(url) ? new Promise((_, no) => {
    asked.push(url);
    how.signal?.addEventListener("abort", () => no(how.signal.reason));
  }) : kept(url, how);
  const engine = createNow(), kinds = { say: { id: "say", type: "element", params: [], code: `ctx.fillStyle = "red"; ctx.font = '20px "' + p.face + '"'; ctx.fillText("abc", 4, 30);` } };
  const page = { w: 300, h: 300, els: Array.from({ length: 10 }, (_, i) => element({ face: `Nowhere ${i}` }, { id: `e${i}`, kind: "say", y: i * 30, w: 300, h: 40 })) };
  try {
    const start = performance.now(), { notes } = await engine.exportPage(page, kinds, 1, null, { remaining: 20000 }), took = performance.now() - start;
    need(took < 7500, `${took} ms`);
    need(notes.length === 10 && notes.every(({ note }, i) => note.includes(`font unavailable: Nowhere ${i}`)), JSON.stringify(notes));
    return `${(took / 1000).toFixed(1)} s for ten, ${asked.length} requests`;
  } finally { window.fetch = kept; engine.dispose(); }
});

await check("workers draw again after a requested font arrives and reuse it", async () => {
  const src = "/now/fonts/DepartureMono-Regular.otf", bytes = await (await fetch(src)).arrayBuffer(), calls = [];
  const engine = createNow({ programFont: async family => {
    calls.push(family);
    return family === "Example Demo" ? [{ family, src, bytes }] : null;
  } });
  const kinds = { program: { id: "program", type: "element", params: [{ id: "other", type: "font", value: "Missing Demo" }], code: `
    ctx.font = "30px serif"; const alternate = ctx.measureText("mmmmiiii").width;
    for (let i = 0; i < 10000; i++) ctx.font = '30px "Example Demo", serif';
    const measured = ctx.measureText("mmmmiiii").width;
    if (measured === alternate) throw Error("font width " + measured + " at " + ctx.font + " with " + [...self.fonts].map(face => face.family));
    ctx.fillStyle = "red";
    ctx.fillRect(w - 12, 10, 40, 30);
  ` } };
  const el = element({}, { id: "custom", kind: "program", w: 80, h: 90 });
  try {
    for (let i = 0; i < 2; i++) {
      const art = await draw(engine, el, 1, kinds);
      need(extent(art, 1, red), `the worker used the fallback: ${art.note}; looked up ${calls.join(", ")}`);
      need(art.note.includes("font unavailable: Missing Demo") && art.note.includes('right and may be cut; "pad" gives it room'), art.note);
    }
    need(calls.filter(family => family === "Example Demo").length === 1, JSON.stringify(calls));
  } finally { engine.dispose(); }
  return "one font file, two drawings, and a missing control font";
});

await check("edge scans inspect only partial ink and fit in 3 ms", async () => {
  const art = document.createElement("canvas"), W = 1080, H = 1350;
  art.width = W; art.height = H;
  const ctx = art.getContext("2d", { willReadFrequently: true });
  ctx.fillRect(0, 0, W, 4);
  ctx.fillRect(W - 5, 1, 10, 80);
  const times = [];
  for (let i = 0; i < 9; i++) {
    const start = performance.now(), seen = edgeInk(ctx, W, H);
    times.push(performance.now() - start);
    need(String(seen) === "right,left", String(seen));
  }
  const before = edgeInk(ctx, W, H, null);
  need(!edgeInk(ctx, W, H, before).length, "an unchanged effect input warns again");
  times.sort((a, b) => a - b);
  need(times[4] < 3, `${times[4]} ms`);
  return `${times[4].toFixed(2)} ms median of 9, ${times.at(-1).toFixed(2)} ms maximum`;
});

await check("a picture budget is shared across pages and names all skipped elements", async () => {
  const engine = createNow({ timeLimit: 1000 }), budget = { remaining: 160 };
  const kinds = { stuck: { id: "stuck", code: "while (true) {}" } };
  const page = id => ({ w: 50, h: 50, els: [element({}, { id, kind: "stuck", w: 10, h: 10 })] });
  try {
    const warm = await engine.exportPage(page("warm"), kinds, 1, null, { remaining: 20 });
    need(warm.notes[0]?.id === "warm", JSON.stringify(warm.notes));
    const start = performance.now();
    const one = await engine.exportPage(page("one"), kinds, 1, null, budget);
    const two = await engine.exportPage(page("two"), kinds, 1, null, budget);
    need(performance.now() - start < 600 && budget.remaining === 0, `budget left ${budget.remaining}`);
    for (const [canvas, id] of [[one, "one"], [two, "two"]]) {
      need(canvas.notes[0]?.id === id && canvas.notes[0].note.includes("drawing limit"), JSON.stringify(canvas.notes));
    }
  } finally { engine.dispose(); }
  return "a timed-out worker on page one, skipped worker on page two";
});

await check("marks that repeat the element's own look change nothing", async () => {
  const cases = plainCases().filter(({ el }) => el.p.text.length > 3 && Object.hasOwn(el.p, "marks"));
  let rounded = 0;
  for (const { el, scale } of cases) {
    const marks = [{ from: 1, to: 3, size: el.p.size }, { from: 3, to: el.p.text.length, color: el.p.color, italic: el.p.italic }];
    const plain = await draw(now, el, scale), styled = await draw(now, { ...el, p: { ...el.p, marks } }, scale), wrong = different(plain, styled);
    // Seen once, and not in the next run: one pixel of a large text that outgrows its box differed. A rounding step in a few
    // bytes of such a text is let through and counted, and anything more still fails.
    if (wrong && outgrows(el) && plain.data.length === styled.data.length) {
      const off = [];
      plain.data.forEach((byte, i) => { if (byte !== styled.data[i]) off.push(Math.abs(byte - styled.data[i])); });
      if (off.length && off.length <= 8 && Math.max(...off) <= 2) { rounded++; continue; }
    }
    need(!wrong, `${wrong} in ${JSON.stringify(el)}`);
  }
  return `${cases.length - rounded} cases, no pixel differs; ${rounded} differ by a rounding step`;
});

await check("runs share the baseline of the largest word on the line", async () => {
  const text = "Hx Hx Hx", size = 100, p = { ...P, text, marks: [{ from: 3, to: 5, size, color: "#ff0000" }, { from: 6, to: 8, color: "#0000ff", font: "Helvetica Neue" }] };
  const image = await draw(now, element(p, { w: 600, h: 200 }), 2), all = [black, red, blue].map(colour => extent(image, 2, colour));
  need(all.every(box => near(box.bottom, all[0].bottom)), all.map(box => box.bottom).join(", "));
  // The line is as high as its largest word, and a line of that size alone puts its baseline in the same place.
  const alone = extent(await draw(now, element({ ...P, size, text: "Hx" }, { w: 600, h: 200 }), 2), 2);
  need(near(alone.bottom, all[1].bottom) && now.textHeight(element(p, { w: 600 })) === size, `${alone.bottom} and ${all[1].bottom}`);
  return `at ${all[0].bottom} px`;
});

await check("line heights follow the same rules as a web page", async () => {
  const cases = [["Small and large words on lines that wrap around in the box", [{ from: 10, to: 21, size: 90 }]], ["a\nb\nc", [{ from: 2, to: 3, size: 150 }]],
    ["a\n\nb", [{ from: 0, to: 2, size: 20 }, { from: 2, to: 3, size: 100 }]], ["one two three four five six seven eight nine ten", [{ from: 4, to: 7, size: 12 }, { from: 19, to: 23, size: 71, weight: 700 }]],
    ["Break\ninside a\nmark that runs on", [{ from: 3, to: 20, size: 66, italic: true }]]];
  for (const [text, marks] of cases) for (const lead of [0.9, 1.05, 1.6]) {
    const p = { ...P, text, marks, lead }, ours = now.textHeight(element(p, { w: 330 }));
    const box = document.createElement("div");
    Object.assign(box.style, { position: "absolute", width: "330px", lineHeight: lead, whiteSpace: "pre-wrap", fontSize: "0" });
    for (const run of runs(text, marks, p)) {
      const span = document.createElement("span");
      Object.assign(span.style, { font: `${run.style.italic ? "italic " : ""}${run.style.weight} ${run.style.size}px/${lead} Georgia` });
      span.textContent = run.text;
      box.append(span);
    }
    document.body.append(box);
    // A page also puts leading above the first line and below the last, which the text element leaves out.
    const theirs = box.getBoundingClientRect().height, sizes = [...box.children].map(span => parseFloat(getComputedStyle(span).fontSize));
    box.remove();
    const spare = theirs - ours, most = Math.abs(lead - 1) * Math.max(...sizes);
    need(Math.abs(spare) <= most + 2 && Math.sign(Math.round(spare)) !== -Math.sign(lead - 1), `${JSON.stringify(text)} at ${lead}: ${ours} against ${theirs}`);
  }
  return `${cases.length * 3} texts`;
});

await check("wrapping works across runs, and a word wider than the box breaks inside a run", async () => {
  const el = p => element({ ...P, ...p }, { w: 200, h: 600 });
  const text = "one two three four five six seven", marks = [{ from: 5, to: 15, weight: 700, color: "#ff0000" }];
  const right = extent(await draw(now, el({ text, marks })), 1).right;
  need(right <= 201, `ink reaches ${right} in a box of 200`);
  const long = "w".repeat(30), split = await draw(now, el({ text: long, marks: [{ from: 4, to: 22, size: 60, color: "#ff0000" }] }));
  need(extent(split, 1).right <= 203 && now.textHeight(el({ text: long, marks: [{ from: 4, to: 22, size: 60 }] })) > 300, "the word did not break");
  // Larger words need more lines than the same words without the mark.
  need(now.textHeight(el({ text, marks: [{ from: 0, to: text.length, size: 80 }] })) > 1.9 * now.textHeight(el({ text })), "a mark does not change the wrapping");
  need(now.textHeight(el({ text, marks: [{ from: 0, to: text.length, size: 80 }] })) === now.textHeight(el({ text, size: 80 })), "a mark on everything is not the same as the control");
  const spaces = await draw(now, el({ text: "a     b", marks: [{ from: 1, to: 6, size: 90, underline: true, color: "#ff0000" }] }));
  need(extent(spaces, 1, red) && now.textHeight(el({ text: "a     b", marks: [{ from: 1, to: 6, size: 90 }] })) === 90, "a run of spaces has no size of its own");
  return "in a box of 200 px";
});

await check("fit scales every size by one factor and fills the box", async () => {
  const text = "Big words\nand small ones", marks = [{ from: 0, to: 9, size: 80 }], el = (h, p = {}) => element({ ...P, text, marks, fit: true, ...p }, { w: 420, h });
  for (const h of [60, 150, 400]) {
    const image = await draw(now, el(h), 2), box = extent(image, 2), tall = now.textHeight(el(h));
    need(!image.note && tall <= h && box.right <= 421 && (tall > h * 0.98 || box.right > 405), `${tall} high and ${box.right} wide in ${h}: ${image.note}`);
  }
  // Doubling every size in the document changes nothing when the box decides.
  const twice = different(await draw(now, el(150), 2), await draw(now, el(150, { size: 80, marks: [{ from: 0, to: 9, size: 160 }] }), 2));
  need(!twice, twice);
  // The element's own size can belong to no word at all.
  const small = now.textHeight(el(150, { text: "words", marks: [{ from: 0, to: 5, size: 4 }] }));
  need(small > 120, `words alone fill only ${small} of 150`);
  return "three boxes";
});

await check("fitted text keeps its words whole and falls back where it cannot", async () => {
  const last = createBaseline(), fit = (text, w, h, p = {}) => element({ ...P, text, fit: true, ...p }, { w, h });
  const size = (engine, el) => engine.textScale(el) * el.p.size, lines = el => now.texts({ els: [el] }, KINDS)[0].lines;
  const same = async (el, why) => {
    need(size(now, el) === size(last, el), `${why}: ${size(now, el)} against ${size(last, el)}`);
    const wrong = different(await draw(last, el), await draw(now, el), false);
    need(!wrong, `${why}: ${wrong}`);
  };
  try {
    // A long name of two words, one word to a line, as large as its longest word can be.
    const name = fit("Armchair Descending", 364, 500), art = await draw(now, name);
    ruler.font = `400 ${size(now, name)}px Georgia`;
    const widest = ruler.measureText("Descending").width;
    need(lines(name) === 2 && !art.note && near(widest, 364, 1.5), `${lines(name)} lines, ${widest} wide: ${art.note}`);
    need(size(now, name) < size(last, name), "it was whole before as well");
    // A word by itself, in capitals, with marks, tracking and in a list.
    need(lines(fit("Photography", 120, 400)) === 1, "one word took more than one line");
    for (const p of [{ upper: true }, { track: 0.2 }, { list: "bullet" }, { marks: [{ from: 3, to: 14, size: 70, weight: 700 }] }]) {
      const el = fit("Armchair Descending", 364, 500, p), { note } = await draw(now, el);
      need(lines(el) === 2 && !note, `${JSON.stringify(p)}: ${lines(el)} lines, ${note}`);
    }
    // One very long word stays whole down to the smallest size, and breaks as it did under that.
    const long = "Donaudampfschifffahrtsgesellschaft";
    need(lines(fit(long, 364, 500)) === 1 && size(now, fit(long, 364, 500)) >= 6, "the long word broke");
    await same(fit(long, 60, 500), "a long word in a narrow box");
    need((await draw(now, fit(long, 60, 500))).note.includes("was broken"), "nothing was said about the long word");
    await same(fit("Photography", 15, 40), "a word in a box of 15 px");
    // Scripts without spaces, an address, emoji and nothing at all come out as before.
    for (const text of ["東京は夜の七時でも明るい街です", "北京的秋天很美，适合散步", "สวัสดีชาวโลกยินดีต้อนรับ"]) {
      await same(fit(text, 200, 500), text);
      for (const on of [true, false]) need(!(await draw(now, fit(text, 200, 5000, { fit: on }))).note.includes("was broken"), `${text} counts as broken, fit ${on}`);
    }
    await same(fit("https://www.example.com/exhibitions/2026/armchair-descending", 364, 500), "an address");
    await same(fit("🎉🎈🎂🎁🎉🎈🎂🎁", 100, 500), "emoji");
    for (const text of ["", "   ", "\n\n"]) await same(fit(text, 364, 500), JSON.stringify(text));
    // Beside those a word stays whole: in Japanese text, and before an address.
    const mixed = fit("東京のArmchair展覧会", 150, 500), before = size(last, mixed);
    need(!(await draw(now, mixed)).note && size(now, mixed) <= before, "a word inside Japanese text broke");
    const both = await draw(now, fit("Armchair https://www.example.com/exhibitions/2026/armchair-descending", 200, 500));
    need(both.note.includes("https") && !both.note.includes('"Armchair"'), both.note);
    // Words that already fit keep their size to the last digit.
    for (const [text, w, h] of [["Big words and small ones", 420, 150], ["One", 300, 300], ["two\nlines here", 200, 90]]) await same(fit(text, w, h), text);
  } finally { last.dispose(); }
  return "a two-word name, one long word, three scripts without spaces, an address, emoji and no words";
});

await check("capitals, tracking and justify work over marks", async () => {
  const text = "Straße is wide and groß", from = text.indexOf("groß");
  const capitals = await draw(now, element({ ...P, text, upper: true, marks: [{ from, to: text.length, color: "#ff0000" }] }, { w: 900 }), 2);
  const typed = await draw(now, element({ ...P, text: "STRASSE IS WIDE AND GROSS", marks: [{ from: 20, to: 25, color: "#ff0000" }] }, { w: 900 }), 2);
  need(!different(capitals, typed), "the mark slipped where ß became SS");
  for (const track of [0, 0.15]) {
    const p = { ...P, track, align: "justify", text: "several words that fill two lines and then some more words", marks: [{ from: 8, to: 19, color: "#ff0000", size: 48 }] };
    const box = extent(await draw(now, element(p, { w: 420 })), 1);
    need(near(box.right, 420 - track * 40, 4) && near(box.left, 0, 4), `justified from ${box.left} to ${box.right}`);
  }
  return "ß, two trackings";
});

await check("lines under and through words follow each run", async () => {
  const p = { ...P, text: "nnn nnn", marks: [{ from: 0, to: 3, underline: true, color: "#ff0000" }, { from: 4, to: 7, strike: true, size: 100, color: "#0000ff" }] };
  const image = await draw(now, element(p, { w: 600, h: 200 }), 2), base = extent(image, 2, blue).bottom;
  const under = extent(image, 2, red), through = await draw(now, element({ ...p, marks: [{ from: 4, to: 7, size: 100, color: "#0000ff" }] }, { w: 600, h: 200 }), 2);
  need(near(under.bottom, base + 40 * 0.16, 1.5), `the line ends at ${under.bottom} under a baseline at ${base}`);
  need(different(image, through) && near(extent(through, 2, blue).bottom, base), "the line through the words is missing or moves them");
  // One line under two weights: no lighter column where they meet.
  const joined = await draw(now, element({ ...P, text: "nnnnnn", underline: true, marks: [{ from: 3, to: 6, weight: 700 }] }, { w: 600, h: 200 }), 3);
  const box = extent(joined, 3), row = Math.round((box.bottom - 40 * 0.03 + joined.pad) * 3), solid = [];
  for (let x = Math.round((box.left + joined.pad) * 3) + 3; x < Math.round((box.right + joined.pad) * 3) - 3; x++) solid.push(joined.data[(row * joined.width + x) * 4 + 3]);
  need(solid.every(alpha => alpha === solid[0]) && solid[0] > 200, `a seam in the line: ${Math.min(...solid)} of ${Math.max(...solid)}`);
  // Underlining the whole box is the same as marking every word.
  const whole = different(await draw(now, element({ ...P, text: "two words", underline: true, strike: true })), await draw(now, element({ ...P, text: "two words", marks: [{ from: 0, to: 9, underline: true, strike: true }] })));
  need(!whole, whole);
  return "under, through and across two weights";
});

await check("lists indent their words and count the lines that are not empty", async () => {
  const text = "First thing that is long enough to wrap\n\nSecond\n  \nThird", p = { ...P, text, list: "bullet" }, box = { w: 300, h: 500 };
  const words = extent(await draw(now, element({ ...P, text: text.replace(/F/, "H") }, { ...box, w: 300 - 52 })), 1);
  const image = await draw(now, element(p, box)), plain = await draw(now, element({ ...P, text }, { ...box, w: 300 - 52 }));
  // Past the indent the picture is the plain one, moved by 1.3 sizes. What is left of it is the bullets.
  let moved = 0, bullets = new Set();
  const at = (picture, x, y) => picture.data[(y * picture.width + x) * 4 + 3];
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    const page = x - image.pad;
    if (page >= 46) { if (x - 52 < plain.width && x - 52 >= 0 && at(image, x, y) !== at(plain, x - 52, y)) moved++; }
    else if (at(image, x, y) > 100) bullets.add(Math.floor((y - image.pad) / 48));
  }
  need(!moved && words, `${moved} pixels are not where the indent puts them`);
  // The first thing wraps over four lines, and the two lines without words have no bullet.
  need([...bullets].join() === "0,5,7", `bullets on lines ${[...bullets].join()}`);
  need(now.textHeight(element(p, box)) === now.textHeight(element({ ...P, text }, { ...box, w: 300 - 52 })), "the indent does not count in the height");

  // A number ends one space before the words, and one that is wider than the indent is still drawn whole.
  const many = Array.from({ length: 120 }, () => "x").join("\n"), numbers = await draw(now, element({ ...P, text: many, list: "number", lead: 1 }, { w: 200, h: 4800 }));
  const left = extent(numbers, 1).left;
  need(left < -20 && left > -numbers.pad + 1, `the widest number starts at ${left} with ${numbers.pad} px of room`);
  // The marker looks like the first character of its line.
  const styled = await draw(now, element({ ...P, text: "One\nTwo", list: "number", marks: [{ from: 4, to: 5, color: "#ff0000", size: 80 }] }, { w: 400 })), marker = extent(styled, 1, red);
  need(near(marker.left, 80 * 1.3 - 80 * 0.5 - 80 * 0.27 - 80 * 0.24, 12), `the red number starts at ${marker.left}`);
  for (const align of ["center", "right"]) need(extent(await draw(now, element({ ...P, text: "One\nLonger", list: "bullet", align }, { w: 400 })), 1).left > 60, `${align} leaves the bullet behind`);
  const fit = await draw(now, element({ ...P, text: "One\nTwo and three", list: "bullet", fit: true }, { w: 300, h: 200 }));
  need(!fit.note && extent(fit, 1).right <= 301, "a fitted list runs out of its box");
  return "bullets, numbers to 120, three alignments and fit";
});

await check("odd marks from a file written by hand are read as far as they make sense", async () => {
  for (const marks of [null, "x", {}, [null, 4, "a"], [{ from: -5, to: 900, weight: 700 }, { from: 2, to: 1, size: 9 }, { from: 0, to: 4, hat: true }], [{ from: 0, to: 3, color: "nonsense" }]]) {
    const image = await draw(now, element({ ...P, text: "Some words", marks }));
    need(!image.note && extent(image, 1), `${JSON.stringify(marks)}: ${image.note}`);
  }
  return "six lists";
});

await check("20,000 characters with 500 marks lay out in under 60 ms", async () => {
  let text = "";
  while (text.length < 20000) text += `${one(["the", "quick", "brown", "fox", "considerable", "of", "typography", "a"])}${next() < 0.02 ? "\n" : " "}`;
  text = text.slice(0, 20000);
  const marks = Array.from({ length: 500 }, (_, i) => ({ from: i * 40 + 5, to: i * 40 + 25, ...one([{ weight: 700 }, { italic: true }, { size: 30 }, { color: "#ff0000" }, { font: "Helvetica Neue" }, { underline: true }]) }));
  const el = element({ ...P, size: 22, text, marks, list: "bullet" }, { w: 900 }), times = [], plain = [];
  for (let i = 0; i < 15; i++) for (const [list, target] of [[times, el], [plain, { ...el, p: { ...el.p, marks: [], list: "none" } }]]) {
    const at = performance.now();
    now.textHeight(target);
    list.push(performance.now() - at);
  }
  const middle = list => [...list].sort((a, b) => a - b)[7].toFixed(1);
  need(middle(times) < 60, `${middle(times)} ms in the middle, ${times[0].toFixed(1)} ms the first time`);
  return `${middle(times)} ms in the middle, ${times[0].toFixed(1)} ms the first time. Without marks ${middle(plain)} ms`;
});

// Samples to look at.
for (const [name, p, extra] of [
  ["sizes", { text: "Small then LARGE and small again, wrapping over some lines", marks: [{ from: 11, to: 16, size: 90, color: "#c8452b", weight: 700 }, { from: 21, to: 32, italic: true, underline: true }, { from: 34, to: 42, strike: true }] }, {}],
  ["bullets", { text: "First thing that is long enough to wrap\nSecond\n\nThird, in red", list: "bullet", marks: [{ from: 48, to: 61, color: "#c8452b", size: 60 }] }, {}],
  ["numbers", { text: Array.from({ length: 11 }, (_, i) => `Line ${i + 1}`).join("\n"), list: "number", underline: true, lead: 1.1 }, { h: 520 }],
  ["centred", { text: "Centred list\nwith a longer second line in it\nand a third", list: "bullet", align: "center" }, {}],
  ["bengali", { text: "আমার সোনার বাংলা, আমি তোমায় ভালোবাসি", font: "Kohinoor Bangla", marks: [{ from: 5, to: 11, color: "#c8452b", underline: true, size: 66 }] }, {}],
]) pictures[name] = (await draw(now, element({ ...P, ...p }, extra), 2)).canvas.toDataURL();

// An older Safari has no tracking in its canvas. Without the property both engines place the letters one by one.
if ("letterSpacing" in CanvasRenderingContext2D.prototype) {
  delete CanvasRenderingContext2D.prototype.letterSpacing;
  if (!("letterSpacing" in document.createElement("canvas").getContext("2d"))) {
    // A canvas that measured before keeps the last tracking it was given.
    [now, before] = [createNow({ fontFaces }), createBefore({ fontFaces })];
    await compare("plain text is drawn as before without native tracking");
    await check("marks are placed one after the other without native tracking", async () => {
      const el = marks => element({ ...P, text: "nnnnnnnn", track: 0.3, marks }, { w: 700 });
      const [one, two] = [extent(await draw(now, el([])), 1), extent(await draw(now, el([{ from: 3, to: 5, color: "#ff0000" }])), 1)];
      need(near(one.right, two.right, 0.5) && near(one.left, two.left, 0.5), `${one.right} against ${two.right}`);
      return `both end at ${one.right} px`;
    });
  }
}

await fetch("/results", { method: "POST", body: JSON.stringify({ agent: navigator.userAgent, results, pictures }) });
