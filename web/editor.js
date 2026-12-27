// Starts the editor and holds `app`: what is selected, which page is open, and what every button, shortcut and menu does.
// index.html loads this file. canvas.js draws and drags, panels.js shows the rail, the panel and the bar over the page,
// doc.js keeps the design and its history, engine.js draws elements, connect.js is the way to an agent. All changes, by anyone, are doc.apply(ops).
// In the Mac app, live.js keeps the design with the server and every other window. On claude.ai, store.js saves it.
import { createDoc, freeIds, uid } from "./doc.js";
import { createEngine } from "./engine.js";
import { boundsOf, align, distribute } from "./snap.js";
import { openStore } from "./store.js";
import { openLive } from "./live.js";
import { shell, tell, inApp, host, travel } from "./shell.js";
import { KINDS } from "./kinds.js";
import { sample } from "./sample.js";
import { createCanvas } from "./canvas.js";
import { createPanels, OVER } from "./panels.js";
import { createLink, reference, whose } from "./connect.js";
import { styleOf, wearStyle } from "./wear.js";
import { STYLE_KEYS, strip as plain } from "./words.js";
import { clean, exportFile } from "./export.js";
import { h, icon, iconBtn, menu, pop, closePops, popOpen, toast, untoast, segmented, ownFont, looks, faces, useServerFonts } from "./ui.js";
import { cutPlace } from "./crop.js";
import { bring, colours, fonts, applyPalette, applyStyles } from "./brand.js";
import { measure, roomy, SIZES } from "./things.js";

