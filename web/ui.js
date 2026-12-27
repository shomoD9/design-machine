// The editor's small parts: element builder, icons, popovers, menus, toast, fonts, the colour picker, and the tweak
// controls built from a kind's `params`. panels.js and editor.js import from here. Nothing in this file knows the design.

import fontAxes from "./font-axes.json" with { type: "json" };

// Builds a DOM node: h("button", { class: "btn", onclick: f }, "Text"). `on…` keys are listeners, `style` may be an object.
export function h(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("aria-")) { if (v != null) n.setAttribute(k, String(v)); continue; }
    if (v == null || v === false) continue;
    if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "class") n.className = v;
    else if (k === "style" && typeof v === "object") for (const [a, b] of Object.entries(v)) n.style.setProperty(a, b);
    else if (k === "value" || k === "checked") n[k] = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  n.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
  return n;
}

// Tiles of different heights in columns of equal width, as Canva lays out its templates. Each tile goes to the shortest column.
// `tall` gives a tile's height for a width of 1. The number of columns follows the width: one per `least` px, from 2 to 5.
// CSS columns would do this, but Safari's engine drops or shifts the first tile of a later column.
export function columns(items, make, tall, least = 0, when) {
  const tiles = items.map(make), box = h("div", { class: "cols" }); let now = 0;
  const lay = (n) => {
    if (n === now) return; now = n; const cols = Array.from({ length: n }, () => ({ at: h("div"), tall: 0 }));
    tiles.forEach((t, i) => { const c = cols.reduce((a, b) => (b.tall < a.tall - 0.01 ? b : a)); c.at.append(t); c.tall += (tall(items[i]) || 1) + 0.07; });
    box.replaceChildren(...cols.map((c) => c.at));
  };
  // Home can defer a resize while the editor is covering it. By then the old width may have changed again.
  lay(2); if (least) new ResizeObserver(async ([e]) => { if (when) await when(); const width = when ? box.clientWidth : e.contentRect.width; if (width) lay(Math.max(2, Math.min(5, Math.floor(width / least)))); }).observe(box);
  return box;
}

