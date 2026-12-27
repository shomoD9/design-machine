// The home page of the Mac app: the picture whose blank page takes the shape of the size a person points at, the designs, the
// brands and the templates. home.html loads it. The lists come from the server's /api/designs, /api/brands and /api/templates
// and follow /api/home when anything changes.
import { h, columns, icon, iconBtn, menu, pop, closePops, toast, loadFont, useServerFonts } from "./ui.js";
import { shell, tell, inApp } from "./shell.js";
import { createRooms } from "./rooms.js";
import { pressing } from "./press.js";
import { downloadBlob } from "./store.js";
import { isLight, onLook, turn, other } from "./look.js";
import { connect, connection } from "./connect.js";
import { newBrand } from "./newbrand.js";
import { title } from "./agents.js";
import { paint as scene, sheetAt, across, INKS } from "./scene.js";
import { KINDS } from "./kinds.js";
import { SIZES, face, logoOf, PAPER, paint, picture } from "./things.js";
import { TEMPLATES } from "./starters.js";
import { createEngine } from "./engine.js";
import { sample } from "./sample.js";

const $ = (id) => document.getElementById(id);
// This page always opens on desma.
useServerFonts();
let designs = [], brands = [], kept = [], naming = null, place = "home"; const engine = createEngine({ serverFonts: true, patient: true });
// Changes are collected while the room covers Home. Slow work already under way can finish its current step.
let paused = null, wake, pictureDue = false, lookDue = false, greetDue = false;
async function awake() { while (paused) await paused; }
const thumbOf = (d) => `/api/designs/${d.id}/thumb?at=${d.at}${d.thumb ? "" : "&old"}`;
const artFor = (id) => { const d = designs.find((q) => q.id === id); return d?.thumb && !d.broken ? thumbOf(d) : undefined; };

// One request to the server. Its errors are sentences, so they can be shown as they are.
async function api(path, method = "GET", body) {
  const r = await fetch(`/api/${path}`, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body && JSON.stringify(body) }).catch(() => { throw new Error("Desma's server is not answering. Try again in a moment."); });
  const answer = r.headers.get("content-type")?.includes("json") ? await r.json() : null;
  if (!r.ok) throw new Error(answer?.error || "That did not work"); return answer;
}
const attempt = (f) => async (...a) => { try { return await f(...a); } catch (e) { toast(e.message); } };
const go = (id) => rooms.enter(id);

// A new design brings along the library and the kinds of the one changed last, so what the person collects stays at hand.
// `from` is a template to begin with.
const make = attempt(async (name, w, t, { from } = {}) => {
  let folders = [], kinds = {};
  if (designs[0] && !designs[0].broken) { const { design } = await api(`designs/${designs[0].id}`); folders = design.folders; kinds = Object.fromEntries(Object.entries(design.kinds).filter(([, k]) => k.by !== "machine")); }
  const page = from ? { ...from.page, id: "page-1", name: "Page 1" } : { id: "page-1", name: "Page 1", w, h: t, bg: "#FFFFFF", els: [] }, { id } = await api("designs", "POST", { name, design: { v: 1, name, kinds: { ...kinds, ...from?.kinds }, folders, comments: [], pages: [page] } });
  go(id);
});
const example = attempt(async () => { const design = sample(KINDS); go((await api("designs", "POST", { name: design.name, design: { ...design, kinds: {} } })).id); });

