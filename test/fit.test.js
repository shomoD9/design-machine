/* Tests fitting a page to another size: web/fit.js by itself, and the `page.fit` operation with its locks, steps and undo.
   test/index.js loads this suite. */
import assert from "node:assert/strict";
import test from "node:test";
import { createDoc } from "../web/doc.js";
import { refit, scalePath, sizes } from "../web/fit.js";
import { KINDS } from "../web/kinds.js";
import { createReplica } from "../web/replica.js";
import { bounds, boundsOf } from "../web/snap.js";

const el = (id, x, y, w, h, extra = {}) => ({ id, kind: "shape", x, y, w, h, r: 0, o: 1, fx: [], p: {}, ...extra });
const page = (els, w = 1000, h = 1000) => ({ id: "p", name: "Page", w, h, bg: "#fff", els });
// The elements as they are after the fit, by id.
function fitted(from, w, h) {
  const sets = new Map(refit(from, w, h).map(({ id, set }) => [id, set]));
  return Object.fromEntries(from.els.map(one => {
    const next = { ...one, p: { ...one.p } };
    for (const [key, value] of Object.entries(sets.get(one.id) ?? {})) key.startsWith("p.") ? next.p[key.slice(2)] = value : next[key] = value;
    return [one.id, next];
  }));
}
const box = ({ x, y, w, h }) => [x, y, w, h];
const close = (actual, expected, message) => actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-6, `${message ?? ""} ${actual} against ${expected}`));

test("the same proportions scale everything by one factor exactly", () => {
  const text = el("t", 100, 200, 300, 50, { kind: "text", r: 17, p: { text: "one", size: 40, marks: [{ from: 0, to: 1, size: 60, weight: 700 }, { from: 1, to: 2, color: "#f00" }] } });
  const out = fitted(page([text, el("off", -300, 950, 200, 200, { p: { strokeW: 3, radius: 0, dash: "none" } }), el("bg", 0, 0, 1000, 1000)]), 2500, 2500);
  assert.deepEqual([...box(out.t), out.t.r], [250, 500, 750, 125, 17]);
  assert.deepEqual([out.t.p.size, out.t.p.marks], [100, [{ from: 0, to: 1, size: 150, weight: 700 }, { from: 1, to: 2, color: "#f00" }]]);
  assert.deepEqual([box(out.off), out.off.p], [[-750, 2375, 500, 500], { strokeW: 7.5, radius: 0, dash: "none" }]);
  assert.deepEqual(box(out.bg), [0, 0, 2500, 2500]);
  // There and back is the page it was, and the size it has needs nothing.
  assert.deepEqual(refit(page([text, el("a", 3, 4, 5, 6)]), 1000, 1000), []);
  // Thirds have no exact number, and still count as the same proportions.
  close(box(fitted(page([el("a", 300, 90, 300, 90)], 900, 300), 100, 100 / 3).a), [100 / 3, 10, 100 / 3, 10]);
});

test("each kind scales the lengths inside it, from one table", () => {
  const p = { size: 10, strokeW: 10, radius: 10, dash: 10, width: 10, bend: 10, lead: 10, track: 10, zoom: 10, sides: 10 };
  const keys = kind => Object.keys(sizes({ kind, p }, 2)).map(key => key.slice(2)).sort();
  assert.deepEqual(["text", "shape", "line", "path", "image", "contours"].map(keys), [["size"], ["dash", "radius", "strokeW"], ["bend", "dash", "width"], ["strokeW"], ["radius"], []]);
  assert.deepEqual(sizes({ kind: "shape", p }, 2), { "p.strokeW": 20, "p.radius": 20, "p.dash": 20 });
  // Every control named in the table exists.
  for (const kind of ["text", "shape", "line", "path", "image"]) for (const key of keys(kind)) assert.ok(KINDS[kind].params.some(param => param.id === key), `${kind} ${key}`);
  assert.deepEqual(sizes({ kind: "text" }, 2), {});
});

