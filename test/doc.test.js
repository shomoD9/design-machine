/* Tests the document operations and history with Node's test runner. */
import assert from "node:assert/strict";
import test from "node:test";
import { createDoc, freeIds, uid } from "../web/doc.js";

const kind = (id, type = "element") => ({ id, type, name: id, by: "you", params: [{ id: "n", type: "range", value: 7 }] });
const el = (id, extra = {}) => ({ id, kind: "box", x: 0, y: 0, w: 20, h: 10, ...extra });
const page = (id, els = []) => ({ id, name: id, w: 200, h: 150, bg: "#fff", els });
const design = () => ({ v: 1, id: "d", name: "Design", pages: [page("p")],
  kinds: { box: kind("box"), blur: kind("blur", "effect") }, folders: [], comments: [] });

function ok(doc, op, options) {
  const [result] = doc.apply([op], options);
  assert.ok(result.ok, JSON.stringify(result));
  return result.id;
}

function fails(doc, op, expected, options) {
  const prev = doc.state;
  const [result] = doc.apply([op], options);
  assert.equal(result.ok, false);
  assert.match(result.error, expected);
  assert.equal(doc.state, prev);
}

const add = (doc, id, extra) => ok(doc, { op: "add", page: "p", el: el(id, extra) });

test("agent results carry schema notes while keeping the supplied values", () => {
  const model = design();
  model.kinds.empty = { id: "empty", type: "element", params: [] };
  model.kinds.many = { id: "many", type: "element", params: Array.from({ length: 23 }, (_, n) => ({ id: `param-${n}` })) };
  model.kinds.blur.params = [{ id: "radius", value: 0, type: "range", min: 0, max: 10 }];
  const doc = createDoc(model), meta = { by: "claude" };
  const [text, set, fx, tune, empty] = doc.apply([
    { op: "add", el: el("a", { kind: "text", alias: "Caption", p: { colour: "#f00", size: 900, align: "top" } }) },
    { op: "set", id: "a", set: { "p.COLOR": "#111", "p.siz": 20, ro: 3 } },
    { op: "fx.add", id: "a", fx: { id: "f", kind: "blur", p: { radus: 5 } } },
    { op: "set", id: "a", set: { "fx.f.p.radius": -1 } },
    { op: "add", el: el("b", { kind: "empty", p: { n: 5 } }) },
  ], meta);
  assert.ok([text, set, fx, tune, empty].every(result => result.ok));
  assert.match(text.note, /no field "alias" on text/);
  assert.match(text.note, /no control "colour" on text; did you mean "color"\?/);
  assert.match(text.note, /size 900 is outside 6 to 600/);
  assert.match(text.note, /align "top" is not an option/);
  assert.match(set.note, /"COLOR" on text; did you mean "color"\?/);
  assert.match(set.note, /"siz" on text; did you mean "size"\?/);
  assert.match(set.note, /no field "ro"/);
  assert.match(fx.note, /"radus" on blur; did you mean "radius"\?/);
  assert.equal(tune.note, "radius -1 is outside 0 to 10");
  assert.match(empty.note, /it has no controls/);
  assert.equal(doc.find("a").el.p.colour, "#f00");
  assert.equal(doc.find("a").el.fx[0].p.radius, -1);
  const [person] = doc.apply([{ op: "set", id: "a", set: { "p.colour": "#0ff" } }]);
  assert.deepEqual(person, { ok: true, id: "a" });
  // Suggestions are bounded and a multi-target setter only says the same thing once.
  doc.apply(["c", "d"].map(id => ({ op: "add", el: el(id, { kind: "many" }) })), meta);
  const [listed] = doc.apply([{ op: "set", ids: ["c", "d"], set: { "p.misspelledThing": 2 } }], meta);
  assert.equal(listed.note.match(/no control/g).length, 1);
  assert.equal(listed.note.split("it has ")[1].split(", ").filter(key => key !== "…").length, 20);
});

