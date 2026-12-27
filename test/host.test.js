/* Exercises the JavaScriptCore bundle in a bare VM. test/index.js loads this suite. */
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import vm from "node:vm";
import { createReplica } from "../web/replica.js";

const bundle = execFileSync(process.execPath, ["scripts/host-js.mjs"], { encoding: "utf8" });
const json = JSON.stringify;
const design = {
  v: 1, name: "Two pages", kinds: {}, folders: [],
  pages: ["first", "second"].map(id => ({ id, name: id, w: 1080, h: 1350, bg: "#F3EDDD", els: [] })),
};
const element = id => ({ id, kind: "shape", x: 0, y: 0, w: 20, h: 20 });
const cmd = (id, action, data = {}) => ({ id, do: action, at: 123, ...data });
const apply = (id, ops, merge = null) => cmd(id, "apply", { by: "you", ops, merge });

function fixture(record = { v: 1, rev: 10, design, comments: [] }) {
  const context = vm.createContext({});
  assert.equal(vm.runInContext("typeof window + typeof process + typeof fetch + typeof require", context),
    "undefinedundefinedundefinedundefined");
  vm.runInContext(bundle, context);
  const { host } = context;
  host.open("design", json(record));
  return new Proxy(host, {
    get: (_, method) => (...args) => method === "guide" ? host.guide() : JSON.parse(host[method](...args)),
  });
}

test("host orders two clients, caches results, and supplies a compact replay to a late window", () => {
  const host = fixture();
  const add = apply("add", [{ op: "add", page: "first", el: element("shape-1") }]);
  const drag = n => apply(`move-${n}`, [{ op: "set", id: "shape-1", set: { x: n } }], "drag");
  assert.equal(host.run("design", "a", json([add])).rev, 11);
  const first = host.run("design", "a", json([drag(10)]));
  assert.equal(host.run("design", "b", json([drag(20)])).rev, 13);
  const repeated = host.run("design", "a", json([drag(10)]));
  assert.deepEqual(repeated, { rev: 13, commands: [], results: first.results });
  const joined = host.joined("design", "a");
  assert.deepEqual(joined.yours, ["add", "move-10"]);
  assert.equal(joined.commands.length, 2);
  assert.equal(joined.commands[1].ops[0].set.x, 20);
  const late = createReplica(joined.base);
  joined.commands.forEach(command => late.run(command));
  assert.equal(late.doc.find("shape-1").el.x, 20);
  assert.equal(host.record("design").design.pages[0].els[0].x, 20);
  assert.deepEqual(host.record("design").design.kinds, {});
  assert.match(host.guide(), /operations|elements/i);
});

test("host applies agent changes in one revision and history step and closes the owner's batch", () => {
  const host = fixture();
  host.run("design", "a", json([apply("existing", [{ op: "add", page: "first", el: element("box") }])]));
  const agent = host.agent("design", json({ page: "second", label: "Move the new box", ops: [
    { op: "add", el: element("box") },
    { op: "set", id: "box", set: { x: 12 } },
    { op: "set", id: "missing", set: { x: 100 } },
  ] }));
  assert.equal(agent.rev, 12);
  assert.equal(agent.commands.length, 5);
  assert.deepEqual(agent.results.map(item => item.ok), [true, true, false]);
  assert.equal(host.state("design").design.pages[1].els[0].id, "box-2");
  assert.equal(host.state("design").design.pages[1].els[0].x, 12);
  host.run("design", "b", json([cmd("undo", "undo")]));
  assert.equal(host.state("design").design.pages[1].els.length, 0);

  host.run("design", "a", json([cmd("begin", "begin", { by: "you", label: "drag" })]));
  assert.equal(host.left("design", "b").commands.length, 0);
  assert.equal(host.left("design", "a").commands[0].do, "end");
  assert.equal(host.left("design", "a").commands.length, 0);
  host.close("design");
  assert.throws(() => host.state("design"), /closed/);
});