test("an SVG path scales by its lengths, whatever way it is written", () => {
  for (const [d, twice] of [
    ["M0 60 Q150 0 300 60", "M0 120 Q300 0 600 120"], ["m-1.5.5l1e2-3z", "m-3 1l200 -6z"], ["M10,20 30,40H5V-6", "M20 40 60 80H10V-12"],
    // An arc's turn and its two flags stay, also when nothing stands between the flags and the next number.
    ["M0 0A5 6 45 1 0 7 8", "M0 0A10 12 45 1 0 14 16"], ["a1 2 30 0140 5 1 2 30 10-4-5", "a2 4 30 0 1 80 10 2 4 30 1 0 -8 -10"], ["", ""],
  ]) assert.equal(scalePath(d, 2), twice);
  // What is no number stays where it was, so the words still end there.
  assert.equal(scalePath("M0 4 L2 xx", 2), "M0 8 L4 xx");
  assert.equal(scalePath(scalePath("M3 4C5 6 7 8 9 10", 4), 0.25), "M3 4C5 6 7 8 9 10");
  // Only words that follow the path have it scaled. For the others it waits as it is.
  assert.deepEqual(sizes({ kind: "text", p: { size: 10, curve: "arc", along: "M0 1" } }, 2), { "p.size": 20 });
  assert.deepEqual(sizes({ kind: "text", p: { size: 10, curve: "path", along: "M0 1" } }, 2), { "p.size": 20, "p.along": "M0 2" });
});

test("what covers the page covers the new one, with its bleed", () => {
  const from = page([el("exact", 0, 0, 1000, 500), el("near", 15, 9, 975, 482), el("bleed", -50, -20, 1100, 540), el("short", 21, 0, 979, 500)], 1000, 500);
  const out = fitted(from, 500, 1000);
  close(box(out.exact), [0, 0, 500, 1000]);
  close(box(out.near), [7.5, 4.5, 487.5, 991]);
  close(box(out.bleed), [-25, -10, 550, 1020]);
  // 2.1% short of the left edge is not the whole width.
  assert.ok(out.short.w < 500);
  // A quarter turn swaps the sides of its own box, and what shows still covers.
  const turned = fitted(page([el("q", 250, -250, 500, 1000, { r: 90 }), el("angle", -100, -400, 1200, 1300, { r: 30 })], 1000, 500), 700, 900);
  close(box(bounds(turned.q)), [0, 0, 700, 900]);
  assert.deepEqual([turned.q.r, turned.angle.r], [90, 30]);
  const angle = bounds(turned.angle);
  assert.ok(angle.x <= 0 && angle.y <= 0 && angle.x + angle.w >= 700 && angle.y + angle.h >= 900, JSON.stringify(angle));
  close([turned.angle.w / turned.angle.h], [1200 / 1300], "its proportions");
});

test("a band reaches both edges again and its other side scales", () => {
  const from = page([el("top", 0, 0, 1000, 100), el("low", 0, 800, 1000, 100), el("pillar", 900, -10, 50, 1020), el("turned", 450, 100, 100, 1000, { r: 90 })]);
  const out = fitted(from, 500, 2000);
  close(box(out.top), [0, 0, 500, 50]);
  // It keeps its share of the free space: 800 of 900 becomes the same share of 1950.
  close(box(out.low), [0, 8 / 9 * 1950, 500, 50]);
  close(box(out.pillar), [900 / 950 * 475, -5, 25, 2010]);
  close(box(bounds(out.turned)), [0, 550 / 900 * 1950, 500, 50]);
  close([out.turned.w, out.turned.h], [50, 500]);
  // A stripe at an angle grows along its length until it reaches both edges.
  const slant = bounds(fitted(page([el("s", -100, 480, 1200, 40, { r: 20 })]), 3000, 1000).s);
  assert.ok(slant.x <= 0 && slant.x + slant.w >= 3000, JSON.stringify(slant));
});

