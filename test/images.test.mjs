/*
 * images.test.mjs exercises search, downloads, and contact sheets from dist/images.js.
 * npm test calls it after the smoke test. HTTP responses and raster images come from fixtures.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import images from "../dist/images.js";

const { filterImages, rankImages, image, candidateSheetPiece, IMAGE_USAGE } = images;
const userAgent = "DesignMachine/0.4 (https://github.com/shomoD9/design-machine; graphic image)";
// The non-square PNG checks the reported width and stays available when example renders are stripped.
const png = await readFile(new URL("./fixtures/sample.png", import.meta.url));
const jpeg = Buffer.from(
  "/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYyLjExLjEwMAD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABMAAEBAAAAAAAAAAAAAAAAAAAABgEBAQAAAAAAAAAAAAAAAAAABgcQAQAAAAAAAAAAAAAAAAAAAAARAQAAAAAAAAAAAAAAAAAAAAD/wAARCAACAAIDASIAAhEAAxEA/9oADAMBAAIRAxEAPwCLAE1/f//Z",
  "base64",
);
const gif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
const webp = Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA", "base64");
const tiff = Buffer.from(
  "SUkqADoAAAAD/AAA/P8AA/wAAPz/AAgACAAIAEgAAAABAAAASAAAAAEAAABMYXZjNjIuMTEuMTAwAA4A/gAEAAEAAAAAAAAAAAEEAAEAAAACAAAAAQEEAAEAAAACAAAAAgEDAAMAAAAWAAAAAwEDAAEAAAAFgAAABgEDAAEAAAACAAAAEQEEAAEAAAAIAAAAFQEDAAEAAAADAAAAFgEEAAEAAACSBAAAFwEEAAEAAAAOAAAAGgEFAAEAAAAcAAAAGwEFAAEAAAAkAAAAKAEDAAEAAAACAAAAMQECAA4AAAAsAAAAAAAAAA==",
  "base64",
);

function photo(title, overrides = {}) {
  return {
    source: "wikimedia", url: "https://example.test/" + encodeURIComponent(title) + ".jpg",
    filename: title + ".jpg", format: "jpg", title, author: "An Author", license: "CC BY 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0/", page: "https://example.test/credit",
    width: 2000, height: 1000, ...overrides,
  };
}

test("filters format, short side, license, and whole words in the title and filename", () => {
  const allowed = [
    photo("Harbour", { license: "CC0 1.0" }),
    photo("Marsh", { license: "Public domain", format: "png" }),
    photo("Lighthouse", { license: "PDM", format: "webp" }),
    photo("Coast", { format: "gif" }),
    photo("Riverbank", { format: "tiff" }),
    photo("Flagship"),
    photo("Seals on the beach", { license: "CC BY-SA 2.5 au" }),
  ];
  const rejected = [
    photo("Marina", { format: undefined }),
    photo("Ship", { height: 999 }),
    photo("Sky", { width: 999 }),
    photo("Harbour flag"),
    photo("Town", { filename: "town_coat-of-arms.png" }),
    photo("Construction", { filename: "SITE_PLAN.JPG" }),
    photo("River", { license: "CC BY-NC 4.0" }),
    photo("Headland", { license: "CC BY-ND 4.0" }),
    photo("Banks", { license: "All rights reserved" }),
  ];
  assert.deepEqual(filterImages([...allowed, ...rejected]), allowed);
  assert.deepEqual(filterImages([rejected[1]], { min: 999 }), [rejected[1]]);
});

test("keeps archive relevance first and uses aspect to choose between the top results", () => {
  // Commons results arrive most relevant first: a, b, c. Openverse: x, y.
  const a = photo("Harbour cranes at dusk", { width: 1600, height: 2000, license: "CC BY-SA 4.0" });
  const b = photo("Harbour cranes wide", { width: 3000, height: 2000, license: "Public domain" });
  const c = photo("Crane gearing", { width: 1920, height: 1080 });
  const x = photo("Quay at night", { source: "openverse", width: 2400, height: 1500 });
  const y = photo("Dockside", { source: "openverse", width: 2000, height: 2500 });
  // The strongest lane opens. A perfect shape cannot lift a less relevant file within either archive.
  assert.deepEqual(rankImages([a, b, c, x, y]), [x, a, y, b, c]);
  assert.deepEqual(rankImages([a, b, c, x, y], { aspect: 0.8 }), [a, x, b, y, c]);
  assert.deepEqual(rankImages([a, b, c], { aspect: 16 / 9 }), [a, b, c]);
});

test("deduplicates URL and normalized title without using up a source's turn", () => {
  const first = photo("Morning Light", { license: "CC0" });
  const next = photo("Evening Light");
  const sameTitle = photo("MORNING_LIGHT.jpg", { source: "openverse", license: "CC0" });
  const sameUrl = photo("Harbour at first light", { source: "openverse", url: first.url + "#photo" });
  const unique = photo("Ebb Tide", { source: "openverse" });
  assert.deepEqual(rankImages([first, next, sameTitle, sameUrl, unique]), [first, unique, next]);
});

/** Fixtures share the structure of the two API responses but use only reserved .test URLs. */
function commons(...images) {
  const pages = images.map(({ title, url, page, license, width, height }, index) => ({
    title: "File:" + title + ".jpg", index, imageinfo: [{
      thumburl: url, thumbwidth: width, thumbheight: height, mime: "image/jpeg",
      descriptionurl: page, extmetadata: { Artist: { value: "<a>J. &amp; A.</a>" }, LicenseShortName: { value: license } },
    }],
  }));
  return Response.json({ query: { pages } });
}

