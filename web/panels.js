// The left side: the rail, the one panel it opens, and the strip of pages. Each entry in the rail is a way to start (a
// template, an element, words, a photograph, the brand, a picture, something kept); the pages that tune a selection open over it.
// editor.js calls createPanels(app) once, then `draw()` to redraw the open panel and `follow()` after every change.
// The other files of this side: toolbar.js (the bar over the page), inspect.js (Tweak, Effects, Position, Colour, Font),
// comments.js (Comments), photos.js (Photos) and maker.js (writing an element type). All changes go through app.apply.
import { looks, h, columns, icon, iconBtn, menu, pop, closePops, toast, loadFont } from "./ui.js";
import { picture, face, facts, groundOf, logoOf, PAPER, SIZES } from "./things.js";
import { styles } from "./brand.js";
import { whose } from "./connect.js";
import { createInspect } from "./inspect.js";
import { createToolbar } from "./toolbar.js";
import { createComments } from "./comments.js";
import { lookButton } from "./look.js";
import { createMaker } from "./maker.js";
import { createPhotos } from "./photos.js";
import { TEMPLATES, PAIRS } from "./starters.js";
import { calm } from "./press.js";

const $ = (id) => document.getElementById(id);
const RAIL = [["templates", "Templates"], ["elements", "Elements"], ["text", "Text"], ["photos", "Photos"], ["brand", "Brand"], ["uploads", "Uploads"], ["library", "Library"]];
// The pages that open over a rail panel, and the ones among them that have nothing to show once nothing is selected.
export const OVER = ["comments", "tweak", "effects", "position", "colour", "font", "history"]; const NEEDS = ["effects", "font"], FOLLOWS = ["tweak", "effects", "position", "colour", "font"];
const sec = (title, ...kids) => h("section", { class: "sec" }, title && h("h3", {}, title), kids);