// The picture, and beside it the sizes. Pointing at a size gives the page in the picture its shape, and a click on either
// starts a design in it. The size used last is the one the page has when the app opens.
const last = () => { try { return Math.max(0, SIZES.findIndex(([n]) => n === localStorage.getItem("size"))); } catch { return 0; } };
let aimed = last(), shown = null, front = 0, wait = null; const views = [h("canvas", { "aria-hidden": "true" }), h("canvas", { "aria-hidden": "true" })], still = matchMedia("(prefers-reduced-motion: reduce)");
const begin = (i) => { const [name, w, t] = SIZES[i]; try { localStorage.setItem("size", name); } catch { /* it is only remembered for next time */ } make(`Untitled ${/^[A-Z]\d/.test(name) ? name : name.toLowerCase()}`, w, t); };
const blank = h("button", { class: "blankpage", type: "button", onclick: () => begin(aimed) }, icon("plus")), rows = SIZES.map(([name, w, t], i) => h("button", { type: "button", onpointerenter: () => aim(i), onfocus: () => aim(i), onclick: () => begin(i) }, name, h("span", { class: "mono" }, `${w} × ${t}`)));
const any = h("button", { type: "button", onclick: () => custom(any) }, "Any size");
function aim(i) { if (i === aimed) return; aimed = i; clearTimeout(wait); wait = setTimeout(show, 40); mark(); }
const mark = () => { rows.forEach((n, i) => n.classList.toggle("on", i === aimed)); const [name, w, t] = SIZES[aimed]; blank.title = `New ${name.toLowerCase()}, ${w} by ${t}`; blank.setAttribute("aria-label", blank.title); };
// The new picture is drawn over the old one, and only one is drawn for each size pointed at. It fades in when the page takes
// another shape. On opening, in another window size or in another look it is simply there.
function show() {
  if (paused) { pictureDue = true; return; }
  const box = $("scene"), w = box.clientWidth, t = box.clientHeight; if (!w || !t) return; const [, a, b] = SIZES[aimed];
  // On the light page the blue has to end somewhere. It breaks up into grains over a strip of its own (--shore), which the
  // picture above does not notice: `zoom` and `low` put everything where it would be without the strip.
  const css = getComputedStyle(box), shore = parseFloat(css.getPropertyValue("--shore")) || 0, full = t - shore, zoom = 1.55 * full / t, low = 0.62 * full / t - 0.5;
  const how = { inks: isLight() ? INKS.blue : INKS.night, page: a / b, tall: 5.7, melt: 0.3, zoom, low, edge: shore / t, under: css.getPropertyValue("--ground").trim(), at: across(w, t, w < 900 ? 0.7 : 0.62, zoom) }, next = views[1 - front], at = sheetAt(w, t, how);
  Object.assign(blank.style, { left: `${at.x}px`, top: `${at.y}px`, width: `${at.w}px`, height: `${at.h}px` });
  // A Mac that cannot draw the picture still has the page and the list.
  try { scene(next, w, t, how); } catch { box.classList.add("plain"); return; }
  next.style.transition = still.matches || shown === null || shown === aimed ? "none" : ""; shown = aimed; box.append(next, blank); next.getBoundingClientRect(); next.classList.add("on"); const old = views[front]; front = 1 - front; setTimeout(() => old !== views[front] && old.classList.remove("on"), 260);
}
function custom(anchor) {
  const field = (v, label) => h("input", { class: "field mono", type: "number", min: 16, max: 4096, value: v, "aria-label": label }), w = field(1200, "Width"), t = field(1200, "Height"), whole = (n) => Math.max(16, Math.min(4096, Math.round(+n.value) || 1200));
  pop(anchor, h("form", { class: "custom", onsubmit: (e) => { e.preventDefault(); closePops(); make("Untitled", whole(w), whole(t)); } }, w, "×", t, h("button", { class: "btn main" }, "Create"))); w.select();
}
function create(anchor) {
  menu(anchor, [h("div", { class: "title" }, h("b", {}, "New design")), ...SIZES.map(([name, w, t], i) => [name, "page", () => begin(i), `${w} × ${t}`]), "-", ["Any size", "plus", () => custom(anchor)], ["New brand", "brand", brandSheet]]);
}