async function fixtureDir(t) {
  const dir = await mkdtemp(join(tmpdir(), "dm-image-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function mockFetch(t, respond) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const parsed = new URL(url);
    calls.push({ url: parsed, ua: options.headers["User-Agent"], at: Date.now() });
    return respond(parsed);
  });
  return calls;
}

// Existing search tests exercise just downloads. The sheet tests below inject a renderer.
const argsFor = (query, dir, n = 1) => [query, "--into", dir, "--n", String(n), "--min", "1"];
const get = (query, dir, n) => image([...argsFor(query, dir, n), "--no-sheet"]);
const readCredits = async (dir) => JSON.parse(await readFile(join(dir, "credits.json"), "utf8"));

/** Load the actual contain implementation without launching Chromium or installing a canvas library. */
test("generated pieces lay out 1, 2, 4 and 6 labelled images and fit both orientations", async () => {
  const engine = await readFile(new URL("../dist/sheet-engine.js", import.meta.url));
  const { renderPiece } = await import("data:text/javascript;base64," + engine.toString("base64"));
  const into = '/tmp/asset folder with "quotes"';
  const fixtures = [
    [2400, 1000, "CC BY 4.0"], [1000, 2000, "CC BY-SA 4.0"], [1920, 1280, "CC0 1.0"],
    [1500, 1500, "Public domain"], [2400, 1000, "CC BY 2.0"], [1000, 2000, "CC BY-SA 2.5 au"],
  ].map(([width, height, license], i) => ({ file: `img-${i + 1}.jpg`, width, height, license }));
  const cases = [
    { size: [1200, 790], cellSize: [1168, 730], origins: [[16, 16]] },
    { size: [1200, 420], cellSize: [576, 360], origins: [[16, 16], [608, 16]] },
    { size: [1200, 824], cellSize: [576, 360], origins: [[16, 16], [608, 16], [16, 420], [608, 420]] },
    { size: [1200, 576], cellSize: [378, 236], origins: [[16, 16], [410, 16], [804, 16], [16, 296], [410, 296], [804, 296]] },
  ];

  for (const { size, cellSize: [w, h], origins } of cases) {
    const photos = fixtures.slice(0, origins.length);
    const { meta, source } = candidateSheetPiece(into, photos);
    assert.deepEqual(meta.size, size);
    assert.equal(meta.jpeg, 0.85);
    const piece = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
    const draws = [], grounds = [], fills = [], loads = [], boxes = [], labels = [];
    const ctx = {
      setTransform() {}, clearRect() {},
      drawImage: (photo, ...rect) => draws.push([photo.file, ...rect]),
      fillRect: (...rect) => fills.push([ctx.fillStyle, ...rect]),
    };
    const result = await renderPiece({
      canvas: { getContext: () => ctx }, meta, base: "file:///tmp/",
      mod: { default: (g) => piece.default({
        ...g, fill: (color) => grounds.push(color),
        image: async (path) => {
          loads.push(path);
          const photo = photos.find(({ file }) => join(into, file) === path);
          return { ...photo, naturalWidth: photo.width, naturalHeight: photo.height };
        },
        contain: (photo, box) => { boxes.push(box); return g.contain(photo, box); },
        text: (id, value, { x, y }) => labels.push([value, x, y]),
      }) },
    });
    assert.equal(result.error, undefined);
    assert.deepEqual(grounds, ["#808080"]);
    assert.deepEqual(loads, photos.map(({ file }) => join(into, file)));
    assert.deepEqual(boxes, origins.map(([x, y]) => ({ x, y, w, h })));
    assert.deepEqual(fills, origins.map(([x, y]) => ["#202020", x, y, 115, 28]));
    assert.deepEqual(labels, photos.flatMap(({ file, width, height, license }, i) => {
      const [x, y] = origins[i];
      return [[file, x + 8, y + 7], [`${width}×${height} · ${license}`, x, y + h + 8]];
    }));
    if (photos.length === 2) {
      assert.deepEqual(draws, [["img-1.jpg", 16, 76, 576, 240], ["img-2.jpg", 806, 16, 180, 360]]);
    }
  }
});

