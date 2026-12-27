/* Exercises the live store through an ordered fake server and measures the editor's local path. */
import assert from "node:assert/strict";
import test from "node:test";
import { openLive } from "../web/live.js";
import { createLog } from "../web/replica.js";
import { apply, box, design, random, snapshot } from "./replica.test.js";

// Deliver each connection's events in order, independently of HTTP response order and loss.
function server(base, n = () => 0) {
  const log = createLog(base), seen = new Map(), streams = new Map(), requests = [];
  const faults = [], held = new Set();
  let rev = 0, connections = 0;
  class Events {
    constructor(url) {
      this.client = new URL(url, "http://local").searchParams.get("client");
      this.listeners = new Map();
      this.epoch = 0;
      streams.set(this.client, this);
      connections++;
      greet(this);
    }
    addEventListener(type, fn) { this.listeners.set(type, fn); }
    close() { this.closed = true; this.epoch++; }
    emit(type, data) {
      if (!this.closed) this.listeners.get(type)?.(data === undefined ? {} : { data: JSON.stringify(data) });
    }
  }
  function greet(stream, delay = 1) {
    const epoch = ++stream.epoch;
    stream.online = false;
    setTimeout(() => {
      if (stream.epoch !== epoch) return;
      stream.online = true;
      stream.tail = Date.now();
      stream.emit("open");
      stream.emit("open", { rev, base, commands: log.commands,
        yours: [...seen].filter(([, entry]) => entry.client === stream.client).map(([id]) => id) });
    }, delay);
  }
  function accept(client, commands) {
    const fresh = [], results = [];
    for (const command of commands) {
      if (!seen.has(command.id)) {
        seen.set(command.id, { client, result: log.run(command) });
        fresh.push(command);
      }
      results.push(seen.get(command.id).result);
    }
    if (fresh.length) {
      const event = { rev: ++rev, client, commands: fresh };
      for (const stream of streams.values()) {
        if (!stream.online || stream.closed) continue;
        const epoch = stream.epoch;
        stream.tail = Math.max(Date.now(), stream.tail) + 1 + n(3);
        setTimeout(() => {
          if (stream.epoch === epoch && !stream.skip) stream.emit("run", event);
          stream.skip = false;
        }, stream.tail - Date.now());
      }
    }
    return { rev, results };
  }
  const fetch = (url, options) => {
    assert.match(url, /\/api\/designs\/d\/run$/);
    const batch = JSON.parse(options.body);
    assert.ok(!held.has(batch.client), "one request in flight per client");
    held.add(batch.client);
    const fault = faults.shift();
    requests.push({ ...batch, at: Date.now() });
    return new Promise((resolve, reject) => setTimeout(() => {
      const body = typeof fault === "number" ? null : accept(batch.client, batch.commands);
      setTimeout(() => {
        held.delete(batch.client);
        if (fault === "lost response") reject(new Error("Socket closed after commit"));
        else resolve(Response.json(body, { status: typeof fault === "number" ? fault : 200 }));
      }, 1 + n(7));
    }, 1 + n(7)));
  };
  return { log, seen, streams, requests, faults, accept, get connections() { return connections; },
    open: (client, every = 4) => openLive({ design: "d", client, Events, fetch, every }),
    lose: (client, delay = 20) => greet(streams.get(client), delay) };
}

// Advance timers one millisecond at a time to interleave event delivery with promise continuations.
function clock(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 0 });
  return async ms => {
    for (let i = 0; i < ms; i++) {
      t.mock.timers.tick(1);
      for (let j = 0; j < 4; j++) await Promise.resolve();
    }
  };
}

