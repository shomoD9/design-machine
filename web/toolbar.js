// The bar that floats over the page. It shows what the selection offers and nothing else, in the order Canva has it: what is
// special to the thing first, then Effects, Tweak and Position, which open in the panel on the left.
// panels.js calls createToolbar(app, kit) once and `follow` after every change.
import { h, icon, iconBtn, menu, pop, closePops, number, swatch, loadFont } from "./ui.js";

const $ = (id) => document.getElementById(id);

export function createToolbar(app, kit) {
  const bar = $("tools"), { inspect } = kit; let key = null, syncers = [];
  const rule = () => h("span", { class: "bar" }), glyph = (cls, text) => h("span", { class: `glyph ${cls}` }, text);
  // A button that opens a page of the panel, and stays pressed while that page is open.
  const opens = (id, label, body, extra = {}) => h("button", { class: `btn${typeof body === "string" ? "" : " icon"}`, type: "button", title: label, "aria-label": label, "data-opens": id, onclick: () => app.panel(id), ...extra }, body);
  // Sliders in a small popover, for the two or three numbers people reach for most.
  const sliders = (ic, label, rows) => { const b = iconBtn(ic, label, () => pop(b, h("div", { style: { width: "250px" } }, rows()))); return b; };
  const on = (value) => ({ "aria-pressed": !!value });

  function textTools(s, e) {
    const now = () => app.canvas.typing.now(app.els()[0] || e), put = kit.setText, p = now(), size = number(p.size ?? NaN, (v) => put("size", v, "Text size"), { min: 4, max: 2000, label: "Text size" }), bump = (d) => () => { const v = now().size ?? e.p.size; put("size", Math.max(4, Math.round(v + d * Math.max(1, v * 0.06))), "Text size"); }, ink = inspect.slots()[0]?.value || "#000";
    const tell = () => size.sync(Math.round(now().size * 10) / 10); syncers.push(tell); tell(); if (p.font) loadFont(p.font); const turns = ["left", "center", "right", "justify"], has = (id) => inspect.param(e, id), lists = ["none", "bullet", "number"];
    return [opens("font", "Font", h("span", { class: "cut", style: p.font ? { "font-family": `"${p.font}"` } : {} }, p.font || "Several fonts"), { class: "btn fontname" }), h("span", { class: "step2" }, h("button", { type: "button", "aria-label": "Smaller", onclick: bump(-1) }, icon("minus")), size, h("button", { type: "button", "aria-label": "Bigger", onclick: bump(1) }, icon("plus"))),
      h("button", { class: "btn icon inkbtn", type: "button", title: "Text colour", "aria-label": "Text colour", "data-opens": "colour", onclick: () => inspect.openColour(0) }, h("b", {}, "A"), h("i", { style: { "--c": ink } })),
      h("button", { class: "btn icon", type: "button", title: "Bold", "aria-label": "Bold", ...on(p.weight >= 600), onclick: () => put("weight", now().weight >= 600 ? 400 : 700, "Bold") }, glyph("", "B")), h("button", { class: "btn icon", type: "button", title: "Italic", "aria-label": "Italic", ...on(p.italic), onclick: () => put("italic", !now().italic, "Italic") }, glyph("i", "I")),
      has("underline") && h("button", { class: "btn icon", type: "button", title: "Underline", "aria-label": "Underline", ...on(p.underline), onclick: () => put("underline", !now().underline, "Underline") }, glyph("u", "U")), has("strike") && h("button", { class: "btn icon", type: "button", title: "Strike through", "aria-label": "Strike through", ...on(p.strike), onclick: () => put("strike", !now().strike, "Strike through") }, glyph("s", "S")),
      h("button", { class: "btn icon", type: "button", title: "Capitals", "aria-label": "Capitals", ...on(p.upper), onclick: () => put("upper", !now().upper, "Capitals") }, glyph("a", "aA")),
      iconBtn(p.align, "Alignment", () => put("align", turns[(turns.indexOf(now().align) + 1) % 4], "Align text")), has("list") && iconBtn(p.list === "number" ? "numbers" : "bullet", "List", () => put("list", lists[(lists.indexOf(now().list || "none") + 1) % 3], "List"), on(p.list && p.list !== "none")),
      sliders("space", "Spacing", () => [inspect.one(e, "track", []), inspect.one(e, "lead", [])])];
  }
  const inks = () => inspect.slots().slice(0, 5).map((c, i) => { const b = swatch(c.value, () => inspect.openColour(i), c.label); b.dataset.opens = "colour"; return b; });
  function imageTools(e) {
    const b = h("button", { class: "btn", type: "button", onclick: () => kit.env.pickImage(b, (src) => app.replaceImage(e.id, src)) }, e.p.src ? "Replace" : "Choose a picture"), flip = h("button", { class: "btn", type: "button", onclick: () => menu(flip, [["Across", "flipx", () => app.flip("across"), "⇧H"], ["Down", "flipy", () => app.flip("down"), "⇧V"]]) }, "Flip");
    return [b, e.p.src && h("button", { class: "btn", type: "button", onclick: () => app.canvas.crop(e.id) }, "Crop"), e.p.src && app.cuts && h("button", { class: "btn", type: "button", onclick: () => app.removeBackground(e.id) }, "Remove background"), h("button", { class: "btn", type: "button", onclick: app.adjust }, "Adjust"), flip, sliders("corner", "Corners", () => [inspect.one(e, "radius", [])])];
  }
  function shapeTools(e) { return [...inks(), sliders("stroke", "Outline", () => [inspect.one(e, "strokeW", []), inspect.one(e, "dash", [])]), e.p.shape === "rect" && sliders("corner", "Corners", () => [inspect.one(e, "radius", [])])]; }
  function lineTools(e) { return [...inks(), sliders("stroke", "Line", () => [inspect.one(e, "width", []), inspect.one(e, "dash", []), inspect.one(e, "headStart", []), inspect.one(e, "headEnd", [])])]; }

  function build() {
    const s = app.els(), e = s[0], all = (kind) => s.length > 0 && s.every((q) => q.kind === kind); syncers = [];
    if (!s.length) { const b = swatch(app.page.bg, () => inspect.openColour(0, true), "Page colour"); b.dataset.opens = "colour"; return [b, opens("tweak", "Colours and fonts on this page", "Colours and fonts")]; }
    const own = all("text") ? textTools(s, e) : s.length > 1 ? inks() : e.kind === "image" ? imageTools(e) : e.kind === "shape" ? shapeTools(e) : e.kind === "line" ? lineTools(e) : inks();
    return [...own, rule(), opens("effects", "Effects", "Effects"), opens("tweak", "Every setting this has", "Tweak"), opens("position", "Position", "Position"), s.length > 1 && iconBtn("group", "Group or ungroup", app.toggleGroup), sliders("fade", "Opacity", () => [inspect.fade([])]), s.length === 1 && iconBtn("brush", "Copy style", app.brush)];
  }
  // What does not fit goes behind a “…” at the end, so the bar is never wider than the stage.
  const more = iconBtn("more", "More", () => {});
  function fold() {
    more.remove(); if (bar.scrollWidth <= bar.clientWidth + 1) return; bar.append(more); const rest = [];
    while (bar.scrollWidth > bar.clientWidth + 1 && bar.children.length > 3) { rest.unshift(more.previousSibling); rest[0].remove(); } while (more.previousSibling?.className === "bar") more.previousSibling.remove(); if (rest[0]?.className === "bar") rest.shift();
    more.onclick = () => pop(more, h("div", { id: "rest" }, rest), { cls: "" });
  }
  const pressed = () => { const id = $("app").dataset.panel; for (const n of bar.querySelectorAll("[data-opens]")) if (!n.classList.contains("swatch")) n.setAttribute("aria-pressed", n.dataset.opens === id); };
  function follow(force) {
    // Rebuilt when the selection offers something else, and only brought up to date otherwise, so a field keeps its caret.
    const s = app.els(), next = JSON.stringify([app.page.id, s.map((q) => { const p = q.kind === "text" ? app.canvas.typing.now(q) : q.p; return [q.id, q.kind, p.src?.slice(-24), p.font, p.italic, p.upper, p.align, p.weight, p.underline, p.strike, p.list, p.shape]; }), s.length ? inspect.slots().map((c) => c.value) : app.page.bg]);
    pressed(); if (next === key && !force) return syncers.forEach((f) => f()); if (bar.contains(document.activeElement) && document.activeElement.matches("input") && !force) return; key = next; bar.replaceChildren(...build().filter(Boolean)); pressed(); fold();
  }
  new ResizeObserver(() => { key = null; follow(true); }).observe($("stage"));
  return { follow };
}
