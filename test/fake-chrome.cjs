#!/usr/bin/env node
/*
 * fake-chrome.cjs stands in for an installed browser in daemon.test.mjs and ping.test.mjs.
 * It answers real renderer.js requests on pipes 3 and 4 and returns deterministic render data.
 */

const assert = require("node:assert/strict");
const { appendFileSync, createReadStream, createWriteStream } = require("node:fs");
const { setTimeout: delay } = require("node:timers/promises");

const flags = process.argv.slice(2);
assert.ok(flags.includes("--remote-debugging-pipe") && flags.includes("--headless=new"));
assert.ok(flags.some((flag) => flag.startsWith("--user-data-dir=")));
assert.equal(flags.some((flag) => flag.startsWith("--remote-debugging-port")), false);
if (process.env.DM_TEST_ABORT_CHROME) process.exit(134);

const fromParent = createReadStream(null, { fd: 3, encoding: "utf8" });
const toParent = createWriteStream(null, { fd: 4 });
const send = (message) => toParent.write(JSON.stringify(message) + "\0");
const pages = new Map();
let nextPage = 0;

async function handle({ id, method, params, sessionId }) {
  const page = pages.get(sessionId);
  const reply = (result = {}) => send({ id, result, sessionId });
  const event = (method, params) => send({ method, params, sessionId });

  switch (method) {
    case "Target.createTarget": {
      if (!nextPage && process.env.DM_TEST_READY_DELAY) await delay(Number(process.env.DM_TEST_READY_DELAY));
      const targetId = String(++nextPage);
      pages.set(targetId, { used: false });
      return reply({ targetId });
    }
    case "Target.attachToTarget": return reply({ sessionId: params.targetId });
    case "Runtime.enable":
    case "Inspector.enable":
    case "Page.enable":
    case "Page.setLifecycleEventsEnabled":
      assert.ok(page);
      return reply();
    case "Runtime.terminateExecution":
      assert.ok(page);
      if (process.env.DM_TEST_DESTROYED) appendFileSync(process.env.DM_TEST_DESTROYED, "destroyed\n");
      return reply();
    case "Emulation.setDeviceMetricsOverride":
      assert.deepEqual(params, { width: 800, height: 600, deviceScaleFactor: 1, mobile: false });
      return reply();
    case "Page.navigate": {
      assert.ok(page);
      assert.match(params.url, /^http:\/\/127\.0\.0\.1:\d+\/[a-z0-9]+\/dist\/render\.html$/);
      event("Page.lifecycleEvent", { name: "load", loaderId: "render-page" });
      return reply({ loaderId: "render-page" });
    }
    case "Target.closeTarget":
      assert.ok(pages.delete(params.targetId));
      return reply({ success: true });
    case "Browser.close":
      // Chrome exits with outstanding page commands when its owner closes the browser.
      process.exit(0);
    case "Runtime.evaluate":
      assert.equal(params.awaitPromise, true);
      assert.equal(params.returnByValue, true);
      if (params.expression === 'typeof gmRender === "function"') return reply({ result: { value: true } });
      break;
    default:
      throw new Error("Unexpected CDP call " + method);
  }

  assert.equal(page.used, false, "each job starts on a fresh target");
  page.used = true;
  const job = JSON.parse(params.expression.slice("gmRender(".length, -1));
  const values = job.values ?? {};
  event("Runtime.consoleAPICalled", { type: "log", args: [{ value: "piece rendered" }] });
  if (values.exception) event("Runtime.exceptionThrown", { exceptionDetails: { exception: { description: "fixture exception" } } });
  if (values.crash) process.exit(99);
  if (values.hang) return;
  // A delayed script can send its old result even after its target was closed.
  if (values.delay) await delay(values.delay);
  if (values.fail) return reply({ result: { value: { error: "piece failed" } } });
  const bytes = (name, seed) => Buffer.from(JSON.stringify({ name, seed, values, frame: job.frame, crop: job.crop })).toString("base64");
  const sheet = bytes("sheet");
  return reply({ result: { value: {
    out: job.seeds.map((seed) => ({
      seed, png: values.large ? Buffer.alloc(values.large, 1).toString("base64") : bytes("png", seed),
      gif: job.frame === undefined ? bytes("gif", seed) : undefined,
      crop: job.crop ? bytes("crop", seed) : undefined, preview: job.preview ? bytes("preview", seed) : undefined,
      result: { ms: process.env.GM_HEADLESS_PROFILE ? 12 : 8, checks: [], elements: [], grids: [] }, stats: {},
    })),
    sheet,
  } } });
}

// Parent writes may split or combine messages; use the same wire framing as Chrome.
let rest = "";
fromParent.on("data", (chunk) => {
  const messages = (rest + chunk).split("\0");
  rest = messages.pop();
  for (const message of messages) void handle(JSON.parse(message));
});
fromParent.on("end", () => process.exit(0));