test("three windows converge after random edits and losses across 200 seeds", async t => {
  const tick = clock(t);
  for (let seed = 1; seed <= 200; seed++) {
    const n = random(seed), net = server({ design: design(3) }, n);
    const opening = Promise.all(["a", "b", "c"].map(client => net.open(client)));
    await tick(1);
    const clients = await opening;
    net.faults.push("lost response");
    let issued = 0;
    for (let i = 0; i < 90; i++) {
      const { doc } = clients[n(3)], by = n(2) ? "you" : "claude", move = { by, label: `Edit ${i}`, merge: by };
      const target = doc.state.pages[0].els[n(doc.state.pages[0].els.length)]?.id ?? "missing";
      switch (n(12)) {
        case 0: doc.begin(move); break;
        case 1: doc.end(); break;
        case 2: doc.undo(); break;
        case 3: doc.redo(); break;
        case 4: doc.goto(n(doc.history.length + 1)); break;
        case 5: doc.apply([{ op: "add", page: "p", el: box(undefined) }], move); break;
        case 6: doc.apply([{ op: "remove", id: target }], move); break;
        default: doc.apply([{ op: "set", id: target, set: { x: n(200) } }], move);
      }
      issued++;
      if (i === 17) net.lose("b");
      await tick(n(4));
    }

    // A lost connection can leave its optimistic edits queued while two other windows keep editing.
    await tick(670);
    await Promise.all(clients.map(live => live.flush()));
    const expected = snapshot(net.log.replica, true);
    assert.equal(net.seen.size, issued, `seed ${seed}: each ID accepted exactly once`);
    for (const live of clients) {
      assert.deepEqual(snapshot(live, true), { ...expected, comments: undefined }, `seed ${seed}`);
      live.close();
    }
    assert.ok(net.requests.reduce((count, batch) => count + batch.commands.length, 0) >= issued);
  }
});

test("head echoes are silent and rollback emits one change with the prior state and agent metadata", async t => {
  const tick = clock(t), net = server({ design: design() });
  const opening = net.open("local", 20);
  await tick(1);
  const live = await opening, events = [];
  live.doc.on(event => events.push(event));
  const ops = [{ op: "set", id: "e0", set: { x: 4, untransmitted: undefined } }];
  assert.deepEqual(live.doc.apply(ops, { label: "Nudge" }), [{ ok: true, id: "e0" }]);
  ops[0].set.x = 99;
  await tick(1);
  const first = live.doc.history[0];
  live.doc.apply([{ op: "set", id: "e0", set: { x: 8 } }], { label: "Local edit" });
  await tick(5);
  assert.equal(events.length, 2);
  assert.equal(net.log.replica.doc.find("e0").el.x, 4);

  // The first echo is agreed while the second edit is outstanding. Replay must retain the first step.
  const prev = live.doc.state;
  events.length = 0;
  net.accept("agent", [apply("agent-1", [{ op: "remove", id: "e0" }], { by: "claude", label: "Remove box", agent: "Codex" })]);
  await tick(1);
  assert.equal(events.length, 1);
  assert.equal(events[0].prev, prev);
  assert.equal(events[0].state, live.doc.state);
  assert.deepEqual([events[0].by, events[0].label, events[0].cause, events[0].agent], ["claude", "Remove box", "apply", "Codex"]);
  assert.equal(live.doc.find("e0"), null);
  assert.equal(live.doc.history[0].id, first.id);
  const finished = live.flush();
  await tick(42);
  await finished;
  assert.equal(events.length, 1);
  assert.deepEqual(live.doc.history, net.log.replica.doc.history);

  // An agent working in this window sends its name with each command. A person's commands have none.
  net.requests.length = 0;
  live.doc.begin({ by: "claude", label: "Turn", agent: "Gemini" });
  live.doc.apply([{ op: "page.set", id: "p", set: { bg: "#000" } }], { by: "claude", label: "Turn", agent: "Gemini" });
  live.doc.end();
  await tick(60);
  assert.deepEqual(net.requests.flatMap(batch => batch.commands).map(command => command.agent), ["Gemini", "Gemini", undefined]);
  assert.equal(events.at(-1).agent, "Gemini");
  assert.deepEqual(live.doc.history, net.log.replica.doc.history);

  // Ordinary local undo and redo return the step metadata immediately.
  const removed = live.doc.history.at(-1);
  assert.deepEqual(live.doc.undo(), removed);
  assert.deepEqual(live.doc.redo(), removed);
  live.close();
});

test("a replay whose final design is equal stays silent", async t => {
  const tick = clock(t), net = server({ design: design() });
  const opening = net.open("local");
  await tick(1);
  const live = await opening, events = [];
  live.doc.on(event => events.push(event));
  net.accept("agent", [apply("a", [{ op: "set", id: "e0", set: { x: 2 } }], { by: "claude" })]);
  live.doc.apply([{ op: "set", id: "e0", set: { x: 3 } }]);
  const pending = live.flush();
  await tick(10);
  await pending;
  assert.equal(events.length, 1);
  assert.equal(live.doc.history.length, 2);
  live.close();
});

