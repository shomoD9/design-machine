/* Tests a brand put on a page: colours, type, logos, pictures and words in place of their tokens. test/index.js loads this
   suite. */
import assert from "node:assert/strict";
import test from "node:test";
import { behind, dress, iconOf, wordsOf } from "../web/dress.js";
import { KINDS } from "../web/kinds.js";
import { large, median } from "./roles.test.js";

const item = (id, type, name, data, note) => ({ id, type, name, data, note });
const el = (id, kind, p, extra = {}) => ({ id, kind, x: 0, y: 0, w: 200, h: 100, p, fx: [], ...extra });
const page = (els, bg = "@background") => ({ id: "p", name: "Page", w: 800, h: 400, bg, els });
const drawn = { w: 200, h: 50, els: [el("a", "shape", { shape: "ellipse", fill: "#F3EDDD", strokeW: 4 }, { w: 50, h: 50 }), el("b", "reeds", {}, { x: 60, w: 140, h: 50 })] };
const reeds = { id: "reeds", name: "Reeds", type: "element", by: "claude", params: [{ id: "ink", type: "color", value: "#1B1A17" }], code: "ctx.fill();" };
const brand = (logos = [], more = []) => ({ v: 1, name: "The Artificer", kinds: { reeds }, pages: [], folders: [{ id: "logos", name: "Logos", items: logos },
  { id: "colours", name: "Colours", items: [item("c1", "color", "Ink", { value: "#1B1A17" }), item("c2", "color", "Paper", { value: "#F3EDDD" }), item("c3", "color", "Red", { value: "#C8452B" })] },
  { id: "type", name: "Type", items: [item("t", "style", "Headline", { font: "Anton", weight: 500, upper: true, track: 0.01 })] },
  { id: "voice", name: "Voice", items: [item("n", "note", "Slogan", { text: "# Slogan\n\nMade **by hand**." }), item("w", "note", "Website", { text: "https://artificer.dev/" })] }, ...more] });
const at = (made, id) => made.page.els.find(one => one.id === id);