// Line icons on an 18 px grid.
const PATHS = {
  out: "M7.500 4H3.500v10.500H14v-4M10 3.500h4.500V8M14.500 3.500 8 10", templates: "M3 3h12v12H3zM3 7.500h12M8 7.500V15", tweak: "M3 5h7M14 5h1M3 9h2M9 9h6M3 13h6M13 13h2M12 3.300v3.400M7 7.300v3.400M11 11.300v3.400",
  fade: "M9 2.500c-2.800 3.300-4.700 5.700-4.700 8.300a4.700 4.700 0 0 0 9.400 0c0-2.600-1.900-5-4.700-8.300zM9 5.500v9", place: "M9 2.500 15.500 6 9 9.500 2.500 6zM2.500 9 9 12.500 15.500 9M2.500 12 9 15.500 15.500 12", space: "M3 3.500h12M3 14.500h12M9 6v6M7.200 7.500 9 5.800l1.800 1.700M7.200 10.500 9 12.200l1.800-1.700",
  bullet: "M7 4.500h8M7 9h8M7 13.500h8M3.500 4.500h.01M3.500 9h.01M3.500 13.500h.01", numbers: "M7.500 4.500H15M7.500 9H15M7.500 13.500H15M3 3.300l1-.6v3.600M2.800 11.800c.3-1 2-.9 2 .2 0 .8-2 1.700-2 2.500H5", stroke: "M3 4h12M3 8h12M3 8.700h12M3 13h12M3 13.700h12M3 14.400h12", corner: "M3 15V9a6 6 0 0 1 6-6h6",
  strip: "M2.500 3h13v7h-13zM2.500 13h3.500v2.500H2.500zM7.250 13h3.500v2.500h-3.500zM12 13h3.500v2.500H12z", full: "M10.500 3H15v4.500M15 3l-4.500 4.500M7.500 15H3v-4.500M3 15l4.500-4.500", past: "M3 9a6 6 0 1 0 2-4.500L3 6.200M3 3v3.200h3.200M9 5.800V9l2.300 1.500", prev: "M11 4.500 6.500 9l4.500 4.500", next: "M7 4.500 11.500 9 7 13.500",
  download: "M9 3v8M5.500 7.700 9 11.200l3.500-3.500M3 14.500h12", saved: "M5 13.500a3.200 3.200 0 0 1-.4-6.400A4.600 4.600 0 0 1 13.400 8a2.800 2.800 0 0 1-.4 5.500zM6.800 10l1.600 1.600 2.800-3", send: "M9 14.500v-11M4.500 8 9 3.500 13.500 8", bin: "M3 5h12M7 5V3h4v2M4.500 5l.8 10h7.400l.8-10", keep: "M5 2.500h8v13l-4-3-4 3z", picture: "M3 3.500h12v11H3zM3 12l3.500-3.500 3 3 2-2L15 13M11.800 6.500h.01", agent: "M4 6.500h10v7.500H4zM9 6.500V3.500M7 9.700v1M11 9.700v1M2.500 9v2.500M15.500 9v2.500",
  blank: "M0 0", sun: "M12 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM9 2v1.500M9 14.500V16M2 9h1.500M14.500 9H16M4.050 4.050l1.060 1.060M12.890 12.890l1.060 1.060M13.950 4.050l-1.060 1.060M5.110 12.890l-1.060 1.060", moon: "M15 10.600A6.400 6.400 0 1 1 7.400 3a5 5 0 0 0 7.600 7.600z",
  elements: "M3 3h5v5H3zM14.5 5.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM5.5 10.5 8.5 15h-6zM10 10.5h4.5V15H10z", text: "M4 5V3.5h10V5M9 3.5v11M7 14.5h4", uploads: "M9 11.5v-8M5.5 6.5 9 3l3.5 3.5M3 11.5V15h12v-3.5",
  cut: "M6 5.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM6 12.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM5.500 6.800L15.500 13.500M5.500 11.200L15.500 4.500",
  effects: "M9 2.5v3M9 12.5v3M2.5 9h3M12.5 9h3M4.5 4.5l2 2M11.5 11.5l2 2M13.5 4.5l-2 2M6.500 11.500l-2 2", library: "M2.500 5V14h13V6H9L7.500 4h-5z", layers: "M9 3l6.500 3.500L9 10 2.500 6.500zM2.500 9.500 9 13l6.500-3.500M2.500 12.500 9 16l6.500-3.500",
  undo: "M6 4 3 7l3 3M3 7h7.500a4 4 0 0 1 0 8H7", redo: "M12 4l3 3-3 3M15 7H7.500a4 4 0 0 0 0 8H11", lock: "M4.500 8h9v7h-9zM6.500 8V5.500a2.500 2.500 0 0 1 5 0V8", unlock: "M4.500 8h9v7h-9zM6.500 8V5.500a2.500 2.500 0 0 1 4.800-1",
  eye: "M2 9s2.500-4.500 7-4.500S16 9 16 9s-2.500 4.500-7 4.500S2 9 2 9zM11 9a2 2 0 1 1-4 0 2 2 0 0 1 4 0z", shut: "M2 8s2.500 4 7 4 7-4 7-4M4.500 11 3 13M9 12v2.500M13.500 11l1.500 2", trash: "M3 5h12M7 5V3h4v2M4.500 5l.8 10h7.400l.8-10", copy: "M6 6h9v9H6zM12 6V3H3v9h3",
  comment: "M3 3.500h12v8.500H8.500L5 15v-3H3z", more: "M4 9h.01M9 9h.01M14 9h.01", plus: "M9 3.500v11M3.500 9h11", minus: "M3.500 9h11", check: "M3.500 9.500 7 13l7.500-8", close: "M4.500 4.500l9 9M13.500 4.500l-9 9", down: "M5 7l4 4 4-4", up: "M5 11l4-4 4 4",
  return: "M15 9H3.500M8 4.500 3.500 9 8 13.500", left: "M3 3v12M6 5.500h9M6 9h5M6 12.500h7", center: "M4 5.500h10M6.500 9h5M5 12.500h8", right: "M15 3v12M3 5.500h9M7 9h5M5 12.500h7", justify: "M3 5h12M3 9h12M3 13h12",
  aleft: "M3 3v12M6 5h9v3H6zM6 10.500h5v3H6z", acenter: "M9 3v12M3.500 5h11v3h-11zM6 10.500h6v3H6z", aright: "M15 3v12M3 5h9v3H3zM7 10.500h5v3H7z", atop: "M3 3h12M5 6h3v9H5zM10.500 6h3v5h-3z", amiddle: "M3 9h12M5 3.500h3v11H5zM10.500 6h3v6h-3z", abottom: "M3 15h12M5 3h3v9H5zM10.500 7h3v5h-3z",
  spreadx: "M3 3v12M15 3v12M7 6h4v6H7z", spready: "M3 3h12M3 15h12M6 7h6v4H6z", front: "M6.500 6.500h8v8h-8zM11 3.500h-7.500V11", back: "M3.500 3.500h8v8h-8zM14.500 7v7.500H7", group: "M3 3h3M3 3v3M15 3h-3M15 3v3M3 15h3M3 15v-3M15 15h-3M15 15v-3M6.500 6.500h5v5h-5z",
  dropper: "M10.500 4.500l3 3M12 3l3 3-2.500 2.500-3-3zM11 7l-6.500 6.500L3 15l1.500-1.500M9.500 5.500 3.800 11.200 3 15l3.800-.8 5.700-5.700",
  crop: "M5 2.500V13h10.500M2.500 5H13v10.500", brush: "M14.500 3.500 8 10M10 12a3 3 0 0 0-4-4c-2 .5-1.500 3-3.500 4.500 2.500 1.500 6.500 1.500 7.500-.5z", flipx: "M9 2.500v13M7 5v8H2.500zM11 5v8h4.500z", flipy: "M2.500 9h13M5 7h8V2.500zM5 11h8v4.500z", adjust: "M3 5.500h6M13 5.500h2M3 12.500h2M9 12.500h6M11 3.500v4M7 10.500v4",
  code: "M6.500 5 2.500 9l4 4M11.500 5l4 4-4 4", stop: "M5 5h8v8H5z", italic: "M8 3.500h5M5 14.500h5M10.500 3.500l-3 11", caps: "M2 13.500 5.500 4.500 9 13.500M3.200 10.500h4.600M11 13.500v-9h2.500a2.200 2.200 0 0 1 0 4.500H11h3a2.250 2.250 0 0 1 0 4.500z", folder: "M2.500 5V14h13V6H9L7.500 4h-5z", page: "M4 2.500h7l3 3v10H4z", side: "M3 3.500h12v11H3zM11 3.500v11", home: "M3 8.500 9 3l6 5.500M4.500 7.500V15h9V7.500", brand: "M4.500 15.500V3h9.500l-2.500 3.500L14 10H4.500", file: "M4 2.500h7l3 3v10H4zM11 2.500v3h3M6.500 9h5M6.500 12h5", shuffle: "M2.500 5h3l6 8h4M2.500 13h3l2-2.700M9.500 7.700l2-2.700h4M13.500 3l2 2-2 2M13.500 11l2 2-2 2", find: "M12.500 8a4.500 4.500 0 1 1-9 0 4.500 4.500 0 0 1 9 0zM11.500 11.500 15 15",
};
export function icon(name) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  s.setAttribute("viewBox", "0 0 18 18"); s.setAttribute("class", "i"); s.setAttribute("aria-hidden", "true"); p.setAttribute("d", PATHS[name] || ""); if (name === "more") p.setAttribute("stroke-width", 2.2); s.append(p); return s;
}
export const iconBtn = (name, label, onclick, extra = {}) => h("button", { class: "btn icon", title: label, "aria-label": label, type: "button", onclick, ...extra }, icon(name));