// The brands. Each card is made of the brand itself: its logo on the colour it is shown on, its name in its own type, its colours.
// The list of finished brands comes from the server. Without it the sheet still opens, with an empty brand to start from.
const brandSheet = async () => newBrand({ api, go: (to) => { location.href = to; }, starters: await api("brands/starters").catch(() => []) });
// Without a logo, the name stands on the brand's first colour in whichever of its colours is furthest from that one in lightness.
const light = (c) => { const n = parseInt(c.slice(1, 7), 16); return (n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11; };
function brandCard(b) {
  if (b.font) loadFont(b.font); const own = (b.colours || []).filter((c) => /^#[0-9a-f]{6}/i.test(c)), ground = b.logo ? b.logo.ground || PAPER : own[0], ink = own.reduce((p, c) => (Math.abs(light(c) - light(own[0])) > Math.abs(light(p) - light(own[0])) ? c : p), own[0]);
  const word = h("span", { class: "word", style: { ...(b.font ? face({ font: b.font }) : {}), color: b.logo ? (light(/^#[0-9a-f]{6}/i.test(ground) ? ground : PAPER) > 128 ? "#1B1A17" : PAPER) : own.length > 1 ? ink : null } }, b.name), logo = logoOf(b, word);
  const rows = () => [!b.broken && ["Open", "brand", () => { location.href = `/brand?id=${b.id}`; }], !b.broken && ["Duplicate", "copy", attempt(async () => { await api(`designs/${b.id}/copy`, "POST"); await load(); })], inApp && ["Show in Finder", "folder", () => tell({ type: "reveal", path: b.path })], !b.broken && "-", ["Delete", "trash", () => drop(b)]], more = iconBtn("more", `More for ${b.name}`, () => menu(more, rows()));
  return h("div", { class: "card kit", oncontextmenu: (e) => { e.preventDefault(); menu({ x: e.clientX, y: e.clientY }, rows()); } }, h("a", { href: b.broken ? null : `/brand?id=${b.id}`, draggable: "false", "aria-label": b.name }, h("div", { class: "sheet", style: ground ? { background: ground } : {} }, b.logo ? logo : word), h("div", { class: "bar" }, (b.colours || []).slice(0, 8).map((c) => h("i", { style: { background: c } })))),
    h("div", { class: "what" }, h("span", { class: "name cut" }, b.name), more), h("div", { class: "sub cut" }, b.broken ? "This file could not be read" : `${b.things} thing${b.things === 1 ? "" : "s"}${b.designs ? `, ${b.designs} design${b.designs === 1 ? "" : "s"}` : ""}`));
}
function kits() {
  const add = h("button", { class: "btn line", type: "button", onclick: brandSheet }, icon("plus"), "New brand"), q = words(), shown = brands.filter((b) => b.name.toLowerCase().includes(q)); $("brands").hidden = !["home", "brands"].includes(place) || (q && !shown.length);
  $("brands").replaceChildren(h("div", { class: "row" }, h("h2", { class: "grow" }, "Brands"), add), shown.length ? h("div", { class: "grid" }, shown.map(brandCard)) : h("p", { class: "none" }, "A brand keeps logos, colours, type and voice in one place, for you and your agents."));
}

// The templates: the ones that come with the app and the ones kept from a design. A click makes a new design from one.
function wall() {
  const q = words(), all = [...kept.map((t) => ({ ...t, own: true })), ...TEMPLATES], shown = all.filter((t) => `${t.name} ${t.tags || ""}`.toLowerCase().includes(q)); $("templates").hidden = !["home", "templates"].includes(place) || (q && !shown.length);
  const tile = (t) => { const rows = () => [["Start a design with it", "plus", () => make(t.name, 0, 0, { from: t })], "-", ["Delete", "trash", attempt(async () => { await api(`templates/${t.id}`, "DELETE"); await load(); toast(`${t.name} is deleted`, ["Undo", attempt(async () => { await api(`removed/${t.id}/restore`, "POST"); await load(); })]); })]]; return h("button", { class: "tile", type: "button", title: t.name, onclick: () => make(t.name, 0, 0, { from: t }), oncontextmenu: (e) => { if (!t.own) return; e.preventDefault(); menu({ x: e.clientX, y: e.clientY }, rows()); } }, h("span", { class: "pic", style: { "aspect-ratio": `${t.page.w} / ${t.page.h}` } }, picture({ id: t.id, type: "page", name: t.name, data: { page: t.page } }, { engine, kinds: { ...KINDS, ...t.kinds }, size: 520, when: awake }))); };
  const mine = shown.filter((t) => t.own), rest = shown.filter((t) => !t.own), part = (title, list) => list.length > 0 && [h("h2", {}, title), h("div", { class: "wall" }, columns(list, tile, (t) => t.page.h / t.page.w, 190, awake))];
  $("templates").replaceChildren(...[part("Your templates", mine), part("Templates", rest), !shown.length && [h("h2", {}, "Templates"), h("p", { class: "none" }, "No template has that name.")]].filter(Boolean).flat());
}

// A design that changed while no window had it open, because an agent or a command did it, has an old picture or none. It is
// drawn here, one design at a time, and handed to the server as the editor does when it closes a design.
const sketched = new Set(); let line = Promise.resolve(), left = 0;
function sketch(d) {
  const key = `${d.id} ${d.at}`; if (sketched.has(key)) return; sketched.add(key); left++;
  line = line.then(async () => {
    await awake();
    if (designs.find((q) => q.id === d.id)?.at !== d.at) return;
    const { design } = await api(`designs/${d.id}`); await awake();
    const p = design.pages[0], art = await paint(engine, p, { ...KINDS, ...design.kinds }, Math.min(1, 480 / Math.max(p.w, p.h))), blob = await new Promise((r) => art.toBlob(r, "image/png"));
    await awake();
    if (designs.find((q) => q.id === d.id)?.at === d.at) await fetch(`/api/designs/${d.id}/thumb`, { method: "PUT", headers: { "Content-Type": "image/png" }, body: blob });
  }).catch(() => {}).then(() => { if (!--left) load(); });
}

// One design: its first page, its name, and when it changed. The menu also opens with a right click.
const ago = (at) => { const m = Math.round((Date.now() - at) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" }); };
const plainClick = (e) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
function card(d) {
  // Without a picture yet, an empty page in the right proportions. The width that keeps it 168 px tall, or less if it is wide.
  const blank = () => h("span", { class: "blank", style: { "aspect-ratio": `${d.w || 1} / ${d.h || 1}`, width: `min(78%, ${168 * (d.w || 1) / (d.h || 1)}px)` } });
  const pic = d.broken ? h("span", { class: "unread" }, "?") : h("img", { src: thumbOf(d), alt: "", draggable: "false", onerror: async () => { await awake(); pic.replaceWith(blank()); } }); if (!d.broken && !d.thumb) sketch(d);
  // The real anchor still handles modified clicks. A plain press can start opening before the click releases it.
  const art = d.thumb && !d.broken ? thumbOf(d) : undefined;
  let hover;
  const hint = () => { if (!paused && link.isConnected) rooms.hint(d.id); };
  const link = h("a", { href: d.broken ? null : `/edit?design=${encodeURIComponent(d.id)}`, draggable: "false", "aria-label": d.name,
    onclick: (e) => { if (!d.broken && plainClick(e)) { e.preventDefault(); rooms.enter(d.id, { art }); } },
    onpointerdown: (e) => { if (!d.broken && plainClick(e)) rooms.begin(d.id, art); },
    onfocus: () => { if (!d.broken) hint(); } }, h("div", { class: "sheet" }, pic));
  // Enter, Escape and clicking away all end a rename, and only the first of them counts.
  const named = (v) => { if (naming !== d.id) return; naming = null; v = v.trim(); if (v && v !== d.name) { d.name = v; attempt(api)(`designs/${d.id}/rename`, "POST", { name: v }); } list(); };
  const name = naming === d.id ? h("input", { class: "name", value: d.name, "aria-label": "Name", onkeydown: (e) => { if (e.key === "Enter") named(e.target.value); if (e.key === "Escape") named(d.name); }, onblur: (e) => named(e.target.value) }) : h("span", { class: "name cut" }, d.name);
  // A file that could not be read can still be found in Finder or deleted, but not opened or copied.
  const rows = () => [!d.broken && ["Open", "page", () => go(d.id)], !d.broken && ["Rename", "text", () => { naming = d.id; list(); document.querySelector(".card input.name").select(); }], !d.broken && ["Duplicate", "copy", attempt(async () => { go((await api(`designs/${d.id}/copy`, "POST")).id); })], inApp && ["Show in Finder", "folder", () => tell({ type: "reveal", path: d.path })], !d.broken && "-", ["Delete", "trash", () => drop(d)]];
  const more = iconBtn("more", `More for ${d.name}`, () => menu(more, rows()));
  return h("div", { class: "card", onpointerenter: () => { if (!d.broken) hover = setTimeout(hint, 80); }, onpointerleave: () => clearTimeout(hover),
    oncontextmenu: (e) => { e.preventDefault(); menu({ x: e.clientX, y: e.clientY }, rows()); } },
    link, h("div", { class: "what" }, d.linked && h("i", { class: "dot", title: `${title(d.linked)} is connected` }), name, more),
    h("div", { class: "sub cut" }, d.broken ? "This file could not be read" : [d.waiting > 0 && `${d.waiting} comment${d.waiting === 1 ? "" : "s"}`, `${d.pages} page${d.pages === 1 ? "" : "s"}`, ago(d.at), brands.find((b) => b.id === d.brand)?.name].filter(Boolean).join(", ")));
}
const drop = attempt(async (d) => { await api(`designs/${d.id}`, "DELETE"); await load(); toast(`${d.name} is deleted`, ["Undo", attempt(async () => { await api(`removed/${d.id}/restore`, "POST"); await load(); })]); });

// The header: the name, the three places, search, agents, and the look. Home shows a little of everything under the picture.
const PLACES = [["designs", "Designs"], ["templates", "Templates"], ["brands", "Brands"]], find = h("input", { type: "search", placeholder: "Search", "aria-label": "Search designs, templates and brands", oninput: () => draw(), onkeydown: (e) => { if (e.key === "Escape") { find.value = ""; draw(); find.blur(); } } }), words = () => find.value.trim().toLowerCase();
const name = h("button", { type: "button", class: "logo", title: "Home", onclick: () => visit("home") }), nav = PLACES.map(([id, label]) => h("button", { type: "button", onclick: () => visit(id) }, label)), agents = h("button", { type: "button", onclick: () => connect() }, "Connect an agent"), look = iconBtn("moon", "", turn);
name.append(h("img", { src: "icon.webp", alt: "", draggable: "false" }), "Desma"); const plus = iconBtn("plus", "New design (⌘N)", () => create(plus));
const dress = () => { const [to, sign] = other(); look.replaceChildren(icon(sign)); look.title = `Change to the ${to.toLowerCase()} look`; look.setAttribute("aria-label", look.title); };
function visit(id) { if (rooms.opening) rooms.go("/"); place = id; find.value = ""; $("all").scrollTop = 0; draw(); }
function draw() { const home = place === "home" && !words(); $("scene").hidden = !home; document.body.classList.toggle("open", home); nav.forEach((n, i) => n.setAttribute("aria-current", PLACES[i][0] === place ? "page" : "false")); plus.hidden = home; if (said) { list(); kits(); wall(); } if (home) roll(); }
// Over the picture the header has no ground of its own. It gets one when the page has moved under it.
const roll = () => document.body.classList.toggle("under", $("all").scrollTop > 8);
// The button offers to connect until something has. After that it says so, and still opens the same sheet.
const greet = async () => { if (paused) { greetDue = true; return; } const c = await connection(); await awake(); agents.textContent = c?.clients?.length ? "Agents" : "Connect an agent"; };
// The server looks for a newer version once a day (server/update.blood) and answers here what it knows. Its first look comes a few
// seconds after Home opens, so the page asks again then. The link opens the web page, and nothing installs itself.
const fresh = h("a", { class: "fresh", target: "_blank", rel: "noreferrer", hidden: true });
const news = async () => { const n = await fetch("/api/update").then((r) => r.ok ? r.json() : null).catch(() => null); fresh.hidden = !n?.latest; if (n?.latest) { fresh.href = n.address; fresh.textContent = `Get version ${n.latest}`; } };
news(); setTimeout(news, 12000); setInterval(news, 3600000);

// Whether anything but a design matches, so that a search with no design does not say it found nothing.
const hits = (q) => [...kept, ...TEMPLATES, ...brands].some((t) => `${t.name} ${t.tags || ""}`.toLowerCase().includes(q));
function list() {
  if (naming && document.activeElement?.matches(".card input.name")) return;
  // A list update after coming Home can replace the card that just took focus back.
  const focused = document.activeElement?.matches("#designs .card a") && document.activeElement.href;
  const q = words(), found = designs.filter((d) => d.name.toLowerCase().includes(q)), some = place === "home" && !q ? found.slice(0, 10) : found; $("designs").hidden = !["home", "designs"].includes(place) || (place === "home" && !!q && !found.length && hits(q));
  $("designs").replaceChildren(h("div", { class: "row" }, h("h2", { class: "grow" }, place === "home" && !q ? "Recent" : "Designs"), some.length < found.length && h("button", { class: "btn", type: "button", onclick: () => visit("designs") }, `See all ${found.length}`)), some.length ? h("div", { class: "grid" }, some.map(card)) : designs.length ? h("p", { class: "none" }, `No design is called “${find.value.trim()}”.`) : h("p", { class: "none" }, "What you make is kept here. ", h("button", { class: "btn line small", type: "button", onclick: example }, "Open an example")));
  if (focused) ([...$("designs").querySelectorAll(".card a")].find((a) => a.href === focused) || name).focus({ preventScroll: true });
}
// Asking again while an answer is on its way brings one more answer after it, and the page is built anew only when something in
// it is different. Until the first answer, draw leaves the lists out: "What you make is kept here" would not be true yet.
let said = "", asking = null, again = false;
const load = () => {
  again = true; if (paused) return;
  return (asking ??= attempt(async () => {
    while (again && !paused) {
      again = false;
      const next = await Promise.all([api("designs"), api("brands"), api("templates").catch(() => [])]).catch((e) => { if (!paused) throw e; });
      // The click can open a design and pause Home before the lists are replaced.
      let held;
      while ((held = pressing(document.body))) await held;
      if (paused || !next) { again = true; break; }
      const now = JSON.stringify(next); if (now === said) continue;
      said = now; [designs, brands, kept] = next; list(); kits(); wall();
    }
  })().finally(() => { asking = null; }));
};

// Inert keeps clicks, the keyboard and assistive technology in the room. Include sheets added after it opened.
const covered = new Set();
function mute() {
  for (const n of document.body.children) if (!n.inert && !n.classList.contains("room")) { n.inert = true; covered.add(n); }
}
const sheets = new MutationObserver(() => mute());
function cover(on) {
  document.body.classList.toggle("away", on);
  if (on) { paused ??= new Promise((resolve) => { wake = resolve; }); mute(); sheets.observe(document.body, { childList: true }); }
  else { sheets.disconnect(); for (const n of covered) n.inert = false; covered.clear(); }
}
// A brand or design deleted on its own page can be restored here. A fresh Home and a room use the same links.
function homeHash(hash) {
  const gone = new URLSearchParams(hash.slice(1));
  if ((hash === "#new" || gone.has("gone")) && location.hash === hash) history.replaceState(null, "", "/");
  if (gone.get("gone")) toast(`${gone.get("name")} is deleted`, ["Undo", attempt(async () => { await api(`removed/${gone.get("gone")}/restore`, "POST"); await load(); })]);
  if (hash === "#new") create(name);
}
function backHome(hash) {
  if (document.activeElement === document.body) name.focus({ preventScroll: true });
  homeHash(hash);
  // Let the old lists and picture paint once before catching up.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (rooms.guest) return;
    paused = null; wake?.(); wake = null;
    if (lookDue) { lookDue = false; dress(); }
    if (pictureDue) { pictureDue = false; show(); }
    if (greetDue) { greetDue = false; greet(); }
    load();
  }));
}
const rooms = createRooms({ home: backHome, cover, artFor, tell, download: downloadBlob, failed: (guest) => (guest?.roomError ?? (() => toast("This design could not be opened.")))() });
shell({ visit: rooms.go, new: () => make("Untitled post", 1080, 1350), home: () => { if (rooms.opening) rooms.go("/"); else visit("home"); } }, $("top"), rooms);
$("top").append(name, h("nav", { "aria-label": "Places" }, nav), h("span", { class: "grow" }), fresh, h("label", { class: "seek" }, icon("find"), find), plus, agents, look); $("scene").append(...views, blank, h("div", { class: "list" }, rows, any)); $("all").addEventListener("scroll", roll);
new ResizeObserver(() => { if (paused) { pictureDue = true; return; } clearTimeout(wait); wait = setTimeout(show, 60); }).observe($("scene"));
onLook(() => { if (paused) { lookDue = pictureDue = true; return; } dress(); show(); });
addEventListener("focus", greet); mark(); dress(); draw(); show(); greet(); load()?.then(() => {
  if (!rooms.guest) homeHash(location.hash);
  setTimeout(() => rooms.prepare(), 300);
});

// The list follows the server. When the server is gone for three seconds, the Mac app is asked to start it again.
let lost = null, live = null;
function follow() { live?.close(); live = new EventSource("/api/home"); live.addEventListener("changed", load); live.onopen = () => { clearTimeout(lost); lost = null; load(); }; live.onerror = () => { lost ??= setTimeout(() => { lost = null; tell({ type: "lost" }); setTimeout(follow, 1500); }, 3000); }; }
follow(); addEventListener("keydown", (e) => {
  // Back before the design is ready cancels the opening while Home still has the keyboard.
  if (rooms.opening && (e.metaKey || e.altKey) && e.key === "ArrowLeft") { e.preventDefault(); rooms.go("/"); }
  else if ((e.metaKey && e.key === "f") || (e.key === "/" && !e.target.closest("input, textarea"))) { e.preventDefault(); find.focus(); }
});
addEventListener("pageshow", (e) => e.persisted && load());
