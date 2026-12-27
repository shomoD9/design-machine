/* Tests the parts of web/read-site.js that need no page. `readSite("parts")` hands them out. What the function reads from a
   real page is checked by `node scripts/read-site.mjs --check`, which needs Chrome, so it is no part of `npm test`.
   `node --test test/read-site.test.js` runs this file. `npm test` runs it too once test/index.js names it. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { readSite } from "../web/read-site.js";

const parts = readSite("parts");
const code = readFileSync(new URL("../web/read-site.js", import.meta.url), "utf8");

test("the function works from its own text, as a foreign page gets it", () => {
  // A new context has the language and nothing else: no names of this file or of the module, and no page.
  const alone = vm.runInNewContext(`(${readSite})("parts")`, { URL });
  assert.equal(alone.hex([255, 0, 128, 0.5]), "#FF008080");
  assert.equal(alone.siteName("www.example.com"), "example");
  assert.doesNotMatch(code, /^\s*import\b|\bimport\(|\brequire\(/m);
  assert.equal([...code.matchAll(/^export /gm)].length, 1);
});

test("the function has no means to run text, to ask the network or to write into the page", () => {
  const body = String(readSite);
  assert.doesNotMatch(body, /\beval\(|new Function|\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|new Image|FontFace\(/);
  assert.doesNotMatch(body, /innerHTML\s*=|insertAdjacent|document\.write|\.click\(|\.submit\(|\.focus\(|scrollTo|scrollIntoView|localStorage|document\.cookie/);
});

test("colours in hex and rgb", () => {
  const { hex, simpleColour } = parts, through = text => { const found = simpleColour(text); return found && hex(found); };
  assert.equal(through("#abc"), "#AABBCC");
  assert.equal(through("#abcd"), "#AABBCCDD");
  assert.equal(through("#1D70B8"), "#1D70B8");
  assert.equal(through("rgb(29, 112, 184)"), "#1D70B8");
  assert.equal(through("rgb(29 112 184 / 50%)"), "#1D70B880");
  assert.equal(through("rgba(0, 0, 0, 0.06)"), "#0000000F");
  assert.equal(through("rgba(0, 0, 0, 0)"), "#00000000");
  // What a canvas has to convert, and what is no colour.
  for (const text of ["oklch(0.7 0.1 200)", "red", "#12345", "none", ""]) assert.equal(simpleColour(text), null, text);
});

test("the words of a value that may be colours", () => {
  const { colourWords } = parts;
  assert.deepEqual(colourWords("linear-gradient(90deg, #fff 0%, rgb(1 2 3 / 50%) 100%)"), ["#fff", "rgb(1 2 3 / 50%)"]);
  assert.deepEqual(colourWords("color-mix(in oklch, oklch(0.5 0.1 20), white 20%)"), ["color-mix(in oklch, oklch(0.5 0.1 20), white 20%)"]);
  assert.deepEqual(colourWords("url(/red.png) no-repeat"), ["no-repeat"]);
  assert.deepEqual(colourWords('url("a)red.png")'), []);
  assert.deepEqual(colourWords("12px 50%"), []);
});

test("commas split outside brackets and quotes only", () => {
  const { split } = parts;
  assert.deepEqual(split('"Gill, Sans", Arial , sans-serif'), ['"Gill, Sans"', "Arial", "sans-serif"]);
  assert.deepEqual(split(':is(.a, .b) c, [x="1,2"], .d\\,e'), [":is(.a, .b) c", '[x="1,2"]', ".d\\,e"]);
  assert.deepEqual(split(""), []);
});

test("variables are filled in, with what stands behind the comma when there is none", () => {
  const { fill } = parts, look = name => ({ "--a": "#111", "--b": "var(--a)", "--loop": "var(--loop)", "--rgb": "1 2 3" })[name];
  assert.equal(fill("var(--a)", look), "#111");
  assert.equal(fill("1px solid var( --b )", look), "1px solid #111");
  assert.equal(fill("var(--none, var(--a))", look), "#111");
  assert.equal(fill("rgb(var(--rgb) / var(--none, 0.5))", look), "rgb(1 2 3 / 0.5)");
  assert.equal(fill("var(--none)", look), "");
  assert.equal(fill("var(--loop)", look), "");
  assert.equal(fill("var(--a", look), "");
});

test("typefaces get their own names back", () => {
  const { familyName } = parts, name = text => familyName(text).name;
  assert.equal(name("__Inter_a1b2c3"), "Inter");
  assert.equal(name('"__Playfair_Display_0f9e8d"'), "Playfair Display");
  assert.equal(name("'Hoefler Text'"), "Hoefler Text");
  assert.equal(name("-webkit-standard"), "Times");
  assert.equal(familyName("__Inter_Fallback_a1b2c3").stand, true);
  assert.equal(familyName('"Inter Fallback"').stand, true);
  assert.equal(familyName("Inter").stand, false);
  assert.equal(familyName("__Inter_a1b2c3").made, true);
  assert.equal(familyName("__brand").made, false);
});

test("families in an address of Google Fonts, in its old and new form", () => {
  const { googleFamilies } = parts;
  assert.deepEqual(googleFamilies("https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;1,700&family=Inter&display=swap"), ["Playfair Display", "Inter"]);
  assert.deepEqual(googleFamilies("https://fonts.googleapis.com/css?family=Open+Sans:400,700|Lato"), ["Open Sans", "Lato"]);
  assert.deepEqual(googleFamilies("https://fonts.googleapis.com/css?family=Open%20Sans%7CLato"), ["Open Sans", "Lato"]);
  assert.deepEqual(googleFamilies("https://example.com/css2?family=Inter"), []);
  assert.deepEqual(googleFamilies(""), []);
});

test("the font file of a rule", () => {
  const { fontFile } = parts, base = "https://a.test/css/site.css";
  assert.equal(fontFile('url("../f/a.woff2") format("woff2"), url(a.woff)', base), "https://a.test/f/a.woff2");
  assert.equal(fontFile("url(a.eot?#iefix), url(a.woff)", base), "https://a.test/css/a.woff");
  assert.equal(fontFile("local(Arial), url('https://b.test/x.woff2')", base), "https://b.test/x.woff2");
  // Files written into the style sheet have no address, and an address of another kind is not passed on.
  assert.equal(fontFile("url(data:font/woff2;base64,AAAA)", base), "");
  assert.equal(fontFile("url(javascript:alert(1))", base), "");
  assert.equal(fontFile("local(Arial)", base), "");
});

test("a name from the address", () => {
  const { siteName } = parts;
  for (const [host, name] of [["www.example.com", "example"], ["example.org", "example"], ["shop.example.co.uk", "example"], ["www.wikipedia.org", "wikipedia"],
    ["example.dev", "example"], ["localhost", "localhost"], ["127.0.0.1", "127.0.0.1"], ["WWW.Example.COM", "example"]]) assert.equal(siteName(host), name, host);
});

test("links that lead home", () => {
  const { isHome } = parts, base = "https://www.example.com/en/shop/cups";
  for (const href of ["/", "https://example.com", "https://www.example.com/en", "/en-gb/", "/index.html", "/home", "../../"]) assert.equal(isHome(href, base), true, href);
  for (const href of ["#", "#top", "", null, "/shop", "/about", "https://other.test/", "mailto:a@example.com", "javascript:void(0)"]) assert.equal(isHome(href, base), false, String(href));
});

test("one picture in several sizes has one key, and two pictures have two", () => {
  const { pictureKey } = parts, same = (a, b) => assert.equal(pictureKey(a), pictureKey(b), `${a} ${b}`), other = (a, b) => assert.notEqual(pictureKey(a), pictureKey(b), `${a} ${b}`);
  same("https://a.test/hall-300x200.jpg", "https://a.test/hall-1200x800.jpg");
  same("https://a.test/hall.jpg?w=300&q=75", "https://a.test/hall.jpg?w=1200");
  same("https://a.test/hall@2x.png", "https://a.test/hall.png");
  same("https://a.test/_next/image?url=%2Fhall.jpg&w=640&q=75", "https://a.test/_next/image?url=%2Fhall.jpg&w=1920&q=75");
  same("https://a.test/thumb/1/12/Hall.jpg/250px-Hall.jpg", "https://a.test/thumb/1/12/Hall.jpg/800px-Hall.jpg");
  other("https://a.test/hall.jpg", "https://a.test/room.jpg");
  other("https://a.test/file?id=1&w=300", "https://a.test/file?id=2&w=300");
  other("https://a.test/room-1.jpg", "https://a.test/room-2.jpg");
  assert.equal(pictureKey("no address"), "no address");
});

test("consent layers are known by their names, and a bakery is not one", () => {
  const { asksConsent } = parts;
  for (const name of ["cookie-banner", "CookieConsent", "consent-layer", "gdpr-popup", "cookie_notice"]) assert.equal(asksConsent(name), true, name);
  for (const name of ["cookies-and-cakes", "cookie-list", "hero", "site-header", "cookies"]) assert.equal(asksConsent(name), false, name);
});

test("rules for the dark page are found and match the page as it is", () => {
  const { darkSelector } = parts;
  assert.equal(darkSelector(".dark .card"), ":where(*) .card");
  assert.equal(darkSelector('[data-theme="dark"]'), ":where(*)");
  assert.equal(darkSelector("html[data-theme=dark] a:hover"), "html:where(*) a:hover");
  assert.equal(darkSelector(".card, .dark .card"), ":where(*) .card");
  assert.equal(darkSelector(".dark .card:not(.flat)"), ":where(*) .card:not(.flat)");
  assert.equal(darkSelector(":is(.dark *) .x, .dark-mode"), ":is(:where(*) *) .x, :where(*)");
  // `:not(.dark)` is the light page, and other names that begin the same way are no state of it.
  for (const text of [":root:not(.dark)", ".card", ".darker", ".dark-blue", ".dark\\:bg-black", '[data-theme="light"]']) assert.equal(darkSelector(text), null, text);
});

test("places in the order of painting", () => {
  const { lower } = parts;
  const keys = [[0, 5], [-1, 2], [0, -1, 9], [0, 5, 1], []];
  assert.deepEqual(keys.sort(lower), [[], [-1, 2], [0, -1, 9], [0, 5], [0, 5, 1]]);
});

test("texts are cut and their spaces joined", () => {
  const { cut } = parts;
  assert.equal(cut("  two\n\t words "), "two words");
  assert.equal(cut("x".repeat(300)).length, 300);
  assert.equal(cut("x".repeat(301)).length, 300);
  assert.match(cut("word ".repeat(100)), /…$/);
  assert.equal(cut(null), "");
});