const $ = (id) => document.getElementById(id), frame = $("app"), hears = {};
const cutting = new Set(); // The pictures whose background is being removed.
let seq = 0, clip = null, waiting = false, status = "";
// A room can be sent Home while opening, while drawing, or while the server is reconnecting.
const lifetime = host && new AbortController();
let closing = false, gone = false, ready = false, openError = false, lost = null;
const app = {
  sel: new Set(), pageId: null, inGroup: null, talk: [], thread: null, link: null, held: false, uid,
  back: "", library: [], onPage: false, strip: null, brand: null, brandId: null, brandLost: false, brands: [], isBrand: false, tried: null,
  on: (name, f) => (hears[name] ||= []).push(f), fire: (name, x) => (hears[name] || []).forEach((f) => f(x)),
  get design() { return app.doc.state; }, get page() { return app.design.pages.find((p) => p.id === app.pageId) || app.design.pages[0]; },
  find: (id) => app.page.els.find((e) => e.id === id) || null, els: () => app.page.els.filter((e) => app.sel.has(e.id)), nameOf: (els) => (els.length === 1 ? els[0].name : `${els.length} things`),

  // Changes. A drag or a slider passes `merge`, and everything until the next gesture() joins one undo step.
  gesture: () => seq++,
  apply(ops, label = "", merge = null) { if (closing || gone) return []; const r = app.doc.apply(ops, { by: "you", label, merge: merge && `${merge}#${seq}` }), bad = r.find((x) => !x.ok); if (bad) toast(bad.error === "locked by the person" ? "That is locked" : bad.error); return r; },
  // A text box is as tall as its words, except when the words are set to fit the box.
  fitText(id, merge = "fit") { const e = app.find(id); if (!e || e.kind !== "text" || e.p.fit || e.lock) return; const go = () => { if (closing || gone) return; const q = app.find(id); if (!q) return; const t = app.engine.textHeight(q); if (Math.abs(t - q.h) > 0.5) app.doc.apply([{ op: "set", id, set: { h: t } }], { by: "you", label: "Fit text", merge: `${merge}#${seq}` }); }; go(); const q = app.find(id); if (q) app.face(q).then(go); },
  // A style for the words chosen on the page, or for whole text boxes. Alignment, spacing and the like always go to the box. A whole box drops what its parts said about that style,
  // except that a new size scales theirs with it.
  setText(k, v, label, merge) {
    const part = app.canvas.typing.part(), t = app.els().filter((q) => q.kind === "text"), mine = STYLE_KEYS.includes(k); if (!t.length) return;
    app.apply(part && mine ? [{ op: "text.mark", id: part.id, from: part.from, to: part.to, set: { [k]: v } }] : t.map((q) => ({ op: "set", id: q.id, set: { [`p.${k}`]: v, ...(mine && q.p.marks?.length ? { "p.marks": k === "size" ? q.p.marks.map((m) => (m.size ? { ...m, size: (m.size * v) / q.p.size } : m)) : plain(q.p.marks, [k]) } : {}) } })), label, merge);
    t.forEach((q) => app.fitText(q.id, merge));
  },
  // Resolves when the element's own typeface is ready, since a canvas draws with whatever is loaded at that moment.
  face: (e, kind = app.design.kinds[e.kind]) => faces(e, kind),
  async paint(page, k) { await Promise.all(page.els.map((e) => app.face(e))); return app.engine.exportPage(page, app.design.kinds, k); },
  select(ids) { const next = new Set(ids); if (next.size === app.sel.size && [...next].every((i) => app.sel.has(i))) return; app.sel = next; if (next.size) app.onPage = false; if (app.canvas.typing.id && !next.has(app.canvas.typing.id)) app.canvas.endEdit(); app.canvas.overlay(); app.panels.follow(); if (frame.dataset.panel === "library") app.panels.draw(); },
  goPage(id) { if (id === app.pageId && app.page.id === id) return; app.canvas.endEdit(); app.pageId = id; app.sel = new Set(); app.inGroup = null; app.canvas.view.fitted = true; app.canvas.sync(); app.canvas.fit(); app.panels.pages(); app.panels.draw(); app.panels.follow(true); header(); },

  // Adding things. A new element takes the page's own ink, since a dark default would vanish on a dark page.
  ink() { const bg = app.page.bg.toLowerCase(), used = [...app.colorUses(app.page.els).entries()].filter(([c]) => c.toLowerCase() !== bg && c !== "none").sort((a, b) => b[1].length - a[1].length)[0]?.[0]; if (used) return used; const v = parseInt(bg.slice(1, 7), 16) || 0; return (v >> 16) * 0.3 + ((v >> 8) & 255) * 0.59 + (v & 255) * 0.11 > 128 ? "#1B1A17" : "#F3E9D2"; },
  put(els, at, label) { const pg = app.page, b = boundsOf(els), c = at || { x: pg.w / 2, y: pg.h / 2 }, dx = c.x - b.x - b.w / 2, dy = c.y - b.y - b.h / 2; const r = app.apply(els.map((e) => ({ op: "add", page: pg.id, el: { ...e, x: e.x + dx, y: e.y + dy } })), label); app.select(r.filter((x) => x.ok).map((x) => x.id)); $("stage").focus({ preventScroll: true }); return r; },
  addKind(id, at, p = {}) {
    const k = app.design.kinds[id], pg = app.page, s = Math.min(pg.w, pg.h), ink = app.ink(), set = Object.fromEntries(k.params.filter((q) => q.type === "color" && ["#1B1A17", "#F3E9D2"].includes(q.value)).map((q) => [q.id, ink]));
    const [w, t] = id === "line" ? [s * 0.5, 40] : id === "text" ? [s * 0.7, 120] : ["tide", "contours", "points", "fade"].includes(id) ? [s * 0.7, s * 0.7] : [s * 0.4, s * 0.4];
    app.put([{ id: uid("el"), kind: id, name: p.shape ? p.shape[0].toUpperCase() + p.shape.slice(1) : k.name, x: 0, y: 0, w, h: t, p: { ...set, ...p } }], at, `Add ${k.name}`);
  },
  // Dropped text gets a box a little wider than its words, so that the words land where they were let go.
  addText(p, at, w) { const id = uid("el"), g = document.createElement("canvas").getContext("2d"); g.font = `${p.italic ? "italic " : ""}${p.weight || 400} ${p.size}px "${p.font}", sans-serif`; const long = g.measureText(p.upper ? p.text.toUpperCase() : p.text).width + p.text.length * p.size * Math.max(0, p.track || 0); app.put([{ id, kind: "text", name: "Text", x: 0, y: 0, w: w || (at ? Math.min(app.page.w * 0.76, Math.ceil(long * 1.25 + 4)) : app.page.w * 0.76), h: p.size * 1.1, p: { color: app.ink(), ...p } }], at, "Add text"); app.fitText(id); app.canvas.edit(id, true); },
  // A picture dropped on a picture takes its place and keeps the frame, unless that one covers the page as a background does.
  addImage(d, at) {
    const old = at && app.canvas.under(at); if (old?.kind === "image" && !old.lock && old.w * old.h < app.page.w * app.page.h * 0.8) { const was = Object.fromEntries(["src", "fit", "zoom", "px", "py"].map((k) => [`p.${k}`, old.p[k]]).filter(([, v]) => v != null)); app.replaceImage(old.id, d.src); return toast("Picture replaced", ["Add it as a new one", () => { if (app.find(old.id)) app.apply([{ op: "set", id: old.id, set: was }], "Put the picture back"); app.addImage(d); }]); }
    app.placeImage(d, at);
  },
  replaceImage(id, src) { app.apply([{ op: "set", id, set: { "p.src": src, "p.fit": "cover", "p.zoom": 1, "p.px": 0.5, "p.py": 0.5 } }], "Replace picture"); app.select([id]); },
  // The picture keeps its place while the background goes. Somebody may have changed or removed it meanwhile, so it is looked up again.
  get cuts() { return app.store?.where === "server"; },
  async removeBackground(id) {
    const src = app.find(id)?.p.src; if (!src || cutting.has(id)) return; cutting.add(id); toast("Removing the background", null, 30000);
    try {
      const cut = await app.store.cutOut(src), e = app.find(id); if (!e || e.p.src !== src) return untoast();
      const f = e.fx.find((q) => q.kind === "flip" && q.on), flips = f ? [(f.p.across ?? true) ? -1 : 1, f.p.down ? -1 : 1] : [1, 1];
      app.apply([{ op: "set", id, set: { "p.src": cut.src, ...cutPlace(e, cut.from, cut.crop, flips) } }], "Remove background"); toast("The background is gone", ["Undo", () => app.doc.undo()]);
    } catch (e) { toast(e.message); } finally { cutting.delete(id); }
  },
  placeImage(d, at) { const k = Math.min(1, (app.page.w * 0.7) / d.w, (app.page.h * 0.7) / d.h); app.put([{ id: uid("el"), kind: "image", name: d.name || "Picture", x: 0, y: 0, w: d.w * k, h: d.h * k, p: { src: d.src } }], at, "Add picture"); },
  addFx(kind, at) { const hit = at && [...app.page.els].reverse().find((e) => at.x > e.x && at.x < e.x + e.w && at.y > e.y && at.y < e.y + e.h), ids = hit ? [hit.id] : [...app.sel]; if (!ids.length) return toast("Select something first, or drag the effect onto it"); app.apply(ids.map((id) => ({ op: "fx.add", id, fx: { id: uid("fx"), kind, on: true, p: {} } })), `Add ${app.design.kinds[kind].name}`); app.select(ids); app.panel("effects", true); },
  addItem(i, at) { const d = i.data; if (i.type === "kind") app.design.kinds[d.kind]?.type === "effect" ? app.addFx(d.kind, at) : app.addKind(d.kind, at); else if (i.type === "image") app.addImage(d, at); else if (i.type === "group") app.put(app.fresh(d.els), at, `Add ${i.name}`); else if (i.type === "font") { const t = app.els().filter((e) => e.kind === "text"); t.length ? (app.apply([{ op: "set", ids: t.map((e) => e.id), set: { "p.font": d.value } }], "Font"), t.forEach((e) => app.fitText(e.id))) : app.addText({ text: i.name, font: d.value, size: 110 }, at); } else if (i.type === "color") { const key = (e) => app.design.kinds[e.kind].params.find((p) => p.type === "color")?.id; app.sel.size ? app.apply(app.els().filter(key).map((e) => ({ op: "set", id: e.id, set: { [`p.${key(e)}`]: d.value } })), "Colour") : app.apply([{ op: "page.set", id: app.page.id, set: { bg: d.value } }], "Page colour"); } else if (i.type === "page") { const id = uid("page"); app.apply([{ op: "page.add", page: { ...structuredClone(d.page), id, els: app.fresh(d.page.els) } }], `Add ${i.name}`); app.goPage(id); } },
  // Copies with new ids, keeping groups together under new group ids.
  fresh(els) { const g = {}; return structuredClone(els).map((e) => ({ ...e, id: uid("el"), lock: false, group: e.group ? (g[e.group] ||= uid("group")) : null, fx: e.fx.map((f) => ({ ...f, id: uid("fx") })) })); },

  duplicate(by = 24, merge = null) { const step = typeof by === "number" ? by : 24, els = app.fresh(app.els()); if (!els.length) return; const r = app.apply(els.map((e) => ({ op: "add", page: app.page.id, el: { ...e, x: e.x + step, y: e.y + step } })), "Duplicate", merge); app.select(r.map((x) => x.id)); },
  remove() { const ids = [...app.sel]; if (ids.length) { app.apply([{ op: "remove", ids }], `Delete ${app.nameOf(app.els())}`); app.select([]); } },
  copy() { if (app.sel.size) clip = structuredClone(app.els()); }, paste(at) { if (clip) { const els = app.fresh(clip), b = boundsOf(els); app.put(els, at?.x != null ? at : { x: b.x + b.w / 2 + 24, y: b.y + b.h / 2 + 24 }, "Paste"); } },
  order: (to) => app.sel.size && app.apply([{ op: "order", ids: [...app.sel], to }], { front: "Bring to front", back: "Send to back", forward: "Bring forward", backward: "Send backward" }[to]),
  // Copy style: what an element looks like, given to others. flip and adjust are effects, so they stack, tune and undo as effects do.
  copyStyle() { const e = app.els()[0]; if (!e) return; app.style = styleOf(e, app.design.kinds); toast(`Style of ${e.name} copied. ⌥⌘V gives it to a selection.`); },
  brush() { app.copyStyle(); if (app.style) { app.canvas.place("style"); toast("Click what should get this style"); } },
  wear(ids = [...app.sel]) { const s = ids.map(app.find).filter((e) => e && !e.lock); if (!app.style || !s.length) return; app.gesture(); app.apply(s.map((e) => ({ op: "set", id: e.id, set: wearStyle(app.style, e, app.design.kinds, uid) })), "Paste style"); s.forEach((e) => app.fitText(e.id)); app.gesture(); },
  flip(way) {
    app.gesture(); app.apply(app.els().filter((e) => !e.lock).flatMap((e) => {
      const f = e.fx.find((q) => q.kind === "flip"), now = { across: !!f?.on && (f.p.across ?? true), down: !!f?.on && !!f.p.down }; now[way] = !now[way];
      if (!f) return [{ op: "fx.add", id: e.id, fx: { id: uid("fx"), kind: "flip", on: true, p: now } }]; if (!now.across && !now.down) return [{ op: "fx.remove", id: e.id, fx: f.id }];
      return [{ op: "set", id: e.id, set: { [`fx.${f.id}.on`]: true, [`fx.${f.id}.p.across`]: now.across, [`fx.${f.id}.p.down`]: now.down } }];
    }), "Flip"); app.gesture();
  },
  adjust() { const s = app.els().filter((e) => !e.lock && !e.fx.some((f) => f.kind === "adjust")); if (s.length) app.apply(s.map((e) => ({ op: "fx.add", id: e.id, fx: { id: uid("fx"), kind: "adjust", on: true, p: {} } })), "Adjust"); app.panel("effects", true); },
  toggleLock() { const on = !app.els().some((e) => e.lock); app.apply([{ op: "set", ids: [...app.sel], set: { lock: on } }], on ? "Lock" : "Unlock"); },
  toggleGroup() { const s = app.els(), g = s[0]?.group; if (g && s.every((e) => e.group === g)) app.apply([{ op: "ungroup", group: g }], "Ungroup"); else if (s.length > 1) app.apply([{ op: "group", ids: s.map((e) => e.id), group: uid("group") }], "Group"); },
  align(how) { app.apply(align(app.els(), how, app.page).map(({ id, x, y }) => ({ op: "set", id, set: { x, y } })), "Line up"); }, spread(axis) { app.apply(distribute(app.els(), axis).map(({ id, x, y }) => ({ op: "set", id, set: { x, y } })), "Space out"); },
  saveItem(item, folder) { let f = folder || app.design.folders[0]?.id; const ops = []; if (!f) { f = uid("folder"); ops.push({ op: "folder.add", folder: { id: f, name: "My things", items: [] } }); } app.apply([...ops, { op: "item.add", folder: f, item: { id: uid("item"), ...structuredClone(item) } }], `Save ${item.name}`); toast(`Saved to ${app.design.folders.find((q) => q.id === f).name}`); },
  saveSelection() { const els = app.els(); if (!els.length) return; const b = boundsOf(els), item = { type: "group", name: app.nameOf(els) === `${els.length} things` ? "Group" : els[0].name, data: { w: b.w, h: b.h, els: els.map((e) => ({ ...e, x: e.x - b.x, y: e.y - b.y })) } }; const f = app.design.folders; f.length > 1 ? menu($("quick") || $("tools"), f.map((d) => [d.name, "folder", () => app.saveItem(item, d.id)])) : app.saveItem(item); },
  // Pages. A new one follows the page that is open, in its size and colour.
  newPage(name, w, t) { const id = uid("page"); app.apply([{ op: "page.add", page: { id, name, w, h: t, bg: app.page.bg, els: [] }, at: app.design.pages.indexOf(app.page) + 1 }], "Add a page"); app.goPage(id); return id; },
  addPage: () => app.newPage(`Page ${app.design.pages.length + 1}`, app.page.w, app.page.h),
  dropPage(id) { const p = app.design.pages.find((q) => q.id === id); app.apply([{ op: "page.remove", id }], `Delete ${p.name}`); toast(`${p.name} is deleted`, ["Undo", () => app.doc.undo()]); },
  pageKinds: () => SIZES.map(([n, w, t]) => [`${n}, ${w} by ${t}`, "page", () => app.newPage(n, w, t)]),
  pageMenu(p) { const i = app.design.pages.indexOf(p), n = app.design.pages.length, to = (at) => () => app.apply([{ op: "page.order", id: p.id, to: at }], "Move page"); return [["Copy", "copy", () => app.copyPage(p.id)], ["Move left", "prev", i > 0 && to(i - 1)], ["Move right", "next", i < n - 1 && to(i + 1)], "-", ["Delete", "trash", n > 1 && (() => app.dropPage(p.id))]]; },
  // The page, or every page, in another size. Everything on it is scaled and placed for the new shape as one step.
  resize(w, t, { all, copy }) { const list = all ? app.design.pages : [app.page]; app.doc.begin({ by: "you", label: `Resize to ${w} by ${t}` }); let first = null; for (const p of list) { const id = copy ? app.copyPage(p.id) : p.id; first ||= id; app.apply([{ op: "page.fit", id, w, h: t }], "Resize"); } app.doc.end(); app.goPage(first); app.canvas.sync(); app.canvas.fit(); },

  // Templates: pages to start from. The ones kept here live with the server, so every design can use them.
  async loadTemplates() { if (app.store.where !== "server") return; const r = await fetch("/api/templates").catch(() => null); if (r?.ok) { app.library = await r.json(); if (frame.dataset.panel === "templates") app.panels.draw(); } },
  useTemplate(t) {
    const got = bring({ id: uid("item"), type: "page", name: t.name, data: { page: t.page } }, { kinds: { ...KINDS, ...t.kinds } }, app.design), p = got.item.data.page, fill = !app.page.els.length, id = fill ? app.page.id : uid("page"), els = app.fresh(p.els);
    app.doc.begin({ by: "you", label: `Use ${t.name}` }); if (got.ops.length) app.apply(got.ops); app.apply(fill ? [{ op: "page.set", id, set: { w: p.w, h: p.h, bg: p.bg } }, ...els.map((el) => ({ op: "add", page: id, el }))] : [{ op: "page.add", page: { id, name: t.name, w: p.w, h: p.h, bg: p.bg, els }, at: app.design.pages.indexOf(app.page) + 1 }]); app.doc.end();
    if (fill) { app.canvas.sync(); app.canvas.fit(); } else app.goPage(id);
  },
  async keepTemplate() {
    if (!app.page.els.length) return toast("The page is empty"); const used = new Set(app.page.els.flatMap((e) => [e.kind, ...e.fx.map((f) => f.kind)])), kinds = Object.fromEntries(Object.entries(app.design.kinds).filter(([id, k]) => used.has(id) && k.by !== "machine")), name = app.design.pages.length > 1 ? app.page.name : app.design.name;
    if (app.store.where !== "server") return app.saveItem({ type: "page", name, data: { page: app.page } }); const r = await fetch("/api/templates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, page: app.page, kinds }) }).catch(() => null); if (!r?.ok) return toast("The template could not be kept"); await app.loadTemplates(); app.panel("templates", true); toast(`${name} is in your templates`);
  },
  async dropTemplate(t) { const r = await fetch(`/api/templates/${t.id}`, { method: "DELETE" }).catch(() => null); if (!r?.ok) return toast("The template could not be deleted"); app.loadTemplates(); toast(`${t.name} is deleted`, ["Undo", async () => { await fetch(`/api/removed/${t.id}/restore`, { method: "POST" }).catch(() => null); app.loadTemplates(); }]); },
  copyPage(from) { const p = app.design.pages.find((q) => q.id === from), id = uid("page"); app.apply([{ op: "page.add", page: { ...p, id, name: `${p.name} copy`, els: app.fresh(p.els).map((e, i) => ({ ...e, lock: p.els[i].lock })) }, at: app.design.pages.indexOf(p) + 1 }], `Copy ${p.name}`); app.goPage(id); return id; },

  // Colours and fonts in use, so one click can change a colour everywhere it appears.
  colorUses(els, page = false) { const m = new Map(), add = (c, id, key, part) => c && c !== "none" && (m.get(c) || m.set(c, []).get(c)).push({ id, key, part }); if (page) add(app.page.bg, null, "bg"); for (const e of els) { for (const p of app.design.kinds[e.kind].params) if (p.type === "color") add(e.p[p.id] ?? p.value, e.id, `p.${p.id}`); for (const { from, to, color } of Array.isArray(e.p.marks) ? e.p.marks : []) add(color, e.id, null, { from, to }); for (const f of e.fx) for (const p of app.design.kinds[f.kind].params) if (p.type === "color") add(f.p[p.id] ?? p.value, e.id, `fx.${f.id}.p.${p.id}`); } return m; },
  recolor(uses, v, done) { if (uses[0]?.words) { app.setText("color", v, "Change colour", "recolor"); if (done) app.gesture(); return; } app.apply(uses.map((u) => (u.part ? { op: "text.mark", id: u.id, ...u.part, set: { color: v } } : u.id ? { op: "set", id: u.id, set: { [u.key]: v } } : { op: "page.set", id: app.page.id, set: { bg: v } })), "Change colour", "recolor"); if (done) app.gesture(); },
  colors: () => ({ design: [...new Set(app.design.pages.flatMap((p) => [p.bg, ...app.colorUses(p.els).keys()]))].slice(0, 18), library: app.design.folders.flatMap((f) => f.items).filter((i) => i.type === "color").map((i) => i.data.value), brand: app.brand ? colours(app.brand.design) : [] }),
  fonts: () => [...new Set((app.brand ? fonts(app.brand.design).map((f) => f.name) : []).concat(app.design.pages.flatMap((p) => p.els).flatMap((e) => looks(e).map((p) => p.font)).concat(app.design.folders.flatMap((f) => f.items).filter((i) => i.type === "font").map((i) => i.data.value)).filter(Boolean)))],

  // The brand. It is a document of its own on the same server, so what is added here shows on the brand's page and in every
  // other window at once. A thing taken from it brings the element types it is drawn with into this design.
  async loadBrands() { const r = await fetch("/api/brands").catch(() => null); if (r?.ok) { app.brands = await r.json(); if (frame.dataset.panel === "brand") app.panels.draw(); } },
  async useBrand(id) {
    app.gesture(); app.apply([{ op: "design.set", set: { brand: id } }], id ? "Choose a brand" : "No brand", "brand"); await followBrand(); if (!app.brand) return;
    const ops = app.brand.design.folders.flatMap((f) => f.items).filter((i) => i.type === "kind").flatMap((i) => bring(i, app.brand.design, app.design).ops); if (ops.length) app.apply(ops, "Choose a brand", "brand");
  },
  async newBrand(name) { const r = await fetch("/api/brands", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) }).catch(() => null); if (!r?.ok) return toast("The brand could not be made"); const { id } = await r.json(); await app.loadBrands(); await app.useBrand(id); },
  async openBrandPage(item) { await Promise.race([app.store.flush().catch(() => {}), new Promise((r) => setTimeout(r, 700))]); travel(`/brand?id=${app.design.brand}&from=${app.store.id}${item ? `#${item}` : ""}`); },
  brandEdit(ops, said) { const r = app.brand.doc.apply(ops, { by: "you", label: said }), bad = r.find((x) => !x.ok); toast(bad ? bad.error : said, bad ? null : ["Undo", () => app.brand?.doc.undo()]); },
  addToBrand(type, name, data, folder) { const b = app.brand.design, home = { color: "colours", style: "type", font: "type", image: "pictures", kind: "graphics", group: "graphics", page: "templates", note: "guidelines" }[type], f = folder || b.folders.find((q) => q.id === home) || b.folders[0], ops = f ? [] : [{ op: "folder.add", folder: { id: "things", name: "Things", items: [] } }], got = bring({ id: uid("item"), type, name, data: structuredClone(data) }, app.design, b); app.brandEdit([...ops, ...got.ops, { op: "item.add", folder: f?.id || "things", item: got.item }], `${name} is in ${b.name}`); },
  // What can go into the brand from here: the selection first, then what the page offers.
  brandAdds(f) {
    const s = app.els(), one = s.length === 1 && s[0], b = boundsOf(s), have = new Set(app.brand.design.folders.flatMap((q) => q.items).filter((i) => i.type === "color").map((i) => i.data.value.toLowerCase())), used = [...app.colorUses(s.length ? s : app.page.els, !s.length).keys()].filter((c) => !have.has(c.toLowerCase()));
    return [one?.kind === "text" && ["The style of this text", "text", () => { const { font, size, weight, lead, track, upper, italic, color } = one.p; app.addToBrand("style", one.name === "Text" ? font : one.name, { font, size, weight, lead, track, upper, italic, color }, f); }], one?.kind === "image" && ["This picture", "uploads", () => app.addToBrand("image", one.name, { src: one.p.src, w: one.w, h: one.h }, f)],
      s.length > 0 && one?.kind !== "image" && [s.length > 1 ? "These things, as one" : "This element", "elements", () => app.addToBrand("group", s.length > 1 ? "Group" : one.name, { w: b.w, h: b.h, els: s.map((e) => ({ ...e, x: e.x - b.x, y: e.y - b.y })) }, f)], ...used.slice(0, 6).map((c) => [`The colour ${c}`, "plus", () => app.addToBrand("color", c, { value: c }, f)]), !s.length && ["This page, as a template", "page", () => app.addToBrand("page", app.page.name, { page: app.page }, f)], "-", ["Anything else", "brand", () => app.openBrandPage()]];
  },
  async addBrandItem(i, at, words = false) {
    if (["note", "file"].includes(i.type) && !/^image\//.test(i.data.mime || "")) return app.openBrandPage(i.id); const { ops, item } = bring(i, app.brand.design, app.design), d = { ...item.data }, texts = words || at ? [] : app.els().filter((e) => e.kind === "text");
    if ((i.type === "image" || i.type === "file") && !d.w) { const m = new Image(); m.src = d.src; await m.decode().catch(() => {}); d.w = m.naturalWidth || 400; d.h = m.naturalHeight || 400; }
    if (i.type === "image" || i.type === "file") Object.assign(d, roomy(d.src, d.w, d.h));
    app.doc.begin({ by: "you", label: `Add ${i.name}` }); if (ops.length) app.apply(ops, "Bring its element types");
    if (i.type === "style") { const { color, size, ...p } = Object.fromEntries(Object.entries(d).filter(([, v]) => v != null)); if (texts.length) { app.apply([{ op: "set", ids: texts.map((e) => e.id), set: Object.fromEntries(Object.entries({ ...p, ...(size ? { size } : {}), ...(color ? { color } : {}) }).map(([k, v]) => [`p.${k}`, v])) }], i.name); texts.forEach((e) => app.fitText(e.id)); } else app.addText({ text: i.name, size: size || 80, ...p, ...(color ? { color } : {}) }, at); }
    else app.addItem(i.type === "file" ? { ...item, type: "image" } : { ...item, data: i.type === "image" ? { name: i.name, ...d } : d }, at);
    app.doc.end();
  },
  // The palette, tried another way round with every press. Each try starts from the page as it was, and all of them are one step.
  usePalette(f, more) { const t = app.tried?.folder === f.id && app.tried.after === app.page ? app.tried : { folder: f.id, page: app.page, turn: 0, seq: app.gesture() }; t.turn = more ? t.turn + 1 : 0; app.apply(applyPalette(t.page, app.design.kinds, f.items.filter((i) => i.type === "color").map((i) => i.data.value), t.turn), `Use ${f.name}`, "palette"); t.after = app.page; app.tried = t; },
  async useStyles(all) { const pages = all ? app.design.pages : [app.page]; app.gesture(); app.apply(pages.flatMap((p) => applyStyles(p, app.brand.design.folders.flatMap((f) => f.items).filter((i) => i.type === "style"))), "Use the brand's type", "styles"); const texts = pages.flatMap((p) => app.design.pages.find((q) => q.id === p.id).els).filter((e) => e.kind === "text" && !e.p.fit && !e.lock); await Promise.all(texts.map((e) => app.face(e))); app.apply(texts.map((e) => ({ op: "set", id: e.id, set: { h: app.engine.textHeight(e) } })), "Use the brand's type", "styles"); },

  // History.
  stepAt: () => app.doc.cursor - 1, jump: (i) => app.doc.goto(i + 1), stepIndex: (id) => app.doc.history.findIndex((s) => s.id === id), before(id) { app.doc.goto(app.stepIndex(id)); toast("Back to before that turn. Redo brings it back."); },

  // One panel holds everything. A page such as Colour or Position opens over it and closes back to it.
  panel(id, stay) {
    const now = frame.dataset.panel; if (now === id && !stay) return app.closePanel(); if (id === "brand") app.loadBrands(); if (id === "templates") app.loadTemplates();
    if (!OVER.includes(id)) app.back = id; else if (!OVER.includes(now)) app.back = now; frame.dataset.panel = id; app.panels.draw(); app.panels.toolbar.follow(); header();
  },
  closePanel() { frame.dataset.panel = OVER.includes(frame.dataset.panel) ? app.back : ""; if (!frame.dataset.panel) app.back = ""; app.panels.draw(); app.panels.toolbar.follow(); header(); },
  menu(anchor, at) {
    const s = app.els(), one = s[0], many = s.length > 1, grouped = one?.group && s.every((e) => e.group === one.group);
    if (!s.length) return menu(anchor, [["Paste here", "copy", clip && (() => app.paste(at)), "⌘V"], ["Comment here", "comment", at && (() => app.canvas.talk(anchor, at)), "C"], app.link && ["Copy for agent", "out", () => app.link.take(), "⇧⌘C"], ["Select everything", "elements", () => app.select(app.page.els.filter((e) => !e.lock).map((e) => e.id)), "⌘A"], "-", ["Keep page as a template", "keep", app.keepTemplate], ["Save page to library", "library", () => app.saveItem({ type: "page", name: app.page.name, data: { page: app.page } })]]);
    menu(anchor, [["Comment", "comment", () => app.canvas.talk(anchor)], app.link && ["Copy for agent", "out", () => app.link.take(), "⇧⌘C"], "-", ["Copy", "copy", app.copy, "⌘C"], ["Duplicate", "copy", app.duplicate, "⌘D"], ["Delete", "trash", app.remove, "⌫"], "-", !many && one.kind === "image" && one.p.src && ["Crop", "crop", !one.lock && (() => app.canvas.crop(one.id))], !many && one.kind === "image" && one.p.src && app.cuts && ["Remove background", "cut", !one.lock && (() => app.removeBackground(one.id))], !many && ["Copy style", "brush", app.copyStyle, "⌥⌘C"], ["Paste style", "brush", app.style && (() => app.wear()), "⌥⌘V"], "-", ["Bring to front", "front", () => app.order("front"), "⌥⌘]"], ["Bring forward", "up", () => app.order("forward"), "⌘]"], ["Send backward", "down", () => app.order("backward"), "⌘["], ["Send to back", "back", () => app.order("back"), "⌥⌘["], "-", (many || grouped) && [grouped ? "Ungroup" : "Group", "group", app.toggleGroup, "⌘G"], [one.lock ? "Unlock" : "Lock", "lock", app.toggleLock, "⌘L"], ["Save to library", "library", app.saveSelection], app.brand && ["Add to brand", "brand", () => menu(anchor, app.brandAdds(null))], !many && app.design.kinds[one.kind].code && ["Edit how this is drawn", "code", () => app.panels.maker(app.design.kinds[one.kind])], ["Download as PNG", "download", () => app.exportEls()]]);
  },

  // Pictures in and out.
  pickFiles(then) { const i = h("input", { type: "file", accept: "image/*", multiple: !then, onchange: () => app.takeFiles([...i.files], null, then) }); i.click(); },
  async takeFiles(files, at, then) { for (const f of files.filter((q) => q.type.startsWith("image/"))) { try { toast("Uploading"); const d = await app.store.upload(f), data = { ...d, name: d.name || f.name?.replace(/\.\w+$/, "") || "Picture" }; let u = app.design.folders.find((q) => q.name === "Uploads")?.id; const ops = u ? [] : [{ op: "folder.add", folder: { id: (u = uid("folder")), name: "Uploads", items: [] } }]; app.apply([...ops, { op: "item.add", folder: u, item: { id: uid("item"), type: "image", name: data.name, data } }], "Upload"); then ? then(data) : app.addImage(data, at); } catch (e) { toast(e.message || "That picture could not be uploaded"); } } },
  async exportPage(k) { const c = await app.paint(app.page, k); save(c, `${app.design.name} ${app.page.name}`); },
  // One page is one file. All pages are one PDF, or a zip of pictures. export.js makes them, here and for "desma export".
  async exportPages({ type, k, all, clear }) {
    const list = all ? app.design.pages : [app.page]; if (list.length > 1 || type === "pdf") toast(`Drawing ${list.length === 1 ? "the page" : `${list.length} pages`}`);
    const { name, data } = await exportFile(app.design, list, { type, k, clear }, app.paint); give(name, data);
  },
  async exportEls() { const s = app.els(), b = boundsOf(s); save(await app.paint({ id: "x", name: "x", w: b.w, h: b.h, bg: "none", els: s.map((e) => ({ ...e, x: e.x - b.x, y: e.y - b.y })) }, 2), app.nameOf(s)); },

  // Comments. Each has a place on the page and lives beside the document, so undoing work does not erase what was asked. It is
  // the person's own until it is sent. Then it waits for an agent, whose answer goes under it.
  openThread(id) { app.thread = id; const c = app.talk.find((q) => q.id === id); if (c && c.page !== app.page.id && app.design.pages.some((p) => p.id === c.page)) app.goPage(c.page); if (id) app.panel("comments", true); else app.panels.follow(true); app.canvas.overlay(); }, closeThread(id) { const c = app.talk.find((q) => q.id === id); c.done = !c.done; talked(); }, dropThread(id) { app.talk = app.talk.filter((q) => q.id !== id); if (app.thread === id) app.thread = null; talked(); },
  comment({ text, ids = [], point = null, thread = null, now = false }) {
    let c = app.talk.find((q) => q.id === thread);
    if (c) c.replies.push({ by: "you", at: Date.now(), text }); else { const els = ids.map(app.find).filter(Boolean); c = { id: uid("c"), page: app.page.id, el: ids[0] || null, ids, x: point?.x ?? null, y: point?.y ?? null, ...within(els[0], point), by: "you", at: Date.now(), text, done: false, replies: [], on: els.length ? app.nameOf(els) : app.page.name }; app.talk.push(c); }
    app.thread = c.id; talked(); if (now) app.send();
  },
  unsent: () => app.talk.filter((c) => !c.done && !c.waiting && [c, ...c.replies].at(-1).by === "you"),
  // An agent that is listening gets the comments at once. Any other reads them when it is told to, so the words for that are copied.
  send() { const mine = app.unsent(); if (!mine.length || !app.link) return; for (const c of mine) c.waiting = true; talked(); app.link.listening ? toast(`Sent to ${app.link.name}`) : app.link.take(`Resolve my comments on this design.\n\n${app.reference([])}`, undefined, app.link.linked ? `Paste it into your chat with ${app.link.name}.` : "Paste it into a chat, and it answers here."); },
  reference: (els = app.els()) => reference({ id: app.store.id, name: app.design.name, brand: app.isBrand, page: app.page, pages: app.design.pages.length, els }),
};
// What agents and comments say redraws the lists that show it. It never forces the open panel, whose slider or field may be in use.
function talked() { app.panels.follow(); app.canvas.overlay(); header(); keep(); }
// Where a point falls inside an element, as fractions of its width and height before rotation.
function within(e, q) { if (!e || !q) return {}; const a = (-e.r * Math.PI) / 180, x = q.x - e.x - e.w / 2, y = q.y - e.y - e.h / 2; return { u: (x * Math.cos(a) - y * Math.sin(a)) / e.w + 0.5, v: (x * Math.sin(a) + y * Math.cos(a)) / e.h + 0.5 }; }
function keep() { app.store?.save({ ...app.design, comments: app.talk }); }
// In the Mac the download must start from the main frame to reach the save sheet.
async function give(name, blob) { untoast(); if (!(await (host ? host.download(name, blob) : app.store.download(name, blob)))) toast("The download was declined"); }
function save(c, name) { c.toBlob((b) => give(`${clean(name)}.png`, b), "image/png"); }
// The Download button's choices. They are remembered while the window is open.
const out = { type: "png", k: 1, all: false, clear: false };
function downloads(anchor) {
  const many = app.design.pages.length > 1, line = (label, control) => h("div", { class: "ctl" }, h("label", {}, label), control), pick = (key, options) => { const s = segmented(options, String(out[key]), (v) => { out[key] = key === "k" ? +v : key === "all" ? v === "true" : v; draw(); }); s.style.width = "190px"; return s; }, box = h("div", { style: { width: "270px" } });
  const draw = () => { const k = out.k, p = app.page, clear = h("button", { type: "button", class: "switch", role: "switch", "aria-label": "Transparent background", "aria-checked": out.clear, onclick: () => { out.clear = !out.clear; draw(); } }); box.replaceChildren(...[line("File", pick("type", [["png", "PNG"], ["jpg", "JPG"], ["pdf", "PDF"]])), line("Size", pick("k", [["1", "1×"], ["2", "2×"], ["3", "3×"]])), many && line("Pages", pick("all", [["false", "This one"], ["true", `All ${app.design.pages.length}`]])), out.type === "png" && line("Transparent background", clear), h("p", { class: "muted", style: { margin: "6px 0 10px", "font-size": "12px" } }, out.type === "pdf" ? "150 pixels print as one inch." : out.all && many ? "A zip with one picture for each page." : `${Math.round(p.w * k)} by ${Math.round(p.h * k)} pixels`), h("button", { class: "btn main wide", type: "button", onclick: () => { closePops(); app.exportPages({ ...out, all: out.all && many }); } }, "Download"), app.sel.size > 0 && h("button", { class: "btn wide", type: "button", style: { "margin-top": "6px" }, onclick: () => { closePops(); app.exportEls(); } }, "Only the selection, as PNG")].filter(Boolean)); };
  draw(); pop(anchor, box);
}

// Resize: the usual sizes and any other, for this page or for all of them, in place or as copies.
function sizer(anchor) {
  const p = app.page, want = { w: p.w, h: p.h, all: false }, many = app.design.pages.length > 1, whole = (n) => Math.max(16, Math.min(4096, Math.round(+n.value) || 16)), field = (key, label) => h("input", { class: "field", type: "number", min: 16, max: 4096, value: want[key], "aria-label": label, oninput: (e) => { want[key] = +e.target.value; mark(); } }), w = field("w", "Width"), t = field("h", "Height");
  const rows = SIZES.map(([name, a, b]) => { const k = 26 / Math.max(a, b); return h("button", { type: "button", "data-size": `${a}x${b}`, onclick: () => { want.w = w.value = a; want.h = t.value = b; mark(); } }, h("span", { class: "form" }, h("i", { style: { width: `${a * k}px`, height: `${b * k}px` } })), name, h("kbd", {}, `${a} × ${b}`)); }), mark = () => rows.forEach((r) => r.classList.toggle("on", r.dataset.size === `${want.w}x${want.h}`));
  const go = (copy) => { const a = whole(w), b = whole(t); closePops(); app.resize(a, b, { all: want.all && many, copy }); }, every = h("button", { type: "button", class: "switch", role: "switch", "aria-label": "Every page", "aria-checked": false, onclick: () => { want.all = !want.all; every.setAttribute("aria-checked", want.all); } });
  pop(anchor, h("div", { class: "sizer" }, h("div", { class: "menu" }, rows), h("div", { class: "row", style: { padding: "4px 18px 10px" } }, w, "×", t), many && h("div", { class: "ctl", style: { padding: "0 18px 10px" } }, h("label", {}, "Every page"), every), h("div", { class: "row", style: { padding: "0 18px 18px" } }, h("button", { class: "btn line grow", type: "button", onclick: () => go(true) }, "Copy and resize"), h("button", { class: "btn main grow", type: "button", onclick: () => go(false) }, "Resize"))), { cls: "" }); mark();
}
// The page alone on a dark screen. The arrows move between pages and Escape closes it.
async function present() {
  let at = app.design.pages.indexOf(app.page); const veil = h("div", { class: "veil show", tabindex: -1, onclick: () => step(1), onkeydown: (e) => { e.stopPropagation(); if (e.key === "Escape") veil.remove(); else if (["ArrowRight", " ", "ArrowDown"].includes(e.key)) step(1); else if (["ArrowLeft", "ArrowUp"].includes(e.key)) step(-1); } });
  const draw = async () => { const p = app.design.pages[at], k = Math.min(innerWidth / p.w, innerHeight / p.h), art = await app.paint(p, k * devicePixelRatio), c = h("canvas", { width: art.width, height: art.height, style: { width: `${p.w * k}px` } }); c.getContext("2d").drawImage(art, 0, 0); veil.replaceChildren(c, iconBtn("close", "Close", (e) => { e.stopPropagation(); veil.remove(); })); }, step = (d) => { const to = at + d; if (to >= app.design.pages.length) return veil.remove(); if (to < 0) return; at = to; draw(); };
  document.body.append(veil); veil.focus(); draw();
}

// The header. File holds what concerns the whole design; undo and redo sit beside it; the name and Download are on the right.
const word = (label, f) => h("button", { class: "btn", type: "button", onclick: (e) => f(e.currentTarget) }, label), undo = iconBtn("undo", "Undo", () => app.doc.undo()), redo = iconBtn("redo", "Redo", () => app.doc.redo()), title = h("input", { class: "name", "aria-label": "Design name", onchange: () => app.apply([{ op: "design.set", set: { name: title.value || "Untitled" } }], "Rename design") }), state = h("span", { class: "row state" }), tally = h("span"), note = h("button", { class: "btn icon", type: "button", title: "Comments (C adds one)", "aria-label": "Comments", onclick: () => app.panel("comments") }, icon("comment"), tally), claude = h("span", { class: "row", style: { gap: "4px" } });
const home = iconBtn("home", "All designs", () => goHome(), { hidden: true });
// Home and other rooms can appear at once because this editor stays alive to save. A real page change still waits here.
async function leave(to) {
  if (host?.near(to) || !app.store) return travel(to);
  await Promise.race([thumb(), new Promise((r) => setTimeout(r, 700))]);
  await Promise.race([app.store.flush().catch(() => {}), new Promise((r) => setTimeout(r, 700))]);
  return travel(to);
}
function goHome() { return leave(app.isBrand ? `/brand?id=${app.store.id}` : "/"); }
const api = async (path, method) => { const r = await fetch(`/api/designs/${app.store.id}${path}`, { method }).catch(() => null); if (!r?.ok) throw new Error("That did not work. Try again."); return r.json().catch(() => ({})); };
function file(anchor) {
  const here = app.store.where === "server" && !app.isBrand, n = app.design.pages.length, attempt = (f) => async () => { try { await app.store.flush(); await f(); } catch (e) { toast(e.message); } };
  menu(anchor, [h("div", { class: "title" }, h("b", { class: "cut" }, app.design.name), h("span", {}, `${app.page.w} by ${app.page.h}, ${n} page${n === 1 ? "" : "s"}`)), "-", here && ["New design", "plus", () => leave("/#new"), "⌘N"], here && ["Make a copy", "copy", attempt(async () => { travel(`/edit?design=${(await api("/copy", "POST")).id}`); })], ["Upload pictures", "uploads", () => app.pickFiles()], ["Keep this page as a template", "keep", app.keepTemplate], "-", ["History", "past", () => app.panel("history", true)], ["Colours and fonts", "tweak", () => { app.select([]); app.panel("tweak", true); }], inApp && ["Show in Finder", "folder", () => tell({ type: "reveal", path: app.store.path })], ["Download", "download", () => downloads(anchor)], here && "-", here && ["Delete design", "trash", attempt(async () => { const name = app.design.name, id = app.store.id; await api("", "DELETE"); travel(`/#gone=${encodeURIComponent(id)}&name=${encodeURIComponent(name)}`); })]]);
}
$("top").append(home, word("File", file), word("Resize", sizer), h("span", { class: "bar" }), undo, redo, state, h("span", { class: "grow" }), title, claude, note, h("button", { class: "btn main", type: "button", onclick: (e) => downloads(e.currentTarget) }, icon("download"), "Download"));

// The strip along the bottom: layers and history on the left; zoom, pages and full screen on the right.
const LOW = 0.05, HIGH = 5, toSlide = (z) => (Math.log(z / LOW) / Math.log(HIGH / LOW)) * 100, slide = h("input", { type: "range", min: 0, max: 100, step: 0.5, "aria-label": "Zoom", class: "hide-s", oninput: () => app.canvas.zoomTo(LOW * (HIGH / LOW) ** (slide.value / 100)) });
const zoom = h("button", { class: "btn", type: "button", title: "Zoom", style: { "min-width": "56px" }, onclick: () => menu(zoom, [["Fit the page", "page", () => app.canvas.fit(), "⌘0"], ["100%", "plus", () => app.canvas.zoomTo(1), "⌘1"], ["50%", "minus", () => app.canvas.zoomTo(0.5)], ["200%", "plus", () => app.canvas.zoomTo(2)]]) }), strip = h("button", { class: "btn", type: "button", onclick: () => { app.strip = !frame.dataset.pages; header(); app.canvas.fit(); } }, icon("strip"), "Pages"), count = h("span", { class: "muted mono hide-s", style: { padding: "0 6px" } });
const layersBtn = h("button", { class: "btn", type: "button", onclick: () => (frame.dataset.panel === "position" && app.panels.inspect.tab === "layers" ? app.closePanel() : app.panels.inspect.layersTab()) }, icon("layers"), "Layers"), pastBtn = h("button", { class: "btn", type: "button", onclick: () => app.panel("history") }, icon("past"), "History");
$("foot").append(layersBtn, pastBtn, h("span", { class: "grow" }), slide, zoom, strip, count, iconBtn("full", "Show it full screen", present)); $("fold").append(icon("prev")); $("fold").addEventListener("click", () => { app.back = ""; frame.dataset.panel = ""; app.panels.draw(); app.panels.toolbar.follow(); header(); });
function header() {
  if (document.activeElement !== title) { title.value = app.design.name; title.style.width = `${Math.min(280, Math.max(90, title.value.length * 8.4 + 24))}px`; } undo.disabled = app.stepAt() < 0; redo.disabled = app.stepAt() >= app.doc.history.length - 1; note.setAttribute("aria-pressed", frame.dataset.panel === "comments" || app.canvas?.placing() === "comment"); const n0 = app.talk.filter((c) => !c.done).length; tally.textContent = n0 || ""; note.classList.toggle("icon", !n0); app.panels?.comments.sync();
  const z = app.canvas?.view.z || 1, n = app.design.pages.length, open = (app.strip ?? n > 1) ? "on" : ""; zoom.textContent = `${Math.round(z * 100)}%`; if (document.activeElement !== slide || !app.held) slide.value = toSlide(z); slide.style.setProperty("--v", `${toSlide(z)}%`); count.textContent = `${app.design.pages.indexOf(app.page) + 1} / ${n}`;
  if (frame.dataset.pages !== open) { frame.dataset.pages = open; if (app.canvas?.view.fitted) app.canvas.fit(); } strip.setAttribute("aria-pressed", !!open); layersBtn.setAttribute("aria-pressed", frame.dataset.panel === "position" && app.panels?.inspect.tab === "layers"); pastBtn.setAttribute("aria-pressed", frame.dataset.panel === "history");
  state.replaceChildren(...(status === "Saved" ? [icon("saved")] : [status])); state.title = status === "Saved" ? "All changes saved" : status;
}

// Shortcuts, the ones design tools share. A field you type in keeps its keys. A slider keeps only the arrows, so undo works right after a drag.
const typing = (t) => !!t?.closest?.('textarea, select, input:not([type="range"], [type="checkbox"]), [contenteditable]');
addEventListener("keydown", (e) => {
  if (!ready || closing || gone) return;
  if (host && inApp && e.metaKey && e.key === "ArrowLeft" && !typing(e.target)) { e.preventDefault(); return goHome(); }
  if (typing(e.target) || document.querySelector(".veil") || (e.target.type === "range" && e.key.startsWith("Arrow"))) return; const m = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(), s = app.els();
  const go = (f) => { e.preventDefault(); f(); }; if (e.key === "Escape") return popOpen() ? closePops() : app.canvas.isCropping() ? app.canvas.endCrop() : app.canvas.placing() ? (app.canvas.place(null), untoast()) : app.select([]);
  if (app.canvas.isCropping() && !m) { const d = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k]; if (k === "enter") return go(app.canvas.endCrop); if (d) return go(() => app.canvas.nudge(...d.map((n) => n * (e.shiftKey ? 10 : 1)))); }
  if (m && e.altKey && e.code === "KeyC") return go(app.copyStyle); if (m && e.shiftKey && e.code === "KeyC") return go(() => app.link?.take()); if (m && e.altKey && e.code === "KeyV") return go(() => app.wear());
  if (m && k === "z") return go(() => (e.shiftKey ? app.doc.redo() : app.doc.undo())); if (m && k === "a") return go(() => app.select(app.page.els.filter((q) => !q.lock && !q.hide).map((q) => q.id))); if (m && k === "c") return app.copy(); if (m && k === "x") return go(() => { app.copy(); app.remove(); }); if (m && k === "d") return go(app.duplicate); if (m && k === "g") return go(app.toggleGroup); if (m && k === "l") return go(app.toggleLock);
  if (m && (k === "]" || e.code === "BracketRight")) return go(() => app.order(e.altKey ? "front" : "forward")); if (m && (k === "[" || e.code === "BracketLeft")) return go(() => app.order(e.altKey ? "back" : "backward")); if (m && k === "0") return go(app.canvas.fit); if (m && k === "1") return go(() => app.canvas.zoomTo(1)); if (m && (k === "=" || k === "+")) return go(() => app.canvas.zoomTo(app.canvas.view.z * 1.2)); if (m && k === "-") return go(() => app.canvas.zoomTo(app.canvas.view.z / 1.2)); if (m) return;
  if (k === "backspace" || k === "delete") return go(app.remove); if (e.shiftKey && k === "h" && s.length) return go(() => app.flip("across")); if (e.shiftKey && k === "v" && s.length) return go(() => app.flip("down")); if (k === "t") return go(() => app.addText({ text: "Your words", font: app.fonts()[0] || "Instrument Serif", size: 110 })); if (k === "r") return go(() => app.addKind("shape", null, { shape: "rect" })); if (k === "o") return go(() => app.addKind("shape", null, { shape: "ellipse" })); if (k === "l") return go(() => app.addKind("line")); if (k === "c") return go(app.canvas.comment); if (k === "enter" && s.length === 1 && s[0].kind === "text") return go(() => app.canvas.edit(s[0].id));
  const d = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k]; if (d && s.length) go(() => { const by = e.shiftKey ? 10 : 1; if (!e.repeat) app.gesture(); app.apply(s.filter((q) => !q.lock).map((q) => ({ op: "set", id: q.id, set: { x: q.x + d[0] * by, y: q.y + d[1] * by } })), "Nudge", "nudge"); });
});
addEventListener("paste", (e) => { if (!ready || closing || gone || typing(e.target)) return; const f = [...(e.clipboardData?.files || [])]; f.length ? app.takeFiles(f) : app.paste(); });
$("stage").addEventListener("dragover", (e) => e.preventDefault()); $("stage").addEventListener("drop", (e) => { e.preventDefault(); if (ready && !closing && !gone) app.takeFiles([...e.dataTransfer.files], app.canvas.at(e)); });
for (const t of ["pointerdown", "pointerup", "pointercancel"]) addEventListener(t, () => { app.held = t === "pointerdown"; if (!app.held) setTimeout(() => app.panels?.follow()); }, true);

