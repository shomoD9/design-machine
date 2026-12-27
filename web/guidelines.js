// A brand's guidelines as one web page that opens anywhere, set in the brand's own type and colours, light and dark.
// The exported kit holds it as guidelines.html and prints guidelines.pdf from it. A pure function without a DOM, because the
// server calls it too. What it shows comes from the brand; it adds headings and nothing else.
import { isReversed } from "./dress.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`(.+?)`/g, "<code>$1</code>");
// Notes are plain text with lists and small headings. Anything else in them is shown as it was typed.
const prose = (text) => String(text ?? "").trim().split(/\n{2,}/).map((block) => {
  const mark = /^\s*(?:[-*•]|\d+[.)])\s+/, runs = [];
  // Lines of one sort stay together, so a list right under a heading or a sentence is a list too.
  for (const line of block.split("\n")) {
    const head = /^#{1,6}\s+(.*)$/.exec(line), kind = head ? "h4" : !mark.test(line) ? "p" : /^\s*\d/.test(line) ? "ol" : "ul", words = inline(head ? head[1] : line.replace(kind === "p" ? "" : mark, ""));
    if (runs.at(-1)?.kind === kind && kind !== "h4") runs.at(-1).lines.push(words); else runs.push({ kind, lines: [words] });
  }
  return runs.map(({ kind, lines }) => `<${kind}>${kind === "ol" || kind === "ul" ? lines.map((l) => `<li>${l}</li>`).join("") : lines.join("<br>")}</${kind}>`).join("");
}).join("");
// Only plain values reach a style sheet or an address: a brand can come from anywhere.
const css = (v) => (/^[#\w\s.,%()/-]+$/.test(String(v ?? "")) ? String(v) : "transparent"), family = (f) => `'${String(f || "system-ui").replace(/[^\p{L}\p{N} _-]/gu, "")}', system-ui, sans-serif`;
const type = (d = {}) => `font-family:${family(d.font || d.value)};font-weight:${+d.weight || 400};font-style:${d.italic ? "italic" : "normal"};letter-spacing:${+d.track || 0}em;text-transform:${d.upper ? "uppercase" : "none"}`;
const facts = (d) => [d.font, d.weight || 400, d.size && `${d.size} px`, d.lead && `leading ${d.lead}`, d.track && `tracking ${d.track}`, d.upper && "capitals", d.italic && "italic"].filter(Boolean).join(", ");

/* `roles` and `pairs` come from roles.js, `dark` maps a colour item's id to its value on dark. `picture(item)` gives an address for anything
   that can be seen, or null. `uses` are the drawn pages: { name, w, h, light, dark }. `fonts` is the style sheet with the brand's typefaces. */
export function guidelines(brand, { roles, pairs = [], dark = {}, picture = () => null, uses = [], fonts = "" }) {
  const all = brand.folders.flatMap((f) => f.items), note = (...names) => all.find((i) => i.type === "note" && names.some((n) => i.name.trim().toLowerCase() === n) && i.data?.text?.trim());
  const about = note("about", "description", "overview"), tagline = note("tagline", "slogan"), logo = brand.folders.find((f) => f.id === "logos")?.items.find(picture), value = (m, r) => css(roles[m]?.[r]?.value);
  const shades = (m) => ["background", "surface", "text", "muted", "primary", "on-primary", "accent", "border"].map((r) => `--${r}:${value(m, r)}`).join(";");
  const colours = (list) => list.length ? `<div class="colours">${list.map((i) => { const d = i.data.dark || dark[i.id]; return `<figure><button type="button" data-copy="${esc(i.data.value)}" aria-label="Copy ${esc(i.data.value)}"><i style="background:${css(i.data.value)}"></i>${d ? `<i style="background:${css(d)}"></i>` : ""}</button><figcaption><b>${esc(i.name)}</b><span>${esc(i.data.value)}</span>${d ? `<span>${esc(d)} on dark</span>` : ""}${i.note ? `<p>${inline(i.note)}</p>` : ""}</figcaption></figure>`; }).join("")}</div>` : "";
  const rows = (m) => { const p = pairs.filter((q) => q.mode === m); return p.length ? `<div class="pairs">${p.map((q) => `<div><i style="background:${css(q.back)};color:${css(q.fore)}">Aa</i><span>${esc(q.name.replace("On-primary", "Words"))}</span><b>${q.ratio}</b><span>${esc(q.level)}</span></div>`).join("")}</div>` : ""; };
  const styles = (list) => list.map((i) => `<div class="style"><div style="${type(i.data)};font-size:clamp(18px,${Math.min(9, (+i.data.size || 40) / 9)}vw,${Math.min(120, +i.data.size || 40)}px);line-height:${+i.data.lead || 1.15}">${esc(tagline && (+i.data.size || 40) >= 48 ? tagline.data.text : i.name)}</div><p><b>${esc(i.name)}</b> ${esc(facts(i.data))}</p>${i.note ? `<p>${inline(i.note)}</p>` : ""}</div>`).join("");
  const seen = (list) => list.length ? `<div class="shelf">${list.map((i) => `<figure><div style="background:${css(i.data?.ground || "transparent")}"><img src="${esc(picture(i))}" alt="${esc(i.name)}"></div><figcaption><b>${esc(i.name)}</b>${i.note ? `<p>${inline(i.note)}</p>` : ""}</figcaption></figure>`).join("")}</div>` : "";
  const words = (list) => list.map((i) => `<div class="words"><h3>${esc(i.name)}</h3>${prose(i.data?.text)}</div>`).join("");
  const part = (id, name, body, says) => (body ? `<section id="${esc(id)}"><h2>${esc(name)}</h2><div>${says ? `<div class="says">${prose(says)}</div>` : ""}${body}</div></section>` : "");
  // The measured pairs stand under the first colours of the brand, whatever their section is called.
  const first = brand.folders.find((f) => f.items.some((i) => i.type === "color")), parts = brand.folders.map((f) => { const of = (t) => f.items.filter((i) => i.type === t); const cs = of("color"); return [f.id, f.name, colours(cs) + (f === first ? rows("light") + rows("dark") : "") + styles(of("style")) + seen(f.items.filter((i) => !["color", "style", "note", "font", "file"].includes(i.type) && picture(i))) + words(of("note")), f.note]; }).filter((p) => p[2]);
  const used = uses.length ? `<div class="uses">${uses.map((u) => `<figure style="--r:${(u.w / u.h).toFixed(4)}"><picture>${u.dark ? `<source srcset="${esc(u.dark)}" media="(prefers-color-scheme: dark)">` : ""}<img src="${esc(u.light)}" alt="${esc(`${brand.name}, ${u.name.toLowerCase()}`)}" width="${u.w}" height="${u.h}"></picture><figcaption>${esc(u.name)}</figcaption></figure>`).join("")}</div>` : "";
  const list = used ? [["in-use", "In use", used], ...parts] : parts, h = roles.heading || {}, b = roles.body || {}, ground = css(logo?.data?.ground || roles.light?.primary?.value);
  // On dark the cover takes the logo that the brand made for dark grounds. Without one, the first keeps the ground it was drawn for.
  const night = logo && roles.native !== "dark" && brand.folders.find((f) => f.id === "logos").items.find((i) => i !== logo && isReversed(i) && picture(i));
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(brand.name)}</title>
<style>${fonts}
:root{color-scheme:${roles.native === "dark" ? "dark" : "light dark"};${shades(roles.native === "dark" ? "dark" : "light")}}
${roles.native === "dark" ? "" : `@media (prefers-color-scheme:dark){:root{${shades("dark")}${night ? `;--mark:${css(night.data?.ground || roles.dark?.background?.value)}` : ""}}}`}
*{box-sizing:border-box;margin:0}body{background:var(--background);color:var(--text);font:400 17px/1.55 ${family(b.font)};font-weight:${+b.weight || 400};-webkit-font-smoothing:antialiased}
h1,h2,h3{${type(h)};line-height:${+h.lead || 1.05};text-wrap:balance}h1{font-size:clamp(44px,9vw,132px);line-height:${Math.min(1.02, +h.lead || 1)};overflow-wrap:anywhere}h2{font-size:26px}h3,h4{font-size:19px;margin-bottom:8px}img{display:block;max-width:100%}p{max-width:62ch}figcaption,.pairs,.style p{font-size:14px;line-height:1.45}figcaption span,.style p,.pairs span{color:var(--muted)}figcaption b,.style b{font-weight:600;color:var(--text)}
.cover{min-height:min(86vh,860px);display:grid;grid-template-columns:${logo ? "1fr 1fr" : "1fr"}}.cover>div{padding:clamp(24px,4vw,64px);display:flex;flex-direction:column;justify-content:space-between;gap:48px}.cover p{font-size:clamp(18px,1.6vw,24px);line-height:1.4;color:var(--muted)}.cover .mark{background:var(--mark,${ground});align-items:center;justify-content:center}.cover .mark picture{display:contents}.cover .mark img{width:min(62%,460px);max-height:52vh;object-fit:contain}
nav{display:flex;flex-wrap:wrap;gap:6px 22px;font-size:15px}nav a{color:inherit;text-decoration:none}nav a:hover{text-decoration:underline;text-underline-offset:4px}
section{display:grid;grid-template-columns:minmax(140px,1fr) 4fr;gap:24px clamp(24px,4vw,64px);padding:clamp(40px,6vw,96px) clamp(24px,4vw,64px);border-top:1px solid var(--border)}section>div{display:grid;gap:40px;min-width:0}
.colours{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:20px 12px}.colours button{display:grid;grid-auto-flow:row;grid-template-rows:1fr;grid-auto-rows:52px;width:100%;height:190px;padding:0;border:1px solid var(--border);border-radius:10px;overflow:hidden;cursor:copy;background:none}.colours i{display:block}figcaption{padding-top:10px}figcaption span{display:block}
.pairs{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:20px 12px}.pairs i{display:grid;place-items:center;height:92px;border-radius:10px;border:1px solid var(--border);font-style:normal;font-size:34px;${type(h)};margin-bottom:8px}.pairs b{display:inline-block;margin-right:8px;font-variant-numeric:tabular-nums}.pairs span:first-of-type{display:block}
.style{display:grid;gap:12px;overflow-wrap:anywhere}.shelf{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:24px 16px}.shelf div{height:210px;border-radius:10px;border:1px solid var(--border);display:grid;place-items:center;padding:28px;overflow:hidden}.shelf img{max-height:154px;object-fit:contain}
.uses{display:flex;flex-wrap:wrap;gap:24px 16px}.uses figure{flex:var(--r) 1 calc(var(--r)*270px);max-width:calc(var(--r)*460px)}.uses img{width:100%;height:auto;border-radius:10px;border:1px solid var(--border)}.words{min-width:0;overflow-wrap:anywhere}ul,ol{padding-left:1.2em;max-width:66ch}.words p+p,.words p+ul,.words ul+p{margin-top:12px}
@media(max-width:760px){.cover,section{grid-template-columns:1fr}.cover{min-height:0}.cover .mark{min-height:300px;order:-1}}
@media print{@page{size:A4 landscape;margin:0}*{print-color-adjust:exact;-webkit-print-color-adjust:exact}.cover{height:100vh;min-height:0;break-after:page}nav{display:none}figure,.style,.words,.pairs div{break-inside:avoid}section{padding:14mm}}
</style></head><body>
<header class="cover"><div><nav>${list.map((p) => `<a href="#${esc(p[0])}">${esc(p[1])}</a>`).join("")}</nav><div><h1>${esc(brand.name)}</h1>${tagline || about ? `<p style="margin-top:20px">${inline((tagline || about).data.text)}</p>` : ""}</div></div>${logo ? `<div class="mark"><picture>${night ? `<source srcset="${esc(picture(night))}" media="(prefers-color-scheme: dark)">` : ""}<img src="${esc(picture(logo))}" alt="${esc(brand.name)} logo"></picture></div>` : ""}</header>
<main>${list.map((p) => part(...p)).join("\n")}</main>
<script>addEventListener("click",e=>{const b=e.target.closest("[data-copy]");if(!b)return;const s=b.nextElementSibling.querySelector("span"),w=b.dataset.copy;navigator.clipboard?.writeText(w).then(()=>{s.textContent="Copied";setTimeout(()=>{s.textContent=w},900)})})</script>
</body></html>
`;
}
