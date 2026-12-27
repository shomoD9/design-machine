// A brand's own page: sections of colours, type, logos, words and anything else, all edited in place.
// brand.html loads it. The brand is a document like any design, so every change here is doc.apply(ops), can be undone, and
// shows at once in the designs that have it open. brand.js reads the brand, things.js draws what is in it.
import { h, icon, iconBtn, menu, pop, closePops, toast, control, colorPicker, loadFont, ownFont, popOpen, useServerFonts } from "./ui.js";
import { picture, groundOf, pageOf, paint, face, facts, measure, prose, readable, SIZES } from "./things.js";
import { shell, tell, inApp } from "./shell.js";
import { other, turn } from "./look.js";
import { openLive } from "./live.js";
import { createEngine } from "./engine.js";
import { colours, fonts, styles } from "./brand.js";
import { uid } from "./doc.js";
import { createLink, reference } from "./connect.js";
import { brief } from "./newbrand.js";
import { pressing, calm } from "./press.js";

const $ = (id) => document.getElementById(id), query = new URLSearchParams(location.search), id = query.get("id"), from = query.get("from");
let store, doc, engine, link, status = "", late = false, seq = 0;
const brand = () => doc.state, item = (i) => brand().folders.flatMap((f) => f.items).find((q) => q.id === i);
const apply = (ops, label, merge) => { const r = doc.apply(ops, { by: "you", label, merge: merge && `${merge}#${seq}` }), bad = r.find((x) => !x.ok); if (bad) toast(bad.error); return r; };
const set = (i, data, label, merge) => apply([{ op: "item.set", id: i, set: { data: { ...item(i).data, ...data } } }], label, merge);
const add = (f, type, name, data) => { const n = uid("item"); apply([{ op: "item.add", folder: f.id, item: { id: n, type, name, note: "", data } }], `Add ${name}`); return n; };

// One request to the server. Its errors are sentences, so they can be shown as they are.
async function api(path, method = "GET", body) {
  const file = body instanceof Blob, r = await fetch(`/api/${path}`, { method, headers: body ? { "Content-Type": file ? body.type || "application/octet-stream" : "application/json" } : {}, body: body && (file ? body : JSON.stringify(body)) }).catch(() => { throw new Error("Desma's server is not answering. Try again in a moment."); });
  const answer = r.headers.get("content-type")?.includes("json") ? await r.json() : null; if (!r.ok) throw new Error(answer?.error || "That did not work"); return answer;
}
const attempt = (f) => async (...a) => { try { return await f(...a); } catch (e) { toast(e.message); } };
const leave = async (to) => { await Promise.race([store.flush().catch(() => {}), new Promise((r) => setTimeout(r, 700))]); location.href = to; };