test("agent apply follows page lines and /run retains the same notes in a retried result", () => {
  const host = fixture(), add = id => ({ op: "add", el: { ...element(id), p: { colour: "tomato" } } });
  const agent = host.agent("design", json({ ops: [add("first"), { page: "third" }, { page: "second" }, add("second"),
    { page: "missing" }, add("nowhere"), { ...add("explicit"), page: "first" }, { page: "second" }, add("again")] }));
  // After a line that names no page the adds have nowhere to go. They do not land on the page before it.
  assert.deepEqual(agent.results.map(result => result.ok), [true, false, true, true, false, false, true, true, true]);
  assert.match(agent.results[1].error, /unknown page: "third"/);
  assert.match(agent.results[4].error, /unknown page: "missing"/);
  assert.match(agent.results[5].error, /missing/);
  assert.match(agent.results[3].note, /no control "colour" on shape; it has shape, fill,/);
  const raw = json([cmd("with-page", "apply", { by: "claude", ops: [{ page: "second" }, add("from-run")] })]);
  const first = host.run("design", "cli", raw);
  assert.deepEqual(host.run("design", "cli", raw).results, first.results);
  assert.match(first.results[0][1].note, /no control "colour"/);
  assert.deepEqual(host.state("design").design.pages.map(p => p.els.map(el => el.id)),
    [["first", "explicit"], ["second", "again", "from-run"]]);
  // A page made in the same list can be named in the next line, and a page asked for beside the list is where it starts.
  const made = host.agent("design", json({ page: "second", ops: [add("start"), { op: "page.add", page: { id: "new", name: "New", w: 10, h: 10 } }, { page: "new" }, add("on-new")] }));
  assert.ok(made.results.every(result => result.ok), json(made.results));
  assert.deepEqual(host.state("design").design.pages.map(p => p.els.at(-1).id), ["explicit", "start", "on-new"]);
});

test("a turned, scaled and moved group is the same design after the log is read back", () => {
  const host = fixture(), add = (id, x) => ({ op: "add", el: { ...element(id), x, w: 10, h: 20, group: "g" } });
  const edit = ops => host.agent("design", json({ page: "first", ops }));
  edit([add("left", 0), add("right", 90)]);
  for (const op of [{ op: "turn", group: "g", by: 30 }, { op: "scale", group: "g", by: 2 }, { op: "move", group: "g", by: [5, -5] }, { op: "turn", group: "g", by: 30 }]) {
    const { results } = edit([op]);
    assert.deepEqual([results[0].ok, results[0].ids], [true, ["left", "right"]]);
  }
  // Steps that build on the one before cannot replace one another, so every one of them has to come back.
  const joined = host.joined("design", "late"), late = createReplica(joined.base);
  joined.commands.forEach(command => late.run(command));
  assert.deepEqual(late.doc.state.pages[0].els, host.state("design").design.pages[0].els);
  assert.equal(Math.round(late.doc.find("left").el.r), 60);
});

// Brands open and run like designs. These are the answers the server needs besides.
const brandRecord = host => ({ v: 1, id: "brand--ink", name: "Ink", at: 5, rev: 0, comments: [{ id: "c", waiting: true }], design: host.blank('Ink "one"') });

test("host keeps the name an outside agent gives on its step and its replies, through a save", () => {
  const host = fixture();
  const edit = extra => json({ page: "first", ops: [{ op: "add", el: element("box") }], ...extra });
  for (const agent of ["", "x".repeat(41), "a\tb", 4, null]) {
    assert.throws(() => host.agent("design", edit({ agent })), /name of 1 to 40 characters/);
  }
  assert.equal(host.record("design").rev, 10);
  const { commands } = host.agent("design", edit({ agent: "Codex" }));
  assert.deepEqual(commands.map(command => command.agent), ["Codex", "Codex", undefined]);
  host.agent("design", json({ page: "first", ops: [{ op: "set", id: "box", set: { x: 9 } }] }));
  const joined = host.joined("design", "a"), late = createReplica(joined.base);
  joined.commands.forEach(command => late.run(command));
  assert.deepEqual(late.doc.history.map(step => step.agent), ["Codex", undefined]);

  // A reply saved with a name comes back with it. One saved before names existed has none.
  const reply = (id, extra) => cmd(id, "talk.reply", { comment: "c", reply: { by: "claude", at: 1, text: "Done", ...extra } });
  host.run("design", "desma", json([cmd("talk", "talk.add", { comment: { id: "c", text: "Please" } }), reply("r1"), reply("r2", { agent: "Codex" })]));
  const saved = host.record("design");
  assert.deepEqual(saved.comments[0].replies.map(item => item.agent), [undefined, "Codex"]);
  assert.deepEqual(fixture(saved).record("design").comments, saved.comments);
});

