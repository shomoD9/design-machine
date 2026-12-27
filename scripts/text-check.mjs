/* Checks in a real browser how web/engine.js draws text. Run `node scripts/text-check.mjs`. It draws plain text with the
   engine of an older commit and with the one in this checkout and compares every pixel, then checks marks, lists and lines
   under words. The browser is Chrome without a window, on a profile of its own. Options:
     --before <commit>   the older engine, 5bbbf07 unless given: the last one before text could have styled words
     --open              print the address and wait, so that another browser can open the page
     --pictures <folder> keep the pictures of the styled samples
   The checks themselves are in scripts/text-check-page.js, which this file serves next to both engines. */
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const option = (name, other) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] ?? true : other;
const before = option("--before", "5bbbf07"), folder = option("--pictures", null);
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const TYPES = { js: "text/javascript", html: "text/html; charset=utf-8", otf: "font/otf" };

// Files of the page: /now/ is this checkout's web folder, /before/ the same folder in the older commit.
function file(path) {
  if (path === "/") return '<!doctype html><meta charset="utf-8"><title>Text checks</title><body><script type="module" src="/page.js"></script>';
  if (path === "/page.js") return readFileSync(join(root, "scripts/text-check-page.js"));
  const [, side, name] = /^\/(now|before|baseline)\/((?:fonts\/)?[\w-]+\.\w+)$/.exec(path) ?? [];
  if (side === "now") return readFileSync(join(root, "web", name));
  if (side === "before") return execFileSync("git", ["-C", root, "show", `${before}:web/${name}`], { maxBuffer: 1e8 });
  // This baseline is the published example and template registry before curved text.
  if (side === "baseline") return execFileSync("git", ["-C", root, "show", `43604d9:web/${name}`], { maxBuffer: 1e8 });
  return null;
}

let browser, profile;
const server = createServer(async (request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  if (request.method === "POST" && path === "/results") {
    const parts = [];
    for await (const part of request) parts.push(part);
    response.end();
    finish(JSON.parse(Buffer.concat(parts)));
    return;
  }
  let content = null;
  try { content = file(path); } catch (error) { console.error(error.message); }
  response.writeHead(content === null ? 404 : 200, { "content-type": TYPES[path === "/" ? "html" : path.split(".").at(-1)] ?? "text/plain" });
  response.end(content ?? "");
});

function stop(code) {
  browser?.kill();
  server.close();
  server.closeAllConnections();
  // Chrome writes its last files while it quits.
  setTimeout(() => { if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); process.exit(code); }, browser ? 800 : 0);
}

function finish({ agent, results, pictures }) {
  console.log(agent);
  for (const { name, ok, detail } of results) console.log(`${ok ? "ok    " : "FAILED"} ${name}: ${detail}`);
  if (typeof folder === "string") {
    mkdirSync(folder, { recursive: true });
    for (const [name, data] of Object.entries(pictures)) writeFileSync(join(folder, `${name}.png`), Buffer.from(data.split(",")[1], "base64"));
  }
  stop(results.length && results.every(result => result.ok) ? 0 : 1);
}

server.listen(0, "127.0.0.1", () => {
  const address = `http://127.0.0.1:${server.address().port}/`;
  if (process.argv.includes("--open")) { console.log(address); return; }
  profile = mkdtempSync(join(tmpdir(), "text-check-"));
  browser = spawn(CHROME, ["--headless=new", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", address], { stdio: "ignore" });
  browser.on("error", error => { console.error(error.message); stop(1); });
  setTimeout(() => { console.error("The browser gave no answer in four minutes."); stop(1); }, 240000).unref();
});
