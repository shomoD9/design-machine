// What the Mac app and the pages say to each other. home.js and editor.js call shell(actions) once at the start.
// In a browser there is no app around the page, so nothing here does anything and the page works the same.
// Only the waiting editor uses the outer shell. Claude's page and other frames may have a parent they cannot read.
export const host = (() => {
  const { parent, location } = globalThis;
  if (!parent || parent === globalThis || location.pathname !== "/edit" || location.search !== "?wait") return null;
  try { return parent.location.origin === location.origin ? parent.rooms ?? null : null; } catch { return null; }
})();
const app = (host ? globalThis.parent : globalThis).webkit?.messageHandlers?.app;
export const inApp = !!app;
export const tell = (message) => host ? host.tell(globalThis, message) : app?.postMessage(message);
export const travel = (to) => { if (host) return host.go(to, { from: globalThis }); location.href = to; };

// `actions` maps the names in the Mac menu bar (app/host.m) to functions. A name the page does not have is ignored.
export function shell(actions, header, rooms) {
  // Native menu items and desma open call the outer page, even when the keyboard is in the editor.
  globalThis.menu = (name) => { const guest = rooms?.guest; return guest ? guest.menu?.(name) : actions[name]?.(); };
  // The app was asked to show another design ("desma open"). A page with something unsaved brings a "visit" of its own.
  globalThis.visit = (to) => {
    const guest = rooms?.guest;
    if (guest?.visit) return guest.visit(to);
    if (rooms || to !== location.pathname + location.search) return (actions.visit ?? travel)(to);
  };
  if (!inApp) return;
  document.documentElement.classList.add("mac");
  // The page's own header is the window's title bar, so an empty part of it moves the window.
  header.addEventListener("mousedown", (e) => { if (e.button === 0 && !e.target.closest("button, input, a, select, textarea")) tell({ type: "drag" }); });
}