// The next frame, or a moment later when the tab is in the background and draws no frames.
function soon(f) { let ran = false; const go = () => { if (!ran) { ran = true; f(); } }; requestAnimationFrame(go); setTimeout(go, 150); }

// After any change: redraw once per frame, mark what an agent touched, and save.
function changed({ prev, by, cause, agent }) {
  if (closing) return;
  if (!app.design.pages.some((p) => p.id === app.pageId)) app.pageId = app.design.pages[0].id; const ids = new Set(app.page.els.map((e) => e.id)); app.sel = new Set([...app.sel].filter((i) => ids.has(i)));
  if (by === "claude" && cause === "apply") { const old = new Map(prev.pages.flatMap((p) => p.els).map((e) => [e.id, e])); app.canvas.touched(app.page.els.filter((e) => old.get(e.id) !== e).map((e) => e.id), whose({ by, agent })); }
  if ((app.design.brand || null) !== app.brandId) followBrand(); if (cause !== "load") keep(); if (waiting) return; waiting = true;
  soon(() => { waiting = false; if (closing) return; app.canvas.sync(); app.panels.follow(cause !== "apply" && !app.held); app.panels.pages(); if (!app.held && !OVER.includes(frame.dataset.panel) && (prev.kinds !== app.design.kinds || prev.folders !== app.design.folders)) app.panels.draw(); header(); });
}

