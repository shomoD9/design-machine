/* Checks in a real browser that what an agent does never takes a control out of a person's hand: a slider stays under the pointer and a
   field keeps its caret while the agent comments and its status changes. Run it by hand after a change to web/editor.js or web/panels.js:
     PLAYWRIGHT=<package.json beside playwright-core> node scripts/hold-smoke.mjs
   It uses target/desma and a throwaway library, and takes about ten seconds. DESMA_WEB names another copy of web/ to check. */
import assert from "node:assert/strict"; import { createRequire } from "node:module"; import { execFile, execFileSync } from "node:child_process"; import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const root = path.resolve(import.meta.dirname, ".."), web = process.env.DESMA_WEB || path.join(root, "web"), state = fs.mkdtempSync(path.join(os.tmpdir(), "desma-hold-")); fs.chmodSync(state, 0o700);
const { sample } = await import(path.join(root, "web/sample.js")), { KINDS } = await import(path.join(root, "web/kinds.js"));
const env = { ...process.env, DESMA_STATE: state, DESMA_OPEN: "/usr/bin/true", DESMA_WEB: web, DESMA_AGENT: "Claude" }, desma = path.join(root, "target/desma"), run = (...a) => execFileSync(desma, a, { env, encoding: "utf8" }).trim(), later = (...a) => new Promise((ok) => execFile(desma, a, { env }, ok));
let browser;
try {
  run("new", "Held", "--size", "1080x1350"); const id = run("list").split(/\s/)[0], ops = path.join(state, "ops.jsonl"); fs.writeFileSync(ops, sample(KINDS).pages[0].els.map((el) => JSON.stringify({ op: "add", el })).join("\n")); run("apply", id, "--label", "Poster", ops);
  browser = await createRequire(process.env.PLAYWRIGHT)("playwright-core").chromium.launch({ channel: "chrome" }); const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
  await page.goto(run("link", id)).catch(() => {}); await page.goto(new URL(`/edit?design=${id}`, page.url()).href).catch(() => {}); await page.waitForFunction(() => globalThis.editor?.panels); await page.waitForTimeout(500);
  const open = (what) => page.evaluate((w) => { editor.select([w]); editor.panel("tweak", true); }, what);
  // How often the page heard from the agent, so that a check in which nothing happened cannot pass.
  await page.evaluate(() => { globalThis.heard = 0; for (const on of ["onlinks", "onTalk"]) editor.store[on](() => { heard++; }); }); const sheet = JSON.parse(run("show", id)).pages[0].id, said = () => page.evaluate(() => heard), speak = (words) => later("comment", id, sheet, words, "--at", "100,100");

  await open("moon"); const slider = page.locator("#panel input[type=range]").first(), box = await slider.boundingBox(), from = await slider.evaluate((i) => { globalThis.held = i; return (i.value - i.min) / (i.max - i.min); }), at = (t) => page.mouse.move(box.x + 7 + (box.width - 14) * t, box.y + box.height / 2);
  await at(from); await page.mouse.down(); const before = await said(); for (let k = 1; k <= 30; k++) { if (k === 8) await speak("Fewer lines?"); await at(from + (0.06 - from) * (k / 30)); await page.waitForTimeout(40); }
  assert.ok((await said()) > before, "the page heard nothing from the agent during the drag, so nothing was checked"); assert.ok(await page.evaluate(() => held.isConnected), "the slider was replaced during the drag"); assert.ok(+(await slider.inputValue()) < 20, `the drag stopped at ${await slider.inputValue()}`); await page.mouse.up();

  await open("title"); const field = page.locator("#panel textarea").first(); await field.click(); const seen = await said(); await page.keyboard.type("Slow"); await speak("Shorter?"); await page.waitForTimeout(400); await page.keyboard.type(" water"); await page.waitForTimeout(200);
  assert.ok((await said()) > seen, "the page heard nothing from the agent while typing, so nothing was checked"); assert.ok((await page.evaluate(() => editor.page.els.find((e) => e.id === "title").p.text)).includes("Slow water"), "the field lost its caret"); console.log("hold-smoke: ok");
} finally { await browser?.close(); try { process.kill(JSON.parse(fs.readFileSync(path.join(state, "server.json"), "utf8")).pid); } catch { /* it was not running */ } fs.rmSync(state, { recursive: true, force: true }); }
process.exit(process.exitCode ?? 0);