test("notes group what they list, keep to names that really look alike, and refuse a path that leads nowhere", () => {
  const model = design();
  model.kinds.bare = { id: "bare", type: "element" };
  model.kinds.open = { id: "open", type: "element", params: [{ id: "x", type: "range", min: 1 }, { id: "low", type: "range", max: 9 }, { id: "free", type: "range" }, { id: "side", type: "select", options: [["l", "Left"], ["r", "Right"]] }] };
  const doc = createDoc(model), meta = { by: "claude" };
  const one = op => doc.apply([op], meta)[0];
  assert.equal(one({ op: "add", el: el("t", { kind: "text", p: { glow: 1, shine: 2 } }) }).note.split("; it has ")[0], 'no controls "glow", "shine" on text');
  // A kind without a list of controls, and one letter that could be anything.
  assert.match(one({ op: "add", el: el("b", { kind: "bare", p: { n: 1 } }) }).note, /no control "n" on bare; it has no controls/);
  assert.match(one({ op: "add", el: el("o", { kind: "open", p: { y: 1 } }) }).note, /no control "y" on open; it has x, low, free, side/);
  assert.equal(one({ op: "set", id: "o", set: { "p.x": 0, "p.low": 10, "p.free": 1e9, "p.side": "l" } }).note, "x 0 is under 1; low 10 is over 9");
  assert.match(one({ op: "set", id: "o", set: { "p.side": "Left" } }).note, /side "Left" is not an option on open; choose l, r/);
  assert.match(one({ op: "set", id: "o", set: { "p.x": "wide" } }).note, /x "wide" is under 1/);
  // Elements that come with a page are looked at as well. The values of a kind's controls are what they were sent as.
  assert.match(one({ op: "page.add", page: { id: "p2", name: "P", w: 9, h: 9, els: [el("in", { kind: "text", p: { fnt: "A" } })] } }).note, /did you mean "font"/);
  assert.equal(doc.find("in").el.p.fnt, "A");
  fails(doc, { op: "set", id: "t", set: { "q.r.s": 1 } }, /unknown field: q\.r\.s/, meta);
  // Everything that is right costs no words.
  assert.deepEqual(one({ op: "set", id: "t", set: { "p.size": 40, x: 3 } }), { ok: true, id: "t" });
});

test("a turn or a scale keeps the group one body around any point, and its angles in the usual range", () => {
  const doc = createDoc(design()), meta = { by: "claude" };
  add(doc, "a", { group: "g", x: 0, y: 0, w: 100, h: 50, r: 170 });
  add(doc, "b", { group: "g", x: 200, y: 100, w: 100, h: 50, kind: "text", p: { text: "x", size: 10, curve: "path", along: "M0 10 A20 20 30 0 1 40 50 L60 10" } });
  const middle = id => { const { x, y, w, h } = doc.find(id).el; return [x + w / 2, y + h / 2]; };
  const apart = () => Math.hypot(middle("a")[0] - middle("b")[0], middle("a")[1] - middle("b")[1]);
  const before = apart();
  ok(doc, { op: "turn", group: "g", by: 45, around: [-4000, 9000] }, meta);
  assert.ok(Math.abs(apart() - before) < 1e-6);
  assert.equal(Math.round(doc.find("a").el.r), -145);
  ok(doc, { op: "turn", group: "g", by: -405, around: [-4000, 9000] }, meta);
  // One whole turn beyond the way back is the place it came from.
  assert.deepEqual(middle("a").map(Math.round), [50, 25]);
  assert.deepEqual([doc.find("a").el.r, doc.find("b").el.r].map(Math.round), [170, 0]);
  ok(doc, { op: "scale", group: "g", by: 0.5, around: [0, 0] }, meta);
  assert.deepEqual(middle("b").map(n => +n.toFixed(6)), [125, 62.5]);
  // The path the words follow shrinks with them. The angle and the flags of its arc are no lengths.
  assert.deepEqual([doc.find("b").el.p.size, doc.find("b").el.p.along], [5, "M0 5 A10 10 30 0 1 20 25 L30 5"]);
  // Elements on two pages share no box.
  ok(doc, { op: "page.add", page: { id: "p2", name: "P", w: 9, h: 9, els: [el("far")] } });
  fails(doc, { op: "turn", ids: ["a", "far"], by: 5 }, /same page/, meta);
  fails(doc, { op: "turn", by: 5 }, /ids or group/, meta);
  fails(doc, { op: "scale", group: "nobody", by: 2 }, /nobody/, meta);
  for (const by of [NaN, "a", undefined]) fails(doc, { op: "turn", group: "g", by }, /finite number of degrees/, meta);
  for (const by of [3, [1], [1, NaN], undefined]) fails(doc, { op: "move", group: "g", by }, /two finite distances/, meta);
});

