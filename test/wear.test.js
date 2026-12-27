/* Tests copying a style from one element to another, through real `set` operations. test/index.js loads this suite. */
import assert from "node:assert/strict";
import test from "node:test";
import { createDoc, uid } from "../web/doc.js";
import { KINDS } from "../web/kinds.js";
import { styleOf, wearStyle } from "../web/wear.js";

// A kind an agent could have written, with words and a picture under names of its own.
const label = { id: "label", type: "element", name: "Label", by: "claude", code: "", params: [
  { id: "words", type: "text", value: "Label" }, { id: "photo", type: "image", value: "" },
  { id: "face", type: "font", value: "Inter" }, { id: "ground", type: "color", value: "none" }, { id: "ink", type: "color", value: "#111111" }] };
const kinds = { ...KINDS, label };

const box = (id, kind, p = {}, extra = {}) => ({ id, kind, name: id, x: 10, y: 20, w: 100, h: 50, p, ...extra });
function open(...els) {
  const doc = createDoc({ v: 1, id: "d", name: "D", kinds, folders: [], comments: [], pages: [{ id: "page", name: "", w: 500, h: 500, bg: "#FFFFFF", els: [] }] });
  const results = doc.apply(els.map(el => ({ op: "add", page: "page", el })));
  assert.ok(results.every(result => result.ok), JSON.stringify(results));
  return doc;
}

// Copy from one element, give it to another, and return the element as the document then holds it.
function paste(doc, from, to) {
  const at = id => doc.find(id).el;
  const set = wearStyle(styleOf(at(from), doc.state.kinds), at(to), doc.state.kinds, uid);
  const [result] = doc.apply([{ op: "set", id: to, set }]);
  assert.ok(result.ok, result.error);
  return at(to);
}

test("a copied style leaves out what the element says or shows", () => {
  const doc = open(box("t", "text", { text: "Hello", size: 40 }), box("i", "image", { src: "a.png", zoom: 3, px: 0.1, radius: 12, mask: "star" }),
    box("s", "shape", { shape: "star", sides: 9 }), box("d", "path"), box("m", "contours", { seed: 77 }), box("l", "label"));
  const keys = id => Object.keys(styleOf(doc.find(id).el, kinds).p).sort();
  // The curve and bend are style controls. SVG path words stay with their own element.
  assert.deepEqual(keys("t"), ["align", "bend", "color", "curve", "fit", "font", "italic", "lead", "list", "size", "strike", "track", "underline", "upper", "valign", "weight"]);
  assert.deepEqual(keys("i"), ["fit", "mask", "radius"]);
  assert.deepEqual(keys("s"), ["dash", "fill", "inner", "radius", "sides", "start", "stroke", "strokeW", "sweep"]);
  assert.deepEqual(keys("d"), ["fill", "rule", "stroke", "strokeW"]);
  assert.deepEqual(keys("m"), ["ink", "levels", "strong", "weight"]);
  assert.deepEqual(keys("l"), ["face", "ground", "ink"]);
  assert.deepEqual(Object.keys(styleOf(doc.find("t").el, kinds)), ["kind", "p", "fx", "o", "blend"]);
  // A control the element never set counts at its starting value.
  assert.equal(styleOf({ kind: "text", p: {} }, kinds).p.size, 96);
  assert.deepEqual(styleOf({ kind: "gone", p: { ink: "#123" } }, kinds), { kind: "gone", p: { ink: "#123" }, fx: [], o: 1, blend: "normal" });
});

