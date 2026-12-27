/* Exercises deterministic commands and log replay. live.test.js reuses the fixtures. */
import assert from "node:assert/strict";
import test from "node:test";
import { createLog, createReplica } from "../web/replica.js";

export const box = (id, extra = {}) => ({
  id, kind: "shape", x: 0, y: 0, w: 20, h: 20, r: 0, o: 1, blend: "normal",
  lock: false, hide: false, group: null, p: {}, fx: [], ...extra,
});
export const design = (count = 1) => ({
  id: "d", name: "Design", folders: [], kinds: { blur: { id: "blur", type: "effect", params: [] } },
  pages: [{ id: "p", name: "Page", w: 300, h: 300, bg: "#fff", els: Array.from({ length: count }, (_, i) => box(`e${i}`)) }],
});
export const apply = (id, ops, extra = {}) => ({ id: String(id), at: Number(id) || 1, do: "apply", ops, by: "you", ...extra });
export const move = (id, x, extra = {}) => apply(id, [{ op: "set", id: "e0", set: { x } }], { merge: "drag", ...extra });
export function random(seed) {
  return limit => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * limit);
  };
}

// Compare visible state and undo metadata, with the optional exception allowed for compacted logs.
export function snapshot({ doc, comments }, compact = false) {
  return { state: doc.state, cursor: doc.cursor, comments,
    history: compact ? doc.history.map(({ ops, ...step }) => step) : doc.history };
}

// Alternate authors, cross undo branches and mix successful operations with refused neighbors.
function* stream(source, seed) {
  const n = random(seed);
  for (let i = 1; i <= 200; i++) {
    const by = n(2) ? "you" : "claude", meta = { id: String(i), at: i, by, label: `Edit ${i}` };
    // Some of the agent's commands say which agent it was. Only edits carry the name.
    const named = by === "claude" && i % 3 ? { agent: i % 2 ? "Codex" : "Gemini" } : {};
    const target = source.doc.state.pages[0].els[n(source.doc.state.pages[0].els.length)]?.id ?? "missing";
    const c = `c${n(4)}`, action = n(22);
    if (action < 5) yield { ...meta, ...(action === 0 && named), do: ["begin", "end", "undo", "redo", "goto"][action], index: n(source.doc.history.length + 2) };
    else if (action < 9) yield { ...meta, ...[
      { do: "talk.add", comment: { id: c, text: `Note ${i}` } },
      { do: "talk.reply", comment: c, reply: { text: `Reply ${i}`, by, ...named } },
      { do: "talk.set", comment: c, set: { done: !!n(2) } },
      { do: "talk.drop", comment: c },
    ][action - 5] };
    else {
      const ops = [
        { op: "add", page: "p", el: box(undefined, { x: n(10), fx: [{ kind: "blur" }] }) },
        { op: "remove", id: target },
        { op: "set", id: target, set: { lock: !!n(2) } },
        { op: "fx.add", id: target, fx: { kind: "blur" } },
        { op: "set", id: "missing", set: { x: 1 } },
        { op: "folder.add", folder: { name: "Assets", items: [{ name: "Ink" }] } },
        { op: "set", id: target, set: { x: n(10) } },
        { op: "set", id: target, set: { "p.tint": n(10) } },
      ];
      yield { ...meta, ...named, do: "apply", merge: n(4) ? "drag" : null, ops: action === 13
        ? [ops[4], ops[6]] : [ops[Math.min(7, action - 9)]] };
    }
  }
}

test("two replicas agree after each of 200 commands across 200 seeds", () => {
  const base = { design: design(3) };
  for (let seed = 1; seed <= 200; seed++) {
    const a = createReplica(base), b = createReplica(base);
    for (const command of stream(a, seed)) {
      assert.deepEqual(a.run(command), b.run(JSON.parse(JSON.stringify(command))), `seed ${seed}, command ${command.id}`);
      assert.deepEqual(snapshot(a), snapshot(b), `seed ${seed}, command ${command.id}`);
    }
  }
});