test("relative transforms check the entire group, preserve centres, and join undo like setters", () => {
  const doc = createDoc(design());
  add(doc, "a", { group: "g", kind: "text", p: { text: "test", size: 20, marks: [{ from: 0, to: 4, size: 25 }] } });
  add(doc, "b", { group: "g", x: 40, lock: true });
  const meta = { by: "claude", merge: "gesture" };
  fails(doc, { op: "turn", group: "g", by: 90 }, /locked/, meta);
  ok(doc, { op: "set", id: "b", set: { lock: false } });
  const start = doc.state, before = doc.cursor;
  for (const by of [0, -1, NaN, Infinity, "2"]) fails(doc, { op: "scale", group: "g", by }, /greater than zero/, meta);
  const [turn] = doc.apply([{ op: "turn", group: "g", by: 90 }], meta);
  assert.deepEqual(turn.ids, ["a", "b"]);
  const coords = id => { const { x, y, r, w, h } = doc.find(id).el; return [x, y, r, w, h].map(n => Math.round(n)); };
  assert.deepEqual(coords("a"), [20, -20, 90, 20, 10]);
  assert.deepEqual(coords("b"), [20, 20, 90, 20, 10]);
  ok(doc, { op: "scale", ids: ["a", "b"], by: 2, around: [-100, -100] }, meta);
  assert.deepEqual(coords("a"), [140, 60, 90, 40, 20]);
  assert.equal(doc.find("a").el.p.size, 40);
  assert.equal(doc.find("a").el.p.marks[0].size, 50);
  ok(doc, { op: "move", group: "g", by: [-10, 1] }, meta);
  assert.deepEqual(coords("a"), [130, 61, 90, 40, 20]);
  assert.equal(doc.cursor, before + 1);
  const finish = doc.state;
  doc.undo();
  assert.equal(doc.state, start);
  doc.redo();
  assert.equal(doc.state, finish);
  fails(doc, { op: "move", ids: ["a", "missing"], by: [1, 2] }, /missing/, meta);
  fails(doc, { op: "turn", group: "g", by: 90, around: [10] }, /two finite page coordinates/, meta);
});

