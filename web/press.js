/* Home, the editor panels and the brand page use this to keep pressed elements in place until click. */
export function watchPress(win = globalThis) {
  let press = null;
  // Wake waiters after the task that sends pointerup and click.
  function end() {
    if (!press || press.ending) return;
    const held = press; held.ending = true;
    win.setTimeout(() => { if (press === held) press = null; held.release(); }, 0);
  }
  if (win.addEventListener) {
    const on = (type, fn) => win.addEventListener(type, fn, true);
    // A new press releases old waiters without waiting for their timer.
    on("pointerdown", ({ target }) => {
      press?.release(); press = { target };
      press.done = new Promise((release) => { press.release = release; });
    });
    // A native menu can swallow the release of a right click, so the menu itself ends the press.
    on("pointerup", end); on("pointercancel", end); on("contextmenu", end);
    on("blur", (e) => { if (e.target === win) end(); });
    // Let the click handler draw and move focus right away.
    on("click", () => { end(); press = null; });
  }
  const pressing = (node) => press && node?.contains(press.target) ? press.done : null;
  // Keep one draw waiting and check for a new press before drawing.
  const calm = (node, draw) => {
    let waiting = false;
    return function redraw() {
      const held = pressing(node());
      if (!held) return draw();
      if (waiting) return;
      waiting = true; held.then(() => { waiting = false; redraw(); });
    };
  };
  return { pressing, calm };
}

export const { pressing, calm } = watchPress();
