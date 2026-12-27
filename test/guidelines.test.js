// Checks the guidelines page of a brand (web/guidelines.js): what it shows, and that nothing in a brand becomes markup.
import test from "node:test";
import assert from "node:assert/strict";
import { guidelines } from "../web/guidelines.js";
import { pairs, rolesOf } from "../web/roles.js";

const brand = (logos, colours = [], notes = []) => ({ name: "Tide & <Co>", folders: [{ id: "logos", name: "Logos", items: logos }, { id: "colours", name: "Colours", items: colours }, { id: "voice", name: "Voice", items: notes }] });
const page = b => { const roles = rolesOf(b); return guidelines(b, { roles, pairs: pairs(b, roles), picture: i => i.data?.src ?? null }); };
const logo = (id, name, src, ground) => ({ id, type: "image", name, data: { src, ground } });
const paper = { id: "c", type: "color", name: "Background", data: { value: "#FFFFFF", dark: "#101010" } };

test("the cover shows the reversed logo on dark, and only when there is one", () => {
  assert.match(page(brand([logo("a", "Logo", "/a.svg"), logo("b", "Logo reversed", "/b.svg", "#112233")], [paper])), /--mark:#112233[\s\S]*<source srcset="\/b\.svg" media="\(prefers-color-scheme: dark\)"><img src="\/a\.svg"/);
  assert.doesNotMatch(page(brand([logo("a", "Logo", "/a.svg")], [paper])), /<source|--mark:/);
});

test("a colour shows the dark value that the brand gives it", () => assert.match(page(brand([], [paper])), /#101010 on dark/));

test("a list right under a heading is a list", () => {
  const html = page(brand([], [paper], [{ id: "t", type: "note", name: "Tone", data: { text: "### Do\n- Say it once.\n- Sign it.\nThen stop." } }]));
  assert.match(html, /<h4>Do<\/h4><ul><li>Say it once\.<\/li><li>Sign it\.<\/li><\/ul><p>Then stop\.<\/p>/);
});

// A brand can come from a stranger's website, and this page opens in a browser.
test("nothing in a brand becomes markup, a style or a script", () => {
  const bad = '"><script>alert(1)</script>', html = page(brand([logo("a", bad, `x${bad}`, `red}body{display:none`)], [{ ...paper, name: bad, note: bad }], [{ id: "t", type: "note", name: bad, data: { text: `- ${bad}` } }]));
  assert.equal(html.match(/<script>/g).length, 1); // its own
  assert.doesNotMatch(html, /alert\(1\)<\/script>|body\{display:none/);
});