// Files. A picture becomes a picture, a font file joins its family, and anything else is kept as the file it is.
const WEIGHTS = [["thin|hairline", 100], ["extra-?light|ultra-?light", 200], ["semi-?bold|demi", 600], ["extra-?bold|ultra-?bold", 800], ["light", 300], ["medium", 500], ["black|heavy", 900], ["bold", 700]];
const take = attempt(async (files, f) => {
  for (const file of files) {
    toast(`Adding ${file.name}`); const name = file.name.replace(/\.\w+$/, ""), spot = (key) => f || brand().folders.find((q) => q.id === key) || brand().folders[0];
    if (file.type.startsWith("image/")) { const d = await store.upload(file); add(spot("pictures"), "image", name, { src: d.src, w: d.w, h: d.h }); continue; }
    const kept = await api(`files?name=${encodeURIComponent(file.name)}`, "POST", file);
    if (/\.(otf|ttf|woff2?)$/i.test(file.name)) {
      const words = name.replace(/([a-z])([A-Z])/g, "$1 $2"), weight = WEIGHTS.find(([w]) => new RegExp(w, "i").test(name))?.[1] || 400, style = /italic|oblique/i.test(name) ? "italic" : "normal", family = words.split(/[-_]/)[0].replace(/\b(regular|book|italic|oblique|variable|vf)\b/gi, "").trim() || words;
      const one = { src: kept.src, weight: /variable|vf|\[/i.test(name) ? "100 900" : weight, style }, had = brand().folders.flatMap((q) => q.items).find((i) => i.type === "font" && i.data.value === family); had ? set(had.id, { files: [...(had.data.files || []), one] }, `Add ${file.name}`) : add(spot("type"), "font", family, { value: family, files: [one] });
    } else add(spot("guidelines"), "file", name, kept);
  }
});
const choose = (f, accept = "") => { const i = h("input", { type: "file", multiple: true, accept, onchange: () => take([...i.files], f) }); i.click(); };

// When a colour changes, designs keep the old one until the person says so. It can be changed back while no design had the
// new colour of its own, since those places could not be told apart afterwards.
const follow = attempt(async (old, now, name) => {
  if (old.toLowerCase() === now.toLowerCase()) return; const { designs } = await api(`brands/${id}/uses?colour=${encodeURIComponent(old)}`), n = designs.length; if (!n) return;
  toast(`${n === 1 ? `${designs[0].name} still has` : `${n} designs still have`} the old ${name}`, [n === 1 ? "Change it there too" : "Change them too", attempt(async () => {
    const had = (await api(`brands/${id}/uses?colour=${encodeURIComponent(now)}`)).designs.length, swap = (a, b) => api(`brands/${id}/recolour`, "POST", { from: a, to: b }), r = await swap(old, now);
    toast(`${name} is changed in ${r.designs.length} design${r.designs.length === 1 ? "" : "s"}`, had ? null : ["Change back", attempt(async () => { await swap(now, old); toast(`${name} is back as it was in your designs`); })]);
  })], 14000);
});
function recolour(anchor, i) {
  const old = i.data.value; let now = old; seq++;
  const others = colours(brand()).map((b) => ({ ...b, colours: b.colours.filter((c) => c.id !== i.id) })).filter((b) => b.colours.length), box = colorPicker(anchor, old, (v) => { now = v; set(i.id, { value: v }, `Change ${i.name}`, `c${i.id}`); }, { brand: others, none: false, side: "below" });
  const gone = new MutationObserver(() => { if (!box.isConnected) { gone.disconnect(); follow(old, now, i.name); } }); gone.observe($("layer"), { childList: true });
}

// Everything about one thing, in a small sheet: its name, what it is for, and its values.
const TYPE = [["font", "Font", "font"], ["size", "Size", 8, 300, 1], ["weight", "Weight", 100, 900, 100], ["lead", "Leading", 0.7, 2.2, 0.01], ["track", "Tracking", -0.1, 0.5, 0.005], ["upper", "Capitals", "toggle"], ["italic", "Italic", "toggle"], ["color", "Colour", "color"]], START = { size: 60, weight: 400, lead: 1.1, track: 0, upper: false, italic: false, color: "none" }, SHOWN = ["style", "image", "color", "font", "note", "file", "group", "page", "kind"];
const env = { colors: () => ({ brand: colours(brand()) }), fonts: () => fonts(brand()).map((f) => f.name) };
function details(anchor, i) {
  seq++; const put = (part, label) => apply([{ op: "item.set", id: i.id, set: part }], label);
  const fields = [h("input", { class: "field", value: i.name, "aria-label": "Name", onchange: (e) => put({ name: e.target.value.trim() || i.name }, "Rename") }), h("textarea", { class: "field", rows: 3, value: i.note || "", placeholder: "What it is for", "aria-label": "What it is for", onchange: (e) => put({ note: e.target.value }, `Note on ${i.name}`) })];
  if (i.type === "style") fields.push(h("div", {}, TYPE.map(([key, label, a, b, step]) => control(typeof a === "string" ? { id: key, label, type: a, value: START[key] } : { id: key, label, type: "range", min: a, max: b, step, value: START[key] }, i.data[key] ?? START[key], (v) => set(i.id, { [key]: v === "none" ? undefined : v }, `${i.name}: ${label}`, `${key}${i.id}`), env))));
  if (["image", "kind", "group"].includes(i.type)) fields.push(control({ id: "ground", label: "Shown on", type: "color", value: "none" }, i.data.ground || "none", (v) => set(i.id, { ground: v === "none" ? undefined : v }, `Show ${i.name} on a colour`, `g${i.id}`), env));
  // A type nobody has a picture for is still open to editing, as the JSON it is.
  if (!SHOWN.includes(i.type)) { const t = h("textarea", { class: "code field", rows: 8, spellcheck: "false", "aria-label": "Data", value: JSON.stringify(i.data, null, 2), onchange: () => { let data; try { data = JSON.parse(t.value); } catch { return toast("That is not valid JSON, so it was not saved"); } put({ data }, `Change ${i.name}`); } }); fields.push(t); }
  pop(anchor, h("div", { class: "fields" }, fields));
}

// One thing on the page. Clicking does the likeliest edit, dragging puts it somewhere else, and the menu has the rest.
const start = attempt(async (name, w, t, page) => { const b = brand(), kinds = Object.fromEntries(Object.entries(b.kinds).filter(([, k]) => k.by !== "machine")), first = page ? { ...structuredClone(page), id: "page-1" } : { id: "page-1", name: "Page 1", w, h: t, bg: "#F3EDDD", els: [] }; const made = await api("designs", "POST", { name, design: { v: 1, name, brand: id, kinds, folders: [], comments: [], pages: [first] } }); leave(`/edit?design=${made.id}`); });
function rows(f, i, node) {
  const at = f.items.indexOf(i), d = i.data || {}, move = (folder, to) => () => apply([{ op: "item.move", id: i.id, folder, ...(to == null ? {} : { at: to }) }], `Move ${i.name}`);
  return [i.type === "color" && ["Change the colour", "effects", () => recolour(node, i)], ["Name and details", "text", () => details(node, i)], i.type === "color" && ["Copy its value", "copy", () => navigator.clipboard.writeText(d.value).then(() => toast(`${d.value} is copied`))], i.type === "page" && ["New design from this", "page", () => start(i.name, 0, 0, d.page)], d.src && ["Save a copy", "uploads", attempt(async () => store.download(d.file || `${i.name}.${d.src.split(".").pop()}`, await (await fetch(d.src)).blob()))], "-",
    at > 0 && ["Earlier", "up", move(f.id, at - 1)], at < f.items.length - 1 && ["Later", "down", move(f.id, at + 1)], ...brand().folders.filter((q) => q.id !== f.id).slice(0, 10).map((q) => [`Move to ${q.name}`, "folder", move(q.id)]), "-", ["Remove", "trash", () => { apply([{ op: "item.remove", id: i.id }], `Remove ${i.name}`); toast(`${i.name} is removed`, ["Undo", () => doc.undo()]); }]];
}
function thing(f, i, cls, body, click) {
  const n = h("div", { class: `thing ${cls}`, id: i.id, "data-item": i.id, oncontextmenu: (e) => { e.preventDefault(); menu({ x: e.clientX, y: e.clientY }, rows(f, i, n)); } }, body, iconBtn("more", `More for ${i.name}`, (e) => menu(e.currentTarget, rows(f, i, n)), { class: "btn icon dot" })); let moved = false;
  n.addEventListener("click", (e) => { if (!moved && !e.target.closest(".dot, input, textarea")) click?.(n); moved = false; });
  n.addEventListener("pointerdown", (e) => {
    if (e.button || e.pointerType === "touch" || e.target.closest("input, textarea, .dot")) return; let ghost, over; const x = e.clientX, y = e.clientY, clear = () => document.querySelectorAll(".thing.at, .part.over").forEach((q) => q.classList.remove("at", "over"));
    const move = (m) => { if (!ghost && Math.hypot(m.clientX - x, m.clientY - y) < 6) return; if (!ghost) { moved = true; ghost = h("div", { class: "drag" }, h("span", { class: "chip" }, i.name)); document.body.append(ghost); } ghost.style.left = `${m.clientX}px`; ghost.style.top = `${m.clientY}px`; clear(); const el = document.elementFromPoint(m.clientX, m.clientY); over = el?.closest(".thing") || el?.closest(".part[data-folder]"); over?.classList.add(over.matches(".thing") ? "at" : "over"); };
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); clear(); ghost?.remove(); setTimeout(() => (moved = false)); if (!ghost || !over || over === n) return; const to = brand().folders.find((q) => q.id === over.closest(".part").dataset.folder), rest = to.items.filter((q) => q.id !== i.id), k = rest.findIndex((q) => q.id === over.dataset.item); apply([{ op: "item.move", id: i.id, folder: to.id, at: k < 0 ? rest.length : k }], `Move ${i.name}`); };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  }); return n;
}
const under = (i, line) => h("div", { class: "under" }, h("b", { class: "cut" }, i.name), line && h("span", { class: "mono" }, line), i.note && h("p", {}, i.note));
const size = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1000))} KB`);
const line = (i, d = i.data || {}) => ({ file: () => [d.file, size(d.size)].join(", "), image: () => (/svg$/i.test(d.src) ? "Vector" : d.w ? `${Math.round(d.w)} × ${Math.round(d.h)}` : null), font: () => (d.files?.length ? `${d.files.length} file${d.files.length === 1 ? "" : "s"}` : "Google Fonts"), page: () => "Template" })[i.type]?.() || null;
// Writing in place. The height follows the words where the browser does not do it by itself.
const plain = (value, holder, label, save) => { const t = h("textarea", { class: "plain", rows: 1, value, placeholder: holder, "aria-label": label, oninput: () => grow(t), onchange: () => save(t.value) }); setTimeout(() => grow(t)); return t; };
// Words are read as they will look and written as they are typed: a click turns one into the other.
function written(value, holder, label, save) {
  if (!value.trim()) return plain(value, holder, label, save);
  const show = h("div", { class: "plain prose", tabindex: 0, role: "button", "aria-label": `Edit ${label}`, onclick: () => edit(), onkeydown: (e) => { if (e.key === "Enter" && e.target === show) { e.preventDefault(); edit(); } } }, prose(value));
  const edit = () => { const t = plain(value, holder, label, save); show.replaceWith(t); grow(t); t.focus(); t.addEventListener("blur", () => { if (t.value === value && t.isConnected) t.replaceWith(show); }); }; return show;
}
function grow(t) { if (CSS.supports("field-sizing", "content")) return; t.style.height = "auto"; t.style.height = `${t.scrollHeight + 2}px`; }

// What each section offers to add, with the likeliest thing first.
const after = (n, f) => setTimeout(() => $(n) && f($(n), item(n)), 60);
const adds = (f) => {
  const all = { colours: ["A colour", "plus", () => after(add(f, "color", "New colour", { value: f.items.filter((i) => i.type === "color").at(-1)?.data.value || "#C8553D" }), recolour)], type: ["A type style", "text", () => { const s = styles(brand()).at(-1)?.data; after(add(f, "style", s ? "New style" : "Headline", { ...START, font: s?.font || "Instrument Serif", color: undefined }), details); }], files: ["Pictures or files", "uploads", () => choose(f)], words: ["Something in words", "comment", () => after(add(f, "note", "Untitled", { text: "" }), (n) => n.querySelector("input").select())] };
  const first = { colours: "colours", type: "type", voice: "words", guidelines: "words" }[f.id] || (f.items[0] && { color: "colours", style: "type", font: "type", note: "words" }[f.items[0].type]) || "files"; return [all[first], ...Object.keys(all).filter((k) => k !== first).map((k) => all[k])];
};
function part(f, n) {
  const all = brand().folders, of = (t) => f.items.filter((i) => i.type === t), cs = of("color"), ss = of("style"), ns = of("note"), odd = f.items.filter((i) => !SHOWN.includes(i.type)), rest = f.items.filter((i) => SHOWN.includes(i.type) && !["color", "style", "note"].includes(i.type)), quick = adds(f)[0], order = (to) => () => apply([{ op: "folder.order", id: f.id, to }], `Move ${f.name}`), change = (part, label) => apply([{ op: "folder.set", id: f.id, set: part }], label);
  return h("section", { class: "part", id: `at-${f.id}`, "data-folder": f.id }, h("header", {}, h("input", { class: "name", value: f.name, "aria-label": "Section name", onchange: (e) => change({ name: e.target.value.trim() || f.name }, "Rename section") }), h("button", { class: "btn add", type: "button", onclick: (e) => menu(e.currentTarget, adds(f)) }, icon("plus"), "Add"),
    iconBtn("more", `More for ${f.name}`, (e) => menu(e.currentTarget, [n > 0 && ["Move up", "up", order(n - 1)], n < all.length - 1 && ["Move down", "down", order(n + 1)], ["Remove section", "trash", () => { apply([{ op: "folder.remove", id: f.id }], `Remove ${f.name}`); toast(`${f.name} is removed`, ["Undo", () => doc.undo()]); }]]))),
    written(f.note || "", "How to use these", `Note on ${f.name}`, (v) => change({ note: v }, `Note on ${f.name}`)),
    cs.length > 0 && h("div", { class: `colours${cs.length < 6 ? " few" : ""}`, style: { "--n": cs.length } }, cs.map((i) => thing(f, i, "", [h("button", { type: "button", class: "pour", "aria-label": `Change ${i.name}`, style: { background: i.data.value } }), [i.data.dark, i.data.light].some(Boolean) && h("i", { class: "other", style: { background: i.data.dark || i.data.light }, title: i.data.dark ? "On dark" : "On light" }), under(i, [i.data.value, i.data.dark || i.data.light].filter(Boolean).join("  ").toUpperCase())], (t) => recolour(t, i)))),
    ss.length > 0 && h("div", {}, ss.map((i) => { loadFont(i.data.font); return thing(f, i, "type", [h("span", { class: "words", style: { ...face(i.data), "font-size": `${Math.max(15, Math.min(76, (i.data.size || 60) * 0.8))}px` } }, i.name), under({ ...i, name: i.data.font }, facts({ ...i.data, font: null }))], (t) => details(t, i)); })),
    rest.length > 0 && h("div", { class: "shelf" }, rest.map((i) => thing(f, i, "", [h("div", { class: "sheet", style: groundOf(i) ? { background: groundOf(i) } : {} }, picture(i, { engine, kinds: brand().kinds, size: 320 })), under(i, line(i))], (t) => details(t, i)))),
    odd.map((i) => thing(f, i, "data-of", [h("div", { class: "under" }, h("b", {}, i.name), i.note && h("p", {}, i.note)), h("div", { class: "data" }, readable(i.data))], (t) => details(t, i))),
    ns.map((i) => thing(f, i, "words-of", [h("input", { class: "name", value: i.name, "aria-label": "Title", onchange: (e) => apply([{ op: "item.set", id: i.id, set: { name: e.target.value.trim() || i.name } }], "Rename") }), written(i.data.text || "", "Write here", i.name, (v) => set(i.id, { text: v }, `Write ${i.name}`))])),
    !f.items.length && h("p", { class: "nothing" }, h("button", { class: "btn line", type: "button", onclick: quick[2] }, icon(quick[1]), `Add ${quick[0][0].toLowerCase()}${quick[0].slice(1)}`)));
}

// The name and the type samples shrink until their words fit the width, because a sample cut short shows neither. Fonts arrive late, so it runs again then.
function fit() { for (const n of $("all").querySelectorAll(".title, .type .words")) { const full = n.dataset.full ||= parseFloat(getComputedStyle(n).fontSize); n.style.fontSize = `${full}px`; if (n.scrollWidth > n.clientWidth) n.style.fontSize = `${Math.max(12, Math.floor((full * n.clientWidth) / n.scrollWidth) - 1)}px`; } }
document.fonts.addEventListener("loadingdone", fit); addEventListener("resize", fit);

// A brand that says what it is and has nothing to look at yet. The person hands it to their agent from here, and the page
// fills in while the agent works. It goes away as soon as there is a colour, a type style or a logo.
const about = () => brand().folders.flatMap((f) => f.items).find((i) => i.type === "note" && /^about$/i.test(i.name) && i.data.text?.trim());
function waiting() {
  const b = brand(), a = about(); if (!a || b.folders.some((f) => f.items.some((i) => ["color", "style", "font", "image", "kind", "group", "page"].includes(i.type)))) return null;
  const take = h("button", { class: "btn main", type: "button", onclick: () => link.take(`${reference({ id, name: b.name, brand: true })}Make this brand: logo, colours for light and dark, type, voice and pictures. What it is: ${a.data.text.trim()}\n`, take, "Paste it into your agent’s chat. This page fills in as it works.") }, icon("out"), "Copy for agent");
  return h("div", { class: "waiting" }, h("p", { class: "grow" }, h("span", {}, a.data.text.trim()), h("small", {}, "Your agent can make the rest from this.")), take);
}

// The brand in use and its contrast. They are loaded once there is a colour to show, and drawn a moment after the last change.
let work = null, asked = false, later = null;
const seen = () => brand().folders.some((f) => f.items.some((i) => i.type === "color"));
const fill = (values, mode) => apply(values.map(({ id: n, ...data }) => ({ op: "item.set", id: n, set: { data: { ...item(n).data, ...data } } })), `Add ${mode} colours`);
function inUse() {
  if (!seen()) return;
  if (!asked) { asked = true; import("./inuse.js").then((m) => { work = m.createInUse({ engine, start, fill }); draw(); }).catch(() => { asked = false; }); }
  clearTimeout(later); if (work) later = setTimeout(() => work.update(brand()), 250);
}

// Either the section links or the brand contents can hold up a redraw. A focused field also keeps its place.
const draw = calm(() => pressing($("toc")) ? $("toc") : $("all"), () => {
  if ($("all").contains(document.activeElement) && document.activeElement.matches("input, textarea")) { late = true; return; } late = false;
  const b = brand(), top = $("all").scrollTop, big = [...styles(b)].sort((p, q) => (q.data.size || 0) - (p.data.size || 0))[0], sheet = b.pages[0], open = () => leave(`/edit?design=${id}`); engine.useBrandFonts(fonts(b)); for (const f of fonts(b)) ownFont(f.name, f.files); if (big) loadFont(big.data.font);
  const title = h("input", { class: "title", value: b.name, "aria-label": "Brand name", style: big ? face(big.data) : {}, onchange: () => apply([{ op: "design.set", set: { name: title.value.trim() || "Untitled brand" } }], "Rename brand") });
  inUse(); const shown = work && seen();
  $("all").replaceChildren(title, waiting() || "", (shown && work.use) || "", ...b.folders.flatMap((f, n) => [part(f, n), shown && f.id === "colours" && work.contrast].filter(Boolean)), h("section", { class: "part" }, h("header", {}, h("h2", { class: "grow", style: { "font-size": "17px", "font-weight": 500, margin: 0 } }, "Brand sheet"), h("button", { class: "btn line", type: "button", onclick: open }, sheet.els.length ? "Open" : "Start one")), h("p", { class: "nothing" }, sheet.els.length ? "The brand on a page, to look at and to share." : "A page that shows the whole brand at once."), sheet.els.length > 0 && h("div", { class: "shelf", style: { "grid-template-columns": "repeat(auto-fill, minmax(300px, 1fr))" } }, b.pages.map((p) => h("div", { class: "sheet", style: { height: "190px" }, onclick: open }, picture({ id: p.id, type: "page", data: { page: p } }, { engine, kinds: b.kinds, size: 640 }))))),
    h("p", {}, h("button", { class: "btn line", type: "button", onclick: () => apply([{ op: "folder.add", folder: { id: uid("folder"), name: "New section", items: [] } }], "Add a section") }, icon("plus"), "Section")));
  fit(); $("all").scrollTop = top; $("toc").replaceChildren(...b.folders.map((f) => h("a", { href: `#at-${f.id}`, onclick: (e) => { e.preventDefault(); $(`at-${f.id}`).scrollIntoView({ behavior: "smooth" }); } }, h("span", { class: "grow cut" }, f.name), f.items.length > 0 && h("b", {}, String(f.items.length))))); head();
});
document.addEventListener("focusout", () => setTimeout(() => late && draw()));
let due = false, marking = null; const soon = () => { if (!due) { due = true; let ran = false; const go = () => { if (!ran) { ran = true; due = false; draw(); clearTimeout(marking); marking = setTimeout(mark, 1500); } }; requestAnimationFrame(go); setTimeout(go, 150); } };