// Check each undo snapshot as well as the current state, history, comments and cursor.
function replay(log, base) {
  const late = createReplica(base);
  for (const command of log.commands) late.run(command);
  assert.deepEqual(snapshot(late, true), snapshot(log.replica, true));
  const a = log.replica.doc, b = late.doc, mark = a.mark();
  for (let i = 0, length = a.history.length; i <= length; i++) {
    a.goto(i);
    b.goto(i);
    assert.deepEqual(a.state, b.state);
  }
  a.restore(mark);
}

test("the compacted log replays every undo snapshot across the same 200 seeds", () => {
  const base = { design: design(3) };
  for (let seed = 1; seed <= 200; seed++) {
    const log = createLog(base);
    for (const command of stream(log.replica, seed)) log.run(command);
    replay(log, base);
  }
});

test("IDs are scoped to an apply and a restored batch still joins its original step", () => {
  const replica = createReplica({ design: design(0) }), { doc } = replica;
  const events = [];
  doc.on(event => events.push(event));
  replica.run({ id: "begin", at: 0, do: "begin", by: "you", label: "Gesture" });
  assert.deepEqual(replica.run(apply(1, [
    { op: "page.add", page: { w: 100, h: 100, els: [box(undefined, { fx: [{ kind: "blur" }] })] } },
    { op: "folder.add", folder: { name: "Assets", items: [{ name: "Ink" }] } },
    { op: "item.add", folder: "folder-1-4", item: { name: "Paper" } },
  ])), [{ ok: true, id: "page-1-1" }, { ok: true, id: "folder-1-4" }, { ok: true, id: "item-1-6" }]);
  assert.equal(doc.find("el-1-3").el.fx[0].id, "fx-1-2");
  const mark = replica.mark();
  for (const id of [2, 3]) {
    assert.deepEqual(replica.run(apply(id, [{ op: "fx.add", id: "el-1-3", fx: { kind: "blur" } }])),
      [{ ok: true, id: `fx-${id}-1` }]);
    assert.deepEqual(doc.history, [{ id: "step-1", by: "you", label: "Gesture", at: 1, ops: 4 }]);
    const count = events.length;
    replica.restore(mark);
    assert.equal(events.length, count);
    assert.equal(doc.history[0].ops, 3);
  }
  assert.equal(replica.run({ id: "undo", at: 4, do: "undo" }), null);
  const redo = replica.mark();
  replica.run(apply(5, [{ op: "design.set", set: { name: "New branch" } }]));
  replica.restore(redo);
  replica.run({ id: "redo", at: 6, do: "redo" });
  assert.equal(doc.history[0].id, "step-1");
});

test("refused commands are atomic and comments stay beside undo", () => {
  const replica = createReplica({ design: design(), comments: [{ id: "c", text: "Check" }] });
  const before = snapshot(replica), mark = replica.mark();
  for (const command of [
    { id: "a", at: 1, do: "unknown" }, { id: "b", at: 1, do: "goto", index: 4 },
    { id: "c", at: 1, do: "talk.reply", comment: "gone", reply: { text: "Yes" } },
    { id: "d", at: 1, do: "talk.set", comment: "c", set: { id: "changed" } },
    { id: "e", at: 1, do: "apply", ops: null }, { at: 1, do: "apply", ops: [] }, null,
    move(1, 42, { by: "unknown" }), move(2, 42, { label: [] }),
  ]) {
    assert.equal(replica.run(command)[0].ok, false);
    assert.deepEqual(snapshot(replica), before);
  }
  assert.equal(replica.run(apply(1, [{ op: "comment.add", comment: { id: "new" } }]))[0].ok, false);
  replica.run(move(2, 20));
  replica.run({ id: "reply", at: 3, do: "talk.reply", comment: "c", reply: { text: "Yes" } });
  replica.run({ id: "undo", at: 4, do: "undo" });
  assert.deepEqual(replica.comments[0].replies, [{ text: "Yes" }]);
  replica.restore(mark);
  assert.deepEqual(snapshot(replica), before);
});

