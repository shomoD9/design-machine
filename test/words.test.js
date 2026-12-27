/* Tests the styles on part of a text: web/words.js by itself, and marks through the document's operations, its history, two
   windows, copied styles and brands. test/index.js loads this suite. How marks are drawn is checked by scripts/text-check.mjs. */
import assert from "node:assert/strict";
import test from "node:test";
import { applyPalette, applyStyles, colourUses, recolour } from "../web/brand.js";
import { createDoc, uid } from "../web/doc.js";
import { KINDS } from "../web/kinds.js";
import { createLog, createReplica } from "../web/replica.js";
import { STYLE_KEYS, find, graphemes, leader, mark, runs, shift, snap, strip, styleAt, tidy, visualOrder } from "../web/words.js";
import { styleOf, wearStyle } from "../web/wear.js";

const at = (from, to, style) => ({ from, to, ...style });
const bold = { weight: 700 }, red = { color: "#ff0000" };

// Sorted, apart, never empty, and equal neighbours joined: what every list has to be after every change.
function orderly(marks, text) {
  marks.forEach((one, i) => {
    const { from, to, ...style } = one, last = marks[i - 1];
    assert.ok(from < to && from >= 0 && to <= text.length, `${JSON.stringify(one)} in ${text.length}`);
    assert.ok(Object.keys(style).length && Object.values(style).every(value => value != null), JSON.stringify(one));
    if (last) assert.ok(last.to < from || (last.to === from && STYLE_KEYS.some(key => last[key] !== one[key])), JSON.stringify([last, one]));
  });
}
// The style of each character by itself, which is the plain way to say what a list of marks means.
const letters = (marks, text) => Array.from({ length: text.length }, (_, i) => {
  const { from, to, ...style } = marks.find(one => one.from <= i && i < one.to) ?? {};
  return style;
});
function random(seed) {
  let state = seed;
  return limit => (state = (state * 1103515245 + 12345) % 2147483648) % limit;
}
const clean = style => Object.fromEntries(Object.entries(style).filter(([, value]) => value != null));

test("a mark joins, splits, overwrites and clears", () => {
  assert.deepEqual(mark([], 2, 5, bold), [at(2, 5, bold)]);
  assert.deepEqual(mark([at(2, 5, bold)], 5, 8, bold), [at(2, 8, bold)]);
  assert.deepEqual(mark([at(2, 5, bold)], 5, 8, red), [at(2, 5, bold), at(5, 8, red)], "touching marks that differ stay apart");
  assert.deepEqual(mark([at(0, 9, bold)], 3, 5, red), [at(0, 3, bold), at(3, 5, { ...bold, ...red }), at(5, 9, bold)]);
  assert.deepEqual(mark([at(0, 9, { ...bold, ...red })], 3, 5, { color: null }), [at(0, 3, { ...bold, ...red }), at(3, 5, bold), at(5, 9, { ...bold, ...red })]);
  assert.deepEqual(mark([at(0, 9, bold)], 0, 9, { weight: null }), []);
  assert.deepEqual(mark([at(1, 2, bold), at(4, 5, red)], 0, 6, { italic: true }),
    [at(0, 1, { italic: true }), at(1, 2, { ...bold, italic: true }), at(2, 4, { italic: true }), at(4, 5, { ...red, italic: true }), at(5, 6, { italic: true })]);
  // An empty range changes nothing, and false is a value of its own.
  assert.deepEqual(mark([at(1, 2, bold)], 4, 4, red), [at(1, 2, bold)]);
  assert.deepEqual(mark([], 0, 2, { italic: false }), [at(0, 2, { italic: false })]);
});