// Opens the brand this design names, and keeps to it when the choice changes here, in another window, or by an undo.
// The brand's own font files serve the page and the programs of custom kinds, which run apart from it.
// Pages drawn with other files under the same names are drawn again.
branded.files = "[]";
function branded() { if (closing) return; const own = app.brand ? fonts(app.brand.design) : []; app.engine?.useBrandFonts(own); for (const f of own) ownFont(f.name, f.files); const files = JSON.stringify(own); if (files !== branded.files) { branded.files = files; app.canvas?.retype(); } if (app.panels && ["brand", "text", "templates"].includes(frame.dataset.panel) && !app.held) app.panels.draw(); }
let following = null; // The opening of the brand, for anyone who needs to wait for it.
function followBrand() { const id = app.store.where === "server" ? app.design.brand || null : null; if (id !== app.brandId) { app.brandId = id; following = openBrand(id); } return following; }
async function openBrand(id) {
  app.brand?.store.close(); app.brand = null; app.brandLost = false; branded(); if (!id) return;
  try { const store = await openLive({ design: id, signal: lifetime?.signal }); if (closing || app.brandId !== id) return store.close(); app.brand = { store, doc: store.doc, get design() { return store.doc.state; } }; store.doc.on(() => soon(branded)); store.onGone(() => { if (app.brandId === id) { app.brand = null; app.brandLost = true; branded(); } }); } catch { app.brandLost = true; } branded();
}