test("only an agent's edits and replies can name an agent, and the name is checked", () => {
  const replica = createReplica({ design: design(), comments: [{ id: "c", text: "Check", replies: [{ by: "claude", text: "Old" }] }] });
  const before = snapshot(replica), reply = (id, item) => ({ id, at: 1, do: "talk.reply", comment: "c", reply: item });
  for (const agent of ["", "  ", "x".repeat(41), "two\nlines", "\u0007", 7, null, {}]) for (const command of [
    move(1, 5, { by: "claude", agent }), { id: "b", at: 1, do: "begin", by: "claude", agent }, reply("r", { by: "claude", text: "Yes", agent }),
    { id: "t", at: 1, do: "talk.add", comment: { id: "n", replies: [{ by: "claude", agent }] } },
  ]) {
    assert.deepEqual(replica.run(command), [{ ok: false, error: "Give the agent a name of 1 to 40 characters." }]);
    assert.deepEqual(snapshot(replica), before);
  }
  assert.equal(replica.run(move(2, 5, { agent: "Codex" }))[0].ok, false);
  assert.equal(replica.run(reply("r2", { by: "you", text: "Yes", agent: "Codex" }))[0].ok, false);
  assert.equal(replica.run(move(3, 5, { by: "claude", agent: "🪶".repeat(40) }))[0].ok, true);
  assert.equal(replica.run(reply("r3", { by: "claude", text: "Yes", agent: "Codex" })), null);
  assert.deepEqual(replica.comments[0].replies, [{ by: "claude", text: "Old" }, { by: "claude", text: "Yes", agent: "Codex" }]);
});

test("edits by different agents stay apart in the compacted log", () => {
  const base = { design: design() }, log = createLog(base);
  ["Codex", "Codex", "Gemini", undefined, undefined].forEach((agent, i) =>
    log.run(move(i + 1, i + 1, { by: "claude", ...(agent && { agent }) })));
  assert.deepEqual(log.commands.map(({ id, agent }) => [id, agent]), [["1", "Codex"], ["3", "Gemini"], ["4", undefined]]);
  assert.deepEqual(log.replica.doc.history.map(({ agent, ops }) => [agent, ops]), [["Codex", 2], ["Gemini", 1], [undefined, 2]]);
  replay(log, base);
});

test("a 600-command drag compacts to one command and preserves its first metadata", () => {
  const base = { design: design() }, log = createLog(base);
  for (let i = 1; i <= 600; i++) log.run(move(i, i, { label: `Move ${i}` }));
  assert.deepEqual(log.commands, [move(1, 600, { label: "Move 1" })]);
  replay(log, base);
});

test("repeats, vanished steps, and drags after undo preserve the timeline", () => {
  const base = { design: design() }, log = createLog(base);
  for (const [i, x] of [4, 4, 5, 0, 7, 8].entries()) log.run(move(i + 1, x));
  assert.deepEqual(log.commands.map(command => command.id), ["1", "2", "3", "4", "5"]);
  replay(log, base);
  log.run(move(7, 20, { merge: "another gesture" }));
  log.run({ id: "8", at: 8, do: "undo" });
  log.run(move(9, 30));
  log.run(move(10, 31));
  assert.equal(log.replica.doc.history.length, 1);
  assert.equal(log.replica.doc.history[0].id, "step-5");
  assert.equal(log.commands.at(-1).id, "9");
  replay(log, base);
});

test("matching setters stay separate when their order depends on the discarded edit", () => {
  const base = { design: design() }, log = createLog(base);
  const fx = [{ id: "f", kind: "blur", on: true, p: {} }];
  const set = values => [{ op: "set", id: "e0", set: values }];
  log.run(apply(1, set({ fx, "fx.f.on": false }), { merge: "effect" }));
  log.run(apply(2, set({ "fx.f.on": false, fx }), { merge: "effect" }));
  assert.equal(log.commands.length, 2);
  replay(log, base);
});