test("element operations fill defaults, keep order, and copy only changed paths", () => {
  const input = design();
  const doc = createDoc(input);
  const a = add(doc, undefined, { w: 0, o: 5, p: { own: 3 } });
  assert.equal(doc.find(a).el.w, 1);
  assert.equal(doc.find(a).el.o, 1);
  assert.deepEqual(doc.find(a).el.p, { n: 7, own: 3 });
  assert.equal(doc.find(a).el.r, 0);
  assert.notEqual(uid("el"), uid("el"));
  add(doc, "b");
  add(doc, "c");
  ok(doc, { op: "page.add", page: page("untouched") });
  const prev = doc.state;
  ok(doc, { op: "set", ids: [a, "c"], set: { "p.n": 12, r: 30, h: -2, o: -1 } });
  assert.equal(doc.state.pages[1], prev.pages[1]);
  assert.equal(doc.state.kinds, prev.kinds);
  assert.equal(doc.find("b").el, prev.pages[0].els[1]);
  assert.deepEqual([doc.find("c").el.h, doc.find("c").el.o, doc.find("c").el.p.n], [1, 0, 12]);
  assert.ok(Object.isFrozen(doc.find("c").el.p));
  assert.equal(input.pages[0].els.length, 0);

  const ids = () => doc.state.pages[0].els.map(value => value.id);
  ok(doc, { op: "order", ids: ["c", a], to: "front" });
  assert.deepEqual(ids(), ["b", a, "c"]);
  ok(doc, { op: "order", id: "b", to: "forward" });
  assert.deepEqual(ids(), [a, "b", "c"]);
  ok(doc, { op: "order", id: "c", to: "backward" });
  assert.deepEqual(ids(), [a, "c", "b"]);
  ok(doc, { op: "order", id: "b", to: 1 });
  assert.deepEqual(ids(), [a, "b", "c"]);
  ok(doc, { op: "order", ids: ["c", "b"], to: "back" });
  assert.deepEqual(ids(), ["b", "c", a]);
  ok(doc, { op: "group", ids: [a, "b"], group: "g" });
  assert.deepEqual(doc.state.pages[0].els.map(value => value.group), ["g", null, "g"]);
  ok(doc, { op: "ungroup", group: "g" });
  assert.equal(doc.find(a).el.group, null);
  ok(doc, { op: "remove", ids: ["b", "c"] });
  assert.deepEqual(ids(), [a]);
  assert.equal(doc.find("b"), null);
});

test("effects, kind use, nested parameters, and type validation", () => {
  const doc = createDoc(design());
  ok(doc, { op: "kind.set", kind: kind("glow", "effect") });
  add(doc, "a");
  const fade = ok(doc, { op: "fx.add", id: "a", fx: { kind: "blur" } });
  ok(doc, { op: "fx.add", id: "a", at: 0, fx: { id: "shine", kind: "glow", p: { n: 1 } } });
  fails(doc, { op: "kind.remove", id: "glow" }, /in use/);
  fails(doc, { op: "kind.remove", id: "box" }, /in use/);
  fails(doc, { op: "fx.add", id: "a", fx: { kind: "box" } }, /unknown kind/);
  const prev = doc.find("a").el;
  ok(doc, { op: "set", id: "a", set: { [`fx.${fade}.on`]: false, [`fx.${fade}.p.n`]: 19 } });
  assert.equal(doc.find("a").el.fx[0], prev.fx[0]);
  assert.equal(doc.find("a").el.p, prev.p);
  assert.deepEqual(doc.find("a").el.fx[1], { id: fade, kind: "blur", on: false, p: { n: 19 } });
  ok(doc, { op: "fx.order", id: "a", fx: fade, to: "back" });
  assert.deepEqual(doc.find("a").el.fx.map(value => value.id), [fade, "shine"]);
  ok(doc, { op: "fx.remove", id: "a", fx: "shine" });
  ok(doc, { op: "kind.remove", id: "glow" });
  assert.equal(Object.hasOwn(doc.state.kinds, "glow"), false);
});