test("host makes a blank brand and lists it the same from its file and from its open replica", () => {
  const host = fixture(), record = brandRecord(host);
  assert.equal(record.design.name, 'Ink "one"');
  assert.equal(record.design.folders.length, 8);
  host.open("brand--ink", json(record));
  const items = [
    { op: "item.add", folder: "logos", item: { id: "logo", type: "image", name: "Logo", data: { src: `/pictures/${"a".repeat(32)}.svg`, w: 10, h: 5 } } },
    { op: "item.add", folder: "colours", item: { id: "ink", type: "color", name: "Ink", data: { value: "#1B1A17" } } },
    { op: "item.add", folder: "type", item: { id: "fade", type: "motion", name: "Fade", data: { ms: [1, { a: null }] }, note: "Slow" } },
    { op: "kind.set", kind: { id: "own", name: "Own", type: "element", by: "claude", params: [], code: "" } },
  ];
  assert.ok(host.agent("brand--ink", json({ ops: items })).results.every(result => result.ok));
  const line = host.brand("brand--ink", "");
  assert.deepEqual({ ...line, at: 0 }, { name: "Ink", at: 0, waiting: 1, colours: ["#1B1A17"], font: null, logo: { src: `/pictures/${"a".repeat(32)}.svg`, ground: null }, things: 3 });
  const saved = json(host.record("brand--ink"));
  assert.deepEqual(JSON.parse(saved).design.folders[2].items[0], items[2].item);
  assert.deepEqual(Object.keys(JSON.parse(saved).design.kinds), ["own"]);

  // A late window replays the invented type, and the file alone gives the same line once the replica is closed.
  const joined = host.joined("brand--ink", "late"), late = createReplica(joined.base);
  joined.commands.forEach(command => late.run(command));
  assert.deepEqual(late.doc.state.folders[2].items[0], items[2].item);
  host.close("brand--ink");
  assert.deepEqual(host.brand("brand--ink", saved), line);
  for (const bad of ["{not-json", "{}", json({ ...record, design: { pages: [] } }), json({ ...record, name: 7 })]) assert.throws(() => host.brand("brand--ink", bad));
});

test("host lists the last steps and takes one back for whoever made it", () => {
  const host = fixture(), agent = (id, name) => host.agent("design", json({ page: "first", label: `Add ${id}`, agent: name, ops: [{ op: "add", el: element(id) }] }));
  const step = (back, more = {}) => host.step("design", json({ back, ...more }));
  assert.match(step(true).refused, /nothing to undo/);
  assert.match(step(false).refused, /nothing to redo/);
  agent("one"); agent("two", "Codex");
  assert.deepEqual(host.history("design").map(({ n, who, label, at, undone }) => [n, who, label, at > 0, undone]), [[2, "Codex", "Add two", true, false], [1, "an agent", "Add one", true, false]]);
  // A step can come without a name, and one agent does not take back what another did.
  assert.match(step(true).refused, /"Add two", is by Codex\. Nothing was changed/);
  assert.equal(host.record("design").design.pages[0].els.length, 2);
  const back = step(true, { agent: "Codex" });
  assert.deepEqual([back.step, back.rev], [{ n: 2, who: "Codex", label: "Add two" }, 13]);
  assert.ok(back.commands.length, "a window hears of it");
  assert.equal(host.history("design")[0].undone, true);
  assert.deepEqual(step(true).step, { n: 1, who: "an agent", label: "Add one" });
  assert.deepEqual(step(false).step, { n: 1, who: "an agent", label: "Add one" });
  // A person's step stays for every agent, whatever it is called.
  host.run("design", "a", json([apply("mine", [{ op: "add", page: "first", el: element("three") }])]));
  assert.match(step(true, { agent: "You" }).refused, /by the person/);
  assert.equal(step(true, { any: true }).step.who, "the person");
  for (let i = 0; i < 25; i++) agent(`more-${i}`);
  assert.deepEqual([host.history("design").length, host.history("design")[0].label], [20, "Add more-24"]);
});

test("host lends a design the kinds of its brand in the step that uses them", () => {
  const host = fixture(), kind = (id, type, code) => ({ id, name: id, type, params: [], code, by: "you" });
  const brand = brandRecord(host);
  brand.design.kinds = { reeds: kind("reeds", "element", "1;"), glimmer: kind("glimmer", "effect", "2;"), spare: kind("spare", "element", "3;") };
  const ask = { label: "Reeds", ops: [{ op: "add", el: { ...element("a"), kind: "reeds", fx: [{ kind: "glimmer" }] } }, { op: "add", el: { ...element("b"), kind: "reeds" } }, { op: "add", el: { ...element("c"), kind: "nowhere" } }] };
  // Without a brand nothing is asked for, and the kind is refused as before.
  assert.deepEqual(host.agent("design", json(ask)).results.map(result => result.ok), [false, false, false]);
  host.run("design", "a", json([apply("brand", [{ op: "design.set", set: { brand: "brand--ink" } }])]));
  const before = host.record("design");
  assert.deepEqual(host.agent("design", json(ask)), { need: "brand--ink" });
  assert.equal(json(host.record("design").design), json(before.design), "asking changes nothing");
  const lent = host.agent("design", json(ask), json(brand)), after = host.record("design").design;
  assert.deepEqual(lent.results.map(result => result.ok), [true, true, false]);
  assert.deepEqual(Object.keys(after.kinds).sort(), ["glimmer", "reeds"]);
  assert.deepEqual(host.history("design").map(step => step.label), ["Reeds", ""], "all of it is one step");
  // An effect added later, and all the effects of an element at once, count as well. The kind is there by now.
  assert.equal(host.agent("design", json({ ops: [{ op: "add", el: { ...element("d"), kind: "reeds" } }] })).need, undefined);
  // A brand that is gone lends nothing.
  assert.equal(host.agent("design", json({ ops: [{ op: "add", el: { ...element("e"), kind: "spare" } }] }), "gone").results[0].ok, false);
});