test("everything else moves in units that keep their share of the free space", () => {
  // Two overlapping, one 40 px beside them, one in another corner, and a group whose parts stand apart.
  const from = page([el("a", 100, 100, 100, 100), el("b", 150, 150, 100, 100), el("c", 290, 150, 60, 20), el("d", 700, 850, 200, 100),
    el("g1", 700, 100, 20, 20, { group: "g" }), el("g2", 900, 300, 20, 20, { group: "g" })]);
  const out = fitted(from, 2000, 500), k = 0.5, unit = boundsOf([from.els[0], from.els[1], from.els[2]]);
  assert.deepEqual(box(unit), [100, 100, 250, 150]);
  const x = 100 / 750 * (2000 - 125), y = 100 / 850 * (500 - 75);
  for (const id of ["a", "b", "c"]) {
    const was = from.els.find(one => one.id === id);
    close(box(out[id]), [x + (was.x - 100) * k, y + (was.y - 100) * k, was.w * k, was.h * k], id);
  }
  close(box(out.d), [700 / 800 * 1900, 850 / 900 * 450, 100, 50]);
  // The parts of a group keep their distance to each other, scaled.
  close([out.g2.x - out.g1.x, out.g2.y - out.g1.y], [100, 100]);
  close([out.g1.x], [700 / 780 * (2000 - 110)]);
  // At 5% of the short side units stop joining.
  const pair = gap => { const { a, b } = fitted(page([el("a", 100, 100, 100, 100), el("b", 200 + gap, 100, 100, 100)]), 3000, 1000); return b.x - a.x - a.w; };
  close([pair(49)], [49]);
  assert.ok(pair(50) > 100, "two units stayed together");
  // A joined unit can be close to one that its parts were not close to, in whatever order they come.
  const chain = [el("a", 100, 100, 50, 200), el("b", 180, 100, 50, 20), el("c", 180, 250, 50, 50)];
  for (const order of [[0, 1, 2], [2, 1, 0], [1, 2, 0]]) {
    const { a, b, c } = fitted(page(order.map(i => chain[i])), 3000, 1000);
    close([b.x - a.x, c.x - a.x, c.y - a.y], [80, 80, 150]);
  }
});

test("turned elements count with the box they show", () => {
  const from = page([el("r", 100, 400, 400, 100, { r: 90 })]), shown = bounds(from.els[0]);
  close(box(shown), [250, 250, 100, 400]);
  const out = fitted(from, 2000, 1000);
  close(box(bounds(out.r)), [250 / 900 * 1900, 250, 100, 400]);
});

test("the edges: nothing, one thing, things off the page, and pages of any shape", () => {
  assert.deepEqual(refit(page([]), 10, 5000), []);
  close(box(fitted(page([el("one", 400, 400, 200, 200)]), 3000, 1000).one), [1400, 400, 200, 200]);
  // What hangs over an edge keeps hanging over it by the scaled amount, and what lies outside stays outside.
  const out = fitted(page([el("left", -50, 100, 200, 100), el("right", 900, 700, 200, 100), el("gone", 1200, 400, 100, 100)]), 4000, 2000);
  close(box(out.left).slice(0, 1), [-100]);
  close([out.right.x + out.right.w - 4000], [200]);
  assert.ok(out.gone.x >= 4000);
  // As wide as the page or wider but not from edge to edge: centred.
  close([fitted(page([el("wide", 100, 100, 1200, 100)]), 500, 2000).wide.x], [(500 - 600) / 2]);

  const wide = page([el("bg", 0, 0, 4000, 200), el("a", 100, 20, 300, 160), el("b", 3500, 50, 400, 100)], 4000, 200), tall = fitted(wide, 200, 4000);
  close(box(tall.bg), [0, 0, 200, 4000]);
  for (const id of ["a", "b"]) {
    const { x, y, w, h } = tall[id];
    assert.ok(x >= 0 && y >= 0 && x + w <= 200 && y + h <= 4000, id);
  }
  // At the smallest size a side is 1, and nothing is ever anything but a number.
  for (const [w, h] of [[1, 1], [1, 9000], [20000, 1]]) for (const one of Object.values(fitted(wide, w, h))) {
    assert.ok(box(one).every(Number.isFinite) && one.w >= 1 && one.h >= 1, `${w} by ${h}: ${box(one)}`);
  }
  assert.ok(Object.values(fitted(page([el("dot", 0, 0, 1, 1)], 1, 1), 300, 900)).every(one => box(one).every(Number.isFinite)));
});

/* ---- The operation ---- */

