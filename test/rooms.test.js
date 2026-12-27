/* Exercises Home's room decisions using frames, timers and history with no browser. test/index.js also loads this suite. */
import assert from "node:assert/strict";
import test from "node:test";
import { createRooms } from "../web/rooms.js";
import { shell } from "../web/shell.js";

const base = "http://127.0.0.1:4187";
const settle = async () => { for (let n = 0; n < 6; n++) await Promise.resolve(); };

// Keep every frame's own window, and let only a history traversal send popstate.
function setup() {
  const frames = [], homes = [], covers = [], messages = [], failures = [], outside = [], history = ["/"], timers = new Map();
  let index = 0, url = new URL(base), listen, time = 0, serial = 0;
  const opener = { isConnected: true, focus() { doc.activeElement = this; } };
  const doc = {
    activeElement: opener, body: { append: (frame) => frames.push(frame) },
    createElement() {
      const frame = {
        contentWindow: {}, attrs: {}, classList: { toggle: (_, on) => { frame.on = on; } },
        setAttribute: (name, value) => { frame.attrs[name] = value; },
        remove: () => { frames.splice(frames.indexOf(frame), 1); },
        focus: () => { doc.activeElement = frame; },
      };
      return frame;
    },
  };
  const win = {
    document: doc,
    location: {
      get origin() { return url.origin; }, get pathname() { return url.pathname; },
      get search() { return url.search; }, get hash() { return url.hash; },
      get href() { return url.href; }, set href(to) { outside.push(to); url = new URL(to, url); },
    },
    history: {
      pushState(_, __, to) { history.splice(++index, history.length, to); url = new URL(to, base); },
      replaceState(_, __, to) { history[index] = to; url = new URL(to, base); },
    },
    setTimeout(fn, ms) { timers.set(++serial, { fn, when: time + ms }); return serial; },
    clearTimeout(id) { timers.delete(id); },
    addEventListener(type, fn) { assert.equal(type, "popstate"); listen = fn; },
  };
  const rooms = createRooms({
    home: (hash) => homes.push(hash), cover: (on) => covers.push(on), tell: (value) => messages.push(value),
    failed: (guest) => failures.push(guest), artFor: (id) => id === "a" ? "/api/designs/a/thumb?at=1" : undefined,
  }, win);
  const tick = async (ms) => {
    const end = time + ms;
    while (true) {
      const next = [...timers].sort(([, a], [, b]) => a.when - b.when).find(([, t]) => t.when <= end);
      if (!next) break;
      const [id, { fn, when }] = next;
      time = when; timers.delete(id); fn(); await settle();
    }
    time = end;
  };
  const pop = (to) => { index = to; url = new URL(history[to], base); return listen(); };
  const arrive = (frame, app = {}) => rooms.arrive(frame.contentWindow, app);
  const visible = () => frames.filter((frame) => frame.on);
  return { rooms, win, frames, homes, covers, messages, failures, outside, history, opener, tick, pop, arrive, visible };
}

// Completing an opening after the child has received its design mirrors the editor's module startup.
async function open(world, id, app = {}) {
  const entered = world.rooms.enter(id), frame = world.frames.at(-1);
  app = { shown() {}, close() {}, ...app };
  assert.equal((await world.arrive(frame, app)).id, id);
  world.rooms.built(frame.contentWindow, app);
  await entered;
  return frame;
}

test("the spare gets its design and picture while Home stays visible until the editor is built", async () => {
  const w = setup(), { rooms, frames, win } = w, hints = [], shown = [];
  rooms.prepare(); rooms.prepare(); rooms.hint("a");
  assert.equal(frames.length, 1);
  const frame = frames[0], app = { warm: (id) => hints.push(id), shown: () => shown.push(win.document.activeElement) };
  const given = w.arrive(frame, app);
  assert.equal(frame.src, "/edit?wait");
  assert.equal(frame.title, "Editor");
  assert.equal(frame.tabIndex, -1);
  assert.equal(frame.attrs["aria-hidden"], "true");
  assert.equal(frame.inert, true);
  assert.deepEqual(hints, ["a"]);
  rooms.begin("a");
  assert.deepEqual(await given, { id: "a", art: "/api/designs/a/thumb?at=1" });
  const entering = rooms.enter("a");
  assert.deepEqual(w.visible(), []);
  assert.deepEqual(w.history, ["/"]);
  rooms.built(frame.contentWindow, app);
  await entering;
  assert.deepEqual(w.visible(), [frame]);
  assert.equal(rooms.guest, frame.contentWindow);
  assert.equal(frame.attrs["aria-hidden"], "false");
  assert.equal(frame.inert, false);
  assert.deepEqual(shown, [frame]);
  assert.deepEqual(w.covers, [true]);
  assert.deepEqual(w.history, ["/", "/edit?design=a"]);
  assert.equal(frames.length, 2);
});

