// The picture of anything a brand or a library can hold: a colour, a style, a logo, a template, a drawn element, a file.
// panels.js uses it in the Brand panel and brandpage.js on the brand's own page, so a thing looks the same in both.
import { h, icon, loadFont, faces } from "./ui.js";

// A canvas draws text with whatever is loaded at that moment, so every typeface on the page is waited for first.
export async function paint(engine, page, kinds, k) {
  await Promise.all(page.els.map((e) => faces(e, kinds[e.kind])));
  return engine.exportPage(page, kinds, k);
}
// A page holding what the item draws. A drawn element starts from its own controls.
export function pageOf(i, kinds) {
  const d = i.data || {}, at = { x: 0, y: 0, r: 0, o: 1, blend: "normal", fx: [] };
  if (i.type === "page") return d.page?.els && d.page; if (i.type === "group") return d.els && { id: i.id, name: i.name, w: d.w, h: d.h, bg: "none", els: d.els };
  const k = kinds[d.kind]; return k?.type === "element" && { id: i.id, name: i.name, w: 400, h: 400, bg: "none", els: [{ ...at, id: `thing-${i.id}`, kind: k.id, name: k.name, w: 400, h: 400, p: Object.fromEntries(k.params.map((q) => [q.id, q.value])) }] };
}
// The colour a picture or a drawing is shown on: the one it states, or the same light paper in the light and the dark theme,
// because a mark drawn in dark ink would vanish on a dark card.
export const PAPER = "#EFE9DB", groundOf = (i) => i.data?.ground || (["image", "kind", "group"].includes(i.type) ? PAPER : null);
// The logo in one line of the brand list. A drawn one is a thumbnail that its page keeps; until there is one, `other` stands in.
export function logoOf(b, other = "") { const n = b.logo && h("img", { src: b.logo.src === "thumb" ? `/api/designs/${b.id}/thumb?at=${b.at}` : b.logo.src, alt: "", draggable: "false", onerror: () => n.replaceWith(other) }); return n; }
export const face = (d = {}) => ({ "font-family": `"${d.font || d.value}"`, "font-weight": d.weight || 400, "font-style": d.italic ? "italic" : "normal", "text-transform": d.upper ? "uppercase" : "none", "letter-spacing": `${d.track || 0}em` });
export const facts = (d = {}) => [d.font, d.weight || 400, d.size && `${d.size} px`, d.lead && `leading ${d.lead}`, d.track && `tracking ${d.track}`, d.upper && "capitals", d.italic && "italic"].filter(Boolean).join(", ");

