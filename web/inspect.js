// The panel pages that change what is selected: Tweak, Effects, Position, Colour and Font. Each opens in the one panel on the
// left, over whatever was there, and closes back to it. panels.js calls createInspect(app, kit) once and shows the pages;
// toolbar.js opens them. Every control writes through app.apply, so a slider here is the same operation an agent writes.
import { h, icon, iconBtn, menu, control, number, scrub, swatch, colorPicker, colourBox, fontList, fontPicker, looks } from "./ui.js";

const BLENDS = ["normal", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "hard-light", "soft-light", "difference", "exclusion", "hue", "saturation", "color", "luminosity"];
const FADE = { id: "o", label: "Opacity", type: "range", min: 0, max: 1, step: 0.01 }, BLEND = { id: "blend", label: "Blend", type: "select", options: BLENDS };

export function createInspect(app, kit) {
  const { sec, toolHead, env } = kit; let slot = 0, onPage = false, tab = "arrange";
  const texts = () => app.els().filter((e) => e.kind === "text");

  // One control for one value on some elements. `sink` collects the functions that show a change made elsewhere; a popover,
  // which closes before anything else happens, passes a list of its own.
  const live = (key, p, value, label, ids, sink = kit.syncers()) => { const c = control(p, value(), (v, done) => { app.apply([{ op: "set", ids, set: { [key]: v } }], label, key); if (/^p\.(font|size|weight|lead|track|text|upper|italic|list)$/.test(key)) ids.forEach((i) => app.fitText(i, key)); if (done) app.gesture(); }, env); sink.push(() => { const v = value(); if (v !== undefined) c.sync(v); }); return c; };
  const fade = (sink) => live("o", FADE, () => app.els()[0]?.o, "Opacity", app.els().map((e) => e.id), sink);
  const param = (e, id) => app.design.kinds[e.kind].params.find((p) => p.id === id);
  const one = (e, id, sink) => { const p = param(e, id); return p && live(`p.${id}`, p, () => app.find(e.id)?.p[id] ?? p.value, p.label, app.els().filter((q) => q.kind === e.kind).map((q) => q.id), sink); };

  // The colours a selection can change. One element offers each of its own colours, also the ones set to none.
  // Several offer each colour they use, and changing it changes it in all of them.
  function slots() {
    const s = app.els(); if (s.length === 1 && s[0].kind === "text") return [{ label: "Text colour", value: app.canvas.typing.now(s[0]).color || s[0].p.color, uses: [{ words: true }] }]; if (s.length === 1) return app.design.kinds[s[0].kind].params.filter((p) => p.type === "color").map((p) => ({ label: p.label, value: s[0].p[p.id] ?? p.value, uses: [{ id: s[0].id, key: `p.${p.id}` }] }));
    return [...app.colorUses(s)].map(([value, uses]) => ({ label: `Colour ${value}`, value, uses }));
  }
  function openColour(i, page = false) { slot = i; onPage = page; app.panel("colour", true); }
  function colour() {
    const page = onPage || !app.sel.size, at = page ? { label: "Page colour", value: app.page.bg } : slots()[slot] || slots()[0]; if (!at) return [toolHead("Colour"), h("div", { class: "scroll" }, h("p", { class: "empty" }, "What you selected has no colour of its own."))];
    let now = at.value; kit.syncers().push(() => { const v = page ? app.page.bg : (slots()[slot] || slots()[0])?.value; if (v !== now && !app.held) kit.draw(); });
    return [toolHead(at.label), h("div", { class: "scroll" }, colourBox(at.value, (v, done) => { now = v; if (page) { app.apply([{ op: "page.set", id: app.page.id, set: { bg: v } }], "Page colour", "bg"); if (done) app.gesture(); } else app.recolor(at.uses, v, done); }, { ...app.colors(), none: !page, wide: true }))];
  }
  function font() { const t = texts(), [box, list] = fontList(t[0] && app.canvas.typing.now(t[0]).font, (f) => kit.setText("font", f, "Font"), app.fonts()); return [toolHead("Font"), h("div", { class: "top", style: { "padding-top": "0" } }, box), h("div", { class: "scroll", style: { padding: "4px 6px 24px" } }, list)]; }

  // One effect on the element: a switch, its controls, and a menu to move, edit or remove it.
  function effectBox(e, f, i) {
    const k = app.design.kinds[f.kind], val = () => app.find(e.id)?.fx.find((q) => q.id === f.id), on = h("button", { type: "button", class: "switch", role: "switch", "aria-label": `${k.name} on`, "aria-checked": f.on, onclick: () => app.apply([{ op: "set", id: e.id, set: { [`fx.${f.id}.on`]: !val().on } }], `${k.name} on or off`) });
    kit.syncers().push(() => on.setAttribute("aria-checked", !!val()?.on));
    return h("div", { class: "fx" }, h("div", { class: "row" }, h("span", { class: "grow cut" }, k.name), on, iconBtn("more", k.name, (m) => menu(m.currentTarget, [["Earlier", "up", i > 0 && (() => app.apply([{ op: "fx.order", id: e.id, fx: f.id, to: i - 1 }], "Move effect"))], ["Later", "down", i < e.fx.length - 1 && (() => app.apply([{ op: "fx.order", id: e.id, fx: f.id, to: i + 1 }], "Move effect"))], [k.by === "machine" ? "Copy and edit this effect" : "Edit this effect", "code", () => kit.maker(k)], "-", ["Remove", "trash", () => app.apply([{ op: "fx.remove", id: e.id, fx: f.id }], `Remove ${k.name}`)]]))), h("div", { class: "in" }, k.params.map((p) => live(`fx.${f.id}.p.${p.id}`, p, () => val()?.p[p.id] ?? p.value, `${k.name}: ${p.label}`, [e.id]))));
  }
  function effects() {
    const all = Object.values(app.design.kinds).filter((k) => k.type === "effect"), mine = all.filter((k) => k.by !== "machine"), s = app.els(), e = s.length === 1 && s[0];
    return [toolHead("Effects"), h("div", { class: "scroll" }, e && e.fx.length > 0 && sec("On this", e.fx.map((f, i) => effectBox(e, f, i))), mine.length > 0 && sec("Made here", h("div", { class: "tiles" }, mine.map(kit.kindTile))),
      sec(mine.length || (e && e.fx.length) ? "Add one" : null, h("div", { class: "tiles" }, all.filter((k) => k.by === "machine").map(kit.kindTile))), h("button", { class: "btn line wide", type: "button", onclick: () => kit.maker(null, "effect") }, icon("plus"), "Make your own effect"))];
  }

  // Position: how things stack and line up, and the list of everything on the page.
  const act = (ic, label, f) => h("button", { class: "btn", type: "button", onclick: f }, icon(ic), label);
  function numbers(e) {
    const cell = (k, l) => { const n = number(e[k], (v, d) => { app.apply([{ op: "set", id: e.id, set: { [k]: v } }], `Set ${l.toLowerCase()}`, `geo${k}`); if (d) app.gesture(); }, { min: k === "w" || k === "h" ? 1 : -1e5, label: l }), t = h("span", {}, l); scrub(t, () => app.find(e.id)?.[k] ?? 0, (v, d) => { app.apply([{ op: "set", id: e.id, set: { [k]: v } }], `Set ${l.toLowerCase()}`, `geo${k}`); if (d) app.gesture(); }); kit.syncers().push(() => n.sync(app.find(e.id)?.[k])); return h("label", {}, t, n); };
    return h("div", { class: "nums" }, cell("w", "Width"), cell("h", "Height"), cell("r", "Rotate"), cell("x", "X"), cell("y", "Y"));
  }
  const PLACES = [["atop", "Top", "top"], ["aleft", "Left", "left"], ["amiddle", "Middle", "middle"], ["acenter", "Centre", "center"], ["abottom", "Bottom", "bottom"], ["aright", "Right", "right"]];
  function arrange() {
    const s = app.els(), many = s.length > 1, ids = s.map((e) => e.id); if (!s.length) return h("p", { class: "empty" }, "Select something on the page to place it.");
    return [sec(null, h("div", { class: "pairs" }, act("up", "Forward", () => app.order("forward")), act("down", "Backward", () => app.order("backward")), act("front", "To front", () => app.order("front")), act("back", "To back", () => app.order("back")))),
      sec(many ? "Line up" : "Align to page", h("div", { class: "pairs" }, PLACES.map(([i, l, a]) => act(i, l, () => app.align(a))))), s.length > 2 && sec("Space evenly", h("div", { class: "pairs" }, act("spreadx", "Across", () => app.spread("x")), act("spready", "Down", () => app.spread("y")))),
      many && sec(null, h("button", { class: "btn line wide", type: "button", onclick: app.toggleGroup }, icon("group"), "Group or ungroup")), !many && sec("Exact", numbers(s[0])), sec(null, fade(), live("blend", BLEND, () => app.els()[0]?.blend, "Blend", ids))];
  }
  function layers() {
    // Each row shows the element as it is drawn on the page.
    const art = (e) => { const from = app.canvas.nodes.get(e.id)?.canvas, c = h("canvas"); if (from?.width) { const k = Math.min(1, 88 / from.width, 72 / from.height); c.width = Math.max(1, from.width * k); c.height = Math.max(1, from.height * k); c.style.width = `${c.width / 2}px`; c.getContext("2d").drawImage(from, 0, 0, c.width, c.height); } return h("span", { class: "art", style: { background: app.page.bg } }, c); };
    const flip = (e, key, on, off) => app.apply([{ op: "set", id: e.id, set: { [key]: !e[key] } }], e[key] ? off : on);
    const row = (e) => { const name = h("span", { class: "grow cut" }, e.kind === "text" ? String(e.p.text).replace(/\s+/g, " ").slice(0, 40) || e.name : e.name), r = h("div", { class: `layer${e.hide ? " off" : ""}${e.group ? " in" : ""}`, "aria-selected": app.sel.has(e.id), "data-id": e.id, tabindex: 0, onclick: (m) => { if (!m.target.closest("button, input")) app.select(m.shiftKey || m.metaKey ? [...app.sel, e.id] : [e.id]); }, ondblclick: () => rename(name, e) }, art(e), name, iconBtn(e.lock ? "lock" : "unlock", e.lock ? "Unlock" : "Lock", () => flip(e, "lock", "Lock", "Unlock"), { class: `btn icon small act${e.lock ? " on" : ""}` }), iconBtn(e.hide ? "shut" : "eye", e.hide ? "Show" : "Hide", () => flip(e, "hide", "Hide", "Show"), { class: `btn icon small act${e.hide ? " on" : ""}` })); sortable(r, e); return r; };
    return app.page.els.length ? [...app.page.els].reverse().map(row) : h("p", { class: "empty" }, "Nothing on this page yet.");
  }
  function rename(node, e) { const i = h("input", { class: "name grow", value: e.name, "aria-label": "Layer name", onkeydown: (k) => { if (k.key === "Enter") i.blur(); }, onblur: () => app.apply([{ op: "set", id: e.id, set: { name: i.value || e.name } }], "Rename") }); node.replaceWith(i); i.select(); }
  function sortable(r, e) { r.addEventListener("pointerdown", (d) => { if (d.button || d.target.closest("button, input")) return; const y = d.clientY; let over = null; const move = (m) => { if (Math.abs(m.clientY - y) < 5) return; document.querySelectorAll(".layer.drop").forEach((n) => n.classList.remove("drop")); over = document.elementFromPoint(m.clientX, m.clientY)?.closest(".layer"); over?.classList.add("drop"); }; const up = () => { removeEventListener("pointermove", move); if (over && over.dataset.id !== e.id) { const els = app.page.els, from = els.findIndex((q) => q.id === e.id), to = els.findIndex((q) => q.id === over.dataset.id); app.apply([{ op: "order", id: e.id, to: from < to ? to : to + 1 > els.length - 1 ? to : to + 1 }], `Move ${e.name} in the layers`); } else over?.classList.remove("drop"); }; addEventListener("pointermove", move); addEventListener("pointerup", up, { once: true }); }); }
  function position() { const pick = (id, label) => h("button", { type: "button", "aria-pressed": tab === id, onclick: () => { tab = id; kit.draw(); } }, label); return [toolHead("Position"), h("div", { class: "tabs" }, pick("arrange", "Arrange"), pick("layers", "Layers")), h("div", { class: "scroll", style: { "padding-top": "14px" } }, tab === "layers" ? layers() : arrange())]; }

  // Tweak: every parameter an element has. The controls come from its type, so one made a minute ago is as tunable as a
  // built-in one. With nothing selected it changes a colour or a font everywhere on the page.
  function tweak() {
    const s = app.els(), e = s[0];
    if (s.length === 1) {
      const k = app.design.kinds[e.kind], note = h("div", { class: "note", hidden: true }), putNote = () => { const n = app.canvas.nodes.get(e.id)?.note; note.hidden = !n; note.textContent = n || ""; }; putNote(); kit.syncers().push(putNote);
      return [toolHead(h("input", { class: "name grow", style: { "margin-left": "-9px" }, value: e.name, "aria-label": "Name", onchange: (m) => app.apply([{ op: "set", id: e.id, set: { name: m.target.value } }], "Rename") }), k.code && iconBtn("code", k.by === "machine" ? "Copy and edit how this is drawn" : "Edit how this is drawn", () => kit.maker(k))),
        h("div", { class: "scroll" }, note, sec(null, k.params.filter((p) => p.type !== "marks").map((p) => live(`p.${p.id}`, p, () => app.find(e.id)?.p[p.id] ?? p.value, p.label, [e.id]))), e.fx.length > 0 && sec("Effects", e.fx.map((f, i) => effectBox(e, f, i))), h("button", { class: "btn line wide", type: "button", onclick: () => app.panel("effects", true) }, icon("effects"), e.fx.length ? "Another effect" : "Add an effect"))];
    }
    const set = s.length ? s : app.page.els, uses = app.colorUses(set, !s.length), fonts = [...new Set(set.flatMap((q) => looks(q).map((p) => p.font)).filter(Boolean))];
    return [toolHead(s.length ? `${s.length} selected` : "Colours and fonts"), h("div", { class: "scroll" },
      uses.size > 0 && sec(s.length ? "Colours in the selection" : "Colours on this page", h("div", { class: "swatches" }, [...uses].map(([c, list]) => { const b = swatch(c, () => colorPicker(b, c, (v, d) => { app.recolor(list, v, d); b.style.setProperty("--c", v); }, app.colors()), `Change ${c} everywhere`); return b; }))),
      fonts.length > 0 && sec(s.length ? "Fonts in the selection" : "Fonts on this page", fonts.map((f) => h("button", { class: "btn line wide", type: "button", style: { "font-family": `"${f}"`, "margin-bottom": "8px", "font-size": "16px" }, onclick: (m) => fontPicker(m.currentTarget, f, (v) => { const t = set.filter((q) => looks(q).some((p) => p.font === f)); app.apply(t.flatMap((q) => [q.p.font === f && { op: "set", id: q.id, set: { "p.font": v } }, ...(q.p.marks || []).filter((m) => m.font === f).map((m) => ({ op: "text.mark", id: q.id, from: m.from, to: m.to, set: { font: v } }))]).filter(Boolean), `${f} to ${v}`); t.forEach((q) => app.fitText(q.id)); }, app.fonts()) }, f))),
      s.length > 0 && sec("All of them", fade(), live("blend", BLEND, () => app.els()[0]?.blend, "Blend", s.map((q) => q.id))), !set.length && h("p", { class: "empty" }, "The page is empty."))];
  }
  return { tweak, effects, position, colour, font, slots, openColour, live, one, fade, param, texts, layersTab: () => { tab = "layers"; app.panel("position", true); kit.draw(); }, arrangeTab: () => { tab = "arrange"; }, get tab() { return tab; } };
}