// A drawn logo has no file to show on the home page, so its picture is kept there whenever the drawing changes.
let marked = "";
async function mark() { const i = brand().folders.find((f) => f.id === "logos")?.items.find((q) => q.type === "image" || pageOf(q, brand().kinds)), p = i && i.type !== "image" && pageOf(i, brand().kinds), key = p && JSON.stringify([p, p.els.map((e) => brand().kinds[e.kind]?.code)]); if (!p || key === marked) return; marked = key; const art = await paint(engine, p, brand().kinds, 480 / Math.max(p.w, p.h)); art.toBlob((b) => store.thumb(b).catch(() => { marked = ""; }), "image/png"); }

// The bar at the top.
const claude = h("span", { class: "row", style: { gap: "4px" } }), undo = iconBtn("undo", "Undo", () => doc.undo()), redo = iconBtn("redo", "Redo", () => doc.redo()), state = h("span", { class: "state" });
function head() { undo.disabled = !doc.cursor; redo.disabled = doc.cursor >= doc.history.length; state.textContent = status; document.title = brand().name; if (inApp) tell({ type: "title", title: brand().name }); }
const pack = attempt(async () => { await store.flush(); const r = await api(`brands/${id}/export`, "POST", {}); inApp ? tell({ type: "reveal", path: r.path }) : toast(`Saved in ${r.path}`); });
const drop = attempt(async () => { const n = brand().name; await api(`designs/${id}`, "DELETE"); location.href = `/#gone=${id}&name=${encodeURIComponent(n)}`; });
$("top").append(iconBtn(from ? "return" : "home", from ? "Back to the design" : "All designs", () => leave(from ? `/edit?design=${from}` : "/")), h("b", { style: { "font-weight": 600 } }, "Brand"), state, undo, redo, h("span", { class: "grow" }), claude, iconBtn("more", "More", (e) => menu(e.currentTarget, [[inApp ? "Export and show in Finder" : "Export as files", "folder", pack], !inApp && ["Guidelines page", "page", () => open(`/api/brands/${id}/guidelines`, "_blank")], ["Duplicate", "copy", attempt(async () => leave(`/brand?id=${(await api(`designs/${id}/copy`, "POST")).id}`))], "-", [`${other()[0]} look`, other()[1], turn], "-", ["Delete brand", "trash", drop]])), h("button", { class: "btn main", type: "button", onclick: (e) => menu(e.currentTarget, SIZES.map(([n, w, t]) => [`${n}, ${w} by ${t}`, "page", () => start(`Untitled ${n.toLowerCase()}`, w, t)])) }, "New design"));