test("flush waits for an edit that is still inside the forty millisecond send interval", async t => {
  const tick = clock(t), net = server({ design: design() }), opening = net.open("local", 40);
  await tick(1);
  const live = await opening;
  live.doc.apply([{ op: "set", id: "e0", set: { x: 7 } }]);
  await tick(5);
  live.doc.apply([{ op: "set", id: "e0", set: { y: 9 } }]);
  let saved = false;
  const flushed = live.flush().then(() => { saved = true; });
  await tick(30);
  assert.equal(net.requests.length, 1);
  assert.equal(saved, false);
  await tick(20);
  await flushed;
  assert.equal(net.requests.length, 2);
  assert.equal(net.log.replica.doc.state.pages[0].els[0].y, 9);
  live.close();
});

test("cancelling startup closes the stream even before an editor has a live store", async () => {
  const controller = new AbortController();
  let stream;
  const opening = openLive({ design: "d", client: "local", Events: class {
    constructor() { stream = this; }
    addEventListener() {}
    close() { this.closed = true; }
  }, signal: controller.signal });
  controller.abort();
  await assert.rejects(opening, { name: "AbortError" });
  assert.equal(stream.closed, true);
});

test("a retry preserves IDs and observes exponential backoff and the minimum send interval", async t => {
  const tick = clock(t), net = server({ design: design() });
  const opening = net.open("local", 40);
  await tick(1);
  const live = await opening, statuses = [];
  const off = live.onStatus(status => statuses.push(status));
  // The first retry can reach a restarted server before the Mac replaces its cookie.
  net.faults.push("lost response", 401, 502, 503, 503, 503);
  live.doc.apply([{ op: "set", id: "e0", set: { x: 7 } }]);
  const saved = live.flush();
  await tick(32000);
  await saved;
  assert.equal(net.seen.size, 1);
  assert.equal(net.requests.length, 7);
  assert.equal(new Set(net.requests.flatMap(batch => batch.commands.map(({ id }) => id))).size, 1);
  assert.deepEqual(net.requests.slice(1).map(({ at }, i) => at - net.requests[i].at), [502, 1002, 2002, 4002, 8002, 8002]);
  live.doc.apply([{ op: "set", id: "e0", set: { y: 3 } }]);
  const second = live.flush();
  await tick(60);
  await second;
  assert.ok(net.requests.at(-1).at - net.requests.at(-2).at >= 40);
  assert.deepEqual(statuses, ["saved", ...Array.from({ length: 6 }, () => ["saving", "failed"]).flat(),
    "saving", "saved", "saving", "saved"]);
  off();
  live.close();
});

test("a fresh open uses yours even when an echoed command was removed by compaction", async t => {
  const tick = clock(t), net = server({ design: design() });
  const opening = net.open("local", 4);
  await tick(1);
  const live = await opening, events = [];
  live.doc.on(event => events.push(event));
  net.lose("local", 10);
  net.faults.push("lost response");
  for (const x of [3, 4, 5]) live.doc.apply([{ op: "set", id: "e0", set: { x } }], { merge: "drag" });
  const flushed = live.flush();
  await tick(15);
  await flushed;
  assert.equal(net.log.commands.length, 1);
  assert.equal(net.requests.length, 1);
  assert.equal(events.at(-1).cause, "load");
  assert.equal(live.doc.history[0].ops, 1);
  assert.deepEqual(snapshot(live, true).history, snapshot(net.log.replica, true).history);
  assert.equal(live.doc.find("e0").el.x, 5);
  live.close();
});

test("a skipped revision reconnects and a 4xx discards just the rejected batch", async t => {
  const tick = clock(t), net = server({ design: design() });
  const opening = net.open("local", 10);
  await tick(1);
  const live = await opening, statuses = [], events = [];
  live.onStatus(status => statuses.push(status));
  live.doc.on(event => events.push(event));
  net.streams.get("local").skip = true;
  net.accept("agent", [apply("a", [{ op: "set", id: "e0", set: { x: 7 } }])]);
  net.accept("agent", [apply("b", [{ op: "set", id: "e0", set: { y: 2 } }])]);
  await tick(4);
  assert.equal(net.connections, 2);
  assert.equal(events.at(-1).cause, "load");

  net.faults.push(422);
  live.doc.apply([{ op: "set", id: "e0", set: { x: 40 } }]);
  const rejected = assert.rejects(live.flush(), /HTTP 422/);
  await tick(1);
  live.doc.apply([{ op: "set", id: "e0", set: { y: 20 } }]);
  await tick(20);
  await rejected;
  await live.flush();
  assert.equal(net.connections, 3);
  assert.deepEqual(statuses, ["saved", "saving", "failed", "saving", "saved"]);
  const { x, y } = live.doc.find("e0").el;
  assert.deepEqual({ x, y }, { x: 7, y: 20 });
  assert.deepEqual(live.doc.history, net.log.replica.doc.history);
  live.close();
});