// Words as they are meant to be read: the Markdown a guideline uses. It builds nodes and never HTML, because a brand can hold
// words from anywhere, and a link shows its words only.
const inline = (t) => t.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`|\[[^\]]+\]\([^)]*\))/).map((s) => (/^\*\*.+\*\*$/.test(s) ? h("b", {}, s.slice(2, -2)) : /^\*.+\*$/.test(s) ? h("i", {}, s.slice(1, -1)) : /^`.+`$/.test(s) ? h("span", { class: "mono" }, s.slice(1, -1)) : /^\[.+\]\(/.test(s) ? s.slice(1, s.indexOf("](")) : s));
export function prose(text) {
  const out = []; let list = null;
  for (const l of String(text || "").split("\n")) {
    const m = l.match(/^\s*(?:([-*•])|(\d+)[.)])\s+(.*)$/), t = l.match(/^#{1,6}\s+(.*)$/), kind = m && (m[1] ? "ul" : "ol");
    if (m) { if (list?.localName !== kind) out.push(list = h(kind, kind === "ol" ? { start: m[2] } : {})); list.append(h("li", {}, inline(m[3]))); continue; }
    list = null; if (l.trim()) out.push(t ? h("p", {}, h("b", {}, inline(t[1]))) : h("p", {}, inline(l)));
  }
  return out;
}
// What a thing of an invented type holds, laid out to be read: records become a table, colours show themselves.
const label = (k) => String(k).replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
export function readable(v, depth = 0) {
  if (v == null || v === "") return "";
  if (typeof v !== "object") return /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) ? h("span", { class: "chip mono" }, h("i", { style: { background: v } }), v) : String(v);
  if (depth > 4) return h("span", { class: "mono" }, JSON.stringify(v).slice(0, 200));
  if (Array.isArray(v) && v.length && v.every((r) => r && typeof r === "object" && !Array.isArray(r))) { const cols = [...new Set(v.flatMap(Object.keys))]; return h("table", {}, h("tr", {}, cols.map((c) => h("th", {}, label(c)))), v.map((r) => h("tr", {}, cols.map((c) => h("td", {}, readable(r[c], depth + 1)))))); }
  if (Array.isArray(v)) return h("div", {}, v.map((r) => h("div", {}, readable(r, depth + 1))));
  return h("dl", {}, Object.entries(v).map(([k, r]) => [h("dt", {}, label(k)), h("dd", {}, readable(r, depth + 1))]));
}

// Pictures already drawn, by everything they show. The oldest go first when there are many.
const drawn = new Map(), mark = (t) => { let n = 5381; for (let i = 0; i < t.length; i++) n = (n * 33 ^ t.charCodeAt(i)) >>> 0; return n; };
// Pictures wait their turn, so that a page full of them never holds up the page itself. Three at a time are drawn of those on the
// screen. The others follow one by one, with a pause between them, and are ready before anyone scrolls to them.
const line = new Set(); let going = 0, rest = 0;
const eye = globalThis.IntersectionObserver && new IntersectionObserver((seen) => { for (const { target, isIntersecting } of seen) for (const q of line) if (q.c === target) q.near = isIntersecting; turn(); });
function turn() {
  clearTimeout(rest); const near = [...line].find((q) => q.near), q = near || [...line].find((o) => o.c.isConnected) || [...line][0]; if (!q || going >= (near ? 3 : 1)) return;
  const go = () => { line.delete(q); eye?.unobserve(q.c); going++; q.draw().catch(() => {}).then(() => { going--; turn(); }); }; if (near) { go(); turn(); } else rest = setTimeout(go, 60);
}
function later(c, draw) { const q = { c, draw, near: false }; line.add(q); eye?.observe(c); clearTimeout(rest); rest = setTimeout(turn, 300); }
export function picture(i, { engine, kinds, size = 160, when }) {
  const d = i.data || {};
  if (i.type === "color") return h("span", { style: { background: d.value, width: "100%", height: "100%" } });
  if (i.type === "font" || i.type === "style") { loadFont(d.font || d.value); return h("span", { style: { ...face(d), "font-size": "30px" } }, "Aa"); }
  if (i.type === "image") return h("img", { src: d.src, alt: "", draggable: "false" });
  if (i.type === "file" && /^image\//.test(d.mime)) return h("img", { src: d.src, alt: "", draggable: "false" });
  const page = pageOf(i, kinds);
  if (page) {
    const c = h("canvas"), key = `${i.id}|${size}|${mark(JSON.stringify([page, [...new Set(page.els.map((e) => e.kind))].map((k) => kinds[k]?.code)]))}`, put = (art) => { c.width = art.width; c.height = art.height; c.getContext("2d").drawImage(art, 0, 0); };
    // Home's pictures wait while the editor is up, including a picture that finished drawing just as the editor opened.
    if (drawn.get(key)) put(drawn.get(key)); else later(c, async () => { if (when) await when(); const art = drawn.get(key) || await paint(engine, page, kinds, Math.min(2, size / Math.max(page.w, page.h))); if (when) await when(); drawn.set(key, art); if (drawn.size > 200) drawn.delete(drawn.keys().next().value); put(art); });
    return c;
  }
  return h("span", { class: "mono muted", style: { display: "grid", "justify-items": "center", gap: "4px" } }, icon(i.type === "note" ? "text" : "file"), i.type === "file" ? (d.file || "").split(".").pop().slice(0, 5) : i.type.slice(0, 12));
}

// Sizes a new design can start in, for the home page and a brand's page.
export const SIZES = [["Post", 1080, 1350], ["Square", 1080, 1080], ["Story", 1080, 1920], ["Slide", 1920, 1080], ["Thumbnail", 1280, 720], ["A4", 1240, 1754]];

// A picture's size. SVG logos are not bitmaps, so an image element measures them.
export async function measure(blob) {
  try { const b = await createImageBitmap(blob); return { w: b.width, h: b.height, close: () => b.close() }; } catch { /* an SVG */ }
  const url = URL.createObjectURL(blob), m = new Image(); m.src = url;
  try { await m.decode(); } catch { throw new Error("That picture could not be read"); } finally { URL.revokeObjectURL(url); }
  return { ...roomy("svg", m.naturalWidth, m.naturalHeight), close() {} };
}
// A vector states no useful size: many logos are drawn 2 or 24 units wide. It is brought to a size worth putting on a page.
export const roomy = (src, w, h) => { const k = /svg$/i.test(src) ? Math.max(1, 800 / Math.max(w || 1, h || 1)) : 1; return { w: (w || 1) * k, h: (h || 1) * k }; };
