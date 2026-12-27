/* Tests the renderer's pure helpers and generated worker protocol. test/index.js loads this suite. */
import assert from "node:assert/strict";
import test from "node:test";
import { createContext, Script } from "node:vm";
import { blurPixels, buildWorkerSource, covers, createEngine, fitText, parseColor, seededNoise, wrapText } from "../web/engine.js";
import { KINDS } from "../web/kinds.js";

test("word wrapping respects hard breaks and splits oversized words by code point", () => {
  const lines = wrapText("one two\n\nabcdef 😃😃", 4, text => [...text].length);
  assert.deepEqual(lines.map(line => [line.text, line.width, line.last]), [
    ["one", 3, false], ["two", 3, true], ["", 0, true], ["abcd", 4, false], ["ef", 2, false], ["😃😃", 2, true],
  ]);
  assert.equal(wrapText("W", 0, text => text.length)[0].width, 1);
});

test("wrapping measures each pen's words together and breaks across pens", () => {
  // Every second letter is drawn by another pen, which is twice as wide.
  const wide = { by: 2 }, narrow = { by: 1 }, seen = [];
  const measure = (text, pen) => { seen.push(text); return [...text].length * pen.by; };
  const cut = marks => (from, to) => marks.map(([a, b, pen]) => ({ pen, from: Math.max(a, from), to: Math.min(b, to) }))
    .filter(piece => piece.from < piece.to).map(({ pen, from, to }) => ({ pen, text: text.slice(from, to) }));
  let text = "one two three";
  const read = lines => lines.map(line => [line.parts.map(part => part.text), line.width]);
  assert.deepEqual(read(wrapText(text, 100, measure, cut([[0, 13, narrow]]))), [[["one two three"], 13]]);
  assert.deepEqual(read(wrapText(text, 100, measure, cut([[0, 4, narrow], [4, 7, wide], [7, 13, narrow]]))), [[["one ", "two", " three"], 16]]);
  assert.ok(seen.includes("one two three") && seen.includes(" three"));
  // The wide word no longer fits beside the first. A mark that ends inside a word does not break it.
  assert.deepEqual(read(wrapText(text, 9, measure, cut([[0, 4, narrow], [4, 7, wide], [7, 13, narrow]]))), [[["one"], 3], [["two"], 6], [["three"], 5]]);
  assert.deepEqual(read(wrapText(text, 9, measure, cut([[0, 5, narrow], [5, 13, narrow]]))), [[["one two"], 7], [["three"], 5]]);
  // Only a word that is wider than the box breaks, and there between any two letters.
  text = "abcdef";
  assert.deepEqual(read(wrapText(text, 4, measure, cut([[0, 3, narrow], [3, 6, wide]]))), [[["abc"], 3], [["de"], 4], [["f"], 2]]);
});

// A canvas that writes down what is drawn on it. A letter is half as wide as its size, and its baseline lies at 0.8 of it.
function drawings() {
  const calls = [], context = () => {
    const ctx = { font: "", letterSpacing: "0px", fillStyle: "", save() {}, restore() {}, setTransform() {}, drawImage() {},
      measureText(text) {
        const size = Number(/([\d.]+)px/.exec(ctx.font)[1]);
        return { width: [...text].length * (size / 2 + parseFloat(ctx.letterSpacing)), fontBoundingBoxAscent: size * 0.8, fontBoundingBoxDescent: size * 0.2, actualBoundingBoxAscent: size / 2 };
      },
      fillText(text, x, y) { calls.push({ text, x, y, font: ctx.font, color: ctx.fillStyle }); },
      fillRect(x, y, w, h) { calls.push({ x, y, w, h, color: ctx.fillStyle }); } };
    return ctx;
  };
  return { calls, surface: () => ({ getContext: context }) };
}