test("a refused stream is tried again, and a design that is gone stops the window", async () => {
  // Each new stream is refused until the server allows it. `code` is what the server answers about the design.
  const make = () => {
    const world = { refuse: false, code: 200, opens: 0 };
    world.Events = class {
      constructor() {
        this.on = {}; world.opens++; world.last = this;
        setTimeout(() => {
          if (world.refuse) { this.readyState = 2; this.on.error?.({}); }
          else this.on.open?.({ data: JSON.stringify({ rev: 0, base: { design: design(), comments: [] }, commands: [], yours: [], path: "/designs/a" }) });
        }, 1);
      }
      addEventListener(type, fn) { this.on[type] = fn; }
      close() {}
    };
    world.open = () => openLive({ design: "a", Events: world.Events, fetch: async () => ({ ok: world.code === 200, status: world.code }) });
    return world;
  };
  const missing = make(); Object.assign(missing, { refuse: true, code: 404 });
  await assert.rejects(missing.open(), /not on this Mac/);

  const back = make(), store = await back.open(), seen = [];
  assert.equal(store.path, "/designs/a");
  store.onStatus(value => seen.push(value));
  back.refuse = true; back.code = 401;
  back.last.readyState = 2; back.last.on.error({});
  setTimeout(() => { back.refuse = false; back.code = 200; }, 500);
  await new Promise(done => setTimeout(done, 1200));
  assert.deepEqual(seen, ["saved", "failed", "saved"]);
  assert.equal(back.opens, 2);

  let gone = 0; store.onGone(() => gone++);
  back.code = 404; back.last.readyState = 2; back.last.on.error({});
  await new Promise(done => setTimeout(done, 20));
  assert.equal(gone, 1);
});

test("comments keep concurrent and stale-view replies and support creation, field changes and drops", async t => {
  const tick = clock(t), comment = { id: "thread", text: "Question", replies: [], done: false };
  const net = server({ design: design(), comments: [comment] });
  const opening = net.open("local");
  await tick(1);
  const live = await opening, seen = [];
  live.onTalk(comments => seen.push(comments));
  net.accept("agent", [{ id: "r", at: 1, do: "talk.reply", comment: comment.id, reply: { text: "Agent reply" } }]);
  live.save({ name: "Ignored", comments: [{ ...comment, replies: [{ text: "Local reply" }] }] });
  const saved = live.flush();
  await tick(10);
  await saved;
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0][0].replies.map(reply => reply.text), ["Agent reply", "Local reply"]);
  assert.deepEqual(net.log.replica.comments, seen[0]);
  live.save({ comments: [{ ...comment, replies: [{ text: "Another reply from the earlier view" }] }] });
  await tick(10);
  assert.deepEqual(net.log.replica.comments[0].replies.map(reply => reply.text),
    ["Agent reply", "Local reply", "Another reply from the earlier view"]);
  const newComment = { id: "second", text: "New note" };
  live.save({ comments: [...seen[0].map(c => ({ ...c, done: true })), newComment] });
  await tick(10);
  live.save({ comments: [newComment] });
  await tick(10);
  assert.deepEqual(net.requests.flatMap(batch => batch.commands.map(command => command.do)),
    ["talk.reply", "talk.reply", "talk.set", "talk.add", "talk.drop"]);
  assert.deepEqual(net.log.replica.comments, [{ ...newComment, replies: [], done: false }]);
  assert.equal(live.doc.history.length, 0);
  assert.equal(live.doc.state.name, "Design");
  live.close();
});

// An immediate connection lets the transport endpoints be tested with real Fetch response streams.
async function service(fetch, options = {}) {
  let stream;
  class Events {
    constructor(url) {
      assert.match(url, /^\/host\/api\/designs\/d\/live\?client=local$/);
      stream = this;
      this.handlers = new Map();
      queueMicrotask(() => this.emit("open", { rev: 0, base: { design: design() }, commands: [], yours: [] }));
    }
    addEventListener(type, fn) { this.handlers.set(type, fn); }
    emit(type, data) { this.handlers.get(type)({ data: JSON.stringify(data) }); }
    close() { this.closed = true; }
  }
  const live = await openLive({ design: "d", base: "/host", client: "local", Events, fetch, ...options });
  return { live, stream };
}