test("an element of the same kind takes the whole look and keeps its words and its place", () => {
  const fx = [{ id: "a", kind: "shadow", p: { x: 9 } }, { id: "b", kind: "grain", on: false, p: { seed: 4 } }];
  const doc = open(box("one", "text", { text: "One", size: 40, color: "#AA0000", upper: true }, { o: 0.4, blend: "multiply", fx }),
    box("two", "text", { text: "Two", size: 200, track: 0.3 }, { x: 300, r: 15, fx: [{ id: "a", kind: "blur" }] }));
  const one = doc.find("one").el, was = doc.find("two").el, two = paste(doc, "one", "two");
  assert.deepEqual(two.p, { ...one.p, text: "Two" });
  assert.deepEqual([two.o, two.blend, two.x, two.r, two.name], [0.4, "multiply", 300, 15, "two"]);
  assert.deepEqual(two.fx.map(({ id, ...rest }) => rest), one.fx.map(({ id, ...rest }) => rest));
  assert.ok(two.fx.every(effect => !["a", "b"].includes(effect.id)) && two.fx[0].id !== two.fx[1].id, "an effect kept its old id");
  // It is one step to undo, and the copied element has not changed.
  assert.equal(doc.find("one").el, one);
  doc.undo();
  assert.deepEqual(doc.find("two").el, was);
});

test("an element of another kind takes the first colour and the font", () => {
  const doc = open(box("word", "text", { color: "#AA0000", font: "Oswald" }), box("disc", "shape", { fill: "#00AA00", radius: 5 }),
    box("line", "path", { stroke: "#0000AA" }), box("tag", "label"), box("photo", "image", { src: "a.png", radius: 30 }));
  let now = paste(doc, "word", "disc");
  assert.deepEqual([now.p.fill, now.p.stroke, now.p.radius, now.p.shape], ["#AA0000", "none", 5, "rect"]);
  assert.ok(!Object.hasOwn(now.p, "font"));
  // An open drawing has no fill, so its line is its first colour. The label's first colour control is what gets it.
  now = paste(doc, "line", "tag");
  assert.deepEqual([now.p.ground, now.p.ink, now.p.face], ["#0000AA", "#111111", "Inter"]);
  assert.equal(paste(doc, "word", "tag").p.face, "Oswald");
  // A picture has no colour to give or to take, and still passes on its opacity and effects.
  const before = doc.find("word").el;
  assert.deepEqual(paste(doc, "photo", "word").p, before.p);
  assert.deepEqual(paste(doc, "word", "photo").p, { ...doc.find("photo").el.p, src: "a.png", radius: 30 });
  // A clear colour is not one a person sees.
  doc.apply([{ op: "set", id: "disc", set: { "p.fill": "#00000000", "p.stroke": "#ABCDEF" } }]);
  assert.equal(paste(doc, "disc", "word").p.color, "#ABCDEF");
});

test("Flip stays with its element, and an effect the design lacks is left out", () => {
  const doc = open(box("one", "shape", {}, { fx: [{ id: "f1", kind: "flip", p: { down: true } }, { id: "s1", kind: "shadow" }] }),
    box("two", "shape", {}, { fx: [{ id: "g2", kind: "grain" }, { id: "f2", kind: "flip" }] }), box("three", "text"));
  assert.deepEqual(styleOf(doc.find("one").el, kinds).fx.map(fx => [fx.kind, fx.id]), [["shadow", undefined]]);
  const two = paste(doc, "one", "two");
  assert.deepEqual(two.fx.map(fx => fx.kind), ["flip", "shadow"]);
  assert.deepEqual([two.fx[0].id, two.fx[0].p.down], ["f2", false]);
  assert.deepEqual(paste(doc, "one", "three").fx.map(fx => fx.kind), ["shadow"]);

  // A style can come from another design, where an agent had written an effect this one does not have.
  const style = { ...styleOf(doc.find("one").el, kinds), fx: [{ kind: "smear", on: true, p: {} }, { kind: "blur", on: true, p: { amount: 3 } }] };
  const set = wearStyle(style, doc.find("two").el, doc.state.kinds, uid);
  assert.deepEqual(set.fx.map(fx => fx.kind), ["flip", "blur"]);
  assert.ok(doc.apply([{ op: "set", id: "two", set }])[0].ok);
});