test("any order of marks gives what styling each character by itself would", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const next = random(seed), text = "x".repeat(1 + next(14)), model = letters([], text);
    let marks = [];
    for (let i = 0; i < 12; i++) {
      const a = next(text.length + 1), b = next(text.length + 1), from = Math.min(a, b), to = Math.max(a, b);
      const set = { [["weight", "color", "italic"][next(3)]]: [null, 1, 2][next(3)] }, before = JSON.stringify(marks);
      const changed = mark(marks, from, to, set);
      assert.equal(JSON.stringify(marks), before, "the list that went in was changed");
      for (let n = from; n < to; n++) model[n] = clean({ ...model[n], ...set });
      marks = changed;
      orderly(marks, text);
      assert.deepEqual(letters(marks, text), model, `seed ${seed}`);
    }
  }
});

test("marks follow their words when the text changes", () => {
  const text = "one two three", two = [at(4, 7, bold)];
  assert.deepEqual(shift(two, text, "zero one two three"), [at(9, 12, bold)]);
  assert.deepEqual(shift(two, text, "one two"), [at(4, 7, bold)]);
  // Typed text looks like the character before it, and like the one after it at the start of a line.
  assert.deepEqual(shift(two, text, "one twofold three"), [at(4, 11, bold)]);
  assert.deepEqual(shift(two, text, "one atwo three"), [at(5, 8, bold)]);
  assert.deepEqual(shift([at(0, 3, bold)], "one", "A one"), [at(0, 5, bold)]);
  assert.deepEqual(shift([at(2, 5, bold)], "a\none", "a\nA one"), [at(2, 7, bold)]);
  assert.deepEqual(shift([at(0, 1, bold)], "a\none", "a\nB one"), [at(0, 1, bold)]);
  // Words under a mark go, part of them or all of them.
  assert.deepEqual(shift(two, text, "one three"), []);
  assert.deepEqual(shift(two, text, "one to three"), [at(4, 6, bold)]);
  // "two" and "three" share a letter, and the style of one never ends up on the other.
  const three = [at(8, 13, red)];
  assert.deepEqual(shift(three, text, "one three"), [at(4, 9, red)]);
  assert.deepEqual(shift([at(4, 9, red)], "one three", text), three);
  assert.deepEqual(shift([at(4, 9, red)], "one three", "one tthree"), [at(5, 10, red)]);
  assert.deepEqual(shift([at(0, 3, bold)], "too", "to"), [at(0, 2, bold)]);
  assert.deepEqual(shift([at(1, 2, bold)], "to be", "too be"), [at(1, 3, bold)]);
  assert.deepEqual(shift([at(0, 13, bold)], text, ""), []);
  assert.deepEqual(shift([at(0, 13, bold)], text, "quite 9"), [], "nothing is left of the text the mark was on");
  assert.deepEqual(shift([], "", "new"), []);
  assert.deepEqual(shift(two, text, text), two);
  // A mark can run over a line break, and a break typed inside it belongs to it.
  assert.deepEqual(shift([at(1, 6, bold)], "one\ntwo", "one\n\ntwo"), [at(1, 7, bold)]);
  // Taking out what stood between two equal marks joins them.
  assert.deepEqual(shift([at(0, 2, bold), at(3, 5, bold)], "ab-cd", "abcd"), [at(0, 4, bold)]);
});

test("a change never cuts an emoji in half", () => {
  // These faces share their first half, so the common start of the two texts ends inside the pair.
  const [a, b] = ["😀", "😁"];
  assert.equal(a[0], b[0]);
  assert.deepEqual(shift([at(0, 2, bold)], `${a}!`, `${b}!`), []);
  assert.deepEqual(shift([at(1, 3, bold)], `x${a}`, `x${a}${b}`), [at(1, 5, bold)]);
  // 😀 and 🨀 share their second half.
  const tail = "\u{1FA00}";
  assert.equal(a[1], tail[1]);
  assert.deepEqual(shift([at(1, 3, bold)], `x${a}`, `x${tail}`), []);
  assert.deepEqual(snap(`x${a}y`, 2, 2), { from: 1, to: 3 });
  assert.deepEqual(snap(`x${a}y`, 2, 4), { from: 1, to: 4 });
  assert.deepEqual(tidy([at(2, 3, bold)], `x${a}y`), [at(1, 3, bold)]);
  for (let seed = 1; seed <= 400; seed++) {
    const next = random(seed), word = () => Array.from({ length: next(6) }, () => [a, b, tail, "a", "b", "\n"][next(6)]).join("");
    const before = word(), after = word(), marks = tidy([at(next(5), next(9), bold), at(next(9), next(12), red)], before);
    const moved = shift(marks, before, after);
    orderly(moved, after);
    for (const one of moved) assert.deepEqual(snap(after, one.from, one.to), { from: one.from, to: one.to }, `seed ${seed}`);
  }
});

