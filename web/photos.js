// The Photos panel: openly licensed pictures from six free archives, searched from the editor. Thumbnails come
// straight from the archives; a picture is stored only when someone takes it. What an agent looked for is listed here too, so
// that its other finds are one click away. panels.js calls createPhotos(app, kit) once; editor.js passes it an agent's finds.
import { h, icon, columns, toast } from "./ui.js";
import { host, inApp, travel } from "./shell.js";

const SHAPES = [["", "Any"], ["wide", "Wide"], ["tall", "Tall"], ["square", "Square"]];
const plain = (words) => words.trim().replace(/\s+/g, " ");
// The same line that "desma credits" prints, for one picture.
const credit = (p) => `"${p.title}"${p.author ? ` by ${p.author}` : ""}, ${p.licence}${p.licenceUrl ? ` (${p.licenceUrl})` : ""}, ${p.archive}: ${p.page}`;
const copy = (text, said) => navigator.clipboard.writeText(text).then(() => toast(said), () => toast("That could not be copied"));
// The Mac opens archive pages in the system browser from the main frame. Browser editors still open a new tab.
const openPage = (to) => host && inApp ? travel(to) : window.open(to, "_blank", "noopener");

// Some archives give no size, or only the proportions. Width over height, or 0 until the picture itself is there.
const ratio = (p) => (p.w && p.h ? p.w / p.h : p.ratio || 0);