export function createPanels(app) {
  const frame = $("app"), node = $("panel"), thumbs = new Map(); let syncers = [], key = "";
  const head = (title, ...right) => h("div", { class: "head" }, h("span", { class: "grow cut" }, title), right);
  const toolHead = (title, ...right) => h("div", { class: "head" }, typeof title === "string" ? h("span", { class: "grow cut" }, title) : title, right, iconBtn("close", "Close", () => app.closePanel()));

  // Pictures of kinds and saved things, drawn once by the same renderer the page uses.
  function thumb(key, el, kinds = app.design.kinds, size = 150) {
    const c = h("canvas"), k = `${key}|${ink()}|${kinds[el.kind]?.code?.length}|${el.fx.map((f) => kinds[f.kind]?.code?.length)}`;
    const put = (r) => { const cut = el.kind === "_ball" ? r.pad * r.k : 0; c.width = r.bitmap.width - 2 * cut; c.height = r.bitmap.height - 2 * cut; c.getContext("2d").drawImage(r.bitmap, -cut, -cut); };
    if (thumbs.has(k)) put(thumbs.get(k)); else app.engine.render({ ...el, id: `thumb-${k}` }, kinds, Math.min(1, size / Math.max(el.w, el.h))).then((r) => { if (r) { r.k = r.bitmap.width / (el.w + 2 * r.pad); thumbs.set(k, r); put(r); } });
    return c;
  }
  const ink = () => getComputedStyle(document.documentElement).getPropertyValue("--text").trim();
  // One-ink kinds are shown in the interface's ink so they read in both themes. Kinds with several colours keep their own,
  // and kinds made here are drawn larger, since they are usually written for a whole page.
  const sample = (k) => { const made = k.by !== "machine" && !k.id.startsWith("_"), side = made ? 480 : 240, many = k.params.filter((q) => q.type === "color" && q.value !== "none").length > 1 && made; const p = Object.fromEntries(k.params.map((q) => [q.id, q.type === "color" && q.value !== "none" && !many ? ink() : q.value])); if (!made) for (const n of ["count", "lines", "levels"]) if (p[n] > 26) p[n] = Math.max(16, Math.round(p[n] / 2.6)); if (p.size && k.id === "points") p.size = 5; return { id: "t", kind: k.id, x: 0, y: 0, w: side, h: k.id === "line" ? 40 : side, r: 0, o: 1, blend: "normal", p, fx: [] }; };
  const BALL = { id: "_ball", type: "element", params: [], pad: 0, code: "const g=ctx.createRadialGradient(w*.36,h*.32,w*.04,w*.5,h*.5,w*.48);g.addColorStop(0,'#f6efdf');g.addColorStop(.55,'#9a8f7c');g.addColorStop(1,'#26241f');ctx.fillStyle=g;ctx.beginPath();ctx.arc(w/2,h/2,w*.44,0,7);ctx.fill();" };
  const kindThumb = (k) => k.type === "effect" ? thumb(`fx-${k.id}`, { ...sample({ ...BALL, params: [] }), kind: "_ball", fx: [{ id: "f", kind: k.id, on: true, p: Object.fromEntries(k.params.map((q) => [q.id, q.value === "#1B1A17" ? ink() : k.id === "shadow" && q.id === "ink" ? "#000000" : q.value])) }] }, { ...app.design.kinds, _ball: BALL }) : thumb(k.id, sample(k));

  // A tile: click adds it to the page, dragging drops it where the pointer is let go.
  function tile(pic, label, add, more, title) {
    const t = h("button", { type: "button", class: "tile", title: title || label, oncontextmenu: more && ((e) => { e.preventDefault(); menu({ x: e.clientX, y: e.clientY }, more()); }) }, h("span", { class: "pic" }, pic), label && h("span", { class: "cut" }, label), more && h("span", { class: "more btn icon", role: "button", tabindex: 0, "aria-label": `More for ${label}`, style: { width: "28px", height: "28px" }, onpointerdown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); menu(e.currentTarget, more()); } }, icon("more")));
    carry(t, () => pic.cloneNode?.(true), add); return t;
  }
  function carry(node, ghost, drop) {
    node.addEventListener("click", (e) => { if (!node.carried && !e.target.closest(".more")) drop(null); node.carried = false; });
    node.addEventListener("pointerdown", (e) => {
      if (e.button || e.pointerType === "touch") return; const x = e.clientX, y = e.clientY; let g;
      const move = (m) => { if (!g && Math.hypot(m.clientX - x, m.clientY - y) < 6) return; if (!g) { node.carried = true; const c = node.querySelector("canvas, img"); g = h("div", { class: "drag" }, ghost() || node.cloneNode(true)); if (c?.tagName === "CANVAS") { const n = g.querySelector("canvas"); if (n) { n.width = c.width; n.height = c.height; n.getContext("2d").drawImage(c, 0, 0); n.style.width = "100%"; } } document.body.append(g); } g.style.left = `${m.clientX}px`; g.style.top = `${m.clientY}px`; };
      const up = (m) => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); g?.remove(); if (!g) return; const r = $("stage").getBoundingClientRect(); if (m.clientX > r.left && m.clientX < r.right && m.clientY > r.top && m.clientY < r.bottom) drop(app.canvas.at(m)); setTimeout(() => (node.carried = false)); };
      addEventListener("pointermove", move); addEventListener("pointerup", up);
    });
  }
  const kindMenu = (k) => () => [[k.by === "machine" ? "Copy and edit" : "Edit", "code", () => maker(k)], ["Save to library", "library", () => app.saveItem({ type: "kind", name: k.name, data: { kind: k.id } })], k.by !== "machine" && ["Delete", "trash", () => app.apply([{ op: "kind.remove", id: k.id }], `Delete ${k.name}`)]];
  const kindTile = (k) => tile(kindThumb(k), k.name, (at) => (k.type === "effect" ? app.addFx(k.id, at) : app.addKind(k.id, at)), kindMenu(k));

  // What the other files of this side share.
  const env = { colors: () => app.colors(), fonts: () => app.fonts(), pickImage: (a, done) => { const items = pictures(); pop(a, h("div", { style: { width: "260px" } }, items.length > 0 && h("div", { class: "tiles", style: { "margin-bottom": "12px" } }, items.map((i) => h("button", { type: "button", class: "tile photo", "aria-label": i.name, onclick: () => { closePops(); done(i.data.src); } }, h("span", { class: "pic" }, h("img", { src: i.data.src, alt: "" }))))), h("button", { class: "btn main wide", type: "button", onclick: () => app.pickFiles((d) => { closePops(); done(d.src); }) }, "Upload a picture"))); } };
  const maker = createMaker(app, env, BALL), pictures = () => app.design.folders.flatMap((f) => f.items).filter((i) => i.type === "image");
  const kit = { sec, head, toolHead, env, maker, tile, kindTile, setText: app.setText, draw: () => draw(), syncers: () => syncers };
  const inspect = (kit.inspect = createInspect(app, kit)), toolbar = createToolbar(app, kit), comments = createComments(app), photos = app.store.listPhotos ? createPhotos(app, kit) : null;

  // The Brand panel. With a brand chosen, everything in it is one click or one drag from the page.
  const brandSec = (f, title, ...kids) => sec(null, h("div", { class: "row" }, h("h3", { class: "grow cut", title: f.note || null }, title), iconBtn("plus", `Add to ${f.name}`, (e) => menu(e.currentTarget, app.brandAdds(f)))), f.note && h("p", { class: "why" }, f.note.replace(/^\s*[-*#]+\s+/gm, "").replace(/\*\*|`/g, "")), kids);
  const brandMenu = (i) => () => [["Open in the brand", "brand", () => app.openBrandPage(i.id)], ["Remove from the brand", "trash", () => app.brandEdit([{ op: "item.remove", id: i.id }], `${i.name} is removed from the brand`)]];
  function brandItems(f) {
    const of = (t) => f.items.filter((i) => i.type === t), colours = of("color"), type = [...of("style"), ...of("font")], notes = of("note"), rest = f.items.filter((i) => !["color", "style", "font", "note"].includes(i.type)), b = app.brand.design;
    return [
      colours.length > 0 && h("div", { class: "strip-row" }, colours.map((i) => { const n = h("button", { type: "button", class: "hue", title: [i.name, i.data.value, i.note].filter(Boolean).join("\n"), "aria-label": `${i.name}, ${i.data.value}` }, h("i", { style: { background: i.data.value } }), h("span", { class: "cut" }, i.name)); carry(n, () => null, (at) => app.addBrandItem(i, at)); return n; })),
      colours.length > 1 && h("div", { class: "row pair" }, h("button", { class: "btn line grow", type: "button", title: "Move every colour on this page to this palette", onclick: () => app.usePalette(f, 0) }, "Use on this page"), h("button", { class: "btn line grow", type: "button", title: "Try the palette another way round", onclick: () => app.usePalette(f, 1) }, icon("shuffle"), "Shuffle")),
      type.map((i) => { loadFont(i.data.font || i.data.value); const n = h("button", { type: "button", class: "textrow", title: [facts(i.data), i.note].filter(Boolean).join("\n"), style: { ...face(i.data), "font-size": `${Math.max(15, Math.min(30, (i.data.size || 60) / 3.4))}px` } }, i.name); carry(n, () => null, (at) => app.addBrandItem(i, at)); return n; }),
      of("style").length > 0 && h("div", { class: "row pair" }, h("button", { class: "btn line grow", type: "button", title: "Give all text on this page the brand's type", onclick: () => app.useStyles(false) }, "Use on this page"), app.design.pages.length > 1 && h("button", { class: "btn line grow", type: "button", onclick: () => app.useStyles(true) }, "Every page")),
      rest.length > 0 && h("div", { class: `tiles${rest.some((i) => i.type === "page") ? " two" : ""}` }, rest.map((i) => { const t = tile(picture(i, { engine: app.engine, kinds: b.kinds }), i.name, (at) => app.addBrandItem(i, at), brandMenu(i), [i.name, i.note].filter(Boolean).join("\n")); if (groundOf(i)) t.querySelector(".pic").style.background = groundOf(i); return t; })),
      notes.map((i) => h("details", { class: "said" }, h("summary", {}, i.name), h("p", {}, i.data.text))),
    ];
  }
  const brandCard = (b) => h("button", { type: "button", class: "brandrow", onclick: () => app.useBrand(b.id) }, h("span", { class: "mark", style: { background: b.logo ? b.logo.ground || PAPER : b.colours[0] || "var(--raised)" } }, logoOf(b)), h("span", { class: "grow cut" }, b.name), h("span", { class: "dots" }, b.colours.slice(0, 5).map((c) => h("i", { style: { background: c } }))));
  function brandPanel() {
    const b = app.brand, others = app.brands.filter((q) => !q.broken && q.id !== app.design.brand);
    if (!b) return [head("Brand", h("button", { class: "btn line small", type: "button", onclick: () => ask("Name of the brand", "", app.newBrand) }, icon("plus"), "New brand")), h("div", { class: "scroll" }, h("p", { class: "empty" }, app.brandLost ? "This design's brand was deleted. Choose another, or restore it from the home page." : others.length ? "Choose the brand this design belongs to. Its colours, type and pictures appear here, and agents work from it." : "A brand keeps logos, colours, type, voice and guidelines together. Designs use it from here, and agents work from it."), others.map(brandCard))];
    const pick = h("button", { class: "btn brandpick cut", type: "button", onclick: () => menu(pick, [["Open brand", "brand", () => app.openBrandPage()], "-", [b.design.name, "check", () => {}], ...others.map((q) => [q.name, "blank", () => app.useBrand(q.id)]), ["No brand", "blank", () => app.useBrand(null)], "-", ["New brand", "plus", () => ask("Name of the brand", "", app.newBrand)]]) }, h("span", { class: "cut" }, b.design.name), icon("down"));
    const full = b.design.folders.filter((f) => f.items.length), empty = b.design.folders.filter((f) => !f.items.length);
    return [h("div", { class: "head" }, pick, h("span", { class: "grow" }), h("button", { class: "btn line small", type: "button", onclick: () => app.openBrandPage() }, "Open")), h("div", { class: "scroll" }, full.map((f) => brandSec(f, f.name, brandItems(f))),
      full.length === 0 && h("p", { class: "empty" }, "This brand is empty. Open it to fill it in, or add what you have selected here with the menu below."),
      empty.length > 0 && h("section", { class: "sec" }, h("button", { class: "btn line wide", type: "button", onclick: (e) => menu(e.currentTarget, app.brandAdds(null)) }, icon("plus"), "Add to the brand")))];
  }

  // A box that searches, over a list that is drawn again as the words change.
  function searching(label, list, words = "") { const body = h("div", { class: "scroll" }), show = () => body.replaceChildren(...[list(words.trim().toLowerCase())].flat(9).filter(Boolean)); show(); return [h("label", { class: "look" }, icon("find"), h("input", { class: "field", type: "search", placeholder: label, "aria-label": label, oninput: (e) => { words = e.target.value; show(); } })), body]; }
  const wide = (label, ic, f) => h("button", { class: "btn main wide", type: "button", onclick: f }, ic && icon(ic), label);

  // A template is a page to start from. On an empty page it becomes that page; otherwise it joins the design as a new one.
  const everyTemplate = () => [...app.library.flatMap((t) => ({ ...t, own: true })), ...(app.brand ? app.brand.design.folders.flatMap((f) => f.items).filter((i) => i.type === "page").map((i) => ({ id: i.id, name: i.name, page: i.data.page, kinds: app.brand.design.kinds, item: i })) : []), ...TEMPLATES];
  const sheets = (list) => columns(list, sheetTile, (t) => t.page.h / t.page.w);
  function sheetTile(t) { const pic = picture({ id: t.id, type: "page", data: { page: t.page } }, { engine: app.engine, kinds: { ...app.design.kinds, ...t.kinds }, size: 300 }); pic.style.aspectRatio = `${t.page.w} / ${t.page.h}`; return tile(pic, "", () => app.useTemplate(t), t.own && (() => [["Delete", "trash", () => app.dropTemplate(t)]]), t.name); }

  const SHAPES = ["rect", "ellipse", "triangle", "diamond", "star", "polygon", "arch", "heart", "arc", "ring"], LINES = [["Line", {}], ["Arrow", { headEnd: true }], ["Dashed line", { dash: 14 }], ["Double arrow", { headStart: true, headEnd: true }]];
  const NAMES = { rect: "Square", ellipse: "Circle", polygon: "Pentagon", arc: "Arc", ring: "Ring" }, called = (s) => NAMES[s] || s[0].toUpperCase() + s.slice(1);
  function drawn(kind, id, p) { const k = app.design.kinds[kind], e = sample(k); Object.assign(e.p, p); return thumb(id, e); }
  const PANELS = {
    comments: () => [toolHead("Comments", iconBtn("plus", "Add a comment (C)", () => app.canvas.comment())), h("div", { class: "scroll" }, comments.list())],
    templates() {
      const [box, body] = searching("Search templates", (q) => { const all = everyTemplate().filter((t) => `${t.name} ${t.tags || ""}`.toLowerCase().includes(q)), same = (t) => Math.abs(t.page.w / t.page.h - app.page.w / app.page.h) < 0.12, mine = all.filter((t) => t.own), near = all.filter((t) => !t.own && same(t)), rest = all.filter((t) => !t.own && !same(t)); return [mine.length > 0 && sec("Yours", sheets(mine)), near.length > 0 && sec("This size", sheets(near)), rest.length > 0 && sec(near.length ? "Other sizes" : null, sheets(rest)), !all.length && h("p", { class: "empty" }, "No template has that name.")]; });
      return [h("div", { class: "top" }, box), body, h("div", { style: { padding: "10px 16px 16px" } }, h("button", { class: "btn line wide", type: "button", onclick: () => app.keepTemplate() }, icon("keep"), "Keep this page as a template"))];
    },
    elements() {
      const [box, body] = searching("Search elements", (q) => {
        const all = Object.values(app.design.kinds).filter((k) => k.type === "element"), hit = (name) => name.toLowerCase().includes(q), mine = all.filter((k) => k.by !== "machine" && hit(k.name)), shapes = SHAPES.filter((s) => hit(called(s)) || hit("shape")), lines = LINES.filter(([n]) => hit(n)), made = all.filter((k) => k.by === "machine" && k.code && hit(k.name));
        return [mine.length > 0 && sec("Made here", h("div", { class: "tiles" }, mine.map(kindTile))), shapes.length > 0 && sec("Shapes", h("div", { class: "tiles four" }, shapes.map((s) => tile(drawn("shape", `shape-${s}`, { shape: s, stroke: "none", ...(s === "arc" ? { sweep: 240 } : {}) }), "", (at) => app.addKind("shape", at, { shape: s, ...(s === "arc" ? { sweep: 240 } : {}) }), null, called(s))))),
          lines.length > 0 && sec("Lines", h("div", { class: "tiles four" }, lines.map(([n, p]) => tile(drawn("line", `line-${n}`, { width: 8, ...p }), "", (at) => app.addKind("line", at, p), null, n)))), made.length > 0 && sec("Drawn", h("div", { class: "tiles" }, made.map(kindTile))), !mine.length && !shapes.length && !lines.length && !made.length && h("p", { class: "empty" }, `Nothing is called “${q}”. Your agent can draw it.`), q && app.link && h("button", { class: "btn line wide", type: "button", onclick: (e) => app.link.take(`Draw a new element for this design: ${q}\n\n${app.reference([])}`, e.currentTarget, "Paste it into a chat. The element lands on the page and in your list.") }, icon("out"), "Copy for agent")];
      });
      return [h("div", { class: "top" }, box), body, h("div", { style: { padding: "10px 16px 16px" } }, h("button", { class: "btn line wide", type: "button", onclick: () => maker(null) }, icon("plus"), "Make your own element"))];
    },
    text() {
      const add = (label, p, words = label) => { const b = h("button", { class: "textrow", type: "button", style: { font: `${p.weight || 400} ${Math.min(32, Math.max(15, p.size / 5))}px "${p.font}"` } }, label); loadFont(p.font); carry(b, () => null, (at) => app.addText({ text: words, ...p }, at)); return b; };
      const used = app.fonts(), own = app.brand ? styles(app.brand.design) : [], big = used[0] || "Instrument Serif", small = used[1] || used[0] || "Hanken Grotesk";
      const pair = (t) => tile(picture({ id: `pair-${t.name}`, type: "group", data: { ...t, els: t.els.map((e) => ({ ...e, p: { ...e.p, color: ink() } })) } }, { engine: app.engine, kinds: app.design.kinds, size: 240 }), "", (at) => app.put(app.fresh(t.els.map((e) => ({ ...e, p: { ...e.p, color: app.ink() } }))), at, `Add ${t.name}`), null, t.name);
      return [h("div", { class: "top" }, wide("Add a text box", "text", () => app.addText({ text: "Your words", font: small, size: Math.round(app.page.w / 18), lead: 1.3 }))), h("div", { class: "scroll" }, own.length > 0 && sec(app.brand.design.name, own.map((i) => { const b = h("button", { class: "textrow", type: "button", style: { ...face(i.data), "font-size": `${Math.max(15, Math.min(34, (i.data.size || 60) / 3.4))}px` } }, i.name); loadFont(i.data.font); carry(b, () => null, (at) => app.addBrandItem(i, at, true)); return b; })),
        sec("Default text styles", add("Add a heading", { font: big, size: 150, lead: 0.95 }), add("Add a subheading", { font: small, size: 68, weight: 600, lead: 1.1 }), add("Add a little bit of body text", { font: small, size: 36, lead: 1.4 })), sec("Font combinations", h("div", { class: "tiles two combos" }, PAIRS.map(pair))), used.length > 0 && sec("Fonts in this design", used.map((f) => add(f, { font: f, size: 110 }))))];
    },
    photos: () => photos.draw(), brand: brandPanel,
    uploads() { const items = pictures(); return [h("div", { class: "top" }, wide("Upload pictures", "uploads", () => app.pickFiles())), h("div", { class: "scroll" }, items.length ? h("div", { style: { "padding-top": "6px" } }, columns(items, (i) => tile(h("img", { src: i.data.src, alt: "" }), "", (at) => app.addImage(i.data, at), itemMenu(i), i.name), (i) => i.data.h / i.data.w)) : h("p", { class: "empty" }, "You can also paste a picture, or drop one on the page."))]; },
    library() {
      const f = app.design.folders, add = (d, i) => [["Add a colour", "plus", () => app.saveItem({ type: "color", name: app.colors().design[0] || "#1B1A17", data: { value: app.colors().design[0] || "#1B1A17" } }, d.id)], ["Save this page", "page", () => app.saveItem({ type: "page", name: app.page.name, data: { page: app.page } }, d.id)], "-", ["Move up", "up", i > 0 && (() => app.apply([{ op: "folder.order", id: d.id, to: i - 1 }], "Move folder"))], ["Move down", "down", i < f.length - 1 && (() => app.apply([{ op: "folder.order", id: d.id, to: i + 1 }], "Move folder"))], "-", ["Delete folder", "trash", () => app.apply([{ op: "folder.remove", id: d.id }], `Delete ${d.name}`)]];
      return [head("Library", h("button", { class: "btn line small", type: "button", onclick: () => app.apply([{ op: "folder.add", folder: { name: "New folder", items: [] } }], "New folder") }, icon("plus"), "Folder")), h("div", { class: "scroll" }, app.sel.size > 0 && h("div", { style: { "padding-bottom": "10px" } }, wide("Keep what is selected", "keep", app.saveSelection)), !f.length && h("p", { class: "empty" }, "Select something and keep it here to use again. Agents can use what is here and add to it."),
        f.map((d, i) => sec(null, h("div", { class: "row", style: { "margin-bottom": "6px" } }, h("input", { class: "name grow", style: { "margin-left": "-9px" }, value: d.name, "aria-label": "Folder name", onchange: (e) => app.apply([{ op: "folder.set", id: d.id, set: { name: e.target.value } }], "Rename folder") }), iconBtn("more", "Folder", (e) => menu(e.currentTarget, add(d, i)), { class: "btn icon small" })), d.items.length ? h("div", { class: "tiles" }, d.items.map(itemTile)) : h("p", { class: "empty" }, "Empty"))))];
    },
    tweak: inspect.tweak, effects: inspect.effects, position: inspect.position, colour: inspect.colour, font: inspect.font,
    history() { const steps = app.doc.history, at = app.stepAt(); return [toolHead("History"), h("div", { class: "scroll", style: { padding: "0 6px 24px" } }, steps.length ? [...steps].map((s, i) => ({ s, i })).reverse().map(({ s, i }) => h("button", { type: "button", class: `step ${s.by}${i === at ? " now" : i > at ? " later" : ""}`, onclick: () => app.jump(i) }, h("span", { class: "who cut", title: whose(s) }, whose(s)), h("span", { class: "grow cut" }, s.label || "Change"), h("span", { class: "mono muted" }, new Date(s.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })))).concat(h("button", { type: "button", class: `step${at < 0 ? " now" : ""}`, onclick: () => app.jump(-1) }, h("span", { class: "who" }), "As it was opened")) : h("p", { class: "empty", style: { padding: "4px 10px" } }, "Every change, yours or an agent's, is listed here. Click one to go back to it."))]; },
  };

  // Library items.
  const itemMenu = (i) => () => [["Rename", "text", () => ask("Name", i.name, (v) => app.apply([{ op: "item.set", id: i.id, set: { name: v } }], "Rename"))], ...app.design.folders.filter((f) => !f.items.some((q) => q.id === i.id)).slice(0, 8).map((f) => [`Move to ${f.name}`, "folder", () => app.apply([{ op: "item.move", id: i.id, folder: f.id }], `Move ${i.name}`)]), ["Remove", "trash", () => app.apply([{ op: "item.remove", id: i.id }], `Remove ${i.name}`)]];
  function itemTile(i) {
    const d = i.data || {}; let pic = h("span", {}, i.name);
    if (i.type === "color") pic = h("span", { style: { background: d.value, width: "100%", height: "100%" } }); else if (i.type === "font") { loadFont(d.value); pic = h("span", { style: { font: `30px "${d.value}"` } }, "Aa"); } else if (i.type === "image") pic = h("img", { src: d.src, alt: "" });
    else if (i.type === "kind" && app.design.kinds[d.kind]) pic = kindThumb(app.design.kinds[d.kind]); else if (i.type === "group" || i.type === "page") { const page = i.type === "page" ? d.page : { id: i.id, name: i.name, w: d.w, h: d.h, bg: "none", els: d.els }; pic = h("canvas"); app.paint(page, 160 / Math.max(page.w, page.h)).then((c) => { pic.width = c.width; pic.height = c.height; pic.getContext("2d").drawImage(c, 0, 0); }); }
    return tile(pic, i.name, (at) => app.addItem(i, at), itemMenu(i));
  }
  function ask(label, value, done) { const i = h("input", { class: "field", value, "aria-label": label, onkeydown: (e) => { if (e.key === "Enter" && i.value.trim()) { closePops(); done(i.value.trim()); } } }); pop({ x: innerWidth / 2 - 120, y: 160 }, h("div", { style: { width: "240px" } }, h("div", { class: "cap" }, label), i)); i.select(); }

  // Keep the page buttons in place through clicks and drags.
  const pageArt = new Map();
  const pages = calm(() => $("pages"), () => {
    const list = app.design.pages, add = h("button", { type: "button", class: "page new", "aria-label": "Add a page", title: "Add a page", onclick: () => app.addPage(), oncontextmenu: (e) => { e.preventDefault(); menu(add, app.pageKinds()); } }, icon("plus"));
    $("pages").replaceChildren(...list.map((p, i) => { let c = pageArt.get(p.id)?.c; if (!c) { c = h("canvas", { width: 62 * (p.w / p.h), height: 62 }); pageArt.set(p.id, { c }); } if (pageArt.get(p.id).page !== p) paintPage(p); return h("button", { type: "button", class: "page", title: p.name, "aria-label": `Page ${i + 1}, ${p.name}`, "aria-current": p.id === app.page.id, onpointerdown: (e) => slidePage(e, i), onclick: (e) => { if (!e.currentTarget.slid) app.goPage(p.id); }, oncontextmenu: (e) => { e.preventDefault(); menu({ x: e.clientX, y: e.clientY }, app.pageMenu(p)); } }, c, h("span", {}, String(i + 1))); }), add);
  });
  // Dragging a page along the strip. A line shows where it will land.
  function slidePage(e, i) {
    const b = e.currentTarget, x = e.clientX; if (e.button) return; let to = null; b.slid = false;
    const all = () => [...$("pages").querySelectorAll(".page:not(.new)")], move = (m) => { if (to == null && Math.abs(m.clientX - x) < 6) return; b.slid = true; const list = all(); let gap = list.findIndex((n) => { const r = n.getBoundingClientRect(); return m.clientX < r.left + r.width / 2; }); if (gap < 0) gap = list.length; list.forEach((n, j) => { n.classList.toggle("before", j === gap); n.classList.toggle("after", gap === list.length && j === gap - 1); }); to = gap > i ? gap - 1 : gap; };
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); all().forEach((n) => n.classList.remove("before", "after")); if (to != null && to !== i) app.apply([{ op: "page.order", id: app.design.pages[i].id, to }], "Move page"); setTimeout(() => (b.slid = false)); };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  }
  function paintPage(p) { const slot = pageArt.get(p.id); slot.page = p; const put = (src) => { const k = 128 / src.height; slot.c.width = Math.round(src.width * k); slot.c.height = 128; slot.c.getContext("2d").drawImage(src, 0, 0, slot.c.width, 128); }; if (p.id === app.page.id) { clearTimeout(slot.timer); slot.timer = setTimeout(async () => { await app.canvas.settled(); const now = app.design.pages.find((q) => q.id === p.id); if (app.page.id === p.id) put(app.canvas.picture(400)); else if (now) app.paint(now, Math.min(1, 200 / now.h)).then(put); }, 350); } else app.canvas.settled().then(() => app.paint(p, Math.min(1, 200 / p.h))).then(put); }

  // The rail, and what is open beside it. `back` is the rail panel to return to when a page over it closes.
  const rail = $("rail"); rail.append(...RAIL.filter(([id]) => (id !== "brand" || (app.store.where === "server" && !app.isBrand)) && (id !== "templates" || !app.isBrand) && (id !== "photos" || photos)).map(([id, label]) => h("button", { type: "button", "data-id": id, onclick: () => app.panel(id) }, h("span", {}, icon(id === "photos" ? "picture" : id)), label)), lookButton());
  // Ask keeps its caret. A waiting list redraw can finish after the panel has changed.
  const drawComments = calm(() => node, () => {
    if (frame.dataset.panel !== "comments" || node.dataset.id !== "comments") return;
    const held = comments.held(); node.querySelector(".scroll").replaceChildren(...comments.list()); if (held) comments.keep();
  });
  function draw() {
    const id = frame.dataset.panel, old = node.querySelector(".scroll")?.scrollTop, same = node.dataset.id === id; for (const b of rail.children) b.setAttribute("aria-pressed", b.dataset.id === (id === "comments" ? "" : OVER.includes(id) ? app.back : id)); if (!id) return; syncers = []; key = keyOf(id); node.dataset.id = id;
    if (id === "comments" && same) return drawComments();
    node.replaceChildren(...PANELS[id]().filter(Boolean)); if (same && old) node.querySelector(".scroll").scrollTop = old;
  }
  // What a page over the panel was built for. While that is unchanged, its controls are only brought up to date, so a slider is
  // never replaced in the middle of a drag.
  function keyOf(id) { const s = app.els(); return FOLLOWS.includes(id) ? JSON.stringify([id, app.page.id, s.map((e) => [e.id, e.kind, e.fx.map((f) => f.id + f.kind), app.design.kinds[e.kind].params.length]), id === "tweak" && s.length !== 1 ? [...app.colorUses(s.length ? s : app.page.els, !s.length).keys(), ...(s.length ? s : app.page.els).flatMap((e) => looks(e).map((p) => p.font))] : 0, id === "position" && inspect.tab === "layers" ? app.page.els.map((e) => [e.id, e.name, e.lock, e.hide, e.group, e.kind === "text" && e.p.text]) : 0]) : id; }
  function follow(force) {
    toolbar.follow(); const id = frame.dataset.panel; if (!id) return; if (!app.sel.size && NEEDS.includes(id)) return app.closePanel(); if (["comments", "history"].includes(id)) return draw(); if (!FOLLOWS.includes(id)) return;
    const next = keyOf(id); if (!force && next === key) return syncers.forEach((f) => f()); if (app.held && !force) return syncers.forEach((f) => f()); draw();
  }
  // Pictures here are drawn in the theme's own ink, so a theme change redraws them.
  new MutationObserver(draw).observe(document.documentElement, { attributeFilter: ["data-theme"] });
  return { draw, follow, pages, maker, ask, comments, photos, inspect, toolbar };
}