// One popover at a time per level; a click outside or Escape closes it.
const open = [];
export function closePops(from = 0) { while (open.length > from) open.pop().remove(); }
export const popOpen = () => open.length > 0;
export function pop(anchor, content, { cls = "pad", side = "below", level = 0 } = {}) {
  closePops(level);
  const n = h("div", { class: `pop ${cls}` }, content), r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
  document.getElementById("layer").append(n); open.push(n);
  // The page leaves the keys of a field alone, so a popover with a field in it hears Escape itself.
  n.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePops(open.indexOf(n)); } });
  const w = n.offsetWidth, t = n.offsetHeight, beside = side !== "below", left = side === "left" ? r.left - w - 8 : side === "right" ? r.right + 10 : r.left, top = beside ? r.top - 8 : r.bottom + 8;
  n.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, left))}px`;
  n.style.top = `${top + t > innerHeight - 8 ? Math.max(8, beside ? innerHeight - t - 8 : r.top - t - 8) : Math.max(8, top)}px`;
  return n;
}
addEventListener("pointerdown", (e) => { const at = open.findIndex((n) => n.contains(e.target)); if (open.length && at < open.length - 1) closePops(at + 1); }, true);

// A menu from [label, icon, action, shortcut] rows; "-" draws a rule; a node stands as it is; a falsy row is skipped.
export function menu(anchor, rows, opts) {
  const n = h("div", { class: "menu", role: "menu" }, rows.filter(Boolean).map((r) => r === "-" ? h("hr") : r.nodeType ? r : h("button", { role: "menuitem", type: "button", disabled: !r[2], onclick: () => { closePops(); r[2](); } }, r[1] && icon(r[1]), r[0], r[3] && h("kbd", {}, r[3]))));
  return pop(anchor, n, { cls: "", ...opts });
}
let toastTimer;
// `action` is an optional [label, function] pair, for an Undo that stays long enough to be pressed.
export function toast(text, action, stay = 7000) { const t = document.getElementById("toast"); t.replaceChildren(text, ...(action ? [h("button", { type: "button", onclick: () => { untoast(); action[1](); } }, action[0])] : [])); t.classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(untoast, action ? stay : 2600); }
export function untoast() { document.getElementById("toast").classList.remove("on"); }

// The browser and the server read the same family axes. Only pages served by desma opt in to the local stylesheet.
const { known: KNOWN, tries: DEFAULT_AXES } = fontAxes;
export const FONTS = Object.keys(KNOWN);
const asked = new Map();
let serverFonts = false;
export function useServerFonts() { serverFonts = true; }

// A linked stylesheet lets the browser choose its own unicode ranges instead of fetching every subset.
function fontLink(href, ready, google = false) {
  const link = h("link", { rel: "stylesheet", crossorigin: google ? "anonymous" : null, href });
  link.onload = () => ready(true);
  link.onerror = () => { link.remove(); ready(false); };
  document.head.append(link);
  return link;
}

export function loadFont(name) {
  if (asked.get(name)?.retryAt <= Date.now()) forgetFont(name);
  if (!name || asked.has(name)) return asked.get(name) || Promise.resolve(false);
  const family = encodeURIComponent(name);
  const tries = [...(Object.hasOwn(KNOWN, name) ? [KNOWN[name]] : []), ...DEFAULT_AXES];
  const attempt = (i) => new Promise((done) => {
    if (i >= tries.length) return done(false);
    fontLink(`https://fonts.googleapis.com/css2?family=${family.replace(/%20/g, "+")}${tries[i]}&display=swap`, (ok) => done(ok || attempt(i + 1)), true);
  });
  let local;
  const sheet = async () => {
    if (!serverFonts) return attempt(0);
    const url = `/api/fonts?family=${family}`;
    if (await new Promise((done) => { local = fontLink(url, done); })) return true;
    local = null;
    // Link errors hide the status. Check it only on failure so a successful family takes one request.
    const status = await fetch(url, { signal: AbortSignal.timeout(1200) }).then(reply => reply.status, () => 0);
    if (status === 404) { p.retryAt = Date.now() + 600000; return false; }
    const ok = await attempt(0);
    if (!ok) p.retryAt = Date.now() + 10000;
    return ok;
  };
  // The stylesheet only names the files, so ask for the faces too: a canvas draws with whatever is loaded at that moment.
  // Safari's engine can report a stylesheet as loaded before it lists the family, and then finds no face to load.
  const listed = async () => { for (let i = 0; i < 60; i++) { if ((await document.fonts.load(`400 40px "${name}"`).catch(() => [0])).length) return; await new Promise((r) => setTimeout(r, 50)); } };
  const p = sheet().then(async (ok) => {
    if (!ok) return false;
    await listed();
    const loaded = await Promise.allSettled([400, 700].map((w) => document.fonts.load(`${w} 40px "${name}"`)).concat(document.fonts.load(`italic 400 40px "${name}"`)));
    if (local && loaded.some(face => face.status === "rejected")) p.retryAt = Date.now() + 10000;
    return true;
  });
  // An errored FontFace stays errored in a linked sheet. A fresh link lets it load when the file is reachable again.
  p.unlink = () => local?.remove();
  asked.set(name, p); return p;
}
// Every look the words of an element have: its own, and that of each part styled by itself. A canvas needs all their faces.
// Only the marks of a text are a list. An element someone made can have a setting of its own by that name.
export const looks = (e) => [e.p, ...(Array.isArray(e.p.marks) ? e.p.marks : []).map((m) => ({ ...e.p, ...m }))];
// A text that names no typeface is drawn in the one its kind starts with, so that one is loaded too.
export const faces = (e, kind) => Promise.all(looks(e).map(async (p) => {
  const font = p.font || kind?.params?.find((q) => q.id === "font")?.value;
  if (!font) return;
  const loading = loadFont(font);
  if (await loading) await document.fonts.load(`${p.italic ? "italic " : ""}${p.weight || 400} 40px "${font}"`, String(p.text || "a")).catch(() => {
    if (serverFonts && loading.unlink) loading.retryAt ??= Date.now() + 10000;
  });
}));
// Lets the renderer ask again after a failed load, including files that were named but did not arrive.
export function forgetFont(name) { asked.get(name)?.unlink?.(); asked.delete(name); }
// A brand's own typeface, from files kept on this Mac. It answers loadFont by name from then on, before Google is asked.
export function ownFont(name, files = []) {
  const known = files.map((f) => f.src).join(); if (!files.length || asked.get(name)?.known === known) return;
  const p = Promise.allSettled(files.map(async (f) => document.fonts.add(await new FontFace(name, `url("${f.src}")`, { weight: String(f.weight || 400), style: f.style || "normal" }).load()))).then((all) => all.some((r) => r.status === "fulfilled"));
  p.known = known; asked.set(name, p);
}
// Every font as [search box, list]. A panel shows it whole; fontPicker puts it in a popover.
export function fontList(value, choose, own = []) {
  const list = h("div", { class: "fonts" });
  const show = (q) => {
    const all = [...new Set([...own, ...FONTS])].filter((f) => f.toLowerCase().includes(q.toLowerCase())), row = (f) => { loadFont(f); return h("button", { type: "button", class: f === value ? "on" : "", style: { "font-family": `"${f}"` }, onclick: () => { value = f; choose(f); list.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.f === f)); }, "data-f": f }, f); }, mine = all.filter((f) => own.includes(f)), rest = all.filter((f) => !own.includes(f));
    list.replaceChildren(...[mine.length && rest.length ? h("div", { class: "cap", style: { margin: "6px 12px" } }, "In this design") : null, ...mine.map(row), mine.length && rest.length ? h("div", { class: "cap", style: { margin: "14px 12px 6px" } }, "All fonts") : null, ...rest.map(row)].filter(Boolean));
    if (q && !all.some((f) => f.toLowerCase() === q.toLowerCase())) list.append(h("button", { type: "button", style: { "font-size": "14px" }, onclick: async () => { if (await loadFont(q)) choose(q); else toast(`Google Fonts has no “${q}”`); } }, `Use “${q}” from Google Fonts`));
  };
  const box = h("input", { class: "field", type: "search", placeholder: "Search any Google font", "aria-label": "Search fonts", oninput: () => show(box.value.trim()) });
  show(""); return [h("label", { class: "look" }, icon("find"), box), list];
}
export function fontPicker(anchor, value, choose, own = []) {
  const [box, list] = fontList(value, (f) => { closePops(); choose(f); }, own); list.style.cssText = "max-height:340px;overflow:auto;margin-top:8px";
  pop(anchor, h("div", { style: { width: "260px" } }, box, list), { side: "right" }); box.querySelector("input").focus();
}