test("host recolours a design as one step of its own while a person drags in it", () => {
  const host = fixture(), text = (id, color, lock = false) => ({ ...element(id), kind: "text", lock, p: { color } });
  const run = (id, action, data) => host.run("design", "a", json([cmd(id, action, data)]));
  run("fill", "apply", { by: "you", ops: [{ op: "add", page: "first", el: text("one", "#1b1a17") }, { op: "add", page: "second", el: text("two", "#1B1A1780") },
    { op: "add", page: "second", el: text("held", "#1B1A17", true) }, { op: "page.set", id: "second", set: { bg: "#1B1A17" } }] });
  const drag = n => run(`drag-${n}`, "apply", { by: "you", label: "Move", ops: [{ op: "set", id: "one", set: { x: n } }] });
  run("begin", "begin", { by: "you", label: "Move" });
  drag(1);
  const closed = json(host.record("design"));
  assert.equal(host.uses("design", "", "#1b1a17"), 4);
  const changed = host.recolour("design", json({ from: "#1B1A17", to: "#C8452B" }));
  assert.deepEqual([changed.count, changed.skipped, changed.commands.length], [3, 1, 1]);
  drag(2);
  run("end", "end");

  const { design: after } = host.state("design"), joined = host.joined("design", "late"), late = createReplica(joined.base);
  joined.commands.forEach(command => late.run(command));
  assert.deepEqual(after.pages.map(p => [p.bg, ...p.els.map(e => [e.x, e.p.color])]), [["#F3EDDD", [2, "#C8452B"]], ["#C8452B", [0, "#C8452B80"], [0, "#1B1A17"]]]);
  assert.deepEqual(late.doc.history.map(step => step.label), ["", "Move", "Brand colour changed", "Move"]);
  assert.equal(late.doc.history[2].by, "you");

  // The next call finds only the locked element and changes nothing. A closed design is counted from its record.
  assert.deepEqual(host.recolour("design", json({ from: "#1b1a17", to: "#000000" })), { rev: host.state("design").rev, results: [], commands: [], count: 0, skipped: 1 });
  host.close("design");
  assert.equal(host.uses("design", closed, "#1B1A17"), 4);
  for (const colour of ["red", "", "#12", "none"]) assert.throws(() => host.uses("design", closed, colour), /hex/);
  assert.throws(() => host.uses("design", "{}", "#000000"), /invalid design record/);
});

test("the bundle styles words, fits a page and counts styled words in a brand colour", () => {
  const host = fixture(), marks = [{ from: 0, to: 3, color: "#C8452B" }, { from: 4, to: 7, color: "#c8452b", weight: 700 }];
  const send = (id, ...ops) => host.run("design", "a", json([cmd(id, "apply", { by: "claude", ops })])).results[0];
  const text = { ...element("t"), kind: "text", x: 100, y: 100, w: 400, h: 100, p: { text: "one two three", size: 40 } };
  assert.ok(send("add", { op: "add", page: "first", el: text })[0].ok);
  assert.deepEqual(send("mark", { op: "text.mark", id: "t", set: { color: "#C8452B" }, words: "one" }), [{ ok: true, id: "t" }]);
  assert.deepEqual(send("range", { op: "text.mark", id: "t", set: { color: "#c8452b", weight: 700 }, from: 4, to: 7 }), [{ ok: true, id: "t" }]);
  assert.deepEqual(send("wrong", { op: "text.mark", id: "t", set: { weight: 700 }, words: "four" }), [{ ok: false, error: '"four" is not in that text' }]);
  const read = () => host.record("design").design.pages[0];
  assert.deepEqual(read().els[0].p.marks, marks);

  // Both words are places of that colour, in one setter.
  assert.equal(host.uses("design", "", "#c8452b"), 2);
  assert.equal(host.recolour("design", json({ from: "#C8452B", to: "#101820" })).count, 2);
  assert.deepEqual(read().els[0].p.marks.map(mark => mark.color), ["#101820", "#101820"]);

  assert.deepEqual(send("fit", { op: "page.fit", id: "first", w: 540, h: 1350 }), [{ ok: true, id: "first" }]);
  const { w, h, els: [fit] } = read();
  assert.deepEqual([w, h, fit.w, fit.h, fit.p.size], [540, 1350, 200, 50, 20]);
  host.run("design", "a", json([cmd("back", "undo")]));
  assert.deepEqual([read().w, read().els[0].p.size], [1080, 40]);
});