test("runs cover the whole text and answer for every key", () => {
  const base = { font: "Inter", size: 40, weight: 400, italic: false, color: "#111111" };
  const plain = { ...base, underline: false, strike: false };
  assert.deepEqual(runs("", [], base), []);
  assert.deepEqual(runs("one", [], base), [{ from: 0, to: 3, text: "one", style: plain }]);
  assert.deepEqual(runs("one two", [at(0, 7, bold)], base), [{ from: 0, to: 7, text: "one two", style: { ...plain, ...bold } }]);
  assert.deepEqual(runs("one two", [at(4, 7, { underline: true })], base).map(run => [run.text, run.style.underline]), [["one ", false], ["two", true]]);
  // A mark that repeats the element's own look does not cut a run.
  assert.equal(runs("one two", [at(4, 7, { weight: 400 })], base).length, 1);
  for (const run of runs("one two", [at(1, 3, red), at(3, 5, bold)], {})) assert.deepEqual(Object.keys(run.style), STYLE_KEYS);
  assert.equal(runs("a\nb c", [at(1, 4, bold)], base).map(run => run.text).join(""), "a\nb c");
});

test("the style of a selection is undefined where it has more than one", () => {
  const base = { font: "Inter", size: 40, weight: 400, italic: false, color: "#111111", underline: false, strike: false };
  const text = "one two\nsix", marks = [at(4, 7, bold), at(8, 11, red)], look = (from, to) => styleAt(text, marks, base, from, to);
  assert.deepEqual(look(4, 7), { ...base, ...bold });
  assert.deepEqual(look(0, 7), { ...base, weight: undefined });
  assert.deepEqual(look(7, 4), look(4, 7), "a selection made backwards");
  assert.deepEqual(Object.keys(look(0, 11)), STYLE_KEYS);
  // A caret answers for the letter that typing would continue.
  assert.deepEqual([look(4, 4).weight, look(5, 5).weight, look(7, 7).weight, look(8, 8).color], [400, 700, 700, "#ff0000"]);
  assert.deepEqual(styleAt("", [], base, 0, 0), base);
  assert.deepEqual(styleAt(text, marks, base, -4, 99), look(0, 11));
  // What the caret shows is what typing there gives.
  for (let i = 0; i <= text.length; i++) {
    const typed = `${text.slice(0, i)}@${text.slice(i)}`, moved = shift(marks, text, typed);
    assert.deepEqual(styleAt(typed, moved, base, i, i + 1), look(i, i), `at ${i}`);
  }
  assert.equal(leader("", 0), -1);
});

test("keys are stripped and words are found", () => {
  assert.deepEqual(strip([at(0, 2, { ...bold, ...red }), at(2, 4, red)], ["weight"]), [at(0, 4, red)]);
  assert.deepEqual(strip([at(0, 2, bold)], ["weight"]), []);
  assert.deepEqual(strip([at(0, 2, bold)], []), [at(0, 2, bold)]);
  assert.deepEqual(find("so so so", "so"), { from: 0, to: 2 });
  assert.deepEqual(find("so so so", "so", 3), { from: 6, to: 8 });
  assert.deepEqual([find("so so so", "so", 4), find("so", "SO"), find("so", ""), find("so", "so", 0)], [null, null, null, null]);
  assert.deepEqual(find("aaaa", "aa", 2), { from: 2, to: 4 }, "places do not overlap");
});

/* ---- Marks in a document ---- */