test("the live store opens with links, follows their stream and unlinks on the design route", async () => {
  const seen = [];
  let answer = new Response(null, { status: 204 });
  const { live, stream } = await service(async (url, options) => {
    seen.push([url, options.method, JSON.parse(options.body)]);
    return answer;
  });
  const claude = { id: "a", agent: "Claude", since: 1, seen: 2, busy: true, listening: false };
  const other = { id: "b", agent: "Other", since: 2, seen: 3, busy: false, listening: true };
  const changes = [], off = live.onlinks(links => changes.push(links));
  stream.emit("links", [claude, other]);
  assert.deepEqual(live.links, [other, claude]);
  await live.unlink("b");
  assert.deepEqual(seen, [["/host/api/designs/d/unlink", "POST", { link: "b" }]]);
  stream.emit("links", [{ ...claude, busy: false }]);
  assert.deepEqual(changes, [[other, claude], [{ ...claude, busy: false }]]);
  off();
  answer = Response.json({ error: "The design is gone." }, { status: 404 });
  await assert.rejects(live.unlink("a"), { message: "The design is gone." });
  live.close();
});

test("a picture is cut out by the server, whole or at a point, in its words", async () => {
  const seen = [], made = { src: "/pictures/b.png", w: 300, h: 200, crop: { x: 10, y: 20, w: 300, h: 200 }, from: { w: 400, h: 300 }, subjects: 2 };
  let answer = () => Response.json(made);
  const { live } = await service(async (url, { method, body, signal }) => { seen.push([method, url, JSON.parse(body)]); return answer(signal); });
  assert.deepEqual(await live.cutOut("/pictures/a.jpg"), made);
  assert.deepEqual(await live.cutOut("/pictures/a.jpg", [0.25, 0.5]), made);
  assert.deepEqual(seen, [["POST", "/host/api/pictures/cut", { src: "/pictures/a.jpg" }], ["POST", "/host/api/pictures/cut", { src: "/pictures/a.jpg", at: [0.25, 0.5] }]]);
  answer = () => Response.json({ error: "No subject stands out." }, { status: 422 });
  await assert.rejects(live.cutOut("/pictures/a.jpg"), { message: "No subject stands out." });
  answer = () => { throw new TypeError("Load failed"); };
  await assert.rejects(live.cutOut("/pictures/a.jpg"), { name: "Error", message: "Desma did not answer. Try again." });
  // The window can call it off.
  answer = signal => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  const controller = new AbortController(), call = live.cutOut("/pictures/a.jpg", undefined, { signal: controller.signal });
  setImmediate(() => controller.abort());
  await assert.rejects(call, { name: "AbortError" });
  live.close();
});