test("a press on A can be abandoned for B, and double clicks on B enter once", async () => {
  const w = setup(), { rooms, frames } = w;
  rooms.begin("a");
  const a = frames[0], aGiven = w.arrive(a);
  const first = rooms.enter("b"), second = rooms.enter("b"), b = frames[0];
  assert.notEqual(a, b);
  assert.deepEqual(await aGiven, { id: "a", art: "/api/designs/a/thumb?at=1" });
  assert.deepEqual(await w.arrive(b), { id: "b", art: undefined });
  rooms.built(a.contentWindow, { shown: () => assert.fail("Superseded room was shown") });
  rooms.built(b.contentWindow, { shown() {} });
  await Promise.all([first, second]);
  await rooms.enter("b");
  assert.deepEqual(w.history, ["/", "/edit?design=b"]);
  assert.deepEqual(w.visible(), [b]);
  assert.equal(frames.length, 2);
});

test("the frame from a press without a click expires and late callbacks cannot bring it back", async () => {
  const w = setup(), { rooms, frames } = w;
  rooms.begin("a"); const a = frames[0], stopped = [];
  await w.arrive(a, { cancel: () => stopped.push(a) });
  await w.tick(3999); assert.equal(frames[0], a);
  await w.tick(1); assert.equal(frames.length, 1); assert.notEqual(frames[0], a);
  assert.deepEqual(stopped, [a]);
  assert.equal(w.arrive(a), null);
  assert.deepEqual(w.history, ["/"]);
});

test("Home cancels a pending opening before it can change the address", async () => {
  const w = setup(), { rooms, frames } = w;
  const entered = rooms.enter("a"), a = frames[0];
  await w.arrive(a); rooms.go("/");
  rooms.built(a.contentWindow, { shown: () => assert.fail("Cancelled room was shown") });
  await entered;
  assert.deepEqual(w.visible(), []);
  assert.deepEqual(w.history, ["/"]);
  assert.deepEqual(w.homes, [""]);
  assert.equal(frames.length, 1);
});

test("a second design leaves the first visible until built, and Back and Forward take the latest turn", async () => {
  const w = setup(), { rooms, frames } = w;
  const a = await open(w, "a"), bOpen = rooms.go("/edit?design=b"), b = frames.at(-1);
  assert.deepEqual(w.visible(), [a]);
  await w.arrive(b); rooms.built(b.contentWindow, { shown() {} }); await bOpen;
  assert.deepEqual(w.visible(), [b]);
  assert.equal(frames.includes(a), false);
  const back = w.pop(1), nextA = frames.at(-1);
  await w.arrive(nextA); await w.pop(0);
  const forward = w.pop(1), lastA = frames.at(-1);
  await w.arrive(lastA);
  rooms.built(nextA.contentWindow, { shown: () => assert.fail("Discarded history choice was shown") });
  rooms.built(lastA.contentWindow, { shown() {} });
  await Promise.all([back, forward]);
  assert.deepEqual(w.history, ["/", "/edit?design=a", "/edit?design=b"]);
  assert.deepEqual(w.visible(), [lastA]);
  assert.notEqual(lastA, a);
  assert.equal(frames.length, 2);
});

