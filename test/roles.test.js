/* Tests which of a brand's colours is the ground, the text and the button, its other mode, and measured contrast.
   test/index.js loads this suite. */
import assert from "node:assert/strict";
import test from "node:test";
import { contrast, parseColor } from "../web/colour.js";
import { darkFor, distance, oklch, pairs, reach, readColor, rolesOf, tokensOf } from "../web/roles.js";

const colour = (id, name, value, data = {}) => ({ id, type: "color", name, data: { value, ...data } });
const style = (id, name, data) => ({ id, type: "style", name, data });
const brand = (items, name = "Slow Tide", folder = "Colours") => ({ v: 1, name, kinds: {}, pages: [], folders: [{ id: folder.toLowerCase(), name: folder, items }] });
const values = set => Object.fromEntries(Object.entries(set).map(([role, one]) => [role, one.value]));
const tide = () => brand([colour("ink", "Ink", "#1b1a17"), colour("paper", "Paper", "#F3EDDD"), colour("red", "Tide red", "#C8452B"), colour("moss", "Moss", "#3E5B2C")]);

// Fifty runs, and the middle one.
export function median(run) {
  const times = Array.from({ length: 50 }, () => {
    const from = performance.now();
    run();
    return performance.now() - from;
  }).sort((a, b) => a - b);
  return times[25];
}
export const large = () => brand(Array.from({ length: 200 }, (_, i) => i % 20 ? colour(`c${i}`, `Colour ${i}`, `#${(i * 90211 + 7777).toString(16).padStart(6, "0").slice(-6)}`)
  : style(`s${i}`, `Style ${i}`, { font: "Anton", size: 12 + i })));

test("names give the roles, chroma gives the rest, and derived roles have no id", () => {
  const roles = rolesOf(tide()), { light } = roles;
  assert.equal(roles.native, "light");
  assert.deepEqual([light.background, light.text, light.primary, light.accent].map(one => [one.id, one.guessed]), [["paper", true], ["ink", true], ["red", true], ["moss", true]]);
  for (const role of ["surface", "muted", "border", "on-primary"]) assert.equal(light[role].id, null);
  assert.deepEqual(roles.notes, []);
});

test("a role the brand states wins, and the first of two holders is used and noted", () => {
  const roles = rolesOf(brand([colour("a", "Paper", "#FFFFFF"), colour("b", "Moss", "#3E5B2C", { role: "primary" }), colour("c", "Red", "#FF0000", { role: "Primary" })]));
  assert.deepEqual(roles.light.primary, { value: "#3E5B2C", id: "b", guessed: false });
  assert.deepEqual(roles.notes, ["Two colours have the role primary: Moss and Red. The first is used."]);
});