test("colour tokens are replaced on the page, in elements, effects and marks, with their alpha", () => {
  const source = page([el("t", "text", { text: "Hello", color: "@primary", marks: [{ from: 0, to: 2, color: "@accent/50" }] }, { fx: [{ id: "f", kind: "shadow", p: { ink: "@text/40" } }] })]), before = JSON.stringify(source);
  const light = dress(source, brand(), { mode: "light" }), dark = dress(source, brand(), { mode: "dark" });
  assert.equal(JSON.stringify(source), before);
  assert.equal(light.page.bg, "#F3EDDD");
  assert.equal(dark.page.bg, "#1B1A17");
  assert.equal(at(light, "t").p.color, "#C8452B");
  assert.equal(at(light, "t").fx[0].p.ink, "#1B1A1766");
  assert.match(at(light, "t").p.marks[0].color, /^#[0-9A-F]{6}80$/);
  assert.deepEqual(Object.keys(light.kinds).sort(), ["shadow", "text"]);
  assert.equal(dress(source, brand()).page.bg, "#F3EDDD");
});

test("a typeface brings its weight, tracking, capitals and slant, except where the element has its own", () => {
  const { p } = at(dress(page([el("t", "text", { text: "A", font: "@heading", weight: 900, fit: true })]), brand()), "t");
  assert.deepEqual([p.font, p.weight, p.upper, p.track, p.fit], ["Anton", 900, true, 0.01, true]);
});

test("words come from notes, and an element with none left is left out", () => {
  assert.deepEqual(wordsOf(brand()), { name: "The Artificer", tagline: "Made by hand.", about: "", cta: "", site: "artificer.dev" });
  const made = dress(page([el("a", "text", { text: "{name}: {tagline}" }), el("b", "text", { text: "{about}" }), el("c", "text", { text: "{cta?}" }), el("d", "text", { text: "{cta}" }), el("e", "text", { text: "{site}\n{about}" })]), brand());
  assert.deepEqual(made.page.els.map(one => one.p.text), ["The Artificer: Made by hand.", "Read more", "artificer.dev"]);
  assert.deepEqual(made.missing, ["{about}", "{cta}"]);
});

test("ordinary @ and braces stay as they are", () => {
  const text = "Write to @text or hi@primary.dev, {other} and @nobody";
  const made = dress(page([el("a", "text", { text, color: "@nobody" }), el("b", "text", { text: "@primary" })]), brand());
  assert.deepEqual([at(made, "a").p.text, at(made, "a").p.color, at(made, "b").p.text], [text, "@nobody", "@primary"]);
});

test("a drawn logo is scaled into the box with its proportions, ids and kinds", () => {
  const made = dress(page([el("l", "image", { src: "@logo" }, { x: 100, y: 40 }), el("l-a", "shape", {})], "@logo-ground"), brand([item("g", "group", "Lockup", { ...drawn, ground: "#101010" })]));
  const [a, b, other] = made.page.els;
  assert.equal(made.page.bg, "#101010");
  assert.deepEqual([a.x, a.y, a.w, a.h, a.p.strokeW], [100, 65, 50, 50, 4]);
  assert.deepEqual([b.x, b.w, b.group], [160, 140, "l"]);
  assert.equal(other.id, "l-a");
  assert.equal(new Set(made.page.els.map(one => one.id)).size, 3);
  assert.ok(made.kinds.reeds && made.kinds.shape);
});

test("a brand without a logo shows its name, and its first letter as the icon", () => {
  const made = dress(page([el("l", "image", { src: "@logo" }), el("i", "image", { src: "@icon" })], "@logo-ground"), brand()), logo = at(made, "l");
  assert.deepEqual([logo.kind, logo.p.text, logo.p.font, logo.p.fit, at(made, "i").p.text], ["text", "The Artificer", "Anton", true, "A"]);
  assert.equal(made.page.bg, "#C8452B");
  assert.deepEqual(dress(page([el("i", "image", { src: "@icon" })]), {}).page.els, []);
});

test("the reversed logo goes by its words, then by contrast, and the icon by its name", () => {
  const plainly = item("a", "image", "Logo", { src: "/a.svg", ground: "#FFFFFF" }, "On white"), night = item("b", "image", "Logo two", { src: "/b.svg", ground: "#000000" }), mark = item("c", "image", "Small mark", { src: "/c.svg" });
  const src = logos => at(dress(page([el("l", "image", { src: "@logo-reversed" })], "#101010"), brand(logos)), "l").p.src;
  assert.equal(src([plainly, { ...mark, note: "For dark ground" }]), "/c.svg");
  assert.equal(src([plainly, night]), "/b.svg");
  assert.equal(iconOf(brand([plainly, mark])).id, "c");
  assert.equal(iconOf(brand([plainly, night])).id, "a");
});

test("a note that mentions white does not make a logo a reversed one", () => {
  const plain = item("a", "image", "Logo", { src: "/a.svg" }, "For Background, Surface and white."), night = item("b", "image", "Logo two", { src: "/b.svg" }, "For dark grounds.");
  assert.equal(dress(page([el("l", "image", { src: "@logo" })]), brand([plain, night]), { mode: "dark" }).page.els[0].p.src, "/b.svg");
});

test("on dark, a light brand shows its logo for dark grounds, or keeps the light ground behind its only one", () => {
  const only = item("a", "image", "Logo", { src: "/a.svg" }), night = item("b", "image", "Logo reversed", { src: "/b.svg" }), sheet = page([el("l", "image", { src: "@logo" })], "@logo-ground");
  const made = (logos, mode) => { const { page: one } = dress(sheet, brand(logos), { mode }); return [one.els[0].p.src, one.bg]; };
  assert.deepEqual(made([only], "dark"), made([only], "light"));
  const [src, bg] = made([only, night], "dark"); assert.equal(src, "/b.svg"); assert.notEqual(bg, made([only], "light")[1]);
});

test("a second picture that is not there shows the first, and a brand with none a shape", () => {
  const photo = { id: "pictures", name: "Pictures", items: [item("p", "image", "Sea", { src: "/sea.jpg" })] }, asks = page([el("x", "image", { src: "@picture:2" })]);
  const made = dress(asks, brand([], [photo]));
  assert.deepEqual([at(made, "x").p.src, made.missing], ["/sea.jpg", ["@picture:2"]]);
  assert.deepEqual([at(dress(asks, brand()), "x").kind, at(dress(asks, brand()), "x").p.fill], ["shape", "#C8452B"]);
});

test("what lies behind a text is known only on solid grounds", () => {
  const text = el("t", "text", { text: "A" }, { x: 20, y: 20, w: 50, h: 20 }), over = under => behind(page([under, text], "#FFFFFF"), text, KINDS);
  assert.deepEqual(behind(page([text], "#FFFFFF"), text), [255, 255, 255]);
  assert.deepEqual(over(el("s", "shape", { shape: "rect", fill: "#112233" })), [17, 34, 51]);
  assert.equal(over(el("s", "shape", { shape: "rect", fill: "#112233" }, { w: 40 })), null);
  assert.equal(over(el("s", "image", { src: "/a.jpg" })), null);
});

test("dressing with a brand of 200 items takes under 5 ms", t => {
  const design = large(), source = page(Array.from({ length: 12 }, (_, i) => el(`e${i}`, "text", { text: "{name}", color: "@primary", font: "@heading" }))), took = median(() => dress(source, design));
  t.diagnostic(`${took} ms`);
  assert.ok(took < 5);
});
