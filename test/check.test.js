/* Tests what is found outside a brand in designs, source code and websites. test/index.js loads this suite. */
import assert from "node:assert/strict";
import test from "node:test";
import { checkCode, checkDesign, checkSite, say } from "../web/check.js";

const item = (id, type, name, data) => ({ id, type, name, data });
const brand = { v: 1, name: "T", kinds: {}, pages: [], folders: [{ id: "colours", name: "Colours", items: [item("c1", "color", "Ink", { value: "#1B1A17" }), item("c2", "color", "Paper", { value: "#F3EDDD" }), item("c3", "color", "Red", { value: "#C8452B" })] },
  { id: "type", name: "Type", items: [item("t", "style", "Headline", { font: "Anton", weight: 400 }), item("t2", "style", "Body", { font: "Hanken Grotesk", weight: 400, size: 18 })] }] };
const el = (id, kind, p, extra = {}) => ({ id, kind, name: id, x: 0, y: 0, w: 100, h: 50, p, fx: [], ...extra });
const design = (els, bg = "#F3EDDD") => ({ kinds: {}, pages: [{ id: "p", name: "One", w: 400, h: 400, bg, els }] });
const code = (path, text, own = brand) => checkCode([{ path, text }], own).map(one => `${one.type} ${one.found}`);

test("a design's other colours, typefaces and weights are counted with the nearest of the brand", () => {
  const text = { text: "Hi", font: "Inter", weight: 400, size: 40, color: "#1B1A17" };
  const found = checkDesign(design([el("a", "text", text), el("b", "text", { ...text, font: "Anton", weight: 700, color: "#C9462E" }), el("c", "shape", { fill: "#c9462e" }), el("d", "text", { ...text, color: "#00FF00" }, { hide: true })]), brand);
  const colour = found.find(one => one.type === "colour");
  assert.deepEqual([colour.value, colour.count, colour.els.map(one => one.id), colour.near.name], ["#C9462E", 2, ["b", "c"], "Red"]);
  assert.ok(colour.distance > 0 && colour.distance < 0.02);
  assert.equal(found.find(one => one.type === "typeface").font, "Inter");
  assert.deepEqual([found.find(one => one.type === "weight").weight, found.find(one => one.type === "weight").has], [700, [400]]);
  assert.ok(!JSON.stringify(found).includes("#00FF00"));
});

test("low contrast is listed by size, and text on pictures is counted", () => {
  const text = (size, weight = 400) => ({ text: "Hi", font: "Anton", weight, size, color: "#808080" });
  const found = checkDesign(design([el("small", "text", text(16)), el("large", "text", text(24)), el("photo", "image", { src: "/a.jpg" }, { y: 200 }), el("over", "text", text(16), { y: 200 })], "#FFFFFF"));
  assert.deepEqual(found.map(one => [one.type, one.id]), [["unknown", "over"], ["contrast", "small"]]);
  assert.equal(found[1].ratio, 3.94);
  assert.deepEqual(checkDesign(design([])), []);
});

test("code: colours in every spelling, and nothing in comments, addresses, selectors or links", () => {
  assert.deepEqual(code("a.css", `/* #123456 */\n#fade { color: #fade00; background: url("img.png#abc") }\n.a, #bed { color: red; border: 1px solid hsl(210 50% 40% / .5); background: white }\n[href="#fad"] { color: oklch(0.7 0.15 200); fill: currentColor; color: rgb(27, 26, 23) }`),
    ["colour #fade00", "colour red", "colour hsl(210 50% 40% / .5)", "colour oklch(0.7 0.15 200)"]);
  assert.deepEqual(code("b.tsx", `// #ff0000\r\nconst x = "https://a.b/#fff000";\r\n<a href="#facade" className="hover:bg-blue-500 text-brand-red" style={{ color: "#12f", fontFamily: "Inter, sans-serif" }}>Issue #123 is red</a>;`), ["class bg-blue-500", "colour #12f", "typeface Inter"]);
  assert.deepEqual(code("p.html", `<!-- #222222 --><svg fill="#0af" id="#bad"></svg>`), ["colour #0af"]);
  assert.deepEqual(code("tailwind.config.js", `module.exports = { theme: { colors: { a: '#0A66C2', b: "#C8452B" }, fontFamily: { sans: ['Lora', 'serif'], display: ["Anton"] } } }`), ["colour #0A66C2", "typeface Lora"]);
});

test("code: a finding has its line, column and nearest variable, with CRLF as well", () => {
  const [one] = checkCode([{ path: "a.css", text: ".a {}\r\n.b { color: #C9462E; }\r\n" }], brand);
  assert.deepEqual([one.path, one.line, one.column, one.type, one.use], ["a.css", 2, 13, "colour", "--brand-primary"]);
});

test("a brand without colours or typefaces has nothing to compare with", () => {
  assert.deepEqual(code("a.css", ".a { color: #123456; font-family: Inter }", { folders: [] }), []);
  assert.deepEqual(checkDesign(design([el("c", "shape", { fill: "#00FF00" })]), {}), []);
});

test("a site is compared by share of the page", () => {
  const found = checkSite({ colours: [{ value: "#F3EDDD", share: 0.8, uses: ["background"] }, { value: "#0055FF", share: 0.1, uses: ["button"] }], fonts: [{ family: "Inter", role: "body" }, { family: "Anton", role: "heading" }] }, brand);
  assert.deepEqual(found.map(one => [one.type, one.value ?? one.font]), [["colour", "#0055FF"], ["typeface", "Inter"]]);
  assert.deepEqual(checkSite({}, brand), []);
});

test("the text has at most 60 lines, counts the rest, and gives no advice", () => {
  const files = Array.from({ length: 100 }, (_, i) => ({ path: `f${i}.css`, text: `.a { color: #${(0x20ff00 + i).toString(16)}; font-family: Inter }` })), text = say(checkCode(files, brand));
  assert.ok(text.split("\n").length <= 60);
  assert.match(text, /\d+ more are left out\.$/);
  assert.doesNotMatch(text, /should|too many|consider/i);
  assert.equal(say([]), "Nothing found.");
});

test("2 MB in 200 files takes under 1.5 s", t => {
  const row = `.card { margin: 0 auto; color: #C8452B; font-family: "Inter", sans-serif }\n<div className="flex p-4 bg-blue-500">Text</div>\nconst a = b.map((c) => c.d + 1); // hello\n`;
  const files = Array.from({ length: 200 }, (_, i) => ({ path: `f${i}.tsx`, text: row.repeat(Math.ceil(10486 / row.length)) })), from = performance.now();
  checkCode(files, brand);
  const took = performance.now() - from;
  t.diagnostic(`${Math.round(took)} ms for ${files.reduce((sum, file) => sum + file.text.length, 0)} characters`);
  assert.ok(took < 1500);
});