test("pictures are found, listed, kept and credited through the server, in its words", async () => {
  const seen = [], photo = { src: "/pictures/a.jpg", w: 1920, h: 1440, title: "A" };
  let answer;
  const { live } = await service(async (url, { method = "GET", body, signal } = {}) => { seen.push([method, url, body && JSON.parse(body)]); return answer(signal); });
  answer = () => Response.json({ photos: [photo], notes: ["A note."], problem: "", sheet: "iVBO/w==" });
  const found = await live.photos({ words: "--old pier", count: 4, min: 1200, shape: "tall", sheet: true });
  assert.deepEqual({ ...found, sheet: null }, { photos: [photo], notes: ["A note."], problem: "", sheet: null });
  assert.equal(found.sheet.type, "image/png");
  assert.deepEqual([...new Uint8Array(await found.sheet.arrayBuffer())], [137, 80, 78, 255]);
  answer = () => Response.json({ photos: [], notes: [], problem: "The disk is full." });
  assert.deepEqual(await live.photos({ words: "pier" }), { photos: [], notes: [], problem: "The disk is full.", sheet: null });
  const listed = { photos: [{ id: "x-0", thumb: "https://a.test/s.jpg" }], notes: [], problem: "" };
  answer = () => Response.json(listed);
  assert.deepEqual(await live.listPhotos({ words: "pier", shape: "wide" }), listed);
  answer = () => Response.json(photo);
  assert.deepEqual(await live.keepPhoto("x-0"), photo);
  answer = () => Response.json({ credits: [{ src: photo.src, line: "\"A\"" }] });
  assert.deepEqual(await live.credits(), [{ src: photo.src, line: "\"A\"" }]);
  assert.deepEqual(seen, [
    ["POST", "/host/api/photos", { words: "--old pier", count: 4, min: 1200, shape: "tall", sheet: true }], ["POST", "/host/api/photos", { words: "pier" }],
    ["POST", "/host/api/photos", { list: true, words: "pier", shape: "wide" }], ["POST", "/host/api/photos/keep", { id: "x-0" }], ["GET", "/host/api/designs/d/credits", undefined],
  ]);
  const every = signal => [() => live.photos({ words: "a" }, { signal }), () => live.listPhotos({ words: "a" }, { signal }), () => live.keepPhoto("a", { signal })];
  answer = () => Response.json({ error: "No network here." }, { status: 503 });
  for (const call of [...every(), live.credits]) await assert.rejects(call(), { message: "No network here." });
  // No answer at all, and one that breaks off in the middle, are the same to the person.
  for (answer of [() => { throw new TypeError("Load failed"); }, () => new Response('{"photos":[')]) {
    for (const call of [...every(), live.credits]) await assert.rejects(call(), { name: "Error", message: "Desma did not answer. Try again." });
  }
  // Called off before the answer and in the middle of it, as fetch does it.
  const whole = signal => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  const half = signal => new Response(new ReadableStream({ start: stream => signal.addEventListener("abort", () => stream.error(signal.reason)) }), { status: 200 });
  const refused = signal => new Response(half(signal).body, { status: 503 });
  for (answer of [whole, half, refused]) {
    for (let i = 0; i < 3; i++) {
      const controller = new AbortController(), call = every(controller.signal)[i]();
      setImmediate(() => controller.abort());
      await assert.rejects(call, { name: "AbortError" });
    }
  }
  live.close();
});

test("uploads, thumbs and deletion use the server endpoints", async () => {
  const requests = [], image = new File(["image"], "photo.png", { type: "image/png" });
  let release = 0;
  const { live, stream } = await service(async (url, options) => {
    requests.push([url, options.method, options.headers["Content-Type"], options.body]);
    return url.endsWith("/pictures") ? Response.json({ src: "/pictures/file.png" }) : new Response(null);
  }, { measure: async blob => { assert.equal(blob, image); return { w: 28, h: 40, close: () => release++ }; } });
  assert.equal(live.where, "server");
  assert.equal(live.canSave, true);
  assert.deepEqual(live.design.comments, []);
  assert.deepEqual(await live.upload(image), { src: "/pictures/file.png", w: 28, h: 40, name: "photo" });
  assert.equal(release, 1);
  await live.thumb(image);
  assert.deepEqual(requests, [
    ["/host/api/pictures", "POST", "image/png", image],
    ["/host/api/designs/d/thumb", "PUT", "image/png", image],
  ]);
  let gone = 0;
  live.onGone(() => gone++);
  stream.emit("gone", {});
  assert.equal(gone, 1);
  assert.equal(stream.closed, true);
  assert.throws(() => live.doc.undo(), /closed/);
});

test("prints the timings for 10,000 applies and replaying 50 outstanding commands", async t => {
  const tick = clock(t), net = server({ design: design(60) });
  const opening = net.open("local");
  await tick(1);
  const live = await opening;
  const set = x => live.doc.apply([{ op: "set", id: "e0", set: { x } }], { merge: "drag" });
  const started = performance.now();
  for (let i = 1; i <= 10000; i++) set(i);
  t.diagnostic(`10,000 local applies through openLive on a 60-element page: ${(performance.now() - started).toFixed(2)} ms`);
  const flushed = live.flush();
  await tick(10);
  await flushed;
  for (let i = 10001; i <= 10050; i++) set(i);
  let elapsed;
  const stream = net.streams.get("local"), receive = stream.listeners.get("run");
  stream.addEventListener("run", event => {
    const replayAt = performance.now();
    receive(event);
    elapsed = performance.now() - replayAt;
  });
  net.accept("agent", [apply("move-agent", [{ op: "set", id: "e1", set: { x: 5 } }], { by: "claude" })]);
  await tick(1);
  assert.ok(elapsed > 0);
  assert.equal(live.doc.find("e0").el.x, 10050);
  assert.equal(live.doc.find("e1").el.x, 5);
  t.diagnostic(`Replay with 50 outstanding commands: ${elapsed.toFixed(2)} ms`);
  live.close();
});