function mockPhotoDownloads(t) {
  mockFetch(t, (url) => {
    if (url.hostname === "commons.wikimedia.org") return commons(photo(url.searchParams.get("gsrsearch").split(" ")[0]));
    if (url.hostname === "api.openverse.org") return Response.json({ results: [] });
    return new Response(jpeg);
  });
}

test("publishes a sheet of only the current call's downloads and keeps it out of credits", async (t) => {
  const dir = await fixtureDir(t);
  mockPhotoDownloads(t);
  for (const [i, query] of ["sunset", "sunrise"].entries()) {
    let work;
    const file = `img-${i + 1}.jpg`;
    const bytes = Buffer.concat([jpeg, Buffer.from(query)]);
    const result = await image(argsFor(query, dir), async (piece) => {
      work = piece;
      assert.ok(piece.startsWith(join(tmpdir(), "dm-candidates-")));
      const source = await readFile(join(piece, "piece.js"), "utf8");
      assert.deepEqual(source.match(/"file":"img-\d+\.jpg"/g), [`"file":"${file}"`]);
      assert.ok(source.includes('"caption":"2×2 · CC BY 4.0"'));
      await mkdir(join(piece, "out"));
      await writeFile(join(piece, "out", "image.jpg"), bytes);
    });
    assert.equal(result.ok, true);
    assert.equal(result.sheetError, undefined, result.sheetError);
    assert.equal(result.sheet, join(dir, i ? "candidates-2.jpg" : "candidates.jpg"));
    assert.deepEqual(await readFile(result.sheet), bytes);
    await assert.rejects(readdir(work), { code: "ENOENT" });
  }
  assert.deepEqual((await readCredits(dir)).map(({ file }) => file), ["img-1.jpg", "img-2.jpg"]);
  assert.deepEqual((await readdir(dir)).sort(), ["candidates-2.jpg", "candidates.jpg", "credits.json", "img-1.jpg", "img-2.jpg"]);
});

test("--no-sheet skips the renderer and returns a null sheet", async (t) => {
  const dir = await fixtureDir(t);
  mockPhotoDownloads(t);
  const render = t.mock.fn();
  const result = await image([...argsFor("scan", dir), "--no-sheet"], render);
  assert.equal(result.ok, true);
  assert.equal(result.sheet, null);
  assert.equal(result.sheetError, undefined);
  assert.equal(render.mock.callCount(), 0);
  assert.deepEqual(await readdir(dir), ["credits.json", "img-1.jpg"]);
});

test("a render error leaves the download and credits available", async (t) => {
  const dir = await fixtureDir(t);
  mockPhotoDownloads(t);
  let work;
  const result = await image(argsFor("scan", dir), async (piece) => {
    work = piece;
    throw new Error("Renderer offline");
  });
  assert.equal(result.ok, true);
  assert.equal(result.sheet, null);
  assert.equal(result.sheetError, "Renderer offline");
  assert.deepEqual(await readFile(result.images[0].file), jpeg);
  assert.deepEqual((await readCredits(dir)).map(({ file }) => file), ["img-1.jpg"]);
  await assert.rejects(readdir(work), { code: "ENOENT" });
});