test("page, folder, item, comment and design operations", () => {
  const doc = createDoc(design());
  fails(doc, { op: "page.remove", id: "p" }, /last page/);
  add(doc, "a");
  ok(doc, { op: "page.add", page: page("q"), at: 0 });
  ok(doc, { op: "page.set", id: "q", set: { name: "Second", bg: "#eee", w: 0 } });
  assert.equal(doc.state.pages[0].w, 1);
  ok(doc, { op: "page.order", id: "q", to: "front" });
  assert.equal(doc.state.pages[1].name, "Second");
  ok(doc, { op: "page.remove", id: "q" });
  assert.equal(doc.state.pages.length, 1);

  const f = ok(doc, { op: "folder.add", folder: { name: "Assets" } });
  ok(doc, { op: "folder.add", folder: { id: "g", name: "More" } });
  ok(doc, { op: "folder.set", id: f, set: { name: "Library" } });
  const item = ok(doc, { op: "item.add", folder: f, item: { type: "color", name: "Red", data: "#f00" } });
  ok(doc, { op: "item.set", id: item, set: { name: "Blue", data: "#00f" } });
  ok(doc, { op: "item.move", id: item, folder: "g", at: 0 });
  assert.deepEqual(doc.state.folders[1].items, [{ id: item, type: "color", name: "Blue", data: "#00f" }]);
  ok(doc, { op: "folder.order", id: "g", to: "back" });
  assert.equal(doc.state.folders[0].id, "g");
  ok(doc, { op: "item.remove", id: item });
  assert.deepEqual(doc.state.folders[0].items, []);
  ok(doc, { op: "folder.remove", id: f });

  const comment = ok(doc, { op: "comment.add", comment: { page: "p", el: "a", x: 5, y: 6, by: "you", at: 1, text: "Check" } });
  const reply = { by: "claude", at: 2, text: "Ready" };
  ok(doc, { op: "comment.reply", id: comment, reply });
  ok(doc, { op: "comment.set", id: comment, set: { done: true } });
  assert.equal(doc.state.comments[0].done, true);
  assert.deepEqual(doc.state.comments[0].replies, [reply]);
  ok(doc, { op: "comment.remove", id: comment });
  assert.deepEqual(doc.state.comments, []);
  ok(doc, { op: "design.set", set: { name: "Updated" } });
  assert.equal(doc.state.name, "Updated");
});

test("person and agent locks are enforced atomically", () => {
  const doc = createDoc(design());
  add(doc, "a", { lock: true, group: "g" });
  add(doc, "b");
  ok(doc, { op: "page.add", page: page("q") });
  const claude = { by: "claude" };
  for (const op of [
    { op: "set", ids: ["b", "a"], set: { x: 8 } }, { op: "set", id: "b", set: { lock: false } },
    { op: "remove", ids: ["b", "a"] }, { op: "order", id: "a", to: "front" },
    { op: "group", ids: ["a"], group: "x" }, { op: "ungroup", group: "g" },
    { op: "fx.add", id: "a", fx: { kind: "blur" } }, { op: "page.remove", id: "p" },
  ]) fails(doc, op, /^locked by the person$/, claude);
  fails(doc, { op: "set", id: "a", set: { x: 8 } }, /locked by the person/);
  fails(doc, { op: "ungroup", group: "g" }, /locked by the person/);
  ok(doc, { op: "order", id: "a", to: "front" });
  ok(doc, { op: "set", id: "a", set: { lock: false, x: 8 } });
  ok(doc, { op: "set", id: "a", set: { lock: true } });
  ok(doc, { op: "remove", id: "a" });
  ok(doc, { op: "page.remove", id: "p" });
});

test("invalid operations leave the state intact and the rest of the list still runs", () => {
  const doc = createDoc(design());
  add(doc, "a");
  for (const key of ["__proto__", "constructor", "prototype"]) {
    fails(doc, { op: "set", id: "a", set: JSON.parse(`{"${key}":{}}`) }, /unsafe key/);
    fails(doc, { op: "set", id: "a", set: { [`p.${key}`]: 0 } }, /unsafe key/);
    fails(doc, { op: "add", page: "p", el: el(key) }, /unsafe key/);
    fails(doc, { op: "kind.set", kind: kind(key) }, /unsafe key/);
  }
  fails(doc, { op: "set", id: "a", set: { "fx.missing.on": true } }, /unknown id/);
  fails(doc, { op: "set", ids: ["a", "missing"], set: { x: 3 } }, /unknown id/);
  fails(doc, { op: "set", id: "a", set: { x: Infinity } }, /non-finite/);
  fails(doc, { op: "set", id: "a", set: { kind: "missing" } }, /unknown kind/);
  fails(doc, { op: "add", page: "p", el: el("a") }, /duplicate/);
  const steps = doc.history.length;
  const result = doc.apply([{ op: "nope" }, { op: "set", id: "a", set: { x: 3 } }]);
  assert.deepEqual(result.map(value => value.ok), [false, true]);
  assert.equal(doc.history.length, steps + 1);
  assert.equal(doc.find("a").el.x, 3);
  const prev = doc.state;
  doc.apply([{ op: "set", id: "a", set: { x: 4 } }, { op: "set", id: "a", set: { x: 3 } }]);
  assert.equal(doc.history.length, steps + 1);
  assert.equal(doc.state, prev);
});