const open = (els, kinds = KINDS) => createDoc({ v: 1, id: "d", name: "D", kinds, folders: [], comments: [], pages: [{ ...page(els), id: "p" }, { ...page([]), id: "q" }] });

test("page.fit is one step that changes the size and the contents and comes back whole", () => {
  const doc = open([el("bg", 0, 0, 1000, 1000), el("t", 100, 100, 200, 100, { kind: "text", p: { text: "one", size: 40, marks: [{ from: 0, to: 3, size: 50 }] } })]), was = doc.state;
  const results = doc.apply([{ op: "page.fit", id: "p", w: 500, h: 800 }], { by: "claude", label: "Fit the page" });
  assert.deepEqual(results, [{ ok: true, id: "p" }]);
  const [fit, other] = doc.state.pages;
  assert.deepEqual([fit.w, fit.h, fit.name, fit.bg], [500, 800, "Page", "#fff"]);
  assert.deepEqual(box(fit.els[0]), [0, 0, 500, 800]);
  assert.deepEqual([fit.els[1].p.size, fit.els[1].p.marks[0].size, fit.els[1].w], [20, 25, 100]);
  assert.equal(other, was.pages[1]);
  assert.equal(doc.history.length, 1);
  doc.undo();
  assert.deepEqual(doc.state, was);
  doc.redo();
  assert.equal(doc.state.pages[0].w, 500);
});

test("page.fit keeps locks from an agent and has the limits of page.set", () => {
  const held = open([el("a", 100, 100, 50, 50), el("held", 500, 500, 100, 100, { lock: true })]), was = held.state, op = { op: "page.fit", id: "p", w: 2000, h: 1000 };
  assert.deepEqual(held.apply([op], { by: "claude" }), [{ ok: false, error: "locked by the person" }]);
  assert.equal(held.state, was);
  assert.ok(held.apply([op], { by: "you" })[0].ok);
  close([held.find("held").el.x], [500 / 900 * 1900]);
  assert.equal(held.find("held").el.lock, true);
  // A page without locked elements is free for an agent, whatever other pages hold.
  assert.ok(held.apply([{ ...op, id: "q" }], { by: "claude" })[0].ok);

  for (const size of [{ w: 0, h: 10 }, { w: -5, h: 0.2 }, { w: "9", h: 10 }, { w: 10 }, {}]) {
    const [set, fit] = [{ op: "page.set", id: "q", set: { w: size.w, h: size.h } }, { op: "page.fit", id: "q", ...size }].map(one => {
      const doc = open([]), [result] = doc.apply([one]);
      return [result, doc.state.pages[1].w, doc.state.pages[1].h];
    });
    assert.deepEqual(fit, set, JSON.stringify(size));
  }
  assert.deepEqual(open([]).apply([{ op: "page.fit", id: "gone", w: 5, h: 5 }]), [{ ok: false, error: "unknown id: gone" }]);
});

test("page.fit works on old elements, on elements whose kind is gone, and the same in every window", () => {
  // A text from before a control existed has the size its kind starts from.
  const start = KINDS.text.params.find(param => param.id === "size").value;
  const els = [el("old", 100, 100, 200, 100, { kind: "text", p: { text: "one" } }), el("gone", 600, 600, 100, 100, { kind: "missing", p: { size: 9 } })];
  const doc = open(els), op = { op: "page.fit", id: "p", w: 500, h: 400 };
  assert.deepEqual(doc.apply([op]), [{ ok: true, id: "p" }]);
  assert.deepEqual(doc.find("old").el.p, { text: "one", size: start * 0.4 });
  assert.deepEqual([doc.find("gone").el.w, doc.find("gone").el.p], [40, { size: 9 }]);
  const base = { design: open(els).state }, [a, b] = [createReplica(base), createReplica(base)];
  for (const [i, size] of [[500, 400], [1080, 1920], [333, 77], [1000, 1000]].entries()) {
    const command = { id: String(i), at: i, do: "apply", by: "you", ops: [{ op: "page.fit", id: "p", w: size[0], h: size[1] }] };
    a.run(command);
    b.run(JSON.parse(JSON.stringify(command)));
    assert.deepEqual(a.doc.state, b.doc.state);
  }
});