test("a stalled renderer times out after ten seconds and its piece is removed", async (t) => {
  const dir = await fixtureDir(t);
  mockPhotoDownloads(t);
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.UTC(2026, 11, 5) });
  // Wait for the callback to start before advancing the timer for its pending render.
  const started = Promise.withResolvers();
  const pending = image(argsFor("scan", dir), (piece, expiresAt) => {
    started.resolve({ piece, expiresAt });
    return new Promise(() => {});
  });
  const { piece, expiresAt } = await started.promise;
  assert.equal(expiresAt - Date.now(), 10_000);
  t.mock.timers.tick(10_000);
  const result = await pending;
  assert.equal(result.ok, true);
  assert.equal(result.sheet, null);
  assert.match(result.sheetError, /Timed out/);
  await assert.rejects(readdir(piece), { code: "ENOENT" });
});

test("rejects HTML returned as JPEG and keeps a PNG returned as text", async (t) => {
  const dir = await fixtureDir(t);
  const missing = photo("First view");
  const bad = photo("Second view");
  const good = photo("Third view", { license: "CC BY 2.0" });
  const calls = mockFetch(t, (url) => {
    if (url.hostname === "commons.wikimedia.org") return commons(missing, bad, good);
    if (url.hostname === "api.openverse.org") return Response.json({ results: [] });
    if (url.href === missing.url) return new Response(null, { status: 404 });
    if (url.href === bad.url) return new Response("<html>Slow down</html>", { headers: { "Content-Type": "image/jpeg" } });
    return new Response(png, { headers: { "Content-Type": "text/html" } });
  });

  const result = await get("harbour", dir);
  assert.equal(result.ok, true);
  assert.deepEqual(await readdir(dir), ["credits.json", "img-1.png"]);
  assert.deepEqual(await readFile(join(dir, "img-1.png")), png);
  const [credit] = await readCredits(dir);
  assert.equal(credit.file, "img-1.png");
  assert.equal(credit.title, "Third view");
  assert.equal(credit.author, "J. & A.");
  assert.equal(credit.licenseUrl, "https://creativecommons.org/licenses/by/2.0/");
  assert.equal(result.images[0].credit, "Third view by J. & A. (CC BY 2.0)");
  assert.equal(result.images[0].page, credit.page);
  assert.equal(result.images[0].w, png.readUInt32BE(16));
  assert.deepEqual(calls.map(({ ua }) => ua), Array(5).fill(userAgent));
  const archive = calls.find(({ url }) => url.hostname === "api.openverse.org").url;
  assert.equal(archive.searchParams.get("page_size"), "20");
  assert.equal(archive.searchParams.get("license"), "cc0,pdm,by,by-sa");
});

test("limits retries to three attempts and honours both forms of Retry-After", async (t) => {
  const dir = await fixtureDir(t);
  const epoch = Date.UTC(2026, 11, 5);
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: epoch });
  const bad = photo("Busy image");
  const good = photo("Available image");
  let commonsCalls = 0;
  let imageCalls = 0;
  const calls = mockFetch(t, (url) => {
    if (url.hostname === "commons.wikimedia.org") {
      commonsCalls++;
      if (commonsCalls === 1) return new Response(null, { status: 503 });
      if (commonsCalls === 2) return new Response(null, { status: 502 });
      return commons(bad, good);
    }
    if (url.hostname === "api.openverse.org") return Response.json({ results: [] });
    if (url.href === good.url) return new Response(png);
    imageCalls++;
    const wait = imageCalls === 1 ? "1" : new Date(epoch + 4000).toUTCString();
    return new Response(null, { status: 429, headers: { "Retry-After": wait } });
  });

  const pending = get("cranes", dir);
  // Flush fetch microtasks before advancing the clock so each delay is already scheduled.
  for (const ms of [250, 500, 1000, 2250]) {
    await setImmediate();
    t.mock.timers.tick(ms);
  }
  await setImmediate();
  assert.equal(imageCalls, 3);
  assert.equal((await pending).ok, true);
  const times = (match) => calls.filter(({ url }) => match(url)).map(({ at }) => at - epoch);
  assert.deepEqual(times((url) => url.hostname === "commons.wikimedia.org"), [0, 250, 750]);
  assert.deepEqual(times((url) => url.href === bad.url), [750, 1750, 4000]);
  assert.deepEqual(times((url) => url.href === good.url), [4000]);
});