test("merge, interleaved gestures, goto, listeners and load keep chronological snapshots", () => {
  const doc = createDoc(design());
  const events = [];
  const off = doc.on(event => events.push(event));
  add(doc, "a");
  const move = (x, options) => ok(doc, { op: "set", id: "a", set: { x } }, options);
  move(1, { merge: "drag" });
  move(2, { merge: "drag" });
  assert.equal(doc.history.length, 2);
  assert.equal(doc.history[1].ops, 2);
  move(3, { merge: "drag", by: "claude" });
  assert.equal(doc.history.length, 3);
  doc.begin({ by: "you", label: "Gesture" });
  move(4);
  move(5);
  move(6, { by: "claude", label: "Agent change" });
  move(7);
  move(8);
  doc.end();
  assert.deepEqual(doc.history.slice(3).map(step => [step.by, step.label, step.ops]), [
    ["you", "Gesture", 2], ["claude", "Agent change", 1], ["you", "Gesture", 2],
  ]);
  for (const x of [6, 5, 3]) {
    assert.ok(doc.undo());
    assert.equal(doc.find("a").el.x, x);
  }
  doc.redo();
  assert.equal(doc.find("a").el.x, 5);
  doc.goto(0);
  assert.equal(doc.find("a"), null);
  doc.goto(6);
  assert.equal(doc.find("a").el.x, 8);
  doc.undo();
  move(20);
  assert.equal(doc.redo(), null);
  assert.equal(events.filter(event => event.cause === "apply").length, 10);
  assert.equal(events.filter(event => event.cause === "goto").length, 2);
  off();
  const loaded = design();
  doc.load(loaded);
  assert.deepEqual(doc.state, loaded);
  assert.deepEqual(doc.history, []);
  assert.equal(doc.cursor, 0);
  assert.equal(doc.undo(), null);
  assert.equal(events.at(-1).cause, "apply");
});

test("300 seeded operations undo and redo to deep equality", () => {
  const initial = design();
  const doc = createDoc(initial);
  let seed = 713;
  const number = max => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * max);
  };
  const snapshots = [initial];
  for (let i = 0; i < 300; i++) {
    const els = doc.state.pages[0].els;
    const pick = els[number(els.length)];
    const action = pick ? number(6) : 0;
    const op = [
      { op: "add", page: "p", el: el(`random-${i}`, { x: number(200) }) },
      { op: "set", id: pick?.id, set: { y: number(150), "p.n": number(20) } },
      { op: "remove", id: pick?.id },
      { op: "order", id: pick?.id, to: number(els.length) },
      { op: "group", ids: [pick?.id], group: `group-${number(4)}` },
      { op: "fx.add", id: pick?.id, fx: { kind: "blur" } },
    ][action];
    const before = doc.state;
    ok(doc, op);
    if (doc.state !== before) snapshots.push(doc.state);
  }
  for (let i = snapshots.length - 2; i >= 0; i--) {
    assert.ok(doc.undo());
    assert.deepEqual(doc.state, snapshots[i]);
  }
  for (const snapshot of snapshots.slice(1)) {
    assert.ok(doc.redo());
    assert.deepEqual(doc.state, snapshot);
  }
});