const page = (id, els = []) => ({ id, name: id, w: 1000, h: 1000, bg: "#ffffff", els });
const say = (id, p = {}, extra = {}) => ({ id, kind: "text", x: 0, y: 0, w: 300, h: 100, p, ...extra });
const empty = () => ({ v: 1, id: "d", name: "D", kinds: KINDS, folders: [], comments: [], pages: [page("p")] });
function open(...els) {
  const doc = createDoc(empty()), results = doc.apply(els.map(el => ({ op: "add", page: "p", el })));
  assert.ok(results.every(result => result.ok), JSON.stringify(results));
  return doc;
}
const marksOf = (doc, id = "t") => doc.find(id).el.p.marks;
function ok(doc, op, options) {
  const [result] = doc.apply([op], options);
  assert.ok(result.ok, result.error);
}
function fails(doc, op, error, options) {
  const before = doc.state;
  assert.deepEqual(doc.apply([op], options), [{ ok: false, error }]);
  assert.equal(doc.state, before);
}

test("a text starts with the four new controls, and an older one opens and changes without them", () => {
  const { underline, strike, list, marks } = open(say("t", { text: "Words" })).find("t").el.p;
  assert.deepEqual([underline, strike, list, marks], [false, false, "none", []]);
  const p = { text: "Old words", size: 30 }, old = { ...empty(), pages: [page("p", [{ ...say("t", p), r: 0, o: 1, fx: [] }])] };
  const doc = createDoc(old);
  assert.deepEqual(doc.state.pages, old.pages);
  ok(doc, { op: "set", id: "t", set: { "p.text": "New words", x: 4 } });
  assert.deepEqual(doc.find("t").el.p, { text: "New words", size: 30 });
  ok(doc, { op: "text.mark", id: "t", set: bold, words: "New" });
  assert.deepEqual(marksOf(doc), [at(0, 3, bold)]);
});

test("the document checks marks and puts them in order", () => {
  const doc = open(say("t", { text: "one two three", marks: [at(8, 99, red), at(-4, 3, bold), at(2, 5, red), at(5, 5, bold)] }));
  assert.deepEqual(marksOf(doc), [at(0, 2, bold), at(2, 3, { ...bold, ...red }), at(3, 5, red), at(8, 13, red)]);
  const set = marks => ({ op: "set", id: "t", set: { "p.marks": marks } });
  for (const [marks, error] of [["bold", "invalid marks"], [null, "invalid marks"], [[at(0, 1, { hat: 1 })], "unknown mark key: hat"], [[at(0, 1, { weight: "700" })], "invalid mark weight"],
    [[at(0, 1, { size: 0 })], "invalid mark size"], [[at(0, 1, { italic: 1 })], "invalid mark italic"], [[at(0, 1, { color: "" })], "invalid mark color"],
    [[at(0, 1, { font: " " })], "invalid mark font"], [[at(0.5, 1, bold)], "invalid mark range"], [[bold], "invalid mark range"], [[null], "invalid mark range"]]) {
    fails(doc, set(marks), error);
    assert.equal(doc.apply([{ op: "add", page: "p", el: say("bad", { text: "one", marks }) }])[0].error, error);
  }
  // Text and marks in one set belong together, so the marks count the new letters.
  ok(doc, { op: "set", id: "t", set: { "p.text": "four", "p.marks": [at(1, 9, bold)] } });
  assert.deepEqual(marksOf(doc), [at(1, 4, bold)]);
  // Replacing every control at once says what the marks are, too.
  ok(doc, { op: "set", id: "t", set: { p: { text: "five", marks: [at(2, 9, bold)] } } });
  assert.deepEqual(marksOf(doc), [at(2, 4, bold)]);
  // A kind of someone's own can use the name for something else.
  const own = createDoc({ ...empty(), kinds: { ...KINDS, bar: { id: "bar", type: "element", params: [{ id: "marks", type: "number", value: 3 }] } } });
  ok(own, { op: "add", page: "p", el: { ...say("b"), kind: "bar" } });
  assert.equal(own.find("b").el.p.marks, 3);
});