// Colour: the design's own colours, the library's, a hex field and the system picker. `change(value, done)`.
// Colour as hue (0-360), saturation and brightness (0-1), which is how the field below lays it out.
const toHsv = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), v = Math.max(r, g, b), d = v - Math.min(r, g, b); return [d ? ((v === r ? (g - b) / d : v === g ? 2 + (b - r) / d : 4 + (r - g) / d) * 60 + 360) % 360 : 0, v ? d / v : 0, v]; };
const two = (n) => Math.round(n * 255).toString(16).padStart(2, "0"), toHex = (h, s, v) => "#" + [5, 3, 1].map((n) => { const k = (n + h / 60) % 6; return two(v - v * s * Math.max(0, Math.min(k, 4 - k, 1))); }).join("");
// Every colour, by dragging: a field for saturation and brightness, a strip for hue, a strip for opacity.
const PLAIN = ["#000000", "#4A4D57", "#7C808C", "#B4B8C2", "#E4E6EB", "#FFFFFF", "#E5322D", "#F2665B", "#F58AB4", "#C86DD7", "#8A4FFF", "#4B2BD6", "#0E8A7B", "#19B5C9", "#4CB8F5", "#2F7BF6", "#1F47D8", "#0E1F7A", "#1F9D4D", "#6CC24A", "#C7E86B", "#FFDE59", "#FFB13D", "#FF7A1A"];
export function colorPicker(anchor, value, change, options = {}) { return pop(anchor, h("div", { style: { width: "250px" } }, colourBox(value, change, options)), { side: options.side || "right" }); }
export function colourBox(value, change, { design = [], library = [], brand = [], none = true, wide = false } = {}) {
  let now = value, [hue, sat, val] = toHsv(/^#[0-9a-f]{6}/i.test(value) ? value : "#808080"), op = /^#[0-9a-f]{8}$/i.test(value) ? parseInt(value.slice(7), 16) / 255 : 1;
  const show = () => { field.style.setProperty("--hue", `hsl(${hue} 100% 50%)`); field.dot.style.left = `${sat * 100}%`; field.dot.style.top = `${(1 - val) * 100}%`; field.dot.style.background = toHex(hue, sat, val); hues.dot.style.left = `${hue / 3.6}%`; fade.dot.style.left = `${op * 100}%`; fade.style.setProperty("--c", toHex(hue, sat, val)); if (document.activeElement !== hex) hex.value = now; };
  const put = (done) => { now = toHex(hue, sat, val) + (op < 0.998 ? two(op) : ""); show(); change(now, done); };
  const set = (v) => { now = v; if (/^#[0-9a-f]{6}/i.test(v)) { [hue, sat, val] = toHsv(v); op = v.length === 9 ? parseInt(v.slice(7), 16) / 255 : 1; } hex.value = v; show(); change(v, true); };
  const pad = (name, label, move, key) => {
    const dot = h("i"), n = h("div", { class: name, role: "slider", tabindex: 0, "aria-label": label, onpointerdown: (e) => { n.setPointerCapture(e.pointerId); const at = (m, done) => { const b = n.getBoundingClientRect(); move(Math.min(1, Math.max(0, (m.clientX - b.left) / b.width)), Math.min(1, Math.max(0, (m.clientY - b.top) / b.height))); put(done); }; at(e, false); n.onpointermove = (m) => at(m, false); n.onpointerup = (m) => { n.onpointermove = n.onpointerup = null; at(m, true); }; }, onkeydown: (e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (d) { e.preventDefault(); key(d[0] * (e.shiftKey ? 0.1 : 0.01), d[1] * (e.shiftKey ? 0.1 : 0.01)); put(true); } } }, dot); n.dot = dot; return n;
  };
  const lim = (n) => Math.min(1, Math.max(0, n));
  const field = pad("hsv", "Saturation and brightness", (x, y) => { sat = x; val = 1 - y; }, (x, y) => { sat = lim(sat + x); val = lim(val - y); }), hues = pad("strip hue", "Hue", (x) => { hue = Math.min(359.9, x * 360); }, (x, y) => { hue = (hue + (x + y) * 360 + 360) % 360; }), fade = pad("strip fade", "Opacity", (x) => { op = x; }, (x, y) => { op = lim(op + x + y); });
  const hex = h("input", { class: "field mono grow", value, "aria-label": "Colour value", onchange: () => { const v = hex.value.trim(), t = /^#?[0-9a-f]{3,8}$/i.test(v) ? "#" + v.replace("#", "") : v; if (t === "none" || CSS.supports("color", t)) set(t.length === 4 ? "#" + [...t.slice(1)].map((c) => c + c).join("") : t); else hex.value = now; } });
  const drop = "EyeDropper" in window && iconBtn("dropper", "Pick from the screen", async () => { try { set((await new EyeDropper().open()).sRGBHex); } catch { /* closed without picking */ } });
  const chips = (title, list) => list.length > 0 && h("section", { class: "sec" }, h("h3", {}, title), h("div", { class: "swatches" }, list.map((c) => swatch(c.value || c, () => set(c.value || c), c.name))));
  const pick = h("div", {}, field, hues, fade, h("div", { class: "row", style: { "margin-top": "12px" } }, hex, drop, none && swatch("none", () => set("none")))), used = chips("Colours in this design", design), kits = brand.map((b) => chips(b.name, b.colours));
  // A panel starts with the colours already in use, as most picks are one of those. A popover starts with the field.
  const box = h("div", {}, wide ? [used, kits, h("section", { class: "sec" }, h("h3", {}, "Any colour"), pick), chips("Default colours", PLAIN), chips("Library", library)] : [pick, kits, used, chips("Library", library)]); show(); return box;
}
export const swatch = (c, onclick, label) => h("button", { type: "button", class: `swatch${c === "none" ? " none" : ""}`, style: { "--c": c }, title: label || c, "aria-label": label || (c === "none" ? "No colour" : `Colour ${c}`), onclick });

// A number field that also changes by dragging its label sideways.
export function number(value, set, { min = -1e5, max = 1e5, step = 1, label } = {}) {
  const fix = (v) => Math.min(max, Math.max(min, Math.round(v / step) * step)), show = (v) => (Number.isFinite(v) ? String(Math.round(v * 1000) / 1000) : "");
  const n = h("input", { class: "num", value: show(value), inputmode: "decimal", placeholder: "–", "aria-label": label, onchange: () => { const v = parseFloat(n.value); if (Number.isFinite(v)) set(fix(v), true); else n.value = show(value); }, onkeydown: (e) => { if (e.key === "Enter") n.blur(); const d = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0; if (d) { e.preventDefault(); const v = fix((parseFloat(n.value) || 0) + d * step * (e.shiftKey ? 10 : 1)); n.value = show(v); set(v, true); } } });
  n.sync = (v) => { value = v; if (document.activeElement !== n) n.value = show(v); };
  return n;
}
export function scrub(node, get, set, step = 1) {
  node.style.cursor = "ew-resize"; node.style.touchAction = "none";
  node.addEventListener("pointerdown", (e) => { const x = e.clientX, v = get(); node.setPointerCapture(e.pointerId); const move = (m) => set(v + Math.round((m.clientX - x) / 2) * step, false); node.addEventListener("pointermove", move); node.addEventListener("pointerup", () => { node.removeEventListener("pointermove", move); set(get(), true); }, { once: true }); });
}
export const segmented = (options, value, set) => {
  const n = h("div", { class: "seg", role: "group" }); n.sync = (v) => n.childNodes.forEach((b) => b.setAttribute("aria-pressed", b.dataset.v === String(v)));
  n.append(...options.map((o) => { const [v, label, ic] = Array.isArray(o) ? o : [o, o[0].toUpperCase() + o.slice(1)]; return h("button", { type: "button", "data-v": v, title: label, "aria-label": label, onclick: () => set(v, true) }, ic ? icon(ic) : label); })); n.sync(value); return n;
};

// One tweak control for a param. `set(value, done)`: done is false while a drag is under way. `env` supplies the colours,
// fonts and pictures to offer. The node's sync(value) shows a value changed elsewhere, by undo or by an agent.
export function control(p, value, set, env) {
  const id = `c${Math.random().toString(36).slice(2, 8)}`, label = h("label", { for: id }, p.label || p.id), box = h("div", { class: "ctl" }, label); let sync, now = value ?? p.value;
  const put = (v, done) => { now = v; set(v, done); };
  if (p.type === "range") {
    const min = p.min ?? 0, max = p.max ?? 100, step = p.step ?? 1, fill = (v) => slider.style.setProperty("--v", `${(100 * (v - min)) / (max - min || 1)}%`);
    const slider = h("input", { id, type: "range", min, max, step, value: now, class: "full", oninput: () => { fill(slider.value); num.sync(+slider.value); put(+slider.value, false); }, onchange: () => put(+slider.value, true) });
    const num = number(now, (v, done) => { slider.value = v; fill(v); put(v, done); }, { step, label: p.label }); fill(now); box.append(num, slider); slider.value = now;
    sync = (v) => { slider.value = v; fill(v); num.sync(v); };
  } else if (p.type === "color") {
    const s = swatch(now, () => colorPicker(s, now, (v, done) => { sync(v); put(v, done); }, env.colors()), p.label); s.id = id; box.append(s);
    sync = (v) => { s.className = `swatch${v === "none" ? " none" : ""}`; s.style.setProperty("--c", v); };
  } else if (p.type === "toggle") {
    const t = h("button", { id, type: "button", class: "switch", role: "switch", onclick: () => { put(!now, true); sync(now); } }); sync = (v) => t.setAttribute("aria-checked", !!v); sync(now); box.append(t);
  } else if (p.type === "select") {
    if ((p.options || []).length <= 4) { const s = segmented(p.options, now, (v) => { put(v, true); s.sync(v); }); s.classList.add("full"); sync = s.sync; box.append(s); }
    else { const s = h("select", { id, class: "field", style: { width: "130px" }, onchange: () => put(s.value, true) }, p.options.map((o) => h("option", { value: o }, o))); s.value = now; sync = (v) => (s.value = v); box.append(s); }
  } else if (p.type === "font") {
    const b = h("button", { id, type: "button", class: "btn line cut", style: { "max-width": "170px", "font-family": `"${now}"` }, onclick: () => fontPicker(b, now, (f) => { sync(f); put(f, true); }, env.fonts()) }, now); sync = (v) => { b.textContent = v; b.style.fontFamily = `"${v}"`; }; box.append(b);
  } else if (p.type === "image") {
    const b = h("button", { id, type: "button", class: "btn line", onclick: () => env.pickImage(b, (src) => put(src, true)) }, now ? "Change" : "Choose"); sync = () => {}; box.append(b);
  } else {
    const t = h("textarea", { id, class: "field full", rows: 2, value: now, oninput: () => put(t.value, false), onchange: () => put(t.value, true) }); sync = (v) => { if (document.activeElement !== t) t.value = v; }; box.append(t);
  }
  box.sync = (v) => { now = v; sync(v); };
  return box;
}
