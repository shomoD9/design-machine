/* Reads a brand from a web page with web/read-site.js, in Chrome without a window. For people at a terminal, and the check
   of web/read-site.js in a real browser.
     node scripts/read-site.mjs ADDRESS          open the page and print its record
     node scripts/read-site.mjs --check [name]   read the pages in test/fixtures/sites and compare with the answers kept there
     node scripts/read-site.mjs --keep [name]    read them and keep the answers. Read what changed before you commit it
     node scripts/read-site.mjs --open           serve those pages and wait, so that another browser can read them
   The browser is driven by playwright-core, which this repo does not hold: PLAYWRIGHT names its folder and CHROME the browser. */
import { createServer } from "node:http";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { readSite } from "../web/read-site.js";

const root = fileURLToPath(new URL("..", import.meta.url)), sites = join(root, "test/fixtures/sites");
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PLAYWRIGHT = process.env.PLAYWRIGHT ?? "playwright-core";
const TYPES = { html: "text/html; charset=utf-8", css: "text/css", svg: "image/svg+xml", otf: "font/otf", woff: "font/woff" };

/* ---- The pages of the check ---- */

// A PNG in one colour with a lighter lower half, made here so that the repo holds no pictures for the check.
function picture(width, height, colour) {
  const bytes = colour.match(/../g).map(byte => parseInt(byte, 16)), row = 1 + width * 3, data = Buffer.alloc(row * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    bytes.forEach((byte, i) => { data[y * row + 1 + x * 3 + i] = y > height / 2 ? Math.min(255, byte + 40) : byte; });
  }
  const chunk = (type, body) => {
    const head = Buffer.from(type), size = Buffer.alloc(4), sum = Buffer.alloc(4);
    size.writeUInt32BE(body.length);
    sum.writeUInt32BE(crc32(Buffer.concat([head, body])));
    return Buffer.concat([size, head, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", header), chunk("IDAT", deflateSync(data)), chunk("IEND", Buffer.alloc(0))]);
}

// scripts/brand-smoke.mjs serves the same pages.
export function answer(path, port) {
  const [, w, h, colour] = /^\/picture\/(\d+)x(\d+)\/([0-9a-f]{6})(?:-[\w@]+)?\.png$/.exec(path) ?? [];
  if (colour) return ["image/png", picture(Number(w), Number(h), colour)];
  const [, font] = /^\/fonts\/([\w-]+\.(?:otf|woff))$/.exec(path) ?? [];
  const file = font ? join(root, "web/fonts", font) : /^\/[\w-]+\.(?:html|css|svg)$/.test(path) ? join(sites, path) : "";
  if (!file || !existsSync(file)) return null;
  const text = readFileSync(file);
  // The same server under its other name is another origin, whose style sheets a page may use and not read.
  return [TYPES[file.split(".").at(-1)], /\.(?:html|css)$/.test(file) ? String(text).replaceAll("{{other}}", `http://localhost:${port}`) : text];
}

function serve() {
  const server = createServer((request, response) => {
    const found = answer(new URL(request.url, "http://localhost").pathname, server.address().port);
    response.writeHead(found ? 200 : 404, { "content-type": found?.[0] ?? "text/plain", "access-control-allow-origin": "*" });
    response.end(found?.[1] ?? "");
  });
  return new Promise(done => server.listen(0, "127.0.0.1", () => done(server)));
}

// Google Fonts as the page sees it: a style sheet from another origin that names a file on a third. Nothing leaves this Mac.
async function closeNetwork(context) {
  await context.route(url => !["127.0.0.1", "localhost"].includes(url.hostname), route => {
    const url = new URL(route.request().url()), headers = { "access-control-allow-origin": "*" };
    if (url.hostname === "fonts.googleapis.com") {
      return route.fulfill({ headers, contentType: "text/css", body: '@font-face { font-family: "Instrument Sans"; font-weight: 400 700; src: url(https://fonts.gstatic.com/s/instrumentsans/v4/made-up.woff) format("woff"); }' });
    }
    if (url.hostname === "fonts.gstatic.com") return route.fulfill({ headers, contentType: "font/woff", body: readFileSync(join(root, "web/fonts/instrument-sans.woff")) });
    return route.abort();
  });
}

/* ---- Reading ---- */

async function openBrowser() {
  for (const [what, path] of [["playwright-core", PLAYWRIGHT], ["Chrome", CHROME]]) {
    if (!existsSync(path)) throw new Error(`${what} is not at ${path}. Name its place in ${what === "Chrome" ? "CHROME" : "PLAYWRIGHT"}.`);
  }
  const { chromium } = await import(pathToFileURL(join(PLAYWRIGHT, "index.mjs")));
  return chromium.launch({ executablePath: CHROME, headless: true });
}

// Run a function in a script world of its own, where the page's changes to JavaScript's objects do not reach.
async function inOwnWorld(page) {
  const session = await page.context().newCDPSession(page);
  const { frameTree } = await session.send("Page.getFrameTree");
  const { executionContextId } = await session.send("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName: "read-site" });
  return async source => {
    const { result, exceptionDetails } = await session.send("Runtime.evaluate", { expression: source, contextId: executionContextId, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
}

async function read(browser, address, closed) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
  if (closed) await closeNetwork(context);
  const page = await context.newPage(), asked = [];
  try {
    // A page that never finishes loading is read as far as it got.
    await page.goto(address, { waitUntil: "load", timeout: 30000 }).catch(error => { if (!/timeout/i.test(error.message)) throw error; });
    await page.waitForTimeout(closed ? 100 : 1000);
    const run = await inOwnWorld(page);
    const state = "[document.documentElement.outerHTML, scrollX, scrollY, document.adoptedStyleSheets.length].join('|')";
    const before = closed ? await run(state) : "";
    page.on("request", request => asked.push(request.url()));
    const started = performance.now(), record = await run(`(${readSite})()`), time = performance.now() - started;
    const changed = closed && before !== await run(state);
    return { record, time, changed, asked };
  } finally { await context.close(); }
}

/* ---- Comparing with the answers that are kept ---- */

// Another version of Chrome sets text a little wider or narrower. Everything else has to be the same.
function differences(now, kept, path = "") {
  if (typeof now === "number" && typeof kept === "number") {
    const room = path.endsWith(".share") ? 0.01 : /\.(?:w|h)$/.test(path) ? Math.max(2, kept * 0.03) : 0.02;
    return Math.abs(now - kept) <= room ? [] : [`${path}: ${now}, kept ${kept}`];
  }
  if (now && kept && typeof now === "object" && typeof kept === "object" && Array.isArray(now) === Array.isArray(kept)) {
    // Two colours of nearly the same share can change places, so each is compared under its value.
    const named = list => /olours$/.test(path) ? Object.fromEntries(list.map(one => [`${one.value}${one.light ? ` for ${one.light}` : ""}`, one])) : list;
    const [a, b] = [named(now), named(kept)];
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(key => differences(a[key], b[key], `${path}.${key}`));
  }
  return now === kept ? [] : [`${path}: ${JSON.stringify(now)}, kept ${JSON.stringify(kept)}`];
}

async function check(only, keep) {
  const names = readdirSync(sites).filter(file => file.endsWith(".html")).map(file => basename(file, ".html")).filter(name => !only || name === only);
  if (!names.length) throw new Error(`There is no page called ${only} in ${sites}.`);
  const server = await serve(), origin = `http://127.0.0.1:${server.address().port}`;
  let browser, failed = 0;
  try {
    browser = await openBrowser();
    for (const name of names) {
      const { record, time, changed, asked } = await read(browser, `${origin}/${name}.html`, true), file = join(sites, `${name}.json`);
      // The port is another one each time.
      const clean = JSON.parse(JSON.stringify(record).replaceAll(origin, "http://site.test").replaceAll(origin.replace("127.0.0.1", "localhost"), "http://other.test").replaceAll(origin.slice(7).replace("127.0.0.1", "localhost"), "other.test"));
      const wrong = keep ? [] : existsSync(file) ? differences(clean, JSON.parse(readFileSync(file, "utf8"))) : ["no answer is kept: read the record, then run --keep"];
      if (time > 2500) wrong.push(`it took ${Math.round(time)} ms`);
      if (changed) wrong.push("the page is not as it was before");
      if (asked.length) wrong.push(`it asked the network for ${asked.join(", ")}`);
      if (keep) writeFileSync(file, `${JSON.stringify(clean, null, 2)}\n`);
      failed += wrong.length ? 1 : 0;
      console.log(`${wrong.length ? "FAILED" : keep ? "kept  " : "ok    "} ${name} (${Math.round(time)} ms)${wrong.map(line => `\n       ${line}`).join("")}`);
    }
  } finally {
    await browser?.close();
    server.close();
    server.closeAllConnections();
  }
  return failed ? 1 : 0;
}

async function main([first, second]) {
  if (first === "--check" || first === "--keep") return check(second, first === "--keep");
  if (first === "--open") {
    const server = await serve();
    console.log(`http://127.0.0.1:${server.address().port}/light.html`);
    return 0;
  }
  if (!first || first.startsWith("-")) {
    console.error("Give the address of a page, or --check.");
    return 2;
  }
  const browser = await openBrowser();
  try {
    const { record, time } = await read(browser, /^[a-z]+:\/\//i.test(first) ? first : `https://${first}`, false);
    console.log(JSON.stringify(record, null, 2));
    console.error(`Read in ${Math.round(time)} ms.`);
  } finally { await browser.close(); }
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2)).catch(error => { console.error(error.message); return 1; });