// The picture of the first page on the home screen, redrawn once the design has been quiet for a few seconds.
let thumbTimer = null, thumbDue = false, painting = null;
async function thumb() {
  clearTimeout(thumbTimer);
  // Finish an older picture first so it cannot overwrite the one made on exit.
  if (painting) await painting;
  if (painting) return painting;
  if (gone || !thumbDue || !app.store?.thumb || app.isBrand) return;
  thumbDue = false;
  return (painting = (async () => {
    const p = app.design.pages[0], art = await app.paint(p, Math.min(1, 480 / Math.max(p.w, p.h)));
    const blob = await new Promise((done) => art.toBlob(done, "image/png"));
    if (blob && !gone) await app.store.thumb(blob);
  })().catch(() => { thumbDue = true; }).finally(() => { painting = null; }));
}
function thumbSoon() { thumbDue = true; clearTimeout(thumbTimer); if (!closing) thumbTimer = setTimeout(thumb, 4000); }

// Capture a changed field or the last keystroke before draining the live store. Its own retries keep the room alive.
async function closeRoom() {
  try {
    if (!gone) { document.activeElement?.blur?.(); app.canvas?.endEdit(); }
    closing = true; clearTimeout(thumbTimer);
    // Both the design and a brand used in it can have changes waiting to go out.
    await Promise.allSettled([app.store?.flush(), app.brand?.store.flush()]);
    await thumb();
  } finally {
    stopRoom();
  }
}
// A room that never appeared can stop its startup and workers immediately.
function stopRoom() {
  closing = true; clearTimeout(lost); clearTimeout(thumbTimer); hints.abort();
  app.store?.close(); app.brand?.store.close(); lifetime.abort(); app.engine.dispose();
}
function shown() {
  tell({ type: "title", title: app.doc ? app.design.name : "Desma" });
  if (!ready && !openError) $("opening").textContent = "This design could not be opened.";
  (ready ? $("stage") : home).focus({ preventScroll: true });
}
function controls(on) {
  for (const n of $("top").children) if (n !== home) n.inert = !on;
  $("foot").inert = $("fold").inert = !on;
}

