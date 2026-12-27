/* Works out how a page's contents move and scale when the page takes another size. Pure functions without a DOM. doc.js
   calls refit for the `page.fit` operation, on the server and in every window, and the interface can call it to preview one.
   sizes() is also the table the interface scales a selection with, and doc.js takes the lengths of its `scale` operation from
   it. scalePath() scales the path that words follow. test/fit.test.js tests them. */
import { bounds, boundsOf } from "./snap.js";

// The controls that hold a length in page pixels. A corner, an outline or a dash grows with its element.
const LENGTHS = { text: ["size"], shape: ["strokeW", "radius", "dash"], line: ["width", "dash", "bend"], path: ["strokeW"], image: ["radius"] };

// An SVG path with every length multiplied by `f`. An arc also has a turn in degrees and two flags, which stay as they are.
// A flag is a single 0 or 1 and may stand right against the number after it.
export function scalePath(d, f) {
  return d.replace(/([mlhvcsqtaz])([^mlhvcsqtaz]*)/gi, (_, command, rest) => {
    const args = [], arc = /a/i.test(command);
    let at = 0;
    for (;;) {
      const place = args.length % 7, flag = arc && (place === 3 || place === 4);
      const next = flag ? /[\s,]*([01])/y : /[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/iy;
      next.lastIndex = at;
      const found = next.exec(rest);
      if (!found) break;
      at = next.lastIndex;
      args.push(flag || (arc && place === 2) ? found[1] : +(found[1] * f).toFixed(4));
    }
    // Whatever is no number stays, so a path with a mistake in it breaks off at the same place as before.
    return command + args.join(" ") + rest.slice(at);
  });
}

// The setters that scale the lengths inside one element by `f`, the sizes of a text's marks included.
export function sizes(el, f) {
  const set = {}, p = el.p ?? {};
  for (const key of LENGTHS[el.kind] ?? []) if (typeof p[key] === "number" && p[key]) set[`p.${key}`] = p[key] * f;
  // The path that words follow is in the element's own pixels, so its numbers are lengths as well.
  if (el.kind === "text" && p.curve === "path" && typeof p.along === "string") set["p.along"] = scalePath(p.along, f);
  if (el.kind === "text" && Array.isArray(p.marks) && p.marks.some(mark => typeof mark?.size === "number")) {
    set["p.marks"] = p.marks.map(mark => typeof mark?.size === "number" ? { ...mark, size: mark.size * f } : mark);
  }
  return set;
}

const EDGE = 0.02; // An edge this close to the page's edge, as a share of that side, counts as reaching it.
const NEAR = 0.05; // Units closer than this share of the page's short side belong together.

// Where something of length `size` at `at` goes when its axis changes from `was` to `now` long and it scales by `k`. It
// keeps its share of the free space. Something that hangs over an edge keeps hanging over that edge by the scaled amount,
// because its share would push it further out as the page grows.
function place(at, size, was, now, k) {
  const free = was - size;
  if (free <= 0) return (now - size * k) / 2;
  if (at < 0) return at * k;
  if (at > free) return now - (was - at) * k;
  return at / free * (now - size * k);
}

// Something that reaches both edges of an axis reaches them again, and keeps what it had inside or outside each edge.
function stretch(at, size, was, now, k) {
  const start = at * k, end = now - (was - at - size) * k;
  return [start, end - start];
}

const quarter = r => Math.abs((r ?? 0) % 90) < 1e-6;

// The upright box an element should fill becomes its own box again, which lies on its side at a quarter turn.
function filling(el, x, y, w, h) {
  const side = Math.round((el.r ?? 0) / 90) % 2 !== 0, own = side ? { w: h, h: w } : { w, h };
  return { x: x + (w - own.w) / 2, y: y + (h - own.h) / 2, ...own };
}

// An element across the whole page. One at an angle cannot take new proportions, so it grows evenly until it covers.
function cover(el, box, page, w, h, k) {
  if (quarter(el.r)) {
    const [x, width] = stretch(box.x, box.w, page.w, w, k), [y, height] = stretch(box.y, box.h, page.h, h, k);
    return filling(el, x, y, width, height);
  }
  const f = Math.max(w / page.w, h / page.h);
  return { x: w / 2 + (el.x - page.w / 2) * f, y: h / 2 + (el.y - page.h / 2) * f, w: el.w * f, h: el.h * f };
}

// An element from edge to edge on one axis: `across` for left to right, otherwise top to bottom. The other side scales by k.
function band(el, box, page, w, h, k, across) {
  if (quarter(el.r)) {
    const [x, width] = across ? stretch(box.x, box.w, page.w, w, k) : [place(box.x, box.w, page.w, w, k), box.w * k];
    const [y, height] = across ? [place(box.y, box.h, page.h, h, k), box.h * k] : stretch(box.y, box.h, page.h, h, k);
    return filling(el, x, y, width, height);
  }
  // At an angle, lengthen the side that runs along the axis until the turned box reaches both edges.
  const angle = el.r * Math.PI / 180, cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle));
  const [start, length] = across ? stretch(box.x, box.w, page.w, w, k) : stretch(box.y, box.h, page.h, h, k);
  const long = across === (cos >= sin) ? "w" : "h", other = long === "w" ? "h" : "w";
  const next = { w: el.w * k, h: el.h * k };
  next[long] = Math.max(next[long], (length - next[other] * Math.min(cos, sin)) / Math.max(cos, sin));
  const middle = start + length / 2;
  const cx = across ? middle : place(box.x, box.w, page.w, w, k) + box.w * k / 2;
  const cy = across ? place(box.y, box.h, page.h, h, k) + box.h * k / 2 : middle;
  return { x: cx - next.w / 2, y: cy - next.h / 2, ...next };
}