test("new words keep their styles, through undo and redo", () => {
  const doc = open(say("t", { text: "one two three", marks: [at(4, 7, bold)] }));
  const type = text => ok(doc, { op: "set", id: "t", set: { "p.text": text } }, { by: "you", merge: "typing" });
  for (const text of ["one twoo three", "one twoor three", "One twoor three"]) type(text);
  assert.deepEqual(marksOf(doc), [at(4, 9, bold)]);
  doc.undo();
  assert.deepEqual([doc.find("t").el.p.text, marksOf(doc)], ["one two three", [at(4, 7, bold)]]);
  doc.redo();
  assert.deepEqual([doc.find("t").el.p.text, marksOf(doc)], ["One twoor three", [at(4, 9, bold)]]);
  ok(doc, { op: "set", id: "t", set: { "p.text": "Nothing of it 4" } }, { by: "claude" });
  assert.deepEqual(marksOf(doc), []);
  ok(doc, { op: "set", id: "t", set: { "p.text": "" } });
  assert.deepEqual(marksOf(doc), []);
});

test("text.mark styles words or a range, one step each, and says what is wrong", () => {
  const doc = open(say("t", { text: "so much, so soon 😀" }), say("held", { text: "so" }, { lock: true }), { ...say("box"), kind: "shape" });
  const steps = () => doc.history.length, first = steps();
  ok(doc, { op: "text.mark", id: "t", set: red, words: "so", nth: 2 }, { by: "claude", label: "Red word" });
  assert.deepEqual(marksOf(doc), [at(9, 11, red)]);
  ok(doc, { op: "text.mark", id: "t", set: { ...bold, underline: true }, from: 0, to: 11 });
  assert.deepEqual(marksOf(doc), [at(0, 9, { ...bold, underline: true }), at(9, 11, { ...bold, ...red, underline: true })]);
  assert.equal(steps(), first + 2);
  ok(doc, { op: "text.mark", id: "t", set: { underline: null, weight: null }, from: 0, to: 999 });
  assert.deepEqual(marksOf(doc), [at(9, 11, red)]);
  doc.undo(); doc.undo();
  assert.deepEqual(marksOf(doc), [at(9, 11, red)]);
  // Half an emoji is the whole one.
  ok(doc, { op: "text.mark", id: "t", set: bold, from: 18, to: 19 });
  assert.deepEqual(marksOf(doc).at(-1), at(17, 19, bold));
  // Steps with one merge key are one step, as with set.
  const before = steps();
  for (const color of ["#110000", "#220000", "#330000"]) ok(doc, { op: "text.mark", id: "t", set: { color }, words: "much" }, { by: "you", merge: "colour" });
  assert.equal(steps(), before + 1);
  // A style the words already have is no step.
  ok(doc, { op: "text.mark", id: "t", set: { color: "#330000" }, words: "much" });
  assert.equal(steps(), before + 1);

  const wrong = (op, error, options) => fails(doc, { op: "text.mark", id: "t", set: bold, ...op }, error, options);
  wrong({ words: "never" }, '"never" is not in that text');
  wrong({ words: "so", nth: 4 }, '"so" is not in that text 4 times');
  wrong({ words: "" }, "invalid words or nth");
  wrong({ words: "so", nth: 0 }, "invalid words or nth");
  wrong({}, "send words, or from and to");
  wrong({ from: 3, to: 3 }, "there are no words in that range");
  wrong({ from: 50, to: 60 }, "there are no words in that range");
  wrong({ words: "so", set: {} }, "invalid mark");
  wrong({ words: "so", set: undefined }, "invalid mark");
  wrong({ words: "so", set: { hat: 1 } }, "unknown mark key: hat");
  wrong({ words: "so", set: { size: -1 } }, "invalid mark size");
  wrong({ words: "so", id: "box" }, "not a text: box");
  wrong({ words: "so", id: "gone" }, "unknown id: gone");
  wrong({ words: "so", id: "held" }, "locked by the person", { by: "claude" });
  // As with set, a person cannot change what is locked by accident, and what set allows them is allowed here.
  const [set, marked] = [{ op: "set", id: "held", set: { "p.weight": 700 } }, { op: "text.mark", id: "held", set: bold, words: "so" }].map(op => createDoc(doc.state).apply([op], { by: "you" })[0].ok);
  assert.equal(marked, set);
});