// A hint uses the same engine and typefaces as the real page. Only the latest waiting hint goes next.
const warmed = new Set();
let warmNext, heating = false;
const hints = new AbortController();
async function warm(id) {
  if (hints.signal.aborted || warmed.has(id)) return;
  warmNext = id; if (heating) return; heating = true;
  while (warmNext && !hints.signal.aborted) {
    const next = warmNext; warmNext = null; warmed.add(next);
    try {
      const r = await fetch(`/api/designs/${encodeURIComponent(next)}`, { signal: hints.signal });
      if (!r.ok) continue;
      const { design } = await r.json(), { pages: [p], kinds } = createDoc({ ...design, kinds: { ...design.kinds, ...KINDS } }).state;
      await Promise.all(p.els.map((e) => app.face(e, kinds[e.kind] ?? null)));
      for (const e of p.els) {
        if (hints.signal.aborted) break;
        if (!e.hide) (await app.engine.render(e, kinds, Math.min(0.25, 240 / Math.max(p.w, p.h))))?.bitmap.close?.();
      }
    } catch { /* The real opening will read the design again. */ }
  }
  heating = false;
}
const roomApp = { shown, close: closeRoom, cancel: stopRoom };

// What the Mac menu bar can do here. The same functions run from the shortcuts, so a menu item and a key never differ.
// While the person types in a field, Undo, Redo and Delete belong to that field.
const inField = (command, f) => () => (typing(document.activeElement) && !(document.activeElement.id === "edit" && command !== "delete") ? document.execCommand(command) : f());
const zoomBy = (k) => app.canvas.zoomTo(app.canvas.view.z * k);
const actions = { visit: leave, new: () => leave("/#new"), home: goHome, download: () => app.exportPage(1), reveal: () => app.store.path && tell({ type: "reveal", path: app.store.path }), undo: inField("undo", () => app.doc.undo()), redo: inField("redo", () => app.doc.redo()), delete: inField("delete", app.remove), duplicate: () => app.duplicate(), group: app.toggleGroup, lock: app.toggleLock,
  front: () => app.order("front"), forward: () => app.order("forward"), backward: () => app.order("backward"), back: () => app.order("back"), "zoom-in": () => zoomBy(1.2), "zoom-out": () => zoomBy(1 / 1.2), "zoom-1": () => app.canvas.zoomTo(1), "zoom-fit": () => app.canvas.fit() };