// Elements that move as one: a group, and whatever overlaps or stands close. A joined unit has a larger box, which can
// reach further units, so joining goes on until nothing is close to anything.
function unitsOf(els, near) {
  const groups = new Map();
  els.forEach((el, i) => {
    const key = el.group ?? i;
    groups.set(key, [...groups.get(key) ?? [], el]);
  });
  const gap = (a, b, at, size) => Math.max(0, a[at] - b[at] - b[size], b[at] - a[at] - a[size]);
  const close = (a, b) => {
    const x = gap(a, b, "x", "w"), y = gap(a, b, "y", "h");
    return (!x && !y) || Math.hypot(x, y) < near;
  };
  // Units already found are never close to each other, so only the one being added has to be compared again as it grows.
  const units = [];
  for (let list of groups.values()) {
    let box = boundsOf(list), at;
    while ((at = units.findIndex(unit => close(unit.box, box))) >= 0) {
      list = [...units.splice(at, 1)[0].els, ...list];
      box = boundsOf(list);
    }
    units.push({ els: list, box });
  }
  return units;
}

export function refit(page, w, h) {
  const k = Math.min(w / page.w, h / page.h), next = new Map();
  // One factor for everything keeps the picture as it is when the page keeps its proportions.
  const whole = el => ({ x: el.x * k, y: el.y * k, w: el.w * k, h: el.h * k });
  if (Math.abs(w / page.w - h / page.h) < k * 1e-9) page.els.forEach(el => next.set(el, whole(el)));
  else {
    const loose = [];
    for (const el of page.els) {
      const box = bounds(el);
      const across = box.x <= page.w * EDGE && box.x + box.w >= page.w * (1 - EDGE);
      const down = box.y <= page.h * EDGE && box.y + box.h >= page.h * (1 - EDGE);
      if (across && down) next.set(el, cover(el, box, page, w, h, k));
      else if (across || down) next.set(el, band(el, box, page, w, h, k, across));
      else loose.push(el);
    }
    for (const { els, box } of unitsOf(loose, Math.min(page.w, page.h) * NEAR)) {
      const x = place(box.x, box.w, page.w, w, k), y = place(box.y, box.h, page.h, h, k);
      for (const el of els) next.set(el, { x: x + (el.x - box.x) * k, y: y + (el.y - box.y) * k, w: el.w * k, h: el.h * k });
    }
    // Browsers differ in the last digit of a sine. Every window and the server work a fit out for themselves, so they all
    // round to a millionth of a pixel. Adding 0 turns -0 into 0.
    for (const box of next.values()) for (const key of ["x", "y", "w", "h"]) box[key] = Math.round(box[key] * 1e6) / 1e6 + 0;
  }
  // A document keeps every side at 1 or more.
  return page.els.map(el => {
    const box = next.get(el), set = { x: box.x, y: box.y, w: Math.max(1, box.w), h: Math.max(1, box.h) };
    return { id: el.id, set: { ...set, ...(k === 1 ? {} : sizes(el, k)) } };
  }).filter(({ set }, i) => Object.entries(set).some(([key, value]) => key.startsWith("p.") || page.els[i][key] !== value));
}