export function createPhotos(app, kit) {
  // `past` keeps the searches of this sitting, newest first. Going back to one asks nobody again: Openverse allows ten a day.
  const past = []; let now = null, shape = "", stop = null, owed = [];
  const box = h("input", { class: "field", type: "search", placeholder: "Search photos and engravings", "aria-label": "Search photos and engravings", onkeydown: (e) => { if (e.key === "Enter") search(box.value); }, oninput: () => { if (!box.value) { now = null; show(); } } });
  const shapes = h("div", { class: "seg", role: "group", "aria-label": "Shape" }, SHAPES.map(([id, label]) => h("button", { type: "button", "data-shape": id, onclick: () => { shape = id; if (now && box.value.trim()) search(box.value); else show(); } }, label)));
  const body = h("div", { class: "scroll" }), foot = h("div", { class: "foot" });

  async function search(text) {
    const words = plain(text); if (!words) return; box.value = words; stop?.abort();
    const known = past.find((s) => !s.by && s.shape === shape && s.words.toLowerCase() === words.toLowerCase()); if (known) { now = known; return show(); }
    const mine = (stop = new AbortController()), run = (now = { words, shape, busy: true, photos: [], notes: [] }); show();
    try { Object.assign(run, await app.store.listPhotos({ words, shape }, { signal: mine.signal })); remember(run); }
    catch (e) { if (mine.signal.aborted) return; run.error = e.message; }
    run.busy = false; if (now === run) show();
  }
  function remember(run) { const old = past.findIndex((s) => s.words.toLowerCase() === run.words.toLowerCase() && s.shape === run.shape && s.by === run.by); if (old >= 0) past.splice(old, 1); past.unshift(run); past.length = Math.min(past.length, 12); }
  function open(run) { now = run; shape = run.shape || ""; box.value = run.words; show(); }

  // Take a picture. One from an agent's search is stored already; one from a list is fetched now, which takes a moment.
  async function take(p, node, then) {
    if (node.classList.contains("busy")) return;
    if (!p.src) { node.classList.add("busy"); try { const { src, w, h: tall } = await app.store.keepPhoto(p.id); Object.assign(p, { src, w, h: tall }); } catch (e) { return toast(e.message); } finally { node.classList.remove("busy"); } }
    then({ src: p.src, w: p.w, h: p.h, name: p.title.slice(0, 80) }); owing();
  }
  const chosen = () => { const s = app.els(); return s.length === 1 && s[0].kind === "image" && !s[0].lock ? s[0] : null; };
  function tile(p) {
    const pic = h("img", { src: p.thumb || p.src, alt: p.title, loading: "lazy", referrerpolicy: "no-referrer", style: ratio(p) ? { "aspect-ratio": String(ratio(p)) } : { "min-height": "90px" }, onload: () => { pic.style.minHeight = ""; p.ratio ||= pic.naturalWidth / pic.naturalHeight; }, onerror: () => node.remove() });
    const node = kit.tile(pic, "", (at) => take(p, node, (d) => app.addImage(d, at)), () => [["Add to the page", "plus", () => take(p, node, (d) => app.addImage(d, null))], ["Put it in the selected picture", "picture", chosen() && (() => take(p, node, (d) => app.replaceImage(chosen()?.id, d.src)))], "-", ["Copy its credit", "copy", () => copy(credit(p), "The credit is copied")], ["Open its page", "page", () => openPage(p.page)]], `${p.title}\n${[p.author, p.licence, p.archive].filter(Boolean).join(", ")}`);
    return node;
  }

  // Licences such as CC BY ask for a credit, so the ones this design needs can be copied from the foot of the panel.
  async function owing() { if (!app.store.credits) return; owed = await app.store.flush().catch(() => {}).then(() => app.store.credits()).catch(() => []); footer(); }
  function footer() { foot.hidden = !owed.length; foot.replaceChildren(h("button", { class: "btn line wide", type: "button", title: "Title, author, licence and source of each picture from the archives in this design", onclick: () => copy(owed.map((c) => c.line).join("\n"), owed.length === 1 ? "The credit is copied" : `${owed.length} credits are copied`) }, icon("copy"), owed.length === 1 ? "Copy the picture's credit" : `Copy the credits of ${owed.length} pictures`)); }

  // Six archives are asked at once, and the search names those that failed. The others still answer, so one line is enough.
  const silent = (notes) => notes.map((n) => /^(.+?) gave nothing: /.exec(n)?.[1]).filter(Boolean);
  const listed = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]);
  const told = (notes) => { const names = silent(notes); return [...notes.filter((n) => !/^(Tried|Found) | gave nothing: /.test(n)), names.length > 0 && `${listed(names)} did not answer.`]; };
  // Nothing found and nobody answered are different things to a person: only the first is about their words.
  function failure(s) {
    const none = /^No open picture was found\./.test(s.error), quiet = none ? (s.error.match(/ gave nothing: /g) || []).length : 0;
    return [h("p", { class: "empty", role: "alert" }, quiet > 3 ? "Most of the archives did not answer. Try again in a moment." : none ? `Nothing was found for “${s.words}”. Try fewer or other words.` : /^No network here/.test(s.error) ? "There is no internet connection." : s.error),
      (quiet > 0 || !none) && h("div", { class: "row pair" }, h("button", { class: "btn line grow", type: "button", onclick: () => search(s.words) }, "Try again"))];
  }
  function show() {
    for (const b of shapes.children) b.setAttribute("aria-pressed", String(b.dataset.shape === shape));
    const s = now, notes = s ? [...told(s.notes || []), s.problem].filter(Boolean) : [];
    body.replaceChildren(...[
      !s && h("p", { class: "empty" }, "Openly licensed photographs, paintings, prints, engravings and maps from Wikimedia Commons, Openverse, The Met, the Cleveland Museum of Art, Wellcome Collection and NASA."),
      !s && past.length > 0 && kit.sec("Searched before", past.map((q) => h("button", { type: "button", class: "found", onclick: () => open(q) }, h("img", { src: q.photos[0]?.thumb || q.photos[0]?.src, alt: "" }), h("span", { class: "grow" }, h("b", { class: "cut" }, q.words), h("span", { class: "cut" }, [q.by && `${q.by} looked for this`, `${q.photos.length} picture${q.photos.length === 1 ? "" : "s"}`].filter(Boolean).join(", ")))))),
      s?.busy && h("div", { class: "work", role: "status" }, h("span", { class: "grow" }, `Searching for “${s.words}”`)),
      ...(s?.error ? failure(s) : []),
      s?.photos.length > 0 && columns(s.photos, tile, (p) => 1 / (ratio(p) || 1)),
      notes.length > 0 && !s.busy && h("p", { class: "empty", style: { "padding-top": "12px" } }, notes.join(" ")),
    ].filter(Boolean));
  }
  show(); footer();
  return {
    draw() { owing(); return [h("div", { class: "top" }, h("label", { class: "look" }, icon("find"), box), shapes), body, foot]; },
  };
}
