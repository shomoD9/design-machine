/* Exercises font loading through ui.js and createEngine in both kinds of page, using a link and worker stand-in. */
import assert from "node:assert/strict";
import test from "node:test";

// A linked stylesheet reports success or failure without exposing its HTTP status, just as a browser does.
function browser(t, status) {
  const saved = { document: globalThis.document, fetch: globalThis.fetch, addEventListener: globalThis.addEventListener };
  globalThis.addEventListener = () => {};
  const links = [], requests = [], loads = [];
  globalThis.document = {
    createElement() { return { append() {}, setAttribute(key, value) { this[key] = value; }, remove() { this.removed = true; } }; },
    head: { append(link) { links.push(link); queueMicrotask(() => status(link.href) === 200 ? link.onload() : link.onerror()); } },
    fonts: { async load(font, text) { loads.push([font, text]); return [{}]; } },
  };
  globalThis.fetch = async url => { requests.push(url); return { status: status(url) }; };
  t.after(() => Object.assign(globalThis, saved));
  return { links, requests, loads };
}

test("artifact font links still go straight to Google's known axes and wait for the text's faces", async t => {
  const { links, requests, loads } = browser(t, () => 200);
  const { faces } = await import("../web/ui.js?font-test=artifact");
  await faces({ p: { font: "Instrument Serif", weight: 400, italic: true, text: "words" } });
  assert.deepEqual(links.map(link => link.href), ["https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&display=swap"]);
  assert.deepEqual(requests, []);
  assert.deepEqual(loads.at(-1), ['italic 400 40px "Instrument Serif"', "words"]);
});

test("server font links share one load, distinguish a missing family and retain the Google fallback", async t => {
  const { links, requests } = browser(t, url => url.endsWith("Missing") ? 404 : url.endsWith("Offline") ? 503 : 200);
  const { loadFont, useServerFonts, forgetFont } = await import("../web/ui.js?font-test=server");
  useServerFonts();
  const ready = loadFont("Instrument Serif");
  assert.equal(loadFont("Instrument Serif"), ready);
  assert.equal(await ready, true);
  assert.deepEqual(links.map(link => link.href), ["/api/fonts?family=Instrument%20Serif"]);
  assert.deepEqual(requests, []);
  assert.equal(await loadFont("Missing"), false);
  assert.equal(links.length, 2);
  assert.deepEqual(requests, ["/api/fonts?family=Missing"]);
  assert.equal(await loadFont("Offline"), true);
  assert.equal(links.at(-1).href, "https://fonts.googleapis.com/css2?family=Offline:ital,wght@0,100..900;1,100..900&display=swap");
  forgetFont("Instrument Serif");
  assert.equal(links[0].removed, true);
  assert.equal(await loadFont("Instrument Serif"), true);
  assert.equal(links.at(-1).href, "/api/fonts?family=Instrument%20Serif");
});

// A drawing program names a font in a control. The stand-in receives the same message as a real worker.
function canvasBrowser(t, fetch) {
  const saved = { document: globalThis.document, fetch: globalThis.fetch, createImageBitmap: globalThis.createImageBitmap };
  const messages = [];
  const bitmap = () => ({ close() {} });
  const context = { font: "", measureText: () => ({ width: 20 }), clearRect() {}, drawImage() {} };
  globalThis.document = {
    fonts: new Set(),
    body: { append() {} },
    createElement(tag) {
      if (tag === "canvas") return { getContext: () => context };
      return { contentDocument: { open() {}, write() {}, close() {} }, contentWindow: { Worker: class {
        terminate() {}
        postMessage(job) { messages.push(job); queueMicrotask(() => this.onmessage({ data: { bitmap: bitmap() } })); }
      } } };
    },
  };
  globalThis.fetch = fetch;
  globalThis.createImageBitmap = async () => bitmap();
  t.after(() => Object.assign(globalThis, saved));
  return messages;
}

const localLatin = `/api/fonts/file/${"a".repeat(64)}.woff2`;
const localOther = `/api/fonts/file/${"b".repeat(64)}.woff2`;
const remoteLatin = "https://fonts.gstatic.com/s/font/latin.woff2";
const rule = (src, range) => `@font-face { font-style: normal; font-weight: 100 900; src: url(${src}); unicode-range: ${range}; }`;
const custom = { id: "custom", type: "element", code: "ctx.fillRect(0,0,w,h);", params: [{ id: "font", type: "font" }] };
const draw = (engine, name) => engine.render({ id: "t", kind: "custom", w: 20, h: 20, p: { font: name } }, { custom });

test("server engine reads only the needed local font files and hands just bytes and descriptors to the worker", async t => {
  const { createEngine, fontsOutOfReach } = await import("../web/engine.js?font-test=server");
  const hits = [], messages = canvasBrowser(t, async url => {
    hits.push(url);
    if (url === localLatin) return new Response("wOF2");
    if (url === "/api/fonts?family=Missing") return new Response(null, { status: 404 });
    return new Response(rule(localLatin, "U+0000-00FF") + rule(localOther, "U+4E00-9FFF"));
  });
  fontsOutOfReach();
  const engine = createEngine({ serverFonts: true });
  t.after(() => engine.dispose());
  assert.equal((await draw(engine, "Example")).note, "");
  assert.equal((await draw(engine, "Missing")).note, "font unavailable: Missing");
  assert.deepEqual(hits, ["/api/fonts?family=Example", localLatin, "/api/fonts?family=Missing"]);
  const [face] = messages[0].fontFaces;
  assert.equal(face.family, "Example");
  assert.equal(face.weight, "100 900");
  assert.equal(face.unicodeRange, "U+0000-00FF");
  assert.equal(new TextDecoder().decode(face.bytes), "wOF2");
  assert.equal("src" in face, false);
});

test("the engine's direct path works without a server and after a local 503", async t => {
  const { createEngine } = await import("../web/engine.js?font-test=direct");
  const hits = [];
  canvasBrowser(t, async url => {
    hits.push(url);
    if (url.startsWith("/api/")) return new Response(null, { status: 503 });
    return new Response(url === remoteLatin ? "wOF2" : rule(remoteLatin, "U+0000-00FF"));
  });
  const direct = createEngine(), server = createEngine({ serverFonts: true });
  t.after(() => { direct.dispose(); server.dispose(); });
  assert.equal((await draw(direct, "Artifact")).note, "");
  assert.equal((await draw(server, "Fallback")).note, "");
  const google = name => `https://fonts.googleapis.com/css2?family=${name}:ital,wght@0,100..900;1,100..900&display=swap`;
  assert.deepEqual(hits, [google("Artifact"), remoteLatin, "/api/fonts?family=Fallback", google("Fallback")]);
});