test("a brand with nothing, one colour or two alike can still be drawn in both modes", () => {
  for (const items of [[], [colour("a", "Red", "#C8452B")], [colour("a", "One", "#C8452B"), colour("b", "Two", "#C8452B")], [colour("a", "Odd", null), { type: "color" }, null], [colour("a", "Night", "#101014")]]) {
    const roles = rolesOf(brand(items));
    for (const mode of ["light", "dark"]) for (const one of Object.values(roles[mode])) assert.match(one.value, /^#[0-9A-F]{6}([0-9A-F]{2})?$/);
    assert.ok(pairs(brand(items)).filter(row => row.name === "Text on background").every(row => row.ratio >= 4.5));
  }
  for (const nothing of [undefined, null, {}, { folders: [{}] }]) assert.equal(rolesOf(nothing).light.background.value, "#FFFFFF");
  assert.deepEqual(values(rolesOf({}).dark).text, "#FFFFFF");
});

test("a grey brand has its text as primary and the next neutral as accent", () => {
  const { light } = rolesOf(brand([colour("a", "A", "#FFFFFF"), colour("b", "B", "#111111"), colour("c", "C", "#777777")]));
  assert.deepEqual([light.background.id, light.text.id, light.primary.id, light.accent.id], ["a", "b", "b", "c"]);
});

test("oklch and alpha are read, and colours outside the Colours section count", () => {
  assert.deepEqual(readColor("oklch(1 0 0)"), [255, 255, 255, 1]);
  assert.equal(readColor("oklch(62.8% 0.2577 29.23 / 50%)")[3], 0.5);
  assert.equal(readColor("var(--red)"), null);
  const roles = rolesOf(brand([colour("a", "Paper", "oklch(0.95 0.02 90)"), colour("b", "Ink", "#000000CC"), colour("c", "Sea", "oklch(0.5 0.15 250)")], "X", "Farben"));
  assert.deepEqual([roles.light.background.id, roles.light.text.id, roles.light.primary.id], ["a", "b", "c"]);
});

test("darkFor swaps neutrals, keeps hue, reaches the ratio, and never writes", () => {
  const design = tide(), before = JSON.stringify(design), dark = Object.fromEntries(darkFor(design).map(one => [one.id, one.dark]));
  assert.equal(JSON.stringify(design), before);
  assert.deepEqual([dark.ink, dark.paper], ["#F3EDDD", "#1B1A17"]);
  assert.ok(contrast(dark.red, dark.paper) >= 4.5 && contrast(dark.moss, dark.paper) >= 3);
  for (const [id, from] of [["red", "#C8452B"], ["moss", "#3E5B2C"]]) {
    const turn = Math.abs(oklch(parseColor(dark[id]))[2] - oklch(parseColor(from))[2]);
    assert.ok(Math.min(turn, 2 * Math.PI - turn) < 0.06, `${id} turned by ${turn}`);
  }
  design.folders[0].items[2].data.dark = "#FF8866";
  assert.ok(!darkFor(design).some(one => one.id === "red"));
  assert.equal(rolesOf(design).dark.primary.value, "#FF8866");
});

test("a brand that is dark by nature gets light values", () => {
  const night = brand([colour("a", "Background", "#0D0D12"), colour("b", "Text", "#F0F0F5"), colour("c", "Glow", "#8CFFB0")]), roles = rolesOf(night);
  assert.equal(roles.native, "dark");
  assert.equal(roles.dark.background.value, "#0D0D12");
  const list = darkFor(night);
  assert.ok(list.length === 3 && list.every(one => one.light && !("dark" in one)));
  assert.ok(contrast(roles.light.text.value, roles.light.background.value) >= 4.5);
});

test("contrast follows WCAG, with alpha laid over the ground", () => {
  assert.equal(contrast("#000", "#fff"), 21);
  assert.ok(Math.abs(contrast("#777777", "#FFFFFF") - 4.478) < 0.001);
  assert.equal(contrast("#00000000", "#FFFFFF"), 1);
  assert.equal(contrast("nothing", "#FFFFFF"), null);
  const rows = pairs(tide());
  assert.equal(rows.length, 16);
  assert.deepEqual(rows[0], { name: "Text on background", mode: "light", fore: "#1B1A17", back: "#F3EDDD", foreId: "ink", backId: "paper", ratio: 14.89, level: "AAA" });
  for (const { ratio, level } of rows) assert.equal(level, ratio >= 7 ? "AAA" : ratio >= 4.5 ? "AA" : ratio >= 3 ? "AA large" : "below");
});

test("reach keeps the hue and gives null where no colour has the ratio", () => {
  const found = reach("#FFB000", "#FFFFFF", 4.5);
  assert.ok(contrast(found, "#FFFFFF") >= 4.5 && contrast(found, "#FFFFFF") < 4.7);
  assert.ok(Math.abs(oklch(parseColor(found))[2] - oklch(parseColor("#FFB000"))[2]) < 0.06);
  assert.equal(reach("#C8452B", "#777777", 15), null);
  assert.equal(reach("#000000", "#FFFFFF", 4.5), "#000000");
  assert.ok(distance([0, 0, 0], [255, 255, 255]) > 0.99);
});

test("type roles come from data, names and sizes", () => {
  const roles = rolesOf(brand([style("a", "Big", { font: "Anton", size: 120 }), style("b", "Text", { font: "Lora", size: 18 }), style("c", "Tiny", { font: "Mono", size: 11 }), style("d", "Odd", { font: "X", role: "quote" })], "T", "Type"));
  assert.deepEqual([roles.heading.id, roles.body.id, roles.label.id, roles.type.quote.id], ["a", "b", "c", "d"]);
  assert.equal(rolesOf(brand([style("a", "Big", { font: "Anton", size: 120 })])).body.font, "Anton");
});

test("names that clash or have no Latin letters give different CSS names", () => {
  const { colours } = tokensOf(brand([colour("a", "Sea Blue", "#0044AA"), colour("b", "Sea/blue", "#0055BB"), colour("c", "墨", "#111111"), colour("d", "紙", "#FFFFFF"), colour("e", "", "#AA0000")], ""));
  assert.equal(new Set(colours.map(one => one.css)).size, 5);
  assert.ok(colours.every(one => /^--brand-[a-z0-9-]+$/.test(one.css)));
});

test("roles and pairs of 200 items take under 5 ms", t => {
  const design = large(), took = { roles: median(() => rolesOf(design)), pairs: median(() => pairs(design)) };
  t.diagnostic(JSON.stringify(took));
  assert.ok(took.roles < 5 && took.pairs < 5);
});
