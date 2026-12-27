// Typing on the page. A text box that is opened becomes an editable copy of itself, laid exactly over the drawing, with each
// part in its own style. Every key goes through doc.apply, so the document always holds what is on screen, an agent sees it at
// once, and Undo works as it does everywhere else. canvas.js opens and closes it; toolbar.js and inspect.js read `now` and
// `part` and call app.setText, which styles the selected words, or the whole box when none are. words.js holds the arithmetic.
import { RULE, UNDER } from "./engine.js";
import { h } from "./ui.js";
import { STYLE_KEYS, mark, runs, styleAt, shift } from "./words.js";

const KEEP = "#tools, #panel, #layer";

export function createTyping(app, { float, view, sync, leave }) {
  let id = null, box = null, span = [0, 0], keep = false, composing = false, pause = null, grow = 1, mine = false;
  const el = () => id && app.find(id), text = () => String(el()?.p.text ?? ""), marks = () => el()?.p.marks || [];

  // Between the page and the string. The box holds one .ln per line of text, and a line break counts as one character.
  const lines = () => [...box.children], read = () => lines().map((n) => n.textContent).join("\n"), long = (list) => list.reduce((n, l) => n + l.textContent.length + 1, 0);
  function offsetOf(node, at) {
    if (node === box) return Math.min(text().length, long(lines().slice(0, at)));
    let line = node; while (line && line.parentNode !== box) line = line.parentNode; if (!line) return null;
    const r = document.createRange(); r.selectNodeContents(line); r.setEnd(node, at); return long(lines().slice(0, lines().indexOf(line))) + r.toString().length;
  }
  function placeOf(at) {
    for (const line of lines()) {
      if (at > line.textContent.length) { at -= line.textContent.length + 1; continue; }
      const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT); let n; while ((n = walk.nextNode())) { if (at <= n.length) return [n, at]; at -= n.length; } return [line, 0];
    }
    return [box, box.children.length];
  }
  const focused = () => !!box && document.activeElement === box;
  function look() { const s = getSelection(); if (!s.rangeCount || !box?.contains(s.anchorNode)) return; const a = offsetOf(s.anchorNode, s.anchorOffset), b = offsetOf(s.focusNode, s.focusOffset); if (a == null || b == null) return; const next = [Math.min(a, b), Math.max(a, b)]; if (next[0] === span[0] && next[1] === span[1]) return; span = next; app.fire("words"); }
  function choose(from, to = from) { span = [from, to]; if (!focused()) return; const [a, i] = placeOf(from), [b, j] = placeOf(to); getSelection().setBaseAndExtent(a, i, b, j); }

  const ruler = document.createElement("canvas").getContext("2d");
  const pen = (s) => `${s.italic ? "italic " : ""}${s.weight} ${s.size * grow}px "${s.font}"`;
  // Underline and strike-through lie behind the words, where engine.js puts them. Safari fades text-decoration in a scaled box.
  function ruled(s) {
    if (!s.underline && !s.strike) return {}; ruler.font = pen(s); const x = ruler.measureText("x"), size = s.size * grow, thick = size * RULE, tops = [s.underline && x.fontBoundingBoxAscent + size * UNDER, s.strike && x.fontBoundingBoxAscent - (x.actualBoundingBoxAscent + thick) / 2].filter(Number.isFinite);
    return { "background-image": tops.map(() => "linear-gradient(currentColor, currentColor)").join(", "), "background-size": `100% ${thick}px`, "background-position": tops.map((t) => `0 ${t}px`).join(", "), "background-repeat": "no-repeat" };
  }
  // Draw the words again from the document. While the toolbar has the focus, the chosen words keep a tint of their own.
  const css = (s) => ({ "font-family": `"${s.font}"`, "font-size": `${s.size * grow}px`, "letter-spacing": `${el().p.track || 0}em`, "font-weight": s.weight, "font-style": s.italic ? "italic" : "normal", color: s.color, ...ruled(s) });
  function draw() {
    const e = el(); if (!e || !box || composing) return; grow = app.engine.textScale(e); const p = e.p, whole = text(), all = runs(whole, marks(), p), held = !focused() && span[1] > span[0] ? span : null; let at = 0, n = 0;
    box.replaceChildren(...whole.split("\n").map((words) => {
      const from = at, to = at + words.length, line = h("div", { class: "ln" }); at = to + 1; if (!words) { const s = styleAt(whole, marks(), p, from, from); Object.assign(line.style, { fontFamily: `"${s.font}"`, fontSize: `${s.size * grow}px`, lineHeight: p.lead }); line.append(h("br")); }
      for (const r of all) {
        const a = Math.max(from, r.from), b = Math.min(to, r.to); if (a >= b) continue; const cuts = [a, ...(held || []).filter((c) => c > a && c < b), b];
        for (let i = 1; i < cuts.length; i++) line.append(h("span", { class: held && cuts[i - 1] >= held[0] && cuts[i] <= held[1] ? "held" : "", style: css(r.style) }, whole.slice(cuts[i - 1], cuts[i])));
      }
      if (p.list && p.list !== "none") { const first = words.search(/\S/u); if (first >= 0) {
          // As in engine.js: a bullet stands at the start of the indent, and a number ends one space before the words, however long it is.
          const s = all.find((r) => from + first >= r.from && from + first < r.to)?.style || p, size = s.size * grow, mark = p.list === "number" ? `${++n}. ` : "•"; let room = size * 1.3;
          if (p.list === "number") { ruler.font = pen(s); room = ruler.measureText(mark).width + mark.length * (p.track || 0) * size; }
          line.dataset.mark = mark; line.style.cssText = `padding-left: ${size * 1.3}px; --room: ${room}px; --size: ${size}px; --heavy: ${s.weight}; --lean: ${s.italic ? "italic" : "normal"}; --ink: ${s.color}; --face: "${s.font}"; --track: ${p.track || 0}em`;
        } }
      return line;
    }));
    if (focused()) choose(...span); lay();
  }
  // Put the box where the drawing is. It starts half a line-gap higher, because the browser adds that gap above the first line and the page does not.
  function lay() {
    const e = el(); if (!e || !box) return; const p = e.p, tall = app.engine.textHeight({ ...e, p: { ...p, curve: "none" } }), gap = p.valign === "middle" ? (e.h - tall) / 2 : p.valign === "bottom" ? e.h - tall : 0, top = Math.max(0, ...runs(text(), marks(), p).filter((r) => !text().slice(0, r.from).includes("\n")).map((r) => r.style.size * grow)) || p.size * grow;
    box.style.setProperty("--lead", p.lead); Object.assign(box.style, { width: `${e.w}px`, minHeight: `${Math.max(e.h, tall)}px`, paddingTop: `${Math.max(0, gap)}px`, font: `${p.italic ? "italic " : ""}${p.weight} ${p.size * grow}px/${p.lead} "${p.font}"`, color: p.color, textAlign: p.align, textTransform: p.upper ? "uppercase" : "none", caretColor: p.color, transform: `translate(${view.x}px, ${view.y}px) scale(${view.z}) translate(${e.x + e.w / 2}px, ${e.y + e.h / 2}px) rotate(${e.r}deg) translate(${-e.w / 2}px, ${-e.h / 2 - ((p.lead - 1) * top) / 2}px)` });
  }

  // Undo goes back a phrase at a time: a pause in typing ends the step.
  function write(next, kept) { app.apply([{ op: "set", id, set: { "p.text": next, ...(kept ? { "p.marks": kept } : {}) } }], "Type", "type"); if (el() && !el().p.fit) app.fitText(id, "type"); clearTimeout(pause); pause = setTimeout(() => app.gesture(), 900); }
  // One change to the words. The place is known here, so the styles are moved with stand-ins that make it exact: a letter typed
  // next to the same letter in another style takes the style of the one before the caret.
  function change(from, to, add) {
    const was = text(), a = was.slice(0, from), z = was.slice(to); let kept = marks().length && shift(marks(), a + "\uE001".repeat(to - from) + z, a + add.replace(/[^\n]/g, "\uE000") + z);
    // Words typed over others take the look of the first one replaced.
    if (kept && add && to > from) { const first = marks().find((m) => m.from <= from && from < m.to) || {}; kept = mark(kept, from, from + add.length, Object.fromEntries(STYLE_KEYS.map((k) => [k, first[k] ?? null]))); }
    span = [from + add.length, from + add.length]; mine = true; write(a + add + z, kept); mine = false; draw(); app.fire("words");
  }
  const chunk = (at, back) => { if (back ? !at : at >= text().length) return at; const s = [...new Intl.Segmenter().segment(back ? text().slice(0, at) : text().slice(at))]; return back ? at - s.at(-1).segment.length : at + s[0].segment.length; };
  const flip = (k, label, on = true, off = false) => app.setText(k, (k === "weight" ? now().weight >= 600 : now()[k]) ? off : on, label);

  // The browser says what it is about to do, and the document does it instead.
  function before(k) {
    if (k.isComposing || k.inputType === "insertCompositionText") return; const t = k.inputType; k.preventDefault(); if (t === "historyUndo") return app.doc.undo(); if (t === "historyRedo") return app.doc.redo();
    look(); let [from, to] = span; const r = k.getTargetRanges?.()[0]; if (r && box.contains(r.startContainer)) { const a = offsetOf(r.startContainer, r.startOffset), b = offsetOf(r.endContainer, r.endOffset); if (a != null && b != null && (a !== b || t.startsWith("insert"))) [from, to] = [a, b]; }
    if (t.startsWith("delete")) { if (from === to) t.includes("Forward") ? (to = chunk(to, false)) : (from = chunk(from, true)); return from < to && change(from, to, ""); }
    const add = t === "insertLineBreak" || t === "insertParagraph" ? "\n" : t.startsWith("insert") ? (k.data ?? k.dataTransfer?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n") : ""; if (add) change(from, to, add);
  }
  function keys(k) {
    k.stopPropagation(); if (k.isComposing) return; look(); if (k.key === "Escape" || (k.key === "Enter" && k.metaKey)) { close(); return leave(); }
    const f = (k.metaKey || k.ctrlKey) && { b: () => flip("weight", "Bold", 700, 400), i: () => flip("italic", "Italic"), u: () => flip("underline", "Underline"), x: k.shiftKey && (() => flip("strike", "Strike through")), z: () => (k.shiftKey ? app.doc.redo() : app.doc.undo()) }[k.key.toLowerCase()]; if (f) { k.preventDefault(); f(); }
  }
  function carry(k) { look(); if (span[0] === span[1]) return; k.preventDefault(); k.clipboardData.setData("text/plain", text().slice(...span)); if (k.type === "cut") change(...span, ""); }

  function open(target) {
    const e = app.find(target); if (!e || e.lock) return; app.gesture(); id = target; span = [0, text().length];
    // Accents and other scripts are composed by the system inside the box, so there the box is read instead of driven.
    box = h("div", { id: "edit", contenteditable: "true", role: "textbox", "aria-multiline": "true", "aria-label": "Text", spellcheck: "false", onbeforeinput: before, onkeydown: keys, oncopy: carry, oncut: carry, oncompositionstart: () => { composing = true; }, oninput: () => { if (composing) { write(read()); lay(); } }, oncompositionend: () => { look(); composing = false; write(read()); draw(); },
      // The toolbar and the panel work on the words that are selected, so going there does not end the typing.
      onfocus: () => setTimeout(() => { look(); if (box?.querySelector(".held")) draw(); }), onblur: (k) => { if (!document.hasFocus()) return; if (keep || k.relatedTarget?.closest?.(KEEP)) return draw(); close(); } });
    float.append(box); draw(); sync(); box.focus({ preventScroll: true }); choose(...span); app.fire("words");
  }
  function close() { if (!id) return; const was = id, e = el(), n = box; id = box = null; clearTimeout(pause); composing = false; n?.remove(); app.gesture(); if (e && !String(e.p.text).trim()) app.apply([{ op: "remove", id: was }], "Remove empty text"); else sync(); app.fire("words"); }
  document.addEventListener("selectionchange", () => focused() && !composing && look());
  document.addEventListener("pointerdown", (k) => { if (!id || !k.target.closest?.(KEEP)) return; keep = true; setTimeout(() => { keep = false; }); if (!k.target.closest("input, textarea, select")) k.preventDefault(); }, true);

  // A field in the toolbar that is done, or a list that is drawn again, leaves the keyboard with nobody. The words take it back,
  // with the same ones chosen: at once after a field, and otherwise at the next key.
  const adrift = () => !!id && document.hasFocus() && document.activeElement === document.body;
  function regain() { const was = [...span]; box.focus({ preventScroll: true }); choose(...was); }
  document.addEventListener("focusout", (k) => { if (id && !k.relatedTarget && k.target !== box && k.target.closest?.(KEEP)) setTimeout(() => adrift() && regain()); });
  document.addEventListener("keydown", (k) => { if (adrift()) { regain(); keys(k); } }, true);

  // What the chosen words look like: a value for each style, or undefined where they differ. Nothing chosen means the whole box.
  const part = () => (id && span[1] > span[0] && (span[0] > 0 || span[1] < text().length) ? { id, from: span[0], to: span[1] } : null);
  function now(e = el()) { const r = part(), t = String(e.p.text ?? ""), m = e.p.marks || []; return r?.id === e.id ? { ...e.p, ...styleAt(t, m, e.p, r.from, r.to) } : m.length ? { ...e.p, ...styleAt(t, m, e.p, 0, t.length) } : e.p; }
  // After any change to the document, from here, from an agent or from another window. The browser reports a new selection a
  // moment late, so it is read before the words are drawn again. A key that was typed has set the caret itself.
  function follow() { if (!id || mine) return; if (!el()) { const n = box; id = box = null; n?.remove(); return app.fire("words"); } if (!app.sel.has(id)) return close(); if (focused() && !composing) look(); span = span.map((v) => Math.min(v, text().length)); draw(); }
  return { open, close, lay, follow, part, now, get id() { return id; } };
}
