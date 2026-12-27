// Home calls createRooms to keep one editor ready off screen and to own the address, focus and lifetime of each editor frame.
// shell.js finds this host from /edit?wait. editor.js hands it the callbacks for a room, and rooms.test.js stands in for the window.

const WAIT = 4000;
const address = (id) => `/edit?design=${encodeURIComponent(id)}`;
const deferred = () => { let give; const promise = new Promise((resolve) => { give = resolve; }); return { promise, give }; };

export function createRooms({ home, cover, artFor, tell, download, failed }, win = globalThis) {
  const doc = win.document, { location, history } = win, saving = new Set();
  let spare = null, room = null, turn = 0, focus = null, hinted;

  // Only the app's own Home and design addresses can be shown in this document.
  function route(to) {
    const url = new URL(to, location.href);
    if (url.origin !== location.origin) return null;
    if (url.pathname === "/") return { hash: url.hash };
    const id = url.searchParams.get("design");
    return url.pathname === "/edit" && id ? { id } : null;
  }

  function mark(r, on) {
    r.frame.classList.toggle("on", on);
    r.frame.inert = !on;
    r.frame.setAttribute("aria-hidden", String(!on));
  }
  function prepare() {
    if (spare) return spare;
    const frame = doc.createElement("iframe"), r = { frame, given: deferred(), ready: deferred(), hinted };
    hinted = undefined;
    frame.className = "room"; frame.title = "Editor"; frame.tabIndex = -1; frame.src = "/edit?wait";
    mark(r, false); spare = r; doc.body.append(frame);
    return r;
  }
  // A room that was never shown cannot have edits. Wake any waiting callbacks and release it immediately.
  function discard() {
    const r = spare; if (!r) return;
    spare = null; win.clearTimeout(r.timer); r.given.give(null); r.ready.give();
    try { r.app?.cancel?.(); } finally { r.frame.remove(); }
  }
  function begin(id, art) {
    if (room?.id === id || spare?.id === id) return;
    if (spare?.id) discard();
    const r = prepare(); r.id = id; r.given.give({ id, art: art ?? artFor(id) });
    r.timer = win.setTimeout(() => { if (spare === r) { discard(); prepare(); } }, WAIT);
  }
  function hint(id) {
    const r = spare; if (!r) { hinted = id; return; }
    if (r.id || room?.id === id) return;
    r.hinted = id; r.warm?.(id);
  }
  function arrive(child, { warm, ...app }) {
    const r = spare; if (r?.frame.contentWindow !== child) return null;
    r.warm = warm; r.app = app;
    if (!r.id && r.hinted) warm?.(r.hinted);
    return r.given.promise;
  }
  function built(child, app) {
    const r = [spare, room].find((r) => r?.frame.contentWindow === child); if (!r) return;
    r.app = app; r.ready.give();
    if (r === room) app.shown?.();
  }

  // Remove the room from sight before saving. Even a rejected flush has to settle before its frame goes away.
  function retire(r) {
    if (!r) return;
    mark(r, false); saving.add(r);
    const done = () => { saving.delete(r); r.frame.remove(); };
    // Start saving now so the editor can commit a field that is still focused.
    try { Promise.resolve(r.app?.close?.()).then(done, done); } catch { done(); }
  }
  const push = (to, back) => { if (!back && location.pathname + location.search + location.hash !== to) history.pushState(null, "", to); };
  async function enter(id, { art, back = false } = {}) {
    const now = ++turn;
    if (room?.id === id) { if (spare?.id) { discard(); prepare(); } push(address(id), back); return; }
    begin(id, art);
    const r = spare; win.clearTimeout(r.timer);
    let limit;
    await Promise.race([r.ready.promise, new Promise((resolve) => { limit = win.setTimeout(resolve, WAIT); })]);
    win.clearTimeout(limit);
    if (now !== turn || spare !== r) return;
    if (!r.app) {
      // If the frame's script did not start, stay with what was already on screen.
      discard(); prepare();
      if (back) history.replaceState(null, "", room ? address(room.id) : "/");
      failed(room?.frame.contentWindow);
      return;
    }
    const old = room; spare = null; room = r;
    if (!old) focus = doc.activeElement;
    retire(old);
    cover(true); mark(r, true); push(address(id), back);
    r.frame.focus({ preventScroll: true }); r.app.shown?.(); prepare();
  }
  function out(hash = "", back = false) {
    ++turn;
    if (spare?.id) discard();
    const old = room; room = null; retire(old); push("/", back);
    cover(false); tell({ type: "title", title: "Desma" });
    if (focus?.isConnected) focus.focus({ preventScroll: true });
    focus = null; home(hash); if (old || !spare) prepare();
  }
  function go(to, { from, back = false } = {}) {
    // A timer or request from an editor that is already leaving must not navigate the next editor.
    if (from && room?.frame.contentWindow !== from) return;
    const where = route(to);
    if (where?.id) return enter(where.id, { back });
    if (where) return out(where.hash, back);
    const now = ++turn; if (spare?.id) { discard(); prepare(); }
    // The native window handles outside links only when the main page starts the navigation.
    if (from) win.setTimeout(() => { if (now === turn) location.href = to; }, 0);
    else location.href = to;
  }
  function message(child, value) {
    // Hidden work may need the server back. Only the room on screen can change the window's title or move it.
    if (room?.frame.contentWindow === child || (value.type === "lost" && (spare?.frame.contentWindow === child || [...saving].some((r) => r.frame.contentWindow === child)))) tell(value);
  }
  win.addEventListener("popstate", () => go(location.href, { back: true }));
  // Run the download click in a main frame task, just as with a link out of the app.
  const save = (name, blob) => new Promise((resolve) => win.setTimeout(resolve, 0)).then(() => download(name, blob));
  return (win.rooms = { prepare, begin, enter, hint, near: (to) => !!route(to), go, arrive, built, tell: message, download: save,
    get guest() { return room?.frame.contentWindow; }, get opening() { return !!spare?.id; } });
}