for (const [name, run] of Object.entries(actions)) if (!["home", "visit", "new"].includes(name)) actions[name] = () => { if (ready && !closing && !gone) return run(); };
shell(actions, $("top"));

// Start. A page opened as /edit?design=<id> belongs to the server on this Mac. Anywhere else, read the saved design
// first, so an edit can never overwrite one that had not loaded yet.
(async () => {
  // Only desma serves /edit on loopback. The artifact entry can keep using its own store and Google Fonts directly.
  const serverFonts = !globalThis.claude && location.pathname === "/edit" && location.protocol === "http:" && ["127.0.0.1", "localhost"].includes(location.hostname);
  if (serverFonts) useServerFonts();
  app.engine = createEngine({ serverFonts, patient: true });
  let id = new URLSearchParams(location.search).get("design"), art;
  if (host) {
    home.hidden = false; controls(false);
    globalThis.roomError = () => toast("This design could not be opened.");
    const next = await host.arrive(globalThis, { warm, ...roomApp }); hints.abort();
    if (!next || closing) { if (!closing) stopRoom(); return; }
    ({ id, art } = next);
  }
  app.store = id ? await openLive({ design: id, measure, signal: lifetime?.signal }) : await openStore();
  if (closing) return;
  const saved = app.store.design, start = saved ? { ...saved, kinds: { ...saved.kinds, ...KINDS } } : sample(KINDS);
  app.doc = app.store.doc || createDoc(start); app.talk = structuredClone(start.comments || []); app.pageId = start.pages[0].id;
  // The brand comes first, for at most a moment, so that text set in its own typefaces is drawn right the first time.
  if (id) { app.store.id = id; app.isBrand = id.startsWith("brand--"); await Promise.race([followBrand(), new Promise((r) => setTimeout(r, 1500))]); if (closing) return; }
  if (id) { app.link = createLink({ store: app.store, what: () => app.reference() }); claude.append(app.link.chip, app.link.button); }
  app.canvas = createCanvas(app, art); app.panels = createPanels(app); $("stage").append(app.panels.comments.bar); app.store.onlinks?.(() => { if (!closing) { app.panels.follow(); app.canvas.overlay(); header(); } }); app.back = frame.dataset.panel = app.brand ? "brand" : start.pages.every((p) => !p.els.length) && !app.isBrand ? "templates" : frame.dataset.panel; app.loadTemplates();
  app.doc.on(changed); app.on("view", header); app.on("placing", header); app.on("words", () => { app.canvas.overlay(); app.panels.follow(); }); app.on("note", () => app.panels.follow()); app.on("rest", () => { if (app.panels.inspect.tab === "layers" && frame.dataset.panel === "position") app.panels.draw(); });
  app.store.onStatus((s) => {
    status = { saved: "Saved", saving: "Saving", failed: id ? "Reconnecting. Your changes are kept." : "Not saved. The next change tries again.", unread: "Not saving: the saved copy could not be read. Reload to try again." }[s];
    // The Mac app can start its server again. Ask for that once it has been silent for three seconds.
    if (s !== "failed") { clearTimeout(lost); lost = null; } else if (id) lost ??= setTimeout(() => { lost = null; tell({ type: "lost" }); }, 3000); if (!closing) header();
  });
  app.store.onInbox(({ label, ops }) => { app.doc.begin({ by: "claude", label }); const free = freeIds(app.doc), r = ops.flatMap((o) => app.doc.apply([free(o.op === "add" && !o.page ? { ...o, page: app.page.id } : o)], { by: "claude", label })); app.doc.end(); return r; });
  if (id) {
    home.hidden = false; if (inApp) app.doc.on(() => tell({ type: "title", title: app.design.name })); app.doc.on(thumbSoon); thumbSoon(); app.loadBrands(); if (app.isBrand) { home.replaceChildren(icon("return")); home.title = "Back to the brand"; home.setAttribute("aria-label", "Back to the brand"); }
    // A comment changed in another window, or answered by an agent.
    app.store.onTalk((list) => { if (!closing) { app.talk = structuredClone(list); app.panels.follow(); app.canvas.overlay(); header(); } });
    app.store.onGone(() => { gone = true; if (!closing) { toast("This design was deleted"); setTimeout(() => { if (!closing) travel("/"); }, 1200); } });
  }
  if (innerWidth < 760) frame.dataset.panel = app.back = ""; if (app.store.where === "none") status = "Changes are not being saved here.";
  $("opening").hidden = true; app.canvas.sync(); app.canvas.fit(); app.panels.draw(); app.panels.follow(true); app.panels.pages(); header(); globalThis.editor = app; ready = true;
  if (host) { controls(true); host.built(globalThis, roomApp); }
  else if (inApp) tell({ type: "title", title: app.design.name });
  addEventListener("visibilitychange", () => { if (document.hidden && !closing) void app.store.flush().catch(() => {}); });
})().catch((e) => {
  if (closing) return;
  openError = true;
  $("opening").hidden = false; $("opening").textContent = `This design could not be opened. ${e.message || ""}`;
  if (host) host.built(globalThis, roomApp);
});