// Keys, drops and pastes. Files dropped on a section go into that section.
const typing = () => document.activeElement?.matches?.("input:not([type=range]), textarea"), inField = (command, f) => () => (typing() ? document.execCommand(command) : f());
addEventListener("keydown", (e) => { const m = e.metaKey || e.ctrlKey; if (e.key === "Escape" && popOpen()) return closePops(); if (typing()) return; if (m && e.shiftKey && e.code === "KeyC") { e.preventDefault(); return link?.take(); } if (m && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? doc.redo() : doc.undo(); } });
addEventListener("dragover", (e) => e.preventDefault()); addEventListener("drop", (e) => { e.preventDefault(); const files = [...e.dataTransfer.files]; if (!files.length) return; const key = e.target.closest?.(".part")?.dataset.folder; take(files, brand().folders.find((f) => f.id === key)); });
addEventListener("paste", (e) => { const files = [...(e.clipboardData?.files || [])]; if (files.length) { e.preventDefault(); take(files); } });
shell({ visit: leave, home: () => leave("/"), new: () => leave("/#new"), undo: inField("undo", () => doc.undo()), redo: inField("redo", () => doc.redo()), delete: inField("delete", () => {}), reveal: () => store.path && tell({ type: "reveal", path: store.path }) }, $("top"));

