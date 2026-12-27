/* Exercises web/template.js, and the host methods the server calls for templates. test/index.js loads this suite. */
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import vm from "node:vm";
import { createDoc } from "../web/doc.js";
import { KINDS } from "../web/kinds.js";
import { keepTemplate, takeTemplate, templateOf } from "../web/template.js";

const json = JSON.stringify;
const kind = (id, code, more = {}) => ({ id, name: id, type: "element", by: "you", params: [], code, ...more });
const el = (id, kind = "shape", more = {}) => ({ id, kind, x: 0, y: 0, w: 20, h: 20, p: {}, fx: [], ...more });
const page = (id, els, more = {}) => ({ id, name: "Page 1", w: 1080, h: 1920, bg: "#102030", els, ...more });
const blank = (pages, kinds = {}) => ({ v: 1, name: "Poster", folders: [], pages, kinds: { ...kinds, ...KINDS } });

test("a template keeps its page as it was, with the definitions that page draws with and no others", () => {
  const kinds = { reeds: kind("reeds", "ctx.fill();"), grit: kind("grit", "u.put();", { type: "effect", by: "claude" }), spare: kind("spare", "1;"),
    tide: { ...KINDS.tide }, loose: null };
  const sheet = page("cover", [el("a", "reeds", { fx: [{ id: "f", kind: "grit", on: true, p: {} }] }), el("b", "tide"), el("c")], { note: "kept" });
  const template = keepTemplate("Cover", sheet, kinds);
  assert.deepEqual(template, { v: 1, name: "Cover", folders: [], pages: [sheet], kinds: { reeds: kinds.reeds, grit: kinds.grit } });
  // A definition that names no ID, or another one, goes by the ID it is filed under.
  assert.equal(keepTemplate("x", page("p", [el("a", "reeds")]), { reeds: { ...kinds.reeds, id: undefined } }).kinds.reeds.id, "reeds");
  assert.deepEqual(keepTemplate("x", page("p", []), undefined).kinds, {});
  for (const wrong of [null, {}, { id: "p" }, { id: 1, els: [] }, { id: "p", els: {} }, { id: "p", els: [null] }, { id: "p", els: [{ id: "a" }] }]) {
    assert.throws(() => keepTemplate("x", wrong, {}), /^Error: invalid design record$/);
  }
});

test("a template is added as the last page, and names the design has already used are changed", () => {
  const doc = createDoc(blank([page("page-1", [el("title", "text", { group: "pair" }), el("box", "shape", { group: "pair" })])]));
  const template = { name: "Story", kinds: {}, page: page("page-1", [el("title", "text", { group: "pair", lock: true }),
    el("box", "shape", { group: "pair" }), el("box-2"), el("new")]) };
  const kept = json(template), taken = takeTemplate(template, doc.state);
  assert.ok(doc.apply(taken.ops, { by: "claude" }).every(result => result.ok));
  assert.equal(doc.state.pages.length, 2);
  const added = doc.state.pages[1];
  assert.equal(added.id, "page-1-2");
  assert.equal(taken.id, added.id);
  assert.deepEqual([added.name, added.w, added.h, added.bg], ["Story", 1080, 1920, "#102030"]);
  // box-2 is the template's own name, so the renamed box steps over it.
  assert.deepEqual(added.els.map(one => one.id), ["title-2", "box-3", "box-2", "new"]);
  assert.deepEqual(added.els.map(one => one.group), ["pair-2", "pair-2", null, null]);
  assert.ok(added.els.every(one => one.lock === false));
  assert.equal(json(template), kept);

  const again = takeTemplate(template, doc.state);
  assert.ok(doc.apply(again.ops, { by: "claude" }).every(result => result.ok));
  assert.equal(doc.state.pages[2].id, "page-1-3");
  const ids = doc.state.pages.flatMap(one => one.els.map(e => e.id));
  assert.equal(new Set(ids).size, ids.length);
});