test("a person's drag stays one step while the agent's turn is open", () => {
  const doc = createDoc({ v: 1, id: "d", name: "D", kinds: {}, folders: [], comments: [],
    pages: [{ id: "p", name: "P", w: 100, h: 100, bg: "#fff", els: [] }] });
  doc.apply([{ op: "add", page: "p", el: { id: "a", kind: "shape", name: "A", x: 0, y: 0, w: 10, h: 10 } }]);
  doc.begin({ by: "claude", label: "Turn" });
  for (let x = 1; x < 20; x++) doc.apply([{ op: "set", id: "a", set: { x } }], { by: "you", label: "Move", merge: "m1" });
  assert.equal(doc.history.length, 2);
  doc.end();
});

test("a step says which agent made it, and two agents never share one", () => {
  const doc = createDoc(design()), events = [];
  doc.on(event => events.push(event));
  add(doc, "a");
  const move = (x, options) => ok(doc, { op: "set", id: "a", set: { x } }, { by: "claude", ...options });
  // Inside an open turn, an edit by another agent or by an unnamed one is a step of its own.
  doc.begin({ by: "claude", label: "Turn", agent: "Codex" });
  move(1, { agent: "Codex" });
  move(2, { agent: "Codex" });
  move(3, { agent: "Gemini" });
  move(4);
  move(5, { agent: "Codex" });
  doc.end();
  // Merged edits follow the same rule.
  move(6, { agent: "Codex", merge: "drag" });
  move(7, { agent: "Codex", merge: "drag" });
  move(8, { agent: "Gemini", merge: "drag" });
  move(9, { merge: "drag" });
  assert.deepEqual(doc.history.slice(1).map(step => [step.agent, step.ops]), [["Codex", 2], ["Gemini", 1], [undefined, 1], ["Codex", 1],
    ["Codex", 2], ["Gemini", 1], [undefined, 1]]);
  assert.equal(doc.history.filter(step => Object.hasOwn(step, "agent")).length, 5);
  assert.deepEqual(events.map(event => event.agent), [undefined, "Codex", "Codex", "Gemini", undefined, "Codex", "Codex", "Codex", "Gemini", undefined]);
  // Undo, redo and a jump name the agent whose step they pass.
  assert.equal(Object.hasOwn(doc.undo(), "agent"), false);
  assert.equal(doc.undo().agent, "Gemini");
  assert.equal(events.at(-1).agent, "Gemini");
  assert.equal(doc.redo().agent, "Gemini");
  doc.goto(2);
  assert.equal(events.at(-1).agent, "Codex");
});

test("a design names its brand or none, and an older record without the field means none", () => {
  const doc = createDoc(design());
  ok(doc, { op: "design.set", set: { brand: null } });
  assert.equal(doc.history.length, 0);
  ok(doc, { op: "design.set", set: { brand: "brand--ink-1a2b3c" } });
  ok(doc, { op: "design.set", set: { name: "Kept" } });
  assert.deepEqual([doc.state.brand, doc.state.name], ["brand--ink-1a2b3c", "Kept"]);
  ok(doc, { op: "design.set", set: { brand: null } });
  assert.equal(doc.state.brand, null);
  doc.undo();
  assert.equal(doc.state.brand, "brand--ink-1a2b3c");
  for (const brand of ["", 7, {}, "__proto__"]) fails(doc, { op: "design.set", set: { brand } }, /invalid id|unsafe key/);
});