test("20,000 letters with 500 marks change quickly", () => {
  const text = "The words of a long text. ".repeat(770).slice(0, 20000), marks = Array.from({ length: 500 }, (_, i) => at(i * 40, i * 40 + 20, i % 2 ? bold : red));
  const start = performance.now(), doc = open(say("t", { text, marks }));
  for (let i = 0; i < 20; i++) ok(doc, { op: "set", id: "t", set: { "p.text": `${text.slice(0, 9000)}${"x".repeat(i + 1)}${text.slice(9000)}` } }, { merge: "typing" });
  assert.equal(marksOf(doc).length, 500);
  assert.equal(marksOf(doc).at(-1).to, 500 * 40 - 20 + 20);
  assert.ok(performance.now() - start < 2000, "20 keystrokes take too long");
});

test("two windows typing in one text end the same, and so does a late one", () => {
  const word = ["a", "b ", "\n", "😀", "long "];
  for (let seed = 1; seed <= 60; seed++) {
    const next = random(seed), base = { design: { ...empty(), pages: [page("p", [{ ...say("t", { text: "Shared words 😀 here", marks: [at(7, 12, bold)] }), r: 0, o: 1, fx: [] }])] } };
    const one = createReplica(base), two = createReplica(base), log = createLog(base);
    for (let i = 1; i <= 40; i++) {
      const { text } = one.doc.find("t").el.p, from = next(text.length + 1), cut = snap(text, from, from + next(4));
      const ops = [
        { op: "set", id: "t", set: { "p.text": text.slice(0, cut.from) + word[next(word.length)] + text.slice(cut.to) } },
        { op: "text.mark", id: "t", set: [bold, red, { weight: null }][next(3)], from, to: from + 1 + next(6) },
        { op: "set", id: "t", set: { "p.marks": [at(next(4), 4 + next(9), red)] } },
      ];
      const command = { id: String(i), at: i, do: next(9) ? "apply" : ["undo", "redo"][next(2)], by: "you", merge: next(3) ? "typing" : null, ops: [ops[next(3)]] };
      const result = one.run(command);
      assert.deepEqual(two.run(JSON.parse(JSON.stringify(command))), result);
      log.run(command);
      orderly(marksOf(one.doc), one.doc.find("t").el.p.text);
    }
    assert.deepEqual(two.doc.state, one.doc.state, `seed ${seed}`);
    // The log joins steps that replace each other. A window that opens now replays the short form.
    const late = createReplica(base);
    log.commands.forEach(command => late.run(command));
    assert.deepEqual(late.doc.state, one.doc.state, `seed ${seed}`);
  }
});

test("dragging through colours for the same words leaves one command in the log", () => {
  const base = { design: { ...empty(), pages: [page("p", [{ ...say("t", { text: "one two one", marks: [] }), r: 0, o: 1, fx: [] }])] } }, log = createLog(base);
  const send = (id, op) => log.run({ id: String(id), at: id, do: "apply", by: "you", merge: "colour", ops: [{ op: "text.mark", id: "t", ...op }] });
  for (let i = 1; i <= 50; i++) send(i, { set: { color: `#0000${i + 10}` }, words: "one" });
  assert.equal(log.commands.length, 1);
  // The same words in another place are another change.
  send(60, { set: { color: "#ffffff" }, words: "one", nth: 2 });
  assert.equal(log.commands.length, 2);
  assert.equal(marksOf(log.replica.doc).length, 2);
});

/* ---- Marks, copied styles and brands ---- */

