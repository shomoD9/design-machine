/* Exercises the editor store with fake Claude namespaces, local storage, browser APIs and time. */
import assert from "node:assert/strict";
import test from "node:test";
import { openStore } from "../web/store.js";

// Fakes provide the same frozen records and promise boundaries as the platform.
const design = name => ({ v: 1, name, kinds: { shape: { by: "machine" }, own: { by: "you" } } });
const deferred = () => Promise.withResolvers();
const turn = () => new Promise(resolve => setImmediate(resolve));
const snap = (id, value, fromCache = false) => ({
  id, exists: value !== undefined, metadata: { fromCache }, data: () => Object.freeze(value),
});
const host = namespaces => ({ async use(name) { return namespaces[name] ?? null; } });
function storage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}
function dbStore(get, set, options = {}) {
  const db = { doc: path => { assert.equal(path, "designs/main"); return { get, set }; } };
  return openStore({ claude: host({ db }), ...options });
}

// Opening and timeouts leave the saved copy alone until the read gate is known.
test("a cached miss stays unread, including on explicit flush", async () => {
  const store = await dbStore(() => snap("main", undefined, true), () => assert.fail("unexpected write"));
  assert.equal(store.where, "db");
  assert.equal(store.design, null);
  assert.equal(store.canSave, false);
  const statuses = [];
  const off = store.onStatus(value => statuses.push(value));
  store.save(design("New"));
  await store.flush();
  off();
  store.save(design("Later"));
  assert.deepEqual(statuses, ["unread", "unread", "unread"]);
});

test("a stalled read times out and a late answer cannot reopen saving", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const read = deferred();
  const set = t.mock.fn();
  const opening = dbStore(() => read.promise, set, { timeout: 50 });
  await turn();
  t.mock.timers.tick(50);
  const store = await opening;
  assert.equal(store.where, "db");
  assert.equal(store.canSave, false);
  read.resolve(snap("main"));
  await turn();
  store.save(design("New"));
  await store.flush();
  assert.equal(set.mock.callCount(), 0);
});

test("an edit queued before opening waits for the stored design and revision", async t => {
  const read = deferred();
  const set = t.mock.fn();
  const old = design("Saved");
  const opening = dbStore(() => read.promise, set);
  const edited = opening.then(async store => {
    assert.deepEqual(store.design, old);
    store.save(design("Edited"));
    await store.flush();
  });
  await turn();
  assert.equal(set.mock.callCount(), 0);
  read.resolve(snap("main", { v: 1, json: JSON.stringify(old), rev: 8 }, true));
  await edited;
  const [saved] = set.mock.calls[0].arguments;
  assert.equal(saved.rev, 9);
  assert.equal(saved.name, "Edited");
  assert.deepEqual(JSON.parse(saved.json).kinds, { own: { by: "you" } });
});

test("denied, broken or stalled DB permission never falls through to local storage", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const local = { getItem: t.mock.fn(), setItem: t.mock.fn() };
  for (const use of [() => null, () => Promise.reject(new Error("offline")), () => deferred().promise]) {
    const opening = openStore({ claude: { use }, local, timeout: 10 });
    await turn();
    t.mock.timers.tick(10);
    const store = await opening;
    assert.equal(store.where, "none");
    assert.equal(store.canSave, false);
    store.save(design("New"));
    await store.flush();
  }
  assert.equal(local.getItem.mock.callCount(), 0);
  assert.equal(local.setItem.mock.callCount(), 0);
});

// Time controls establish debounce boundaries and make overlapping writes deterministic.
test("local saves debounce from the final call and skip unchanged JSON", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 });
  const local = storage();
  const store = await openStore({ id: "custom", local });
  assert.equal(store.where, "local");
  assert.equal(store.canSave, true);
  store.save(design("First"));
  t.mock.timers.tick(1100);
  store.save(design("Last"));
  t.mock.timers.tick(1199);
  await turn();
  assert.equal(local.getItem("desma:custom"), null);
  t.mock.timers.tick(1);
  await turn();
  const source = local.getItem("desma:custom");
  assert.deepEqual(JSON.parse(source), { v: 1, name: "Last", at: 2300, rev: 1,
    json: JSON.stringify({ ...design("Last"), kinds: { own: { by: "you" } } }) });
  const reopened = await openStore({ id: "custom", local });
  assert.equal(reopened.design.name, "Last");
  t.mock.timers.tick(50);
  reopened.save(design("Last"));
  await reopened.flush();
  assert.equal(local.getItem("desma:custom"), source);
});

test("edits during a write coalesce and flush waits for the queued change", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const first = deferred(), second = deferred();
  const set = t.mock.fn(record => record.rev === 1 ? first.promise : second.promise);
  const store = await dbStore(() => snap("main"), set);
  store.save(design("First"));
  t.mock.timers.tick(1200);
  await turn();
  assert.equal(set.mock.callCount(), 1);
  store.save(design("Skip"));
  store.save(design("Newest"));
  t.mock.timers.tick(1200);
  await turn();
  assert.equal(set.mock.callCount(), 1);
  let flushed = false;
  const flushing = store.flush().then(() => { flushed = true; });
  first.resolve();
  await turn();
  assert.equal(flushed, false);
  assert.deepEqual(set.mock.calls.map(call => call.arguments[0].name), ["First", "Newest"]);
  second.resolve();
  await flushing;
});