test("folders and items keep notes, and items of any type keep their data", () => {
  const doc = createDoc(design());
  ok(doc, { op: "folder.add", folder: { id: "f", name: "Motion", note: "Slow by default.", items: [{ id: "first", type: "easing", name: "Out" }] } });
  ok(doc, { op: "folder.set", id: "f", set: { note: "Slow.\nAlways." } });
  const data = { curve: [0.2, 0, 0, 1], nested: { deep: [null, true, { a: "b" }] } };
  ok(doc, { op: "item.add", folder: "f", item: { id: "i", type: "motion preset", name: "Settle", data, note: "For covers." } });
  assert.deepEqual(doc.state.folders[0], { id: "f", name: "Motion", note: "Slow.\nAlways.",
    items: [{ id: "first", type: "easing", name: "Out" }, { id: "i", type: "motion preset", name: "Settle", data, note: "For covers." }] });

  // Setting data replaces it whole, and undo brings every field back.
  ok(doc, { op: "item.set", id: "i", set: { data: { curve: [1] }, note: "", type: "sound" } });
  assert.deepEqual(doc.state.folders[0].items[1], { id: "i", type: "sound", name: "Settle", data: { curve: [1] }, note: "" });
  doc.undo();
  assert.deepEqual(doc.state.folders[0].items[1].data, data);
  for (const type of ["", " ", 7, null]) fails(doc, { op: "item.add", folder: "f", item: { type, name: "x" } }, /invalid item type/);
  fails(doc, { op: "item.set", id: "i", set: { type: "" } }, /invalid item type/);
  fails(doc, { op: "item.set", id: "i", set: { note: 7 } }, /invalid note/);
  fails(doc, { op: "folder.set", id: "f", set: { note: {} } }, /invalid note/);
  fails(doc, { op: "folder.add", folder: { name: "g", items: [{ type: "", name: "x" }] } }, /invalid item type/);
});

test("an edit that stands alone splits the author's open drag into steps around it", () => {
  const doc = createDoc(design());
  add(doc, "a");
  doc.begin({ by: "you", label: "Move" });
  const drag = x => doc.apply([{ op: "set", id: "a", set: { x } }], { by: "you", label: "Move", merge: "drag" });
  drag(1); drag(2);
  doc.apply([{ op: "page.set", id: "p", set: { bg: "#000" } }], { by: "you", label: "Brand colour changed", alone: true });
  drag(3); drag(4);
  doc.end();
  assert.deepEqual(doc.history.slice(1).map(step => step.label), ["Move", "Brand colour changed", "Move"]);
  doc.undo(); doc.undo();
  assert.deepEqual([doc.find("a").el.x, doc.state.pages[0].bg], [2, "#fff"]);
});

// An answer names its elements with one page in mind, so the same id can already stand on another page.
test("a new element whose id is taken on another page gets a free id, and later operations follow it", () => {
  const doc = createDoc({ ...design(), pages: [page("p", [el("title")]), page("q")] }), free = freeIds(doc);
  const run = (op) => { const [result] = doc.apply([free(op)]); assert.ok(result.ok, JSON.stringify(result)); };
  run({ op: "add", page: "q", el: el("title") }); run({ op: "set", id: "title", set: { x: 40 } }); run({ op: "move", ids: ["title"], by: [5, 0] });
  assert.deepEqual(doc.state.pages.map(({ els }) => els.map(({ id, x }) => [id, x])), [[["title", 0]], [["title-2", 45]]]);
  assert.deepEqual(free({ op: "page.fit", id: "title", w: 10, h: 10 }).id, "title");
  assert.deepEqual(free({ op: "text.mark", id: "title", words: "a", set: {} }).id, "title-2");
});

test("a line with a height and no width is an upright line", () => {
  const start = design(); start.kinds.line = kind("line"); const doc = createDoc(start);
  ok(doc, { op: "add", page: "p", el: el("rope", { kind: "line", x: 240, y: 0, w: 0, h: 1700 }) });
  const { x, y, w, h, r } = doc.state.pages[0].els[0];
  assert.deepEqual([x + w / 2, y + h / 2, w, r], [240, 850, 1700, 90]);
  ok(doc, { op: "add", page: "p", el: el("flat", { kind: "line", w: 300, h: 0 }) });
  assert.deepEqual([doc.state.pages[0].els[1].w, doc.state.pages[0].els[1].r ?? 0], [300, 0]);
});