test("a copied style reaches the styled words of the box that takes it", () => {
  const doc = open(say("one", { text: "One", size: 40, color: "#aa0000", marks: [at(0, 1, bold)] }), say("two", { text: "Two words", marks: [at(0, 3, { ...bold, ...red, size: 9 })] }),
    { ...say("box", { fill: "#00ff00" }), kind: "shape" });
  const wear = (from, to) => wearStyle(styleOf(doc.find(from).el, KINDS), doc.find(to).el, KINDS, uid);
  assert.ok(!("marks" in styleOf(doc.find("one").el, KINDS).p), "the marks belong to the words they are on");
  // The same kind sets every key, so nothing is left of the marks.
  assert.deepEqual(wear("one", "two")["p.marks"], []);
  // Another kind gives its colour only.
  const taken = wear("box", "two");
  assert.equal(taken["p.color"], "#00ff00");
  assert.deepEqual(taken["p.marks"], [at(0, 3, { ...bold, size: 9 })]);
  ok(doc, { op: "set", id: "two", set: taken });
  assert.ok(!("p.marks" in wear("box", "one")), "marks without a colour stay as they are");
});

test("brand colours and type reach styled words", () => {
  const kinds = KINDS, text = { ...say("t", { text: "one two three", color: "#1B1A17", font: "Old", size: 30, weight: 400, marks: [at(0, 3, { color: "#C8452B80", size: 60 }), at(4, 7, { color: "#1b1a17", weight: 700 }), at(8, 13, { italic: true })] }), fx: [] };
  const design = { kinds, pages: [{ ...page("p", [text, { ...text, id: "held", lock: true }]), bg: "#F3EDDD" }] };
  // A palette counts the colours of words among the page's, keeps their transparency, and leaves locked text alone.
  const ops = applyPalette(design.pages[0], kinds, ["#101820", "#FEE715", "#FFFFFF"]), set = ops.find(op => op.id === "t").set;
  assert.deepEqual(set["p.marks"], [at(0, 3, { color: "#FEE71580", size: 60 }), at(4, 7, { color: "#101820", weight: 700 }), at(8, 13, { italic: true })]);
  assert.ok(!ops.some(op => op.id === "held"));
  // One brand colour is found and changed in words as well.
  assert.equal(colourUses(design, "#C8452B").length, 2);
  assert.deepEqual(recolour(design, "#1B1A17", "#000000")[0].ops, [{ op: "set", id: "t", set: { "p.color": "#000000", "p.marks": [text.p.marks[0], at(4, 7, { color: "#000000", weight: 700 }), text.p.marks[2]] } }]);
  // A type style is for the whole box, so words keep only what it does not say.
  const style = [{ type: "style", data: { font: "New", size: 80, weight: 500, lead: 1, track: 0 } }], [styled] = applyStyles(design.pages[0], style);
  assert.deepEqual(styled.set["p.marks"], [at(0, 3, { color: "#C8452B80" }), at(4, 7, { color: "#1b1a17" }), at(8, 13, { italic: true })]);
});

test("letters stand in reading order when a line has Hebrew or Arabic in it", () => {
  const seen = text => visualOrder([...text]).map(letter => letter.text).join("");
  for (const [text, order] of [
    ["", ""], ["  ", "  "], ["abc 12", "abc 12"], ["שלום עולם", "םלוע םולש"],
    // A number keeps its own order inside either direction, and stands left of the words before it.
    ["abc שלום 123 def", "abc 123 םולש def"], ["אב 12:30 גד", "דג 12:30 בא"], ["אב 1,250₪ גד", "דג 1,250₪ בא"],
    // Brackets face the way the words around them run.
    ["(אבג)", "(גבא)"], ["אב (cd) ה", "ה (cd) בא"],
  ]) assert.equal(seen(text), order, text);
  // Every letter is there once, and `at` says where it came from.
  const mixed = Array.from(graphemes("a👩‍👩‍👧 שָׁלוֹם e\u0301 5%"), ({ segment }) => segment);
  const order = visualOrder(mixed);
  assert.deepEqual(order.map(({ at }) => at).sort((a, b) => a - b), mixed.map((_, i) => i));
  assert.ok(order.every(({ at, text }) => text === mixed[at]));
});