(async () => {
  // This page always opens on desma.
  useServerFonts();
  engine = createEngine({ serverFonts: true, patient: true }); store = await openLive({ design: id, measure }); doc = store.doc; link = createLink({ store, what: () => reference({ id, name: brand().name, brand: true }) }); claude.append(link.chip, link.button); doc.on(soon); let lost = null;
  store.onStatus((s) => { status = { saved: "Saved", saving: "Saving", failed: "Reconnecting. Your changes are kept." }[s]; if (s !== "failed") { clearTimeout(lost); lost = null; } else lost ??= setTimeout(() => { lost = null; tell({ type: "lost" }); }, 3000); head(); });
  store.onGone(() => { toast("This brand was deleted"); setTimeout(() => { location.href = "/"; }, 1200); });
  // The sentence the brand was started with becomes its About note.
  const said = brief(id), voice = said && (brand().folders.find((f) => f.id === "voice") || brand().folders[0]); if (said) add(voice, "note", "About", { text: said });
  draw(); mark(); const to = $(decodeURIComponent(location.hash.slice(1))); to?.scrollIntoView({ block: "center" }); globalThis.brandPage = { get doc() { return doc; } }; document.addEventListener("visibilitychange", () => document.hidden && store.flush());
})().catch((e) => { $("all").replaceChildren(h("p", { class: "empty" }, `This brand could not be opened. ${e.message || ""} `, h("a", { href: "/" }, "All designs"))); });