test("styled text is drawn run by run on one baseline, with lists and lines", async t => {
  const { calls, surface } = drawings(), old = [globalThis.document, globalThis.createImageBitmap];
  globalThis.document = { createElement: surface, fonts: { add() {} } };
  globalThis.createImageBitmap = async () => ({ close() {} });
  t.after(() => { [globalThis.document, globalThis.createImageBitmap] = old; });
  const engine = createEngine(), el = (p, w = 1000) => ({ id: "t", kind: "text", x: 0, y: 0, w, h: 100, p: { size: 20, lead: 1.5, font: "Face", color: "#111111", ...p } });
  const draw = async (p, w) => { calls.length = 0; const { pad, note } = await engine.render(el(p, w), {}); return { pad, note, text: calls.filter(call => call.text), rects: calls.filter(call => !call.text) }; };
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} against ${expected}`);

  // Text without styles is one string to a line, as before.
  const plain = await draw({ text: "one two\nthree" });
  assert.deepEqual(plain.text.map(({ text, x, font, color }) => [text, x, font, color]), [["one two", 0, 'normal 400 20px "Face", sans-serif', "#111111"], ["three", 0, 'normal 400 20px "Face", sans-serif', "#111111"]]);
  near(plain.text[1].y - plain.text[0].y, 30);
  assert.equal(engine.textHeight(el({ text: "one two\nthree" })), 50);

  const styled = await draw({ text: "one two\nthree", marks: [{ from: 4, to: 7, size: 60, weight: 700, color: "#ff0000", underline: true }] });
  assert.deepEqual(styled.text.map(({ text, x, font, color }) => [text, x, font, color]), [["one ", 0, 'normal 400 20px "Face", sans-serif', "#111111"],
    ["two", 40, 'normal 700 60px "Face", sans-serif', "#ff0000"], ["three", 0, 'normal 400 20px "Face", sans-serif', "#111111"]]);
  // One baseline for the line, at 0.8 of its largest size, and half of each line's leading down to the next.
  near(styled.text[0].y, 48);
  near(styled.text[1].y, 48);
  near(styled.text[2].y, (60 * 1.5) / 2 + 30 + (20 * 1.5) / 2 - 10 + 16);
  near(engine.textHeight(el({ text: "one two\nthree", marks: [{ from: 4, to: 7, size: 60 }] })), styled.text[2].y + 4);
  const [under] = styled.rects;
  assert.deepEqual([styled.rects.length, under.x, under.w, under.color], [1, 40, 90, "#ff0000"]);
  assert.ok(under.y > 48 && under.h > 0 && under.h < 60 * 0.1);
  assert.equal(styled.pad, 21);
  assert.deepEqual([plain.note, styled.note], ["", ""]);

  // Numbers count the lines that have words and end one space before them. Wrapped lines start where the words do.
  const list = await draw({ text: "one two\n\n \nsix", list: "number" }, 60);
  assert.deepEqual(list.text.map(({ text, x }) => [text, x]), [["1.", 26 - 30], ["one", 26], ["two", 26], ["2.", 26 - 30], ["six", 26]]);
  assert.deepEqual(list.text.map(({ y }) => y), [16, 16, 46, 136, 136]);
  assert.ok(list.pad >= 20 * 0.35 + 4, "a number that reaches out of the box is cut off");
  // The marker looks like the first letter of its line, and so does the room it takes.
  const large = await draw({ text: "one", list: "number", marks: [{ from: 0, to: 1, color: "#ff0000", size: 40 }] });
  assert.deepEqual(large.text.map(({ text, x, color }) => [text, x, color]), [["1.", 52 - 60, "#ff0000"], ["o", 52, "#ff0000"], ["ne", 72, "#111111"]]);
  const bullets = await draw({ text: "one\ntwo", list: "bullet", underline: true, strike: true });
  assert.deepEqual(bullets.text.map(({ text, x }) => [text, x]), [["•", 0], ["one", 26], ["•", 0], ["two", 26]]);
  assert.deepEqual(bullets.rects.map(({ x, w }) => [x, w]), Array(4).fill([26, 30]), "the lines run under and through the words alone");
  engine.dispose();
});

test("a crop is drawn at the scale asked for, and every visible text is measured", async t => {
  const old = globalThis.document, moves = [], ctx = { save() {}, restore() {}, setTransform() {}, drawImage() {}, fillRect() {}, scale: k => moves.push(["scale", k]), translate: (x, y) => moves.push(["move", x, y]),
    measureText: text => ({ width: text.length * 10, fontBoundingBoxAscent: 16, fontBoundingBoxDescent: 4, actualBoundingBoxAscent: 14 }) };
  globalThis.document = { createElement: () => ({ getContext: () => ctx }), fonts: { add() {} } };
  t.after(() => { globalThis.document = old; });
  const engine = createEngine(), text = (id, words, more) => ({ id, kind: "text", x: 0, y: 0, w: 60, h: 20, r: 0, o: 1, fx: [], p: { text: words, size: 20, lead: 1, font: "Face" }, ...more });
  const page = { id: "p", w: 1000, h: 500, bg: "none", els: [] };
  const part = await engine.exportPage(page, KINDS, 4, { x: 100, y: 50, w: 200, h: 100 });
  assert.deepEqual([part.width, part.height], [800, 400]);
  assert.deepEqual(moves, [["scale", 4], ["move", -100, -50]]);
  const read = engine.texts({ ...page, els: [text("one", "one two three"), text("hidden", "x", { hide: true }), { ...text("box", ""), kind: "shape" }] }, KINDS);
  assert.deepEqual(read.map(({ id, lines, w }) => [id, lines, w]), [["one", 3, 50]]);
  assert.ok(read[0].h >= 60);
  engine.dispose();
});

test("fit search returns the largest fitting size within its precision", () => {
  const size = fitText(100, size => size <= 23.4);
  assert.ok(size <= 23.4 && size > 23.3999);
  assert.equal(fitText(20, () => true), 20);
  assert.equal(fitText(20, () => false), 0);
});

test("seeded random values and continuous noise are stable", () => {
  const a = seededNoise(42);
  const b = seededNoise(42);
  const c = seededNoise("different");
  const random = Array.from({ length: 10 }, a.rnd);
  assert.deepEqual(random, Array.from({ length: 10 }, b.rnd));
  assert.notDeepEqual(random, Array.from({ length: 10 }, c.rnd));
  for (let i = -15; i <= 15; i++) {
    const value = a.noise(i / 5, i / 11, 2);
    assert.equal(value, b.noise(i / 5, i / 11, 2));
    assert.ok(value >= -1 && value <= 1);
  }
  assert.notEqual(a.noise(1, 2), c.noise(1, 2));
  assert.ok(Math.abs(a.noise(0.9999, 2) - a.noise(1.0001, 2)) < 0.001);
});

test("colors parse to sRGB bytes and a unit alpha", () => {
  assert.deepEqual(parseColor("#f80"), [255, 136, 0, 1]);
  assert.deepEqual(parseColor("#3456"), [51, 68, 85, 102 / 255]);
  assert.deepEqual(parseColor("#12345699"), [18, 52, 86, 153 / 255]);
  assert.deepEqual(parseColor("RGB(100% 50% 0% / 25%)"), [255, 128, 0, 0.25]);
  assert.deepEqual(parseColor("rgba(270, -4, 0, .5)"), [255, 0, 0, 0.5]);
  assert.deepEqual(parseColor("hsl(.5turn 100% 50%)"), [0, 255, 255, 1]);
  assert.deepEqual(parseColor("transparent"), [0, 0, 0, 0]);
  assert.equal(parseColor("invalid"), null);
});

test("blur spreads a white pixel symmetrically and preserves alpha within byte rounding", () => {
  const size = 61;
  const center = 30;
  const data = new Uint8ClampedArray(size * size * 4);
  data.set([255, 255, 255, 255], (center * size + center) * 4);
  blurPixels(data, size, size, 4);

  // A direct convolution of the radius-4 boxes measures the mass lost to 8-bit rounding.
  const box = [7, 16, 16, 16, 16, 16, 16, 16, 7].map(weight => weight / 126);
  let kernel = [1];
  for (let pass = 0; pass < 3; pass++) {
    const next = new Float64Array(kernel.length + box.length - 1);
    kernel.forEach((value, i) => box.forEach((weight, j) => { next[i + j] += value * weight; }));
    kernel = next;
  }
  const rounded = new Uint8ClampedArray(Array.from(kernel).flatMap(y => Array.from(kernel, x => 255 * x * y)));
  const roundingLoss = 255 - rounded.reduce((sum, alpha) => sum + alpha, 0);

  // Check both reflections and straight RGB at every visible pixel, including low-alpha tails.
  const alphaAt = (x, y) => data[(y * size + x) * 4 + 3];
  let totalAlpha = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const alpha = alphaAt(x, y);
      totalAlpha += alpha;
      assert.ok(Math.abs(alpha - alphaAt(size - 1 - x, y)) <= 1);
      assert.ok(Math.abs(alpha - alphaAt(x, size - 1 - y)) <= 1);
      if (!alpha) continue;
      const offset = (y * size + x) * 4;
      assert.ok(data.slice(offset, offset + 3).every(channel => channel >= 253));
    }
  }
  assert.ok(alphaAt(center + 1, center) > 0);
  assert.ok(Math.abs(totalAlpha + roundingLoss - 255) <= 255 * 0.03);
});

test("blur keeps softened red edges red beside transparent black and at the bitmap boundary", () => {
  const size = 61;
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < 31; y++) {
    for (let x = 0; x < 31; x++) data.set([255, 0, 0, 255], (y * size + x) * 4);
  }

  // A half-pixel radius spreads some red past the square's edge as well.
  const fractional = data.slice();
  blurPixels(fractional, size, size, 0.5);
  assert.ok(fractional[(15 * size + 31) * 4 + 3] > 0);

  // Check the solid center, both sides of the square's right edge and the left bitmap boundary.
  blurPixels(data, size, size, 4);
  const at = x => data.slice((15 * size + x) * 4, (15 * size + x) * 4 + 4);
  assert.deepEqual([...at(15)], [255, 0, 0, 255]);
  for (const x of [0, 30, 31]) {
    const [red, green, blue, alpha] = at(x);
    assert.ok(alpha > 0 && alpha < 255);
    assert.ok(red >= 253 && green <= 2 && blue <= 2);
  }
});

test("zero, negative and nonfinite blur radii preserve all bytes", () => {
  // Include nonzero RGB under zero alpha to catch any unnecessary pixel conversion.
  const original = new Uint8ClampedArray([12, 34, 56, 0, 78, 90, 123, 128]);
  for (const radius of [0, -4, NaN, Infinity]) {
    const data = original.slice();
    blurPixels(data, 2, 1, radius);
    assert.deepEqual(data, original);
  }
});

test("a word counts as broken only where something that belongs together is torn apart", () => {
  const broken = (text, width) => { const found = new Set(); wrapText(text, width, part => [...part].length, undefined, found); return [...found]; };
  assert.deepEqual(broken("Armchair Descending", 5), ["Armchair", "Descending"]);
  assert.deepEqual(broken("Armchair Descending", 10), []);
  // Every broken word once. The engine reports three of them.
  assert.deepEqual(broken("aaa bbb aaa ccc ddd", 2), ["aaa", "bbb", "ccc", "ddd"]);
  // Chinese, Japanese and Thai end a line after any letter. A Latin word among them is still a word.
  for (const text of ["東京は夜の七時、でも", "สวัสดีชาวโลก", "北京！！！北京"]) assert.deepEqual(broken(text, 3), [], text);
  assert.deepEqual(broken("東京Armchair展", 4), ["東京Armchair展"]);
  assert.deepEqual(broken("東京展Arm展", 3), []);
  // Between two emoji nothing is broken. Inside a family there is.
  assert.deepEqual(broken("🎉🎈🎂🎁", 2), []);
  assert.deepEqual(broken("👩‍👩‍👧", 2), ["👩‍👩‍👧"]);
  assert.deepEqual(broken("", 2), []);
  assert.deepEqual(broken(" \n ", 0), []);
  // One letter cannot be broken, however narrow the line is.
  assert.deepEqual(broken("W", 0), []);
});

test("a font file is taken when its range holds one of the characters", () => {
  assert.ok(covers("U+0000-00FF, U+0131", "a"));
  assert.ok(covers("U+0000-00FF, U+0131", "東ı"));
  assert.ok(!covers("U+0000-00FF, U+0131", "東京"));
  assert.ok(covers("U+4??, U+1F3??", "🎉"));
  assert.ok(!covers("U+4??", "a") && covers("U+4??", "ж"));
  // A face without a range holds everything the family has.
  assert.ok(covers(undefined, "東") && covers("", ""));
  assert.ok(!covers("U+0-FF", ""));
});

// Use a canvas stand-in to exercise transfers, pixel I/O and program line numbers without starting a browser.
function runWorker(code) {
  const sent = [];
  const fontLoads = [];
  class Surface {
    constructor(w, h) {
      this.bitmap = { w, h, painted: false, data: new Uint8ClampedArray(w * h * 4) };
      this.context = {
        setTransform() {},
        // Carry a pixel snapshot through the worker input and checkpoint canvases.
        drawImage: image => {
          const source = image.bitmap ?? image;
          this.bitmap.painted = source.painted;
          this.bitmap.data.set(source.data);
        },
        fillRect: () => { this.bitmap.painted = true; },
        getImageData: () => ({ width: w, height: h, data: this.bitmap.data.slice() }),
        putImageData: image => { this.bitmap.data.set(image.data); this.bitmap.painted = true; },
      };
    }
    getContext() { return this.context; }
    transferToImageBitmap() { return this.bitmap; }
  }
  const sandbox = createContext({
    OffscreenCanvas: Surface,
    performance: { now: () => 50 },
    postMessage: data => sent.push(data),
    fonts: { add: face => fontLoads.push(face.family) },
    FontFace: class {
      constructor(family) { this.family = family; }
      async load() { assert.equal(typeof sandbox.fetch, "function"); return this; }
    },
  });
  sandbox.self = sandbox;
  for (const key of ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "importScripts", "indexedDB", "caches"]) {
    sandbox[key] = () => { throw new Error("unexpected API access"); };
  }
  new Script(buildWorkerSource(code), { filename: "worker.js" }).runInContext(sandbox);
  const data = { w: 3, h: 5, W: 14, H: 18, scale: 2, pad: 2, p: { seed: 7 },
    fontFaces: [{ family: "Demo", src: "sample.woff" }] };
  return { sandbox, sent, fontLoads, data };
}

test("generated source runs async code, preserves paint, and disables the listed worker APIs", async () => {
  const code = `await Promise.resolve();
if ([fetch, XMLHttpRequest, WebSocket, EventSource, importScripts, indexedDB, caches].some(Boolean)) throw Error("API exposed");
if (u.W !== 14 || u.H !== 18 || u.scale !== 2 || u.pad !== 2 || w !== 3 || h !== 5) throw Error("bad geometry");
if (u.mix("#000", "#fff", 0.5) !== "rgba(127.5, 127.5, 127.5, 1)") throw Error("bad color");
ctx.fillRect(0, 0, w, h);`;
  const source = buildWorkerSource(code);
  assert.ok(source.includes(code));
  assert.doesNotMatch(source, /\beval\s*\(|new Function/);
  const { sandbox, data, sent, fontLoads } = runWorker(code);
  await sandbox.onmessage({ data });
  await sandbox.onmessage({ data });
  assert.deepEqual(fontLoads, ["Demo"]);
  assert.equal(sent[0].checkpoint.painted, true);
  assert.equal(sent[1].bitmap.painted, true);
  assert.equal(sent[1].note, "");
  assert.equal(sent[3].note, "");
});

test("generated Blur effect uses u.blur in page pixels on a canvas without filter", async () => {
  const code = `if ("filter" in ctx) throw Error("expected a canvas without filter");\n${KINDS.blur.code}`;
  const { sandbox, data, sent } = runWorker(code);
  data.p.amount = 1;
  const input = new Uint8ClampedArray(data.W * data.H * 4);
  input.set([255, 255, 255, 255], (9 * data.W + 7) * 4);
  data.input = { data: input, painted: true, close() {} };

  // Compare the transferred pixels and the paint checkpoint with a device-pixel blur at scale 2.
  await sandbox.onmessage({ data });
  const expected = input.slice();
  blurPixels(expected, data.W, data.H, 2);
  assert.notDeepEqual(expected, input);
  assert.equal(sent.at(-1).note, "");
  assert.deepEqual(sent[0].checkpoint.data, expected);
  assert.deepEqual(sent.at(-1).bitmap.data, expected);
});

test("syntax errors fail parsing and runtime errors keep pixels with the program line", async () => {
  assert.throws(() => new Script(buildWorkerSource("const x = ;")), SyntaxError);
  const { sandbox, data, sent } = runWorker("ctx.fillRect(0, 0, 1, 1);\nthrow Error('broken');");
  await sandbox.onmessage({ data });
  assert.equal(sent.at(-1).note, "broken (line 2)");
  assert.equal(sent.at(-1).bitmap.painted, true);
});

// Run one shipped effect over plain pixels, with the same names in reach that the worker gives it.
const AsyncFunction = (async () => {}).constructor;
async function affect(id, p, image) {
  const start = Object.fromEntries(KINDS[id].params.map(param => [param.id, param.value]));
  const out = { ...image, data: image.data.slice(), puts: 0 };
  const u = { clamp: (value, low, high) => Math.max(low, Math.min(high, value)), pixels: () => ({ ...image, data: image.data.slice() }),
    put: now => { out.data = now.data; out.puts++; } };
  await new AsyncFunction("ctx", "w", "h", "p", "u", `"use strict";${KINDS[id].code}`)({}, image.width, image.height, { ...start, ...p }, u);
  return out;
}

// Every channel value, some of it see-through, and noise in the colour of the pixels that are fully transparent.
function noisy(width, height, seed) {
  const { rnd } = seededNoise(seed), data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i++) data[i] = Math.floor(rnd() * 256);
  for (let i = 3; i < data.length; i += 4) if (rnd() < 0.6) data[i] = rnd() < 0.5 ? 0 : 255;
  return { width, height, data };
}

test("Flip and Adjust lead the effects", () => {
  assert.deepEqual(Object.values(KINDS).filter(kind => kind.type === "effect").slice(0, 2).map(kind => [kind.id, kind.name]), [["flip", "Flip"], ["adjust", "Adjust"]]);
  assert.deepEqual(KINDS.flip.params.map(param => [param.id, param.value]), [["across", true], ["down", false]]);
  assert.deepEqual(KINDS.adjust.params.map(param => [param.id, param.label, param.value, param.min, param.max, param.step]), [
    ["light", "Brightness", 0, -1, 1, 0.01], ["contrast", "Contrast", 0, -1, 1, 0.01], ["colour", "Saturation", 0, -1, 1, 0.01],
    ["warm", "Warmth", 0, -1, 1, 0.01], ["fade", "Fade", 0, 0, 1, 0.01]]);
});

test("Flip mirrors every pixel of the bitmap, and twice brings it back", async () => {
  // Odd and even sides, because the middle row and column have no partner.
  for (const [width, height] of [[7, 5], [8, 6], [1, 9]]) {
    const image = noisy(width, height, width), at = (from, x, y) => [...from.data.slice((y * width + x) * 4, (y * width + x) * 4 + 4)];
    for (const [across, down] of [[true, false], [false, true], [true, true]]) {
      const now = await affect("flip", { across, down }, image);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        assert.deepEqual(at(now, x, y), at(image, across ? width - 1 - x : x, down ? height - 1 - y : y));
      }
      assert.deepEqual((await affect("flip", { across, down }, { ...image, data: now.data })).data, image.data);
    }
    assert.equal((await affect("flip", { across: false }, image)).puts, 0);
  }
});

test("Adjust leaves pixels alone at zero and never touches how see-through they are", async () => {
  const image = noisy(64, 48, 3);
  assert.equal((await affect("adjust", {}, image)).puts, 0);
  for (const p of [{ light: 0.7 }, { contrast: -0.6 }, { colour: 1 }, { warm: -1 }, { fade: 1 }, { light: -1, contrast: 1, colour: -0.3, warm: 0.4, fade: 0.2 }]) {
    const now = await affect("adjust", p, image);
    assert.ok(now.data.every((value, i) => i % 4 !== 3 || value === image.data[i]), "alpha changed");
    assert.ok(now.data.every((value, i) => image.data[i - i % 4 + 3] || value === image.data[i]), "a transparent pixel changed");
    assert.notDeepEqual(now.data, image.data);
  }
  // A control that is almost off changes a pixel by a level or two at most, so a slider starts without a jump.
  for (const id of ["light", "contrast", "colour", "warm", "fade"]) {
    const now = await affect("adjust", { [id]: 0.01 }, image);
    assert.ok(now.data.every((value, i) => Math.abs(value - image.data[i]) <= 4), `${id} jumps`);
  }
});

test("Adjust turns each control the way its name says", async () => {
  const one = async (p, ...rgb) => [...(await affect("adjust", p, { width: 1, height: 1, data: new Uint8ClampedArray([...rgb, 255]) })).data.slice(0, 3)];
  assert.deepEqual(await one({ light: -1 }, 200, 120, 40), [0, 0, 0]);
  assert.deepEqual(await one({ light: 0.5 }, 100, 120, 40), [150, 180, 60]);
  assert.deepEqual(await one({ contrast: 1 }, 100, 200, 128), [72, 255, 128]);
  assert.deepEqual(await one({ contrast: -1 }, 0, 255, 60), [128, 128, 128]);
  assert.deepEqual(await one({ fade: 1 }, 0, 255, 100), [128, 255, 178]);
  const [red, , blue] = await one({ warm: 1 }, 120, 120, 120), [cool, , sky] = await one({ warm: -1 }, 120, 120, 120);
  assert.ok(red > 120 && blue < 120 && cool < 120 && sky > 120);
  // Without colour every pixel is grey, whatever the warmth.
  const image = noisy(64, 48, 5);
  for (const warm of [0, 1]) {
    const { data } = await affect("adjust", { colour: -1, warm }, image);
    for (let i = 0; i < data.length; i += 4) if (data[i + 3]) assert.ok(data[i] === data[i + 1] && data[i] === data[i + 2]);
  }
});

test("Adjust covers a 1080 by 1350 bitmap within its time", async t => {
  const image = noisy(1080, 1350, 9), times = [];
  image.data.forEach((value, i) => { if (i % 4 === 3) image.data[i] = 255; });
  for (let i = 0; i < 9; i++) {
    const at = performance.now();
    await affect("adjust", { light: 0.2, contrast: 0.3, colour: 0.4, warm: 0.2, fade: 0.1 }, image);
    times.push(performance.now() - at);
  }
  times.sort((a, b) => a - b);
  t.diagnostic(`Adjust, 1080 by 1350: ${times[0].toFixed(1)} ms at best, ${times[4].toFixed(1)} ms in the middle, ${times[8].toFixed(1)} ms at worst`);
  // Other programs can only make a run slower, so the best of nine says how fast the effect is.
  assert.ok(times[0] < 60, `${times[0]} ms`);
});

// The engine starts its workers in a frame of the page. This one gives it a worker that answers after `delay` ms, on a page that
// is hidden or not, so that only the time limit is under test.
let answersAfter; // The engine keeps the first worker class it finds, so the delay lives outside it.
async function slowProgram(t, { hidden, patient, delay }) {
  answersAfter = delay;
  const old = [globalThis.document, globalThis.createImageBitmap], { surface } = drawings();
  class SlowWorker { postMessage() { this.timer = setTimeout(() => this.onmessage({ data: { bitmap: { close() {} } } }), answersAfter); } terminate() { clearTimeout(this.timer); } }
  const frame = { contentDocument: { open() {}, write() {}, close() {} }, contentWindow: { Worker: SlowWorker } };
  const canvas = () => { const ctx = surface().getContext("2d"); ctx.clearRect = () => {}; return { getContext: () => ctx }; };
  globalThis.document = { hidden, body: { append() {} }, fonts: { add() {} }, createElement: tag => tag === "iframe" ? frame : canvas() };
  globalThis.createImageBitmap = async () => ({ close() {} });
  t.after(() => { [globalThis.document, globalThis.createImageBitmap] = old; });
  const engine = createEngine({ timeLimit: 100, patient }); t.after(() => engine.dispose());
  const slow = { id: "slow", type: "element", by: "agent", params: [], code: "ctx.fillRect(0, 0, w, h);" };
  const { stopped, note } = await engine.render({ id: "s", kind: "slow", x: 0, y: 0, w: 10, h: 10, p: {}, fx: [] }, { slow });
  return { stopped, note };
}
test("a program is stopped at its limit while the window shows", async t => assert.deepEqual(await slowProgram(t, { hidden: false, patient: true, delay: 400 }), { stopped: true, note: "stopped after 0.1 s" }));
test("a program of the headless renderer is stopped at its limit", async t => assert.deepEqual(await slowProgram(t, { hidden: true, patient: false, delay: 400 }), { stopped: true, note: "stopped after 0.1 s" }));
test("a program gets more time while other windows cover this one", async t => assert.deepEqual(await slowProgram(t, { hidden: true, patient: true, delay: 400 }), { stopped: false, note: "" }));
test("an endless program ends behind other windows too", async t => assert.deepEqual(await slowProgram(t, { hidden: true, patient: true, delay: 9000 }), { stopped: true, note: "stopped after 1.5 s" }));
