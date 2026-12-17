/*
 * renderer.test.mjs probes the standalone renderer's browser discovery and local HTTP routing.
 * npm test runs it with daemon.test.mjs, which exercises the same bundle through bin/graphic.
 */

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import renderer from "../dist/renderer.js";
import sheet from "../dist/sheet.js";

const { findBrowser, NO_BROWSER, localFilePath, pieceUrlPath, startFileServer } = renderer;
const studio = fileURLToPath(new URL("../", import.meta.url));
const exec = promisify(execFile);

test("browser discovery honors the override and checks the installed paths on each platform", () => {
  const withFiles = (...files) => (file) => files.includes(file);
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const brave = "/Users/ci/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";
  const mac = { platform: "darwin", home: "/Users/ci", env: {}, canRun: withFiles(chrome, brave) };
  assert.equal(findBrowser(mac), chrome);
  assert.equal(findBrowser({ ...mac, canRun: withFiles(brave) }), brave);
  assert.equal(findBrowser({ ...mac, env: { GM_CHROME: "/custom" }, canRun: withFiles("/custom", chrome) }), "/custom");
  assert.equal(findBrowser({ ...mac, env: { GM_CHROME: "/missing" } }), undefined);

  const edge = String.raw`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`;
  const chromium = String.raw`C:\Users\ci\AppData\Local\Chromium\Application\chrome.exe`;
  const windows = {
    platform: "win32", env: { ProgramFiles: String.raw`C:\Program Files`,
      "ProgramFiles(x86)": String.raw`C:\Program Files (x86)`, LocalAppData: String.raw`C:\Users\ci\AppData\Local` },
  };
  assert.equal(findBrowser({ ...windows, canRun: withFiles(edge, chromium) }), edge);
  assert.equal(findBrowser({ ...windows, canRun: withFiles(chromium) }), chromium);

  const cloud = "/opt/pw-browsers/chromium-1148/chrome-linux64/chrome";
  const linux = {
    platform: "linux", env: { PATH: "/usr/local/bin:/usr/bin" },
    readDir: (dir) => ({
      "/opt/pw-browsers": ["other", "chromium-1148"],
      "/opt/pw-browsers/chromium-1148": ["chrome-linux64"],
    })[dir] ?? [],
  };
  assert.equal(findBrowser({ ...linux, canRun: withFiles("/usr/bin/chromium", cloud) }), "/usr/bin/chromium");
  assert.equal(findBrowser({ ...linux, canRun: withFiles(cloud) }), cloud);
  assert.equal(findBrowser({ ...linux, canRun: withFiles() }), undefined);
});

test("an invalid Chrome override gives the exact no-browser JSON on both CLI routes", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "dm-no-browser-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const expected = "Design Machine draws in Google Chrome, Chromium or Microsoft Edge, and none was found. Install Google Chrome from https://www.google.com/chrome/ and run the command again, or set GM_CHROME to the browser's path.";
  assert.equal(NO_BROWSER, expected);
  for (const GM_NO_DAEMON of ["1", "0"]) {
    await assert.rejects(exec(process.execPath, [
      join(studio, "bin", "graphic.js"), "render", join(studio, "examples", "ridge"),
    ], {
      env: { ...process.env, GM_RENDERER: "", GM_CHROME: join(dir, "missing"), GM_NO_DAEMON, GM_NO_PING: "1",
        GM_RENDER_QUEUE: join(dir, "queue"), GM_SHARED_DIR: join(dir, "shared") },
    }), (error) => {
      assert.equal(error.stderr, "");
      const reply = JSON.parse(error.stdout);
      assert.equal(reply.ok, false);
      assert.equal(reply.error, expected);
      return true;
    });
  }
});

test("Windows drive and UNC paths round-trip without allowing traversal or device paths", () => {
  const drive = String.raw`C:\Users\me\piece #1`;
  const unc = String.raw`\\server\share\piece`;
  const encode = (file) => file.split("/").map(encodeURIComponent).join("/");
  assert.equal(pieceUrlPath(drive, "win32"), "/C:/Users/me/piece #1");
  assert.equal(pieceUrlPath(unc, "win32"), "//server/share/piece");
  for (const file of [drive, unc]) assert.equal(localFilePath(encode(pieceUrlPath(file, "win32")), "win32"), file);
  for (const bad of ["C:/file", "/Users/me", "/C:relative", "/C:/a/../b", "/C:/a/%2e%2e/b", "/C:/a/%5C..%5Cb",
    "/C:/a/..%20/b", "/C:/a/file:stream", "//?/C:/data", "//./C:/data"]) {
    assert.equal(localFilePath(bad, "win32"), undefined, bad);
  }
});

test("render file server checks the token before serving dist, fonts and fresh absolute paths", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "dm-files-"));
  const asset = join(dir, "piece #1.mjs");
  await writeFile(asset, "export default 1;");
  await writeFile(join(dir, "fixture.woff2"), "font contents");
  const files = await startFileServer(join(studio, "dist"), dir);
  t.after(() => { files.close(); return rm(dir, { recursive: true, force: true }); });
  const { origin, pathname } = new URL(files.fileBase);
  const fileName = pieceUrlPath(asset).split("/").map(encodeURIComponent).join("/");
  // Pass raw HTTP paths so a client URL parser cannot normalize the traversal cases before the server sees them.
  const get = (path, headers = {}) => new Promise((resolve, reject) => {
    const outgoing = request(origin, { path, headers }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    outgoing.on("error", reject);
    outgoing.end();
  });
  const token = pathname.slice(0, -"/files".length);
  for (const path of [pathname + fileName, token + "/r123/files" + fileName]) {
    const reply = await get(path);
    assert.equal(reply.status, 200);
    assert.equal(reply.headers["content-type"], "text/javascript");
    assert.equal(reply.headers["cache-control"], "no-store");
    assert.equal(reply.body, "export default 1;");
  }
  const page = await get(new URL(files.pageUrl).pathname);
  assert.equal(page.status, 200);
  assert.match(page.body, /src="render\.js"/);
  const font = await get(new URL(files.fontBase).pathname + "fixture.woff2");
  assert.equal(font.headers["content-type"], "font/woff2");
  assert.equal(font.body, "font contents");
  for (const path of ["/files" + fileName, "/wrong/files" + fileName, pathname + "/../" + fileName,
    pathname + "/%2e%2E/" + fileName, pathname + "/%2e%2e%2f" + fileName, token + "/fonts/../fixture.woff2"]) {
    assert.equal((await get(path)).status, 404, path);
  }
  assert.equal((await get(pathname + fileName, { host: "foreign.example" })).status, 404);
});

test("the sheet opener chooses the platform command and keeps a Windows URL out of cmd syntax", () => {
  const url = "http://127.0.0.1:1234/token/folder%20name?x=%PATH%&y=^!";
  assert.deepEqual(sheet.sheetOpener(url, "darwin"), { file: "/usr/bin/open", args: [url] });
  assert.deepEqual(sheet.sheetOpener(url, "linux"), { file: "xdg-open", args: [url] });
  const windows = sheet.sheetOpener(url, "win32");
  assert.equal(windows.file, "cmd.exe");
  assert.deepEqual(windows.args, ["/d", "/v:off", "/s", "/c", 'start "" "%DM_REVIEW_URL%"']);
  assert.equal(windows.options.env.DM_REVIEW_URL, url);
  assert.equal(windows.options.windowsVerbatimArguments, true);
  assert.equal(sheet.sheetOpener('http://localhost/"', "win32"), undefined);
});
