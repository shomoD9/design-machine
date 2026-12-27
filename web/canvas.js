// The page on the stage: places every element's bitmap, keeps the pages next to it drawn so that turning to one is immediate, picks, drags, resizes, rotates, edits text in place, and draws
// handles, guides, pins and agents' touches. editor.js calls createCanvas(app) once. Every change goes through app.set,
// so the person's drags are the same operations agents write.
import { h, icon, iconBtn, pop, closePops, toast, untoast } from "./ui.js";
import { bounds, boundsOf, snapMove, snapResize, resizeEl } from "./snap.js";
import { createTyping } from "./typing.js";
import { sizes } from "./fit.js";
import { shown as whole, movePicture, zoomPicture, cropFrame, cropStart } from "./crop.js";

const NS = "http://www.w3.org/2000/svg", rad = (d) => (d * Math.PI) / 180;
const turnBy = (x, y, d) => [x * Math.cos(rad(d)) - y * Math.sin(rad(d)), x * Math.sin(rad(d)) + y * Math.cos(rad(d))];

export function createCanvas(app, art) {
  const $ = (id) => document.getElementById(id), stage = $("stage"), board = $("board"), over = $("over"), float = $("float");
  const view = { x: 0, y: 0, z: 0.5, fitted: true }, touches = new Map(), fingers = new Map();
  let guides = [], area = null, hover = null, busy = false, space = false, idle = [], placing = null, cropping = null, zoomTimer;

  // Opening a text box puts an editable copy over it (typing.js), and the drawing under it is hidden until it closes.
  const typing = createTyping(app, { float, view, sync, leave: () => stage.focus({ preventScroll: true }) }), edit = typing.open, endEdit = typing.close;

  // A leaf holds the drawn elements of one page. The page on the stage has the leaf that shows, and leaves of pages seen before
  // or about to be seen stay behind it, hidden. `nodes` are the elements of the leaf that shows. A leaf has no box of its own, so
  // blending and stacking work as if the elements lay on the board itself.
  const leaves = new Map(); let leaf = null, nodes = new Map(), ahead = 0;
  function leafOf(id) { let l = leaves.get(id); if (!l) { l = { id, nodes: new Map(), box: h("div", { style: { display: "none" } }), waiting: 0, seen: 0 }; board.append(l.box); leaves.set(id, l); } return l; }
  const drop = (l) => { for (const n of l.nodes.values()) n.gone = true; l.box.remove(); leaves.delete(l.id); };

  // Home's picture covers just the board while its first leaf is drawing. A stale picture of another size would jump.
  const first = app.page, preview = art && h("img", { alt: "", draggable: "false", style: { position: "absolute", inset: "0", width: "100%", height: "100%", "z-index": "2147483647", "pointer-events": "none" } });
  let previewTimer;
  function unpreview() {
    clearTimeout(previewTimer);
    if (preview) { preview.onload = preview.onerror = null; preview.remove(); }
  }
  if (preview) {
    preview.onload = () => {
      const match = Math.abs(preview.naturalWidth * first.h / (preview.naturalHeight * first.w) - 1) <= 0.02;
      if (match && leaf?.waiting && app.page.id === first.id && app.page.w === first.w && app.page.h === first.h) board.append(preview);
      else unpreview();
    };
    // Behind other windows the drawing takes as long as it needs, and nobody can edit under the picture meanwhile.
    const wait = () => { previewTimer = setTimeout(() => (document.hidden && leaf?.waiting ? wait() : unpreview()), 4000); };
    preview.onerror = unpreview; wait(); preview.src = art;
  }
  function drawn() {
    // Take the picture away in the same paint that shows the last bitmap.
    unpreview(); idle.splice(0).forEach((f) => f()); app.fire("drawn");
  }

  // Drawing. A bitmap is redrawn only when the element's own picture changed; moving, turning and fading are CSS. A page behind
  // the one on the stage is drawn for the size it will have when it is turned to.
  const wanted = (l, page) => Math.min(3, Math.max(0.25, Math.ceil((l === leaf ? view.z : room(page)) * devicePixelRatio * 4) / 4));
  async function draw(l, n, e, scale) {
    const kinds = app.design.kinds, used = [kinds[e.kind], ...e.fx.map((f) => kinds[f.kind])], find = () => app.design.pages.find((p) => p.id === l.id)?.els.find((q) => q.id === e.id);
    if (n.p === e.p && n.fx === e.fx && n.w === e.w && n.h === e.h && n.scale === scale && n.used?.length === used.length && used.every((k, i) => k === n.used[i])) return;
    Object.assign(n, { p: e.p, fx: e.fx, w: e.w, h: e.h, scale, used }); n.again = true; if (n.live) return; n.live = true; l.waiting++;
    try {
      // One drawing at a time per element: a slider moving faster than the program draws skips to the newest state.
      while (n.again && !n.gone) {
        n.again = false; const q = find(); if (!q) break; await app.face(q); const r = await app.engine.render(q, app.design.kinds, n.scale); if (!r || n.gone) break;
        n.canvas.width = r.bitmap.width; n.canvas.height = r.bitmap.height; n.canvas.getContext("2d", { willReadFrequently: true }).drawImage(r.bitmap, 0, 0); r.bitmap.close?.();
        n.pad = r.pad; n.stopped = r.stopped; if (n.note !== r.note) { n.note = r.note; if (l === leaf) app.fire("note"); } const now = find(); if (now) place(n, now);
      }
    } finally { n.live = false; if (--l.waiting === 0) { if (l === leaf) drawn(); prepare(); } }
  }
  function place(n, e, i) {
    const s = n.box.style, pad = n.pad || 0;
    s.width = `${e.w}px`; s.height = `${e.h}px`; s.transform = `translate(${e.x}px, ${e.y}px) rotate(${e.r}deg)`; s.opacity = e.o; s.mixBlendMode = e.blend; s.display = e.hide ? "none" : ""; if (i != null) s.zIndex = i;
    Object.assign(n.canvas.style, { left: `${-pad}px`, top: `${-pad}px`, width: `${e.w + 2 * pad}px`, height: `${e.h + 2 * pad}px`, visibility: typing.id === e.id ? "hidden" : "" });
  }
  function sync() {
    const page = app.page, opened = page.id !== leaf?.id; Object.assign(board.style, { width: `${page.w}px`, height: `${page.h}px`, background: page.bg });
    if (page.id !== first.id || page.w !== first.w || page.h !== first.h) unpreview();
    if (opened) { const old = leaf; leaf = leafOf(page.id); nodes = leaf.nodes; if (view.fitted) aim(page); leaf.box.style.display = "contents"; if (old) old.box.style.display = "none"; }
    lay(leaf, page, opened); typing.follow(); overlay(); if (opened && !leaf.waiting) drawn(); prepare();
  }
  function lay(l, page, opened) {
    const live = new Set(), nodes = l.nodes, scale = wanted(l, page); l.seen = performance.now(); l.made = { els: page.els, kinds: app.design.kinds, scale };
    page.els.forEach((e, i) => { live.add(e.id); let n = nodes.get(e.id); if (!n) { n = { box: h("div", { class: opened ? "el" : "el fresh" }), canvas: h("canvas") }; n.box.append(n.canvas); l.box.append(n.box); nodes.set(e.id, n); } place(n, e, i); draw(l, n, e, scale); });
    for (const [id, n] of nodes) if (!live.has(id)) { n.box.remove(); n.gone = true; nodes.delete(id); }
  }
  // A typeface of the brand has other files now. The settings of the elements are the same, so nothing else would tell that the
  // letters are not. Pages behind the stage are let go, and the one on it is drawn over what it shows.
  function retype() { for (const l of [...leaves.values()]) if (l !== leaf) drop(l); for (const n of nodes.values()) n.scale = 0; if (leaf) sync(); }
  // Once the page on the stage is drawn and the person's hands are still, the next page is drawn behind it, then the one before.
  // Pages seen longest ago are let go when all of them together hold more than KEEP pixels, which is 64 MB.
  // Whatever ran out of time behind other windows is drawn again when this one shows.
  document.addEventListener("visibilitychange", () => { if (document.hidden) return; let any = false; for (const l of leaves.values()) for (const n of l.nodes.values()) if (n.stopped) { n.stopped = false; n.scale = 0; any = true; } if (any && leaf) sync(); });
  const KEEP = 16e6, pixels = (l) => [...l.nodes.values()].reduce((sum, n) => sum + n.canvas.width * n.canvas.height, 0);
  function prepare() {
    clearTimeout(ahead); ahead = setTimeout(() => {
      if (!leaf || leaf.waiting || busy || typing.id || document.hidden) return; const list = app.design.pages, i = list.indexOf(app.page), near = [list[i + 1], list[i - 1]].filter(Boolean);
      for (const l of [...leaves.values()]) if (!list.some((p) => p.id === l.id)) drop(l);
      const next = near.find((p) => { const l = leaves.get(p.id); return !l || (!l.waiting && (l.made.els !== p.els || l.made.kinds !== app.design.kinds || l.made.scale !== wanted(l, p))); }); if (next) return lay(leafOf(next.id), next, true);
      let held = 0; for (const l of [...leaves.values()].sort((a, b) => b.seen - a.seen)) { held += pixels(l); if (held > KEEP && l !== leaf && !near.some((p) => p.id === l.id)) drop(l); }
    }, 120);
  }
  const settled = () => (leaf?.waiting ? new Promise((f) => idle.push(f)) : Promise.resolve());

  // The page as a picture, composed from the bitmaps already on screen. Used for page thumbnails and for an agent's eyes.
  function picture(max) {
    const page = app.page, k = Math.min(1, max / Math.max(page.w, page.h)), c = h("canvas"), x = c.getContext("2d"); c.width = Math.round(page.w * k); c.height = Math.round(page.h * k);
    x.fillStyle = page.bg; x.fillRect(0, 0, c.width, c.height);
    for (const e of page.els) { const n = nodes.get(e.id); if (e.hide || !n?.canvas.width) continue; const pad = n.pad || 0; x.save(); x.scale(k, k); x.translate(e.x + e.w / 2, e.y + e.h / 2); x.rotate(rad(e.r)); x.globalAlpha = e.o; x.globalCompositeOperation = e.blend === "normal" ? "source-over" : e.blend; x.drawImage(n.canvas, -e.w / 2 - pad, -e.h / 2 - pad, e.w + 2 * pad, e.h + 2 * pad); x.restore(); }
    return c;
  }

  // View: zoom about a point, fit the page, convert coordinates.
  const at = (e) => { const r = stage.getBoundingClientRect(); return { x: (e.clientX - r.left - view.x) / view.z, y: (e.clientY - r.top - view.y) / view.z }; };
  const toScreen = (x, y) => [view.x + x * view.z, view.y + y * view.z];
  function look() { move(); overlay(); app.fire("view"); clearTimeout(zoomTimer); zoomTimer = setTimeout(() => { if (leaf?.id === app.page.id) lay(leaf, app.page, false); }, 180); }
  function zoomTo(z, cx = stage.clientWidth / 2, cy = stage.clientHeight / 2) { z = Math.min(8, Math.max(0.05, z)); view.x = cx - ((cx - view.x) * z) / view.z; view.y = cy - ((cy - view.y) * z) / view.z; view.z = z; view.fitted = false; look(); }
  // Fitting leaves room for the bar and the page's name above, and for “Add a page” below while the strip of pages is hidden.
  const TOP = 102, low = () => ($("app").dataset.pages ? 18 : 72), room = (p) => Math.max(0.05, Math.min((stage.clientWidth - 72) / p.w, (stage.clientHeight - TOP - low()) / p.h));
  const move = () => { board.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`; };
  function aim(p) { view.z = room(p); view.x = (stage.clientWidth - p.w * view.z) / 2; view.y = TOP + (stage.clientHeight - TOP - low() - p.h * view.z) / 2; move(); }
  function fit() { aim(app.page); view.fitted = true; look(); }

  // Picking goes by painted pixels, so a big transparent element does not cover what is under it. Text answers to its box.
  function inside(e, p, slack = 0) { const [x, y] = turnBy(p.x - e.x - e.w / 2, p.y - e.y - e.h / 2, -e.r); return Math.abs(x) <= e.w / 2 + slack && Math.abs(y) <= e.h / 2 + slack ? [x + e.w / 2, y + e.h / 2] : null; }
  function painted(e, p) {
    const n = nodes.get(e.id), slack = 5 / view.z, q = n && inside(e, p, slack); if (!q || !n.canvas.width) return false; if (e.kind === "text") return true;
    const pad = n.pad || 0, k = n.canvas.width / (e.w + 2 * pad), s = Math.max(1, Math.round(slack * k));
    try { const d = n.canvas.getContext("2d").getImageData(Math.round((q[0] + pad) * k) - s, Math.round((q[1] + pad) * k) - s, 2 * s + 1, 2 * s + 1).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 12) return true; return false; } catch { return true; }
  }
  function pick(p) {
    const els = app.page.els.filter((e) => !e.hide), top = [...els].reverse();
    return top.find((e) => painted(e, p)) || top.find((e) => app.sel.has(e.id) && inside(e, p)) || els.filter((e) => inside(e, p) && e.w * e.h < app.page.w * app.page.h * 0.8).sort((a, b) => a.w * a.h - b.w * b.h)[0] || null;
  }
  const family = (e) => (e.group && app.inGroup !== e.group ? app.page.els.filter((q) => q.group === e.group).map((q) => q.id) : [e.id]);

  // The overlay: outlines, handles, guides, the marquee and the marks an agent leaves for a moment on what it changed.
  const corners = (e) => [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => { const [x, y] = turnBy((u - 0.5) * e.w, (v - 0.5) * e.h, e.r || 0); return toScreen(e.x + e.w / 2 + x, e.y + e.h / 2 + y); });
  const outline = (e, cls) => `<polygon class="${cls}" points="${corners(e).map((c) => c.join(",")).join(" ")}"/>`;
  const one = () => { const s = app.els(); return s.length === 1 ? s[0] : s.length ? { ...boundsOf(s), r: 0, many: true } : null; };
  // A handle: a dot on a corner, a bar on a side. The cursor follows the element's turn.
  function grip(box, [x, y], n, a) { const r = box.r || 0, dir = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"][(((Math.round((a + r) / 45) % 4) + 4) % 4)]; return n.length === 2 ? `<circle class="grip" data-h="${n}" cx="${x}" cy="${y}" r="6.5" style="cursor:${dir}"/>` : `<rect class="grip" data-h="${n}" x="${x - 3.5}" y="${y - 10}" width="7" height="20" rx="3.5" transform="rotate(${r + (n === "n" || n === "s" ? 90 : 0)} ${x} ${y})" style="cursor:${dir}"/>`; }
  function overlay() {
    let out = ""; const s = app.els(), box = one(), held = s.some((e) => e.lock);
    if (!s.length && app.onPage && !busy) { const [x, y] = toScreen(0, 0); out += `<rect class="whole-page" x="${x}" y="${y}" width="${app.page.w * view.z}" height="${app.page.h * view.z}"/>`; }
    if (hover && !busy && !app.sel.has(hover)) { const e = app.find(hover); if (e) out += outline(e, "hot"); }
    if (cropping && box) { const c = corners(box), mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; out += outline(box, "halo") + outline(box, "box") + [[c[0], "nw", 45], [c[1], "ne", 135], [c[2], "se", 45], [c[3], "sw", 135], [mid(c[1], c[2]), "e", 0], [mid(c[0], c[3]), "w", 0], [mid(c[0], c[1]), "n", 90], [mid(c[3], c[2]), "s", 90]].map((g) => grip(box, ...g)).join(""); }
    if (box && !typing.id && !cropping) {
      if (box.many) s.forEach((e) => (out += outline(e, "hot"))); out += outline(box, "halo") + outline(box, "box");
      if (!held && !busy) {
        const c = corners(box), mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], line = box.kind === "line", tight = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) < 40 || Math.hypot(c[3][0] - c[0][0], c[3][1] - c[0][1]) < 40;
        if (line) out += grip(box, mid(c[0], c[3]), "w", 0) + grip(box, mid(c[1], c[2]), "e", 0);
        else { out += grip(box, c[0], "nw", 45) + grip(box, c[1], "ne", 135) + grip(box, c[2], "se", 45) + grip(box, c[3], "sw", 135); if (!box.many && !tight) { out += grip(box, mid(c[1], c[2]), "e", 0) + grip(box, mid(c[0], c[3]), "w", 0); if (box.kind !== "text" || box.p.fit) out += grip(box, mid(c[0], c[1]), "n", 90) + grip(box, mid(c[3], c[2]), "s", 90); } }
        if (!line) { const b = mid(c[3], c[2]), [ox, oy] = turnBy(0, 32, box.r || 0), x = b[0] + ox, y = b[1] + oy; out += `<circle class="turn" data-h="turn" cx="${x}" cy="${y}" r="13"/><path class="turnicon" transform="translate(${x - 9} ${y - 9})" d="M13.500 7A5 5 0 0 0 4.600 6.500M4.500 11a5 5 0 0 0 8.900.5M13.800 3.800V7h-3.200M4.200 14.200V11h3.200"/>`; }
      }
    }
    for (const g of guides) { const up = (g.axis === "x") !== (g.kind === "gap"), [x1, y1] = up ? toScreen(g.at, g.from) : toScreen(g.from, g.at), [x2, y2] = up ? toScreen(g.at, g.to) : toScreen(g.to, g.at); out += `<line class="${g.kind === "gap" ? "gap" : "guide"}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`; }
    if (area) { const [x, y] = toScreen(area.x, area.y); out += `<rect class="area" x="${x}" y="${y}" width="${area.w * view.z}" height="${area.h * view.z}"/>`; }
    for (const [id, { name }] of touches) { const e = app.find(id); if (!e || e.hide) continue; const [x, y] = corners(e)[0]; out += outline(e, "touch") + `<g class="touch" style="stroke:none"><rect class="tag" x="${x}" y="${y - 19}" width="${name.length * 6.7 + 12}" height="17" rx="4"/><text x="${x + 6}" y="${y - 7}">${name.replace(/[&<]/g, "")}</text></g>`; }
    over.innerHTML = out; layCrop(); quick(box, held); pins(); frameUp();
  }
  function touched(ids, name = "Agent") { for (const id of ids) { clearTimeout(touches.get(id)?.timer); touches.set(id, { name, timer: setTimeout(() => { touches.delete(id); overlay(); }, 1300) }); } }

  // The page's own bar, above it: its number and name, and copy, delete and add. Below it, a button as wide as the page adds
  // another. Both follow the page as it moves and hide when it reaches past the stage.
  const number = h("span", { class: "num0" }), title = h("input", { class: "name grow", placeholder: "Add a title", "aria-label": "Page name", onchange: () => app.apply([{ op: "page.set", id: app.page.id, set: { name: title.value.trim() || `Page ${app.design.pages.indexOf(app.page) + 1}` } }], "Rename page") }), bin = iconBtn("trash", "Delete this page", () => app.dropPage(app.page.id));
  const pagebar = h("div", { id: "pagebar" }, number, title, iconBtn("copy", "Copy this page", () => app.copyPage(app.page.id)), bin, iconBtn("plus", "Add a page", () => app.addPage())), adder = h("button", { id: "addpage", class: "btn", type: "button", onclick: () => app.addPage() }, icon("plus"), "Add a page"); float.append(pagebar, adder);
  function frameUp() {
    const p = app.page, wide = Math.max(230, p.w * view.z), x = view.x + (p.w * view.z - wide) / 2, low = view.y + p.h * view.z, list = app.design.pages; pagebar.hidden = view.y < 96 || busy; adder.hidden = !!$("app").dataset.pages || low > stage.clientHeight - 30 || busy;
    Object.assign(pagebar.style, { left: `${x}px`, top: `${view.y - 40}px`, width: `${wide}px` }); Object.assign(adder.style, { left: `${x}px`, top: `${low + 16}px`, width: `${wide}px` }); bin.disabled = list.length < 2;
    number.textContent = `Page ${list.indexOf(p) + 1}`; if (document.activeElement !== title) title.value = /^Page \d*$/.test(p.name) ? "" : p.name;
  }

  // The small bar by a selection: above it, or below when it would run into the bar at the top.
  function quick(box, held) {
    $("quick")?.remove(); if (!box || busy || typing.id || placing || cropping) return;
    const c = corners(box), x = (Math.min(...c.map((p) => p[0])) + Math.max(...c.map((p) => p[0]))) / 2, y = Math.min(...c.map((p) => p[1])) - 56;
    const bar = h("div", { id: "quick" }, h("button", { class: "btn small ask", type: "button", onclick: () => talk(bar) }, icon("comment"), "Comment"), app.link && iconBtn("out", "Copy for agent (⇧⌘C)", () => app.link.take(undefined, bar)), iconBtn("copy", "Duplicate", app.duplicate), iconBtn(held ? "unlock" : "lock", held ? "Unlock" : "Lock: nobody can change it, agents included", app.toggleLock), iconBtn("trash", "Delete", app.remove), iconBtn("more", "More", (e) => app.menu(e.currentTarget)));
    bar.style.left = `${Math.min(stage.clientWidth - 150, Math.max(150, x))}px`; bar.style.top = `${y < 62 ? Math.min(stage.clientHeight - 52, Math.max(62, Math.max(...c.map((p) => p[1])) + 54)) : y}px`; float.append(bar);
  }
  // A comment box beside the selection or a point. Enter keeps the comment here; with ⌘ it goes to the agent at once.
  function talk(anchor, point = null) {
    const under = point && pick(point), ids = point ? (under ? [under.id] : []) : [...app.sel], t = h("textarea", { class: "field", rows: 3, placeholder: "What should change?", "aria-label": "Comment", onkeydown: (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go(e.metaKey || e.ctrlKey); } } });
    const go = (now) => { if (!t.value.trim()) return; closePops(); app.comment({ text: t.value.trim(), ids, point, now }); };
    const box = pop(anchor, h("div", { style: { width: "300px", display: "grid", gap: "10px" } }, t, h("div", { class: "row" }, h("span", { class: "grow" }), app.link && h("button", { class: "btn small", type: "button", title: "Comment and send (⌘↩)", onclick: () => go(true) }, "Send now"), h("button", { class: "btn main small", type: "button", title: "Comment (↩)", onclick: () => go(false) }, "Comment")))); if (!point) clear(box, ids); t.focus();
  }
  // Move the comment box off what it is about, so that both can be seen: to the right of it, else to the left, below or above.
  // Something that fills the stage leaves no such place, and the box stays under the small bar.
  function clear(box, ids) {
    const all = ids.map(app.find).filter(Boolean).map(bounds), s = stage.getBoundingClientRect(), w = box.offsetWidth, t = box.offsetHeight; if (!all.length) return;
    const [x0, y0] = toScreen(Math.min(...all.map((b) => b.x)), Math.min(...all.map((b) => b.y))), [x1, y1] = toScreen(Math.max(...all.map((b) => b.x + b.w)), Math.max(...all.map((b) => b.y + b.h)));
    const fits = ([x, y]) => x >= s.left + 8 && y >= s.top + 8 && x + w <= s.right - 8 && y + t <= s.bottom - 8, level = Math.max(s.top + 8, Math.min(s.bottom - 8 - t, s.top + y0)), middle = Math.max(s.left + 8, Math.min(s.right - 8 - w, s.left + (x0 + x1 - w) / 2));
    const place = [[s.left + x1 + 14, level], [s.left + x0 - 14 - w, level], [middle, s.top + y1 + 14], [middle, s.top + y0 - 14 - t]].find(fits); if (place) Object.assign(box.style, { left: `${place[0]}px`, top: `${place[1]}px` });
  }
  // A pin put on an element keeps its place on it as the element moves, turns or changes size; any other sits at the corner or point.
  const spot = (c, e) => { if (!e) return [c.x, c.y]; if (c.u == null) return [bounds(e).x + bounds(e).w, bounds(e).y]; const a = rad(e.r), x = (c.u - 0.5) * e.w, y = (c.v - 0.5) * e.h; return [e.x + e.w / 2 + x * Math.cos(a) - y * Math.sin(a), e.y + e.h / 2 + x * Math.sin(a) + y * Math.cos(a)]; };
  function pins() {
    float.querySelectorAll(".pin").forEach((p) => p.remove()); if (busy) return;
    app.talk.forEach((c, i) => { if (c.done || c.page !== app.page.id) return; const e = c.el && app.find(c.el); if (c.el && !e) return; if (!e && c.x == null) return; const [x, y] = toScreen(...spot(c, e)); const p = h("button", { type: "button", class: `pin${app.thread === c.id ? " on" : ""}${c.waiting ? " sent" : ""}${c.waiting && app.link?.busy ? " busy" : ""}`, title: c.text, onclick: () => app.openThread(c.id) }, String(i + 1)); p.style.left = `${x}px`; p.style.top = `${y}px`; float.append(p); });
  }

  // Dragging. `move(dx, dy, event)` gets the distance in page pixels; nothing happens until the pointer has gone 3 px.
  function drag(e, move, done = () => {}) {
    const a = { x: e.clientX, y: e.clientY }; let live = false; app.gesture(); stage.setPointerCapture(e.pointerId);
    const on = (m) => { if (fingers.size > 1) return; if (!live && Math.hypot(m.clientX - a.x, m.clientY - a.y) < 3) return; live = busy = true; move((m.clientX - a.x) / view.z, (m.clientY - a.y) / view.z, m); };
    const off = (m) => { stage.removeEventListener("pointermove", on); stage.removeEventListener("pointerup", off); stage.removeEventListener("pointercancel", off); busy = false; guides = []; area = null; done(live, m); app.gesture(); overlay(); app.fire("rest"); };
    stage.addEventListener("pointermove", on); stage.addEventListener("pointerup", off); stage.addEventListener("pointercancel", off);
  }
  const rest = () => app.page.els.filter((e) => !e.hide && !app.sel.has(e.id)).map(bounds), tol = () => 6 / view.z;
  function moveSel(e) {
    let base = null, others;
    drag(e, (dx, dy, m) => {
      if (!base) { if (m.altKey) app.duplicate(0, "move"); base = app.els().filter((q) => !q.lock); others = rest(); } if (!base.length) return;
      if (m.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
      const b = boundsOf(base), s = m.metaKey ? { dx: 0, dy: 0, guides: [] } : snapMove({ ...b, x: b.x + dx, y: b.y + dy }, others, app.page, tol()), tx = s.dx ? dx + s.dx : Math.round(b.x + dx) - b.x, ty = s.dy ? dy + s.dy : Math.round(b.y + dy) - b.y; guides = s.guides;
      app.apply(base.map((q) => ({ op: "set", id: q.id, set: { x: q.x + tx, y: q.y + ty } })), `Move ${app.nameOf(base)}`, "move");
    });
  }
  // Resizing. Text scales its type from a corner and rewraps from a side; a line moves one end; several scale together.
  function stretch(e, handle) {
    const base = app.els(), b = one(), others = rest();
    drag(e, (dx, dy, m) => {
      let ops;
      if (b.kind === "line") {
        const [ux, uy] = turnBy(b.w / 2, 0, b.r), cx = b.x + b.w / 2, cy = b.y + b.h / 2, far = handle === "e" ? [cx - ux, cy - uy] : [cx + ux, cy + uy]; let px = (handle === "e" ? cx + ux : cx - ux) + dx, py = (handle === "e" ? cy + uy : cy - uy) + dy, a = (Math.atan2(py - far[1], px - far[0]) * 180) / Math.PI; const w = Math.max(4, Math.hypot(px - far[0], py - far[1])), near = Math.round(a / 45) * 45; if (m.shiftKey ? true : Math.abs(a - near) < 2) a = m.shiftKey ? Math.round(a / 15) * 15 : near;
        const [vx, vy] = turnBy(w / 2, 0, a); ops = [{ op: "set", id: b.id, set: { x: far[0] + vx - w / 2, y: far[1] + vy - b.h / 2, w, r: handle === "e" ? a : a + 180 } }];
      } else if (b.many) {
        const ax = handle.includes("w") ? b.x + b.w : b.x, ay = handle.includes("n") ? b.y + b.h : b.y, f = Math.max(0.02, Math.max((b.w + (handle.includes("w") ? -dx : dx)) / b.w, (b.h + (handle.includes("n") ? -dy : dy)) / b.h));
        ops = base.map((q) => ({ op: "set", id: q.id, set: { x: ax + (q.x - ax) * f, y: ay + (q.y - ay) * f, w: q.w * f, h: q.h * f, ...sizes(q, f) } }));
      } else {
        const corner = handle.length === 2, keep = corner && (b.kind === "shape" ? m.shiftKey : !m.shiftKey || b.kind === "text"); let q = resizeEl(b, handle, dx, dy, { keep, centre: m.altKey }); guides = [];
        if (!b.r && !keep && !m.metaKey && !m.altKey) { const s = snapResize(q, handle, others, app.page, tol()); guides = s.guides; q = { ...q, ...s.box }; }
        if (!b.r && !m.metaKey) { const x = Math.round(q.x), y = Math.round(q.y); q = { ...q, x, y, w: Math.max(1, Math.round(q.x + q.w) - x), h: Math.max(1, Math.round(q.y + q.h) - y) }; }
        const f = q.w / b.w, set = { x: q.x, y: q.y, w: q.w, h: q.h }; if (b.kind === "text" && corner && !b.p.fit) Object.assign(set, { "p.size": b.p.size * f }); ops = [{ op: "set", id: b.id, set }];
      }
      app.apply(ops, `Resize ${app.nameOf(base)}`, "resize"); if (b.kind === "text" && !b.p.fit && handle.length === 1) app.fitText(b.id, "resize");
    });
  }
  function turn(e) {
    const base = app.els(), b = one(), cx = b.x + b.w / 2, cy = b.y + b.h / 2, p0 = at(e), a0 = Math.atan2(p0.y - cy, p0.x - cx);
    drag(e, (dx, dy, m) => {
      const p = at(m); let d = ((Math.atan2(p.y - cy, p.x - cx) - a0) * 180) / Math.PI; const to = (b.many ? 0 : b.r) + d, near = Math.round(to / 45) * 45; if (m.shiftKey) d += Math.round(to / 15) * 15 - to; else if (Math.abs(to - near) < 3) d += near - to;
      app.apply(base.map((q) => { const [x, y] = turnBy(q.x + q.w / 2 - cx, q.y + q.h / 2 - cy, d); return { op: "set", id: q.id, set: { x: cx + x - q.w / 2, y: cy + y - q.h / 2, r: ((((q.r + d + 180) % 360) + 360) % 360) - 180 } }; }), `Turn ${app.nameOf(base)}`, "turn");
    });
  }
  // Cropping. The whole picture shows faintly around its frame. Dragging it slides the picture, a handle moves an edge of the
  // frame while the picture stays put, and the slider makes the picture larger inside the frame. crop.js does the sums.
  async function crop(id) {
    const e = app.find(id); if (!e || e.lock || e.kind !== "image" || !e.p.src || cropping?.id === id) return; endEdit(); endCrop();
    const art = new Image(); art.src = e.p.src; try { await art.decode(); } catch { return toast("That picture could not be opened"); }
    const now = app.find(id); if (!now) return; const size = { w: art.naturalWidth || 512, h: art.naturalHeight || 512 };
    const slider = h("input", { type: "range", min: 0, max: 100, step: 0.5, "aria-label": "Zoom", oninput: () => cropSet(zoomPicture(app.find(id), size, 20 ** (slider.value / 100))), onchange: () => app.gesture() });
    const bar = h("div", { id: "cropbar" }, h("span", { class: "muted" }, "Zoom"), slider, h("button", { class: "btn", type: "button", onclick: () => { app.gesture(); cropSet({ "p.zoom": 1, "p.px": 0.5, "p.py": 0.5 }); app.gesture(); } }, "Reset"), h("button", { class: "btn main", type: "button", onclick: () => { endCrop(); stage.focus(); } }, "Done"));
    Object.assign(art, { className: "whole", alt: "", draggable: false }); app.select([id]); app.gesture(); cropping = { id, size, art, bar, slider }; float.append(art, bar); const first = cropStart(now, size); if (first) cropSet(first); app.gesture(); overlay();
  }
  function endCrop() { if (!cropping) return; const c = cropping; cropping = null; c.art.remove(); c.bar.remove(); app.gesture(); overlay(); }
  const cropSet = (set) => app.apply([{ op: "set", id: cropping.id, set }], `Crop ${app.find(cropping.id).name}`, "crop");
  // A flipped picture is drawn mirrored, so distances are mirrored across the element's own axes before crop.js sees them.
  const mirrored = (e) => { const f = e.fx.find((q) => q.kind === "flip" && q.on); return f ? [(f.p.across ?? true) ? -1 : 1, f.p.down ? -1 : 1] : [1, 1]; };
  const through = (e, dx, dy) => { const [mx, my] = mirrored(e), [x, y] = turnBy(dx, dy, -e.r); return turnBy(x * mx, y * my, e.r); };
  function cropMove(e) { const base = app.find(cropping.id), { size } = cropping; drag(e, (dx, dy) => cropSet(movePicture(base, size, ...through(base, dx, dy)))); }
  function cropEdge(e, handle) {
    const base = app.find(cropping.id), { size } = cropping, [mx, my] = mirrored(base), swap = { e: "w", w: "e", n: "s", s: "n" }, h2 = [...handle].map((c) => ("ew".includes(c) ? mx < 0 : my < 0) ? swap[c] : c).join("");
    drag(e, (dx, dy) => { const q = cropFrame(base, size, h2, ...through(base, dx, dy)), cx = base.x + base.w / 2, cy = base.y + base.h / 2, [sx, sy] = through(base, q.x + q.w / 2 - cx, q.y + q.h / 2 - cy); cropSet({ ...q, x: cx + sx - q.w / 2, y: cy + sy - q.h / 2 }); });
  }
  // The whole picture as a box on the page, to tell a press on it from a press beside it.
  const place0 = (e, b) => { const [mx, my] = mirrored(e), [ox, oy] = turnBy(mx * (b.x + b.w / 2 - e.w / 2), my * (b.y + b.h / 2 - e.h / 2), e.r); return { x: e.x + e.w / 2 + ox - b.w / 2, y: e.y + e.h / 2 + oy - b.h / 2, w: b.w, h: b.h }; };
  function layCrop() {
    if (!cropping) return; const e = app.find(cropping.id); if (!e || e.lock || !app.sel.has(e.id) || app.sel.size > 1) return endCrop();
    const { art, bar, slider, size } = cropping, b = whole(e, size), [mx, my] = mirrored(e), x1 = -b.x, y1 = -b.y, x2 = x1 + e.w, y2 = y1 + e.h, p = (...q) => q.map((n, i) => `${n}px${i % 2 ? "," : ""}`).join(" ").replace(/,$/, "");
    Object.assign(art.style, { width: `${b.w}px`, height: `${b.h}px`, transform: `translate(${view.x}px, ${view.y}px) scale(${view.z}) translate(${e.x + e.w / 2}px, ${e.y + e.h / 2}px) rotate(${e.r}deg) scale(${mx}, ${my}) translate(${b.x - e.w / 2}px, ${b.y - e.h / 2}px)`, clipPath: `polygon(evenodd, ${p(0, 0, b.w, 0, b.w, b.h, 0, b.h, 0, 0, x1, y1, x2, y1, x2, y2, x1, y2, x1, y1, 0, 0)})` });
    if (document.activeElement !== slider) slider.value = (Math.log(Math.max(1, e.p.zoom ?? 1)) / Math.log(20)) * 100; slider.style.setProperty("--v", `${slider.value}%`);
    const c = corners(e), x = (Math.min(...c.map((q) => q[0])) + Math.max(...c.map((q) => q[0]))) / 2, y = Math.max(...c.map((q) => q[1])) + 22; bar.style.left = `${Math.min(stage.clientWidth - 170, Math.max(170, x))}px`; bar.style.top = `${Math.max(8, Math.min(stage.clientHeight - 50, y))}px`;
  }
  function marquee(e) { const a = at(e), was = e.shiftKey ? [...app.sel] : []; drag(e, (dx, dy) => { area = { x: Math.min(a.x, a.x + dx), y: Math.min(a.y, a.y + dy), w: Math.abs(dx), h: Math.abs(dy) }; const hit = app.page.els.filter((q) => { const b = bounds(q); return !q.hide && !q.lock && b.x < area.x + area.w && b.x + b.w > area.x && b.y < area.y + area.h && b.y + b.h > area.y; }); app.select([...was, ...hit.flatMap(family)]); }, (moved) => { if (moved || e.shiftKey) return; app.onPage = a.x >= 0 && a.y >= 0 && a.x <= app.page.w && a.y <= app.page.h; app.select([]); }); }
  function pan(e) { const v = { ...view }, a = [e.clientX, e.clientY]; stage.classList.add("panning"); stage.setPointerCapture(e.pointerId); const on = (m) => { view.fitted = false; view.x = v.x + m.clientX - a[0]; view.y = v.y + m.clientY - a[1]; look(); }; stage.addEventListener("pointermove", on); stage.addEventListener("pointerup", () => { stage.removeEventListener("pointermove", on); stage.classList.remove("panning"); }, { once: true }); }

  stage.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch") { fingers.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.size > 1) return; }
    if (e.target.closest?.("#quick, #cropbar, #pagebar, #addpage, .pin, #edit, #opening, #send")) return; stage.focus({ preventScroll: true }); endEdit();
    if (e.button === 1 || space) return pan(e); if (e.button !== 0) return;
    if (cropping && e.button === 0) { const n = e.target.dataset?.h, q = app.find(cropping.id), b = whole(q, cropping.size); if (n) return cropEdge(e, n); if (inside({ ...q, ...place0(q, b) }, at(e))) return cropMove(e); endCrop(); }
    if (placing === "style") { const hit = pick(at(e)); if (hit) app.wear(family(hit)); if (!hit || !e.shiftKey) { place_(null); untoast(); } return; }
    if (placing) { const p = at(e), spot = { x: e.clientX, y: e.clientY }; place_(null); untoast(); return talk(spot, p); }
    const grip = e.target.dataset?.h; if (grip) return grip === "turn" ? turn(e) : stretch(e, grip);
    const hit = pick(at(e)); if (!hit) { app.inGroup = null; return marquee(e); }
    const ids = family(hit), had = ids.every((i) => app.sel.has(i)); if (hit.group !== app.inGroup) app.inGroup = null;
    if (e.shiftKey) app.select(had ? [...app.sel].filter((i) => !ids.includes(i)) : [...app.sel, ...ids]); else if (!had) app.select(ids);
    if (hit.lock) return marquee(Object.assign(e, {})); moveSel(e);
  });
  stage.addEventListener("pointermove", (e) => {
    if (fingers.has(e.pointerId)) { const was = [...fingers.values()]; fingers.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.size === 2) { const now = [...fingers.values()], r = stage.getBoundingClientRect(), gap = (q) => Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]), mid = (q) => [(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2]; view.x += mid(now)[0] - mid(was)[0]; view.y += mid(now)[1] - mid(was)[1]; zoomTo((view.z * gap(now)) / (gap(was) || 1), mid(now)[0] - r.left, mid(now)[1] - r.top); } return; }
    if (busy || typing.id || e.buttons) return; const id = e.target.closest?.("#quick, #pagebar, #addpage, .pin, #send") ? null : pick(at(e))?.id || null; if (id !== hover) { hover = id; overlay(); }
  });
  for (const t of ["pointerup", "pointercancel"]) stage.addEventListener(t, (e) => fingers.delete(e.pointerId));
  stage.addEventListener("pointerleave", () => { if (hover) { hover = null; overlay(); } });
  stage.addEventListener("wheel", (e) => { e.preventDefault(); const r = stage.getBoundingClientRect(); if (e.ctrlKey || e.metaKey) zoomTo(view.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), e.clientX - r.left, e.clientY - r.top); else { view.x -= e.deltaX; view.y -= e.deltaY; view.fitted = false; look(); } }, { passive: false });
  stage.addEventListener("dblclick", (e) => { if (cropping || e.target.closest?.("#quick, #cropbar, #pagebar, #addpage, .pin, #edit, #send")) return; const hit = pick(at(e)); if (!hit || hit.lock) return; if (hit.group && app.inGroup !== hit.group) { app.inGroup = hit.group; app.select([hit.id]); } if (hit.kind === "text") edit(hit.id); else if (hit.kind === "image" && hit.p.src) crop(hit.id); else if (!hit.group) app.panel("tweak", true); });
  stage.addEventListener("contextmenu", (e) => { e.preventDefault(); if (e.target.closest?.("#edit")) return; const hit = pick(at(e)); if (hit && !app.sel.has(hit.id)) app.select(family(hit)); else if (!hit) app.select([]); app.menu({ x: e.clientX, y: e.clientY }, at(e)); });

  function place_(what) { placing = what; stage.style.cursor = what === "style" ? "copy" : what ? "crosshair" : ""; overlay(); app.fire("placing"); }

  addEventListener("keydown", (e) => { if (e.code === "Space" && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName)) { space = true; stage.classList.add("pan"); e.preventDefault(); } });
  addEventListener("keyup", (e) => { if (e.code === "Space") { space = false; stage.classList.remove("pan"); } });
  new ResizeObserver(() => (view.fitted ? fit() : look())).observe(stage);
  app.on("view", typing.lay);
  return { crop, endCrop, isCropping: () => !!cropping, place: place_, placing: () => placing, under: pick, nudge: (dx, dy) => { const e = app.find(cropping.id); cropSet(movePicture(e, cropping.size, ...through(e, dx, dy))); }, spot, sync, overlay, fit, zoomTo, view, at, picture, settled, retype, touched, edit, endEdit, typing, talk, get nodes() { return nodes; }, isBusy: () => busy, comment: () => { place_(placing ? null : "comment"); if (placing) toast("Click where the comment belongs"); }, notes: () => app.page.els.map((e) => ({ id: e.id, note: nodes.get(e.id)?.note })).filter((n) => n.note) };
}