test("a template brings its kinds, gives a clashing one a new ID, and leaves behind what draws with a missing one", () => {
  const mine = kind("reeds", "ctx.fill();"), other = kind("reeds", "ctx.stroke();");
  const template = { name: "Reeds", kinds: { reeds: mine }, page: page("p", [el("a", "reeds"), el("gone", "lost"),
    el("b", "shape", { fx: [{ id: "f", kind: "dust", on: true, p: {} }, { id: "g", kind: "grain", on: true, p: {} }] })]) };
  const doc = createDoc(blank([page("page-1", [el("x", "reeds")])], { reeds: other }));
  const taken = takeTemplate(template, doc.state);
  assert.deepEqual(taken.missing, ["lost", "dust"]);
  assert.ok(doc.apply(taken.ops, { by: "claude" }).every(result => result.ok));
  const added = doc.state.pages.at(-1);
  assert.deepEqual(added.els.map(one => one.kind), ["reeds-2", "shape"]);
  assert.deepEqual(added.els[1].fx.map(fx => fx.kind), ["grain"]);
  assert.equal(doc.state.kinds["reeds-2"].code, mine.code);
  assert.equal(doc.state.kinds.reeds.code, other.code);
  // The second visit finds the copy the first one left.
  assert.deepEqual(takeTemplate(template, doc.state).ops.map(op => op.op), ["page.add"]);
});

test("the server's host keeps, lists and uses a template, and a broken one changes nothing", () => {
  const context = vm.createContext({});
  vm.runInContext(execFileSync(process.execPath, ["scripts/host-js.mjs"], { encoding: "utf8" }), context);
  const call = (method, ...args) => JSON.parse(context.host[method](...args));
  const reeds = kind("reeds", "ctx.fill();"), sheet = page("page-1", [el("a", "reeds"), el("held", "shape", { lock: true })]);
  const kept = call("keep", "Reeds", json(sheet), json({ reeds, spare: kind("spare", "1;") }));
  const record = json({ v: 1, id: "template--reeds", name: "Reeds", at: 5, rev: 0, design: kept, comments: [] });
  const line = call("template", "template--reeds", record);
  assert.deepEqual(line, { id: "template--reeds", name: "Reeds", page: sheet, kinds: { reeds }, at: 5 });
  assert.deepEqual(line, { id: "template--reeds", ...templateOf({ name: "Reeds", at: 5, design: kept }) });
  for (const broken of ["{", "{}", json({ v: 1, name: "x", design: { pages: [] } }), json({ v: 1, design: kept })]) {
    assert.throws(() => context.host.template("template--x", broken));
  }

  // An open template answers from its replica, whatever the file says.
  context.host.open("template--reeds", record);
  call("run", "template--reeds", "a", json([{ id: "n", at: 1, do: "apply", by: "you", ops: [{ op: "design.set", set: { name: "Rushes" } }] }]));
  assert.equal(call("template", "template--reeds", "").name, "Rushes");
  assert.deepEqual(Object.keys(call("template", "template--reeds", "").kinds), ["reeds"]);

  context.host.open("poster", json({ v: 1, name: "Poster", design: { v: 1, name: "Poster", folders: [], kinds: {}, pages: [page("page-1", [el("a")])] } }));
  const used = call("use", "poster", json(line), json({ agent: "Codex" }));
  assert.equal(used.id, "page-1-2");
  assert.equal(used.rev, 1);
  assert.deepEqual(used.missing, []);
  assert.equal(used.commands.length, 1);
  assert.equal(used.commands[0].label, "Add Reeds");
  assert.equal(used.commands[0].agent, "Codex");
  const { design } = call("state", "poster");
  assert.deepEqual(design.pages.map(one => one.name), ["Page 1", "Reeds"]);
  assert.deepEqual(Object.keys(design.kinds), ["reeds"]);

  const broken = { ...line, page: { ...sheet, els: [...sheet.els, el("flat", "shape", { w: "wide" })] } };
  assert.throws(() => context.host.use("poster", json(broken), "{}"), /The template could not be added: invalid w/);
  assert.throws(() => context.host.use("poster", json(line), json({ agent: " " })), /Give the agent a name/);
  assert.equal(call("state", "poster").rev, 1);
});