test("returning Home keeps a retired frame until its slow or rejected flush settles", async () => {
  for (const failure of [false, true]) {
    const w = setup(), { rooms, frames, win } = w;
    let finish, reject, saved = false;
    const flush = new Promise((resolve, no) => { finish = resolve; reject = no; });
    const frame = await open(w, "a", {
      close: async () => { await flush; saved = true; },
    });
    rooms.go("/#new");
    assert.equal(rooms.guest, undefined);
    assert.equal(win.document.activeElement, w.opener);
    assert.equal(frame.inert, true);
    assert.deepEqual(w.homes, ["#new"]);
    assert.deepEqual(w.history, ["/", "/edit?design=a", "/"]);
    assert.deepEqual(w.messages, [{ type: "title", title: "Desma" }]);
    await w.tick(6000);
    assert.equal(frames.includes(frame), true);
    assert.equal(saved, false);
    if (failure) reject(new Error("Store refused the batch")); else finish();
    await settle();
    assert.equal(frames.includes(frame), false);
    assert.equal(frames.length, 1);
    assert.equal(saved, !failure);
  }
});

test("an opening error can be shown and the editor can return Home with its hash", async () => {
  const w = setup(); let error;
  const frame = await open(w, "gone", { shown: () => { error = "missing design"; } });
  assert.equal(error, "missing design");
  w.rooms.go("/#gone=gone&name=Old", { from: frame.contentWindow });
  await settle();
  assert.deepEqual(w.homes, ["#gone=gone&name=Old"]);
  assert.equal(w.frames.length, 1);
});

test("the four second limit shows an editor that is still opening, or keeps Home if the frame never started", async () => {
  const w = setup(), { rooms, frames } = w, seen = [];
  const opening = rooms.enter("slow"), frame = frames[0];
  await w.arrive(frame, { shown: () => seen.push("opening") });
  await w.tick(4000); await opening;
  assert.deepEqual(w.visible(), [frame]);
  rooms.built(frame.contentWindow, { shown: () => seen.push("built") });
  assert.deepEqual(seen, ["opening", "built"]);
  rooms.go("/");
  const other = rooms.enter("blocked");
  await w.tick(4000); await other;
  assert.deepEqual(w.visible(), []);
  assert.equal(frames.length, 1);
  assert.deepEqual(w.failures, [undefined]);
  assert.equal(w.win.location.pathname, "/");
});

test("only Home and designs are room addresses, and an old editor cannot navigate on deletion", async () => {
  const w = setup(), { rooms } = w;
  const a = await open(w, "a"), b = await open(w, "b");
  assert.equal(rooms.near("/#new"), true);
  assert.equal(rooms.near(base + "/edit?design=a"), true);
  for (const to of ["/edit?wait", "/brand?id=brand--x", "claude://new", "codex://new", "https://example.net/edit?design=a"]) assert.equal(rooms.near(to), false);
  rooms.go("/", { from: a.contentWindow });
  assert.deepEqual(w.visible(), [b]);
  rooms.go("codex://new", { from: b.contentWindow });
  await w.tick(0);
  assert.deepEqual(w.outside, ["codex://new"]);
  rooms.go("/brand?id=brand--x");
  assert.deepEqual(w.outside, ["codex://new", "/brand?id=brand--x"]);
});

test("the native shell sends menu commands and desma open to the visible room", async (t) => {
  const w = setup(), calls = [], menu = globalThis.menu, visit = globalThis.visit;
  t.after(() => { globalThis.menu = menu; globalThis.visit = visit; });
  shell({ visit: w.rooms.go, home: () => calls.push("home") }, null, w.rooms);
  globalThis.menu("home");
  const entered = globalThis.visit("/edit?design=a"), a = w.frames.at(-1);
  await w.arrive(a); w.rooms.built(a.contentWindow, { shown() {} }); await entered;
  a.contentWindow.menu = (name) => calls.push(name);
  a.contentWindow.visit = (to) => { calls.push(to); return w.rooms.go(to, { from: a.contentWindow }); };
  globalThis.menu("undo");
  const next = globalThis.visit("/edit?design=b"), b = w.frames.at(-1);
  assert.deepEqual(w.visible(), [a]);
  await w.arrive(b); w.rooms.built(b.contentWindow, { shown() {} }); await next;
  assert.deepEqual(w.visible(), [b]);
  assert.deepEqual(calls, ["home", "undo", "/edit?design=b"]);
});