test("a failed write stays queued until a later save or flush", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let fail = true;
  const set = t.mock.fn(async () => { if (fail) throw new Error("offline"); });
  const store = await dbStore(() => snap("main"), set);
  const statuses = [];
  store.onStatus(value => statuses.push(value));
  store.save(design("Retained"));
  await store.flush();
  t.mock.timers.tick(60000);
  await turn();
  assert.equal(set.mock.callCount(), 1);
  fail = false;
  await store.flush();
  assert.deepEqual(set.mock.calls.map(call => call.arguments[0].rev), [1, 1]);
  assert.deepEqual(set.mock.calls.map(call => call.arguments[0].name), ["Retained", "Retained"]);
  assert.deepEqual(statuses, ["saved", "saving", "failed", "saving", "saved"]);
});

// Duplicate snapshots and acknowledgement failures must never execute an inbox ID twice.
test("inbox applies both encodings oldest first and acknowledges results once", async t => {
  let emit;
  const gate = deferred();
  const off = t.mock.fn();
  const calls = [];
  const db = {
    doc(path) {
      if (path === "designs/main") return { get: () => snap("main") };
      return { async update(value) { calls.push([path, value]); if (path === "inbox/old") throw Error("offline"); } };
    },
    collection(name) { assert.equal(name, "inbox"); return { onSnapshot(fn) { emit = fn; return off; } }; },
  };
  const store = await openStore({ claude: host({ db }) });
  const applied = [];
  const unsubscribe = store.onInbox(async ({ label, ops }) => {
    applied.push([label, ops]);
    if (label === "Old") await gate.promise;
    return [{ ok: true }];
  });
  const ops = [{ op: "design.set", set: { name: "Example" } }];
  const batch = { docs: [snap("new", { label: "New", ops, at: 20 }), snap("old", { label: "Old", json: JSON.stringify(ops), at: 10 }),
    snap("done", { at: 0, done: true })] };
  emit(batch);
  emit(batch);
  assert.deepEqual(applied, [["Old", ops]]);
  gate.resolve();
  await turn();
  emit(batch);
  unsubscribe();
  assert.deepEqual(applied, [["Old", ops], ["New", ops]]);
  assert.deepEqual(calls, ["old", "new"].map(id => [`inbox/${id}`, { done: true, results: '[{"ok":true}]' }]));
  assert.equal(off.mock.callCount(), 1);
});

// The browser decoder is injectable on both paths, while local paths keep their real sizing logic.
test("uploads send the original Blob to assets or embed a scaled image", async t => {
  const blob = new File(["pixels"], "Test image.png", { type: "image/png" });
  const close = t.mock.fn();
  const toDataURL = t.mock.fn(() => "data:image/png;base64,cGl4ZWxz");
  const measure = t.mock.fn(async () => ({ w: 1010, h: 4000, toDataURL, close }));
  const upload = t.mock.fn(async () => ({ id: "test-asset", url: "/ignored" }));
  const remote = await openStore({ claude: host({ assets: { upload } }), measure });
  assert.deepEqual(await remote.upload(blob), { src: "/_blob/test-asset", w: 1010, h: 4000, name: "Test image" });
  assert.deepEqual(upload.mock.calls[0].arguments, [blob]);
  assert.equal(toDataURL.mock.callCount(), 0);
  const local = await openStore({ local: storage(), measure });
  assert.deepEqual(await local.upload(blob), { src: "data:image/png;base64,cGl4ZWxz", w: 404, h: 1600, name: "Test image" });
  assert.deepEqual(toDataURL.mock.calls[0].arguments, [404, 1600]);
  assert.equal(close.mock.callCount(), 2);
});

test("downloads use the namespace and report a declined save", async t => {
  const blob = new Blob(["file"]);
  const save = t.mock.fn(async ({ filename }) => { if (filename === "no.png") throw Error("declined"); });
  const store = await openStore({ claude: host({ downloads: { save } }) });
  assert.equal(await store.download("yes.png", blob), true);
  assert.equal(await store.download("no.png", blob), false);
  assert.deepEqual(save.mock.calls[0].arguments, [{ filename: "yes.png", data: blob }]);
});

test("the local download clicks an anchor and revokes its URL", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const anchor = { click: t.mock.fn() };
  const blob = new Blob(["file"]);
  globalThis.document = { createElement: tag => { assert.equal(tag, "a"); return anchor; } };
  t.after(() => { delete globalThis.document; });
  const create = t.mock.method(URL, "createObjectURL", () => "blob:test");
  const revoke = t.mock.method(URL, "revokeObjectURL", () => {});
  const store = await openStore({ local: storage() });
  assert.equal(await store.download("design.png", blob), true);
  assert.equal(anchor.download, "design.png");
  assert.equal(anchor.click.mock.callCount(), 1);
  assert.deepEqual(create.mock.calls[0].arguments, [blob]);
  t.mock.timers.tick(0);
  assert.deepEqual(revoke.mock.calls[0].arguments, ["blob:test"]);
});

test("ask resolves once and caches a sample timeout", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sample = deferred();
  const use = t.mock.fn(name => name === "sample" ? sample.promise : null);
  const store = await openStore({ claude: { use }, timeout: 10 });
  const asking = store.ask();
  assert.equal(store.ask(), asking);
  await turn();
  t.mock.timers.tick(10);
  assert.equal(await asking, null);
  sample.resolve(() => {});
  assert.equal(await store.ask(), null);
  assert.deepEqual(use.mock.calls.map(call => call.arguments[0]), ["db", "sample"]);
});