// A long Retry-After must not stall the agent: the request gives up and the next result is tried (5 Dec fix).
test("gives up on a request asked to wait longer than five seconds", { timeout: 10_000 }, async (t) => {
  const dir = await fixtureDir(t);
  const slow = photo("Rate limited image");
  const good = photo("Available image");
  let slowCalls = 0;
  mockFetch(t, (url) => {
    if (url.hostname === "commons.wikimedia.org") return commons(slow, good);
    if (url.hostname === "api.openverse.org") return Response.json({ results: [] });
    if (url.href === good.url) return new Response(png);
    slowCalls++;
    return new Response(null, { status: 429, headers: { "Retry-After": "600" } });
  });
  const started = Date.now();
  const result = await get("cranes", dir);
  assert.equal(result.ok, true);
  assert.equal(slowCalls, 1);
  assert.ok(Date.now() - started < 5_000);
});

test("shortens the query after empty results and rejected downloads, and reports all queries on failure", async (t) => {
  const dir = await fixtureDir(t);
  const exact = "harbour cranes at dusk";
  const tries = [exact, "harbour cranes at", "harbour cranes"];
  const bad = photo("Bad download");
  const good = photo("Crane at the water");
  let lastWorks = true;
  const calls = mockFetch(t, (url) => {
    if (url.hostname === "commons.wikimedia.org") {
      const query = url.searchParams.get("gsrsearch");
      if (query === tries[1] + " filetype:bitmap") return commons(bad);
      if (query === tries[2] + " filetype:bitmap" && lastWorks) return commons(good);
      return commons();
    }
    if (url.hostname === "api.openverse.org") return new Response(null, { status: 403 });
    return url.href === bad.url ? new Response("<html></html>") : new Response(png);
  });

  assert.equal((await get(exact, dir)).images[0].title, good.title);
  assert.deepEqual(calls.filter(({ url }) => url.hostname === "api.openverse.org")
    .map(({ url }) => url.searchParams.get("q")), tries);
  lastWorks = false;
  const failed = await get(exact, dir);
  assert.equal(failed.ok, false);
  assert.deepEqual(failed.tried, tries);
  assert.match(failed.error, /Openverse: HTTP 403/);
  assert.match(failed.error, /no supported raster image header/);
});

test("uses Openverse attribution, checks the licence, and keeps JPEG, GIF and WebP bytes", async (t) => {
  const dir = await fixtureDir(t);
  const files = new Map([["/one.jpg", jpeg], ["/two.gif", gif], ["/three.webp", webp]]);
  const entry = (path, license) => ({
    url: "https://example.test" + path, title: "File " + path, creator: "A &amp; B", license, license_version: "4.0",
    foreign_landing_url: "https://example.test/credit" + path, width: 1500, height: 1200,
  });
  const calls = mockFetch(t, (url) => {
    if (url.hostname === "commons.wikimedia.org") return commons();
    if (url.hostname === "api.openverse.org") {
      return Response.json({ results: [entry("/wrong.jpg", "by-nd"), entry("/one.jpg", "by"),
        entry("/two.gif", "by-sa"), entry("/three.webp", "by")] });
    }
    return new Response(files.get(url.pathname) ?? null);
  });
  const result = await get("cranes", dir, 3);
  assert.equal(result.ok, true);
  assert.deepEqual(result.images.map(({ file, w, h }) => [file.slice(dir.length + 1), w, h]),
    [["img-1.jpg", 2, 2], ["img-2.gif", 1, 1], ["img-3.webp", 1, 1]]);
  for (const [i, file] of result.images.entries()) {
    assert.deepEqual(await readFile(file.file), [...files.values()][i]);
  }
  assert.equal(result.images[1].author, "A & B");
  assert.equal(result.images[1].licenseUrl, "https://creativecommons.org/licenses/by-sa/4.0/");
  assert.ok(calls.every(({ url }) => url.pathname !== "/wrong.jpg"));
});

