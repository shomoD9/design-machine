// Checks what every agent reads: how to search, every kind and operation, no way of working and no preferred material.
// Run by "npm test".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { KINDS } from "../web/kinds.js";
import { guide } from "../web/prompt.js";

test("the guide says how to search and names every place", () => {
  assert.match(guide(KINDS), /"desma photos" searches them/);
  for (const name of ["Openverse", "NASA", "desma upload"]) assert.ok(guide(KINDS).includes(name));
});

test("the guide lists every kind with its controls, and every operation of the document", () => {
  const words = guide(KINDS), source = readFileSync(new URL("../web/doc.js", import.meta.url), "utf8");
  for (const kind of Object.values(KINDS)) assert.ok(words.includes(`- ${kind.id} "${kind.name}": `), kind.id);
  for (const op of ["turn", "scale", "move", "text.mark", "page.fit", "kind.set", "item.move"]) assert.ok(source.includes(`"${op}"`) && words.includes(op), op);
});

// How to work is the person's choice. A way of working is a command they run, such as plugin/skills/ideas.
test("what every agent reads names no way of working, and a command waits for the person", () => {
  const skill = (name) => readFileSync(new URL(`../plugin/skills/${name}/SKILL.md`, import.meta.url), "utf8");
  for (const words of [guide(KINDS), skill("desma")]) assert.doesNotMatch(words, /rough idea|several ideas|start with several|before (you )?finish/i);
  for (const name of ["ideas", "brand"]) assert.match(skill(name), /^disable-model-invocation: true$/m);
});

test("nothing tells an agent which material to prefer", () => {
  assert.doesNotMatch(guide(KINDS), /\b(prefer|better|should use|recommend|instead of drawing)\b/i);
});