test("converts TIFF magic bytes to a verified PNG via macOS sips", { skip: process.platform !== "darwin" }, async (t) => {
  const dir = await fixtureDir(t);
  mockFetch(t, (url) => {
    if (url.hostname === "commons.wikimedia.org") return commons(photo("Scan"));
    if (url.hostname === "api.openverse.org") return Response.json({ results: [] });
    return new Response(tiff);
  });
  const result = await get("scan", dir);
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(await readdir(dir), ["credits.json", "img-1.png"]);
  const data = await readFile(result.images[0].file);
  assert.equal(data.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.deepEqual([result.images[0].w, result.images[0].h], [2, 2]);
});

test("skips a TIFF with a note and keeps usable images on platforms without sips", async (t) => {
  const dir = await fixtureDir(t);
  const platform = Object.getOwnPropertyDescriptor(process, "platform");
  Object.defineProperty(process, "platform", { ...platform, value: "linux" });
  t.after(() => Object.defineProperty(process, "platform", platform));
  mockFetch(t, (url) => {
    if (url.hostname === "commons.wikimedia.org") return commons(photo("Scan"), photo("Photo"));
    if (url.hostname === "api.openverse.org") return Response.json({ results: [] });
    return new Response(url.pathname.includes("Scan") ? tiff : png);
  });
  const result = await get("scan", dir);
  assert.equal(result.ok, true, result.error);
  assert.match(result.note, /^Skipped a TIFF candidate/);
  assert.deepEqual(await readdir(dir), ["credits.json", "img-1.png"]);
});

test("merges existing credits and assets even when two callers use the same directory", async (t) => {
  const dir = await fixtureDir(t);
  const old = { file: "img-1.jpg", title: "Previous download", width: 5, height: 5, extra: "kept" };
  await writeFile(join(dir, "credits.json"), JSON.stringify([old]));
  await writeFile(join(dir, old.file), jpeg);
  await writeFile(join(dir, "img-2.gif"), gif);
  mockFetch(t, (url) => {
    if (url.hostname === "commons.wikimedia.org") return commons(photo(url.searchParams.get("gsrsearch").split(" ")[0]));
    if (url.hostname === "api.openverse.org") return Response.json({ results: [] });
    return new Response(png);
  });
  const results = await Promise.all([get("sunset", dir), get("sunrise", dir)]);
  assert.ok(results.every(({ ok }) => ok));
  const [prior, ...added] = await readCredits(dir);
  assert.deepEqual(prior, old);
  assert.deepEqual(added.map(({ file }) => file), ["img-3.png", "img-4.png"]);
  assert.deepEqual(added.map(({ title }) => title).sort(), ["sunrise", "sunset"]);
  assert.deepEqual(await readFile(join(dir, old.file)), jpeg);
  assert.deepEqual(await readFile(join(dir, "img-2.gif")), gif);

  // An invalid manifest gives a JSON error and leaves the existing bytes alone.
  await writeFile(join(dir, "credits.json"), "{broken");
  const failed = await get("noon", dir);
  assert.deepEqual(failed, { ok: false, error: "credits.json must be a JSON array of entries with file names", tried: ["noon"] });
  assert.equal(await readFile(join(dir, "credits.json"), "utf8"), "{broken");
  assert.deepEqual((await readdir(dir)).sort(), ["credits.json", "img-1.jpg", "img-2.gif", "img-3.png", "img-4.png"]);
});

test("image suggests a network retry only when every archive attempt failed offline", async (t) => {
  const dir = await fixtureDir(t);
  let reachable = false;
  mockFetch(t, (url) => {
    const commons = url.hostname === "commons.wikimedia.org";
    if (commons && reachable) return Response.json({ query: { pages: {} } });
    const code = commons ? "ENOTFOUND" : "EPERM";
    throw new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code }) });
  });
  assert.deepEqual(await get("sunset over harbor", dir), {
    ok: false, error: "No network here. Run the same command again with permission to use the network.",
    tried: ["sunset over harbor", "sunset over"],
  });
  reachable = true;
  assert.match((await get("sunset", dir)).error, /^No usable open images found/);
});

test("the launcher lists the image command and prints invalid arguments as JSON", async (t) => {
  const dir = await fixtureDir(t);
  // Even the launcher-only checks use their own home and queue.
  const options = {
    encoding: "utf8", env: {
      ...process.env, HOME: dir, GM_SHARED_DIR: join(dir, "shared"), GM_RENDER_QUEUE: join(dir, "queue"), GM_NO_OPEN: "1",
    },
  };
  const graphic = fileURLToPath(new URL("../bin/graphic", import.meta.url));
  assert.ok(execFileSync(graphic, ["--help"], options).includes(IMAGE_USAGE));
  assert.equal(execFileSync(graphic, ["image", "--help"], options).trim(), IMAGE_USAGE);
  assert.throws(() => execFileSync(graphic, ["image", "--n", "0"], options), (error) => {
    assert.equal(error.status, 1);
    assert.equal(error.stderr, "");
    assert.deepEqual(JSON.parse(error.stdout), { ok: false, error: "Usage: " + IMAGE_USAGE, tried: [] });
    return true;
  });
});
