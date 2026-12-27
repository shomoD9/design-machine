/* Provides page-space snapping, resize, and alignment geometry for editor.js. */
const xAxis = { axis: "x", start: "x", size: "w", cross: "y", depth: "h" };
const yAxis = { axis: "y", start: "y", size: "h", cross: "x", depth: "w" };
const axes = [xAxis, yAxis];

function rotation(degrees = 0) {
  const angle = degrees * Math.PI / 180;
  return [Math.cos(angle), Math.sin(angle)].map(v => Math.abs(v) < 1e-12 ? 0 : v);
}

export function bounds(el) {
  const [cos, sin] = rotation(el.r);
  const w = Math.abs(cos) * el.w + Math.abs(sin) * el.h;
  const h = Math.abs(sin) * el.w + Math.abs(cos) * el.h;
  return { x: el.x + (el.w - w) / 2, y: el.y + (el.h - h) / 2, w, h };
}

export function boundsOf(els) {
  if (!els.length) return { x: 0, y: 0, w: 0, h: 0 };
  let x = Infinity;
  let y = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const el of els) {
    const box = bounds(el);
    x = Math.min(x, box.x);
    y = Math.min(y, box.y);
    right = Math.max(right, box.x + box.w);
    bottom = Math.max(bottom, box.y + box.h);
  }
  return { x, y, w: right - x, h: bottom - y };
}

function span(box, { start, size, cross, depth }) {
  return { lo: box[start], hi: box[start] + box[size], from: box[cross], to: box[cross] + box[depth] };
}

const anchors = range => [range.lo, (range.lo + range.hi) / 2, range.hi];
const overlap = (a, b) => Math.min(a.to, b.to) - Math.max(a.from, b.from);

// Page and box guides run along the alignment line itself.
function edgeCandidates(moving, others, page, axis, points, offer) {
  const [start, centre, end] = anchors(page);
  for (const point of points) {
    for (const at of [centre, start, end]) {
      offer(at - point, at === centre ? 0 : 1, [{ axis, at, from: page.from, to: page.to, kind: "page" }]);
    }
    for (const other of others) {
      for (const at of anchors(other)) {
        offer(at - point, 2, [{ axis, at, from: Math.min(moving.from, other.from), to: Math.max(moving.to, other.to), kind: "edge" }]);
      }
    }
  }
}

// A gap ruler runs along the measured axis. Its cross coordinate is shared by the row or column.
function gapCandidates(moving, others, axis, edge, offer) {
  const row = others.filter(other => overlap(moving, other) > 0).sort((a, b) => a.lo - b.lo || a.hi - b.hi);
  const width = moving.hi - moving.lo;
  for (let i = 0; i < row.length - 1; i++) {
    const a = row[i];
    const b = row[i + 1];
    const from = Math.max(a.from, b.from, moving.from);
    const to = Math.min(a.to, b.to, moving.to);
    const gap = b.lo - a.hi;
    if (gap < 0 || to <= from) continue;
    const at = (from + to) / 2;
    const ruler = (lo, hi) => ({ axis, at, from: lo, to: hi, kind: "gap", gap: hi - lo });
    const before = a.lo - gap;
    const after = b.hi + gap;
    if (edge !== "hi" && (i === row.length - 2 || after + (edge ? 0 : width) <= row[i + 2].lo)) {
      offer(after - moving.lo, 2, [ruler(a.hi, b.lo), ruler(b.hi, after)]);
    }
    if (edge !== "lo" && (i === 0 || before - (edge ? 0 : width) >= row[i - 1].hi)) {
      offer(before - moving.hi, 2, [ruler(before, a.lo), ruler(a.hi, b.lo)]);
    }

    // Between two neighbours, split the available space or match the gap at the fixed edge.
    const lo = edge === "hi" ? moving.lo
      : edge === "lo" ? a.hi + (b.lo - moving.hi) : a.hi + (gap - width) / 2;
    const hi = edge === "lo" ? moving.hi : edge === "hi" ? b.lo - (moving.lo - a.hi) : lo + width;
    if (lo >= a.hi && hi <= b.lo && hi > lo) {
      const delta = edge === "hi" ? hi - moving.hi : lo - moving.lo;
      offer(delta, 2, [ruler(a.hi, lo), ruler(hi, b.lo)]);
    }
  }
}

function snapAxis(box, others, page, dimensions, tol, edge = null) {
  const moving = span(box, dimensions);
  const neighbors = others.map(other => span(other, dimensions));
  const pageSpan = span({ x: 0, y: 0, ...page }, dimensions);
  let best = { delta: 0, distance: Infinity, priority: Infinity, guides: [] };
  const offer = (delta, priority, guides) => {
    const distance = Math.abs(delta);
    const size = moving.hi - moving.lo + (edge === "hi" ? delta : edge === "lo" ? -delta : 0);
    if (distance > tol || (edge && size < 1)) return;
    if (distance < best.distance - 1e-9 || (Math.abs(distance - best.distance) <= 1e-9 && priority < best.priority)) {
      best = { delta, distance, priority, guides };
    }
  };
  edgeCandidates(moving, neighbors, pageSpan, dimensions.axis, edge ? [moving[edge]] : anchors(moving), offer);
  gapCandidates(moving, neighbors, dimensions.axis, edge, offer);
  return best;
}

export function snapMove(box, others, page, tol) {
  const x = snapAxis(box, others, page, xAxis, tol);
  const y = snapAxis(box, others, page, yAxis, tol);
  return { dx: x.delta, dy: y.delta, guides: [...x.guides, ...y.guides] };
}

// Only a handle's active edges get snap candidates and each opposite edge stays unchanged.
export function snapResize(box, handle, others, page, tol) {
  const result = { ...box };
  const guides = [];
  for (const [dimension, low, high] of [[xAxis, "w", "e"], [yAxis, "n", "s"]]) {
    const edge = handle.includes(low) ? "lo" : handle.includes(high) ? "hi" : null;
    if (!edge) continue;
    const { delta, guides: found } = snapAxis(box, others, page, dimension, tol, edge);
    if (edge === "lo") result[dimension.start] += delta;
    result[dimension.size] += edge === "lo" ? -delta : delta;
    guides.push(...found);
  }
  return { box: result, guides };
}

export function resizeEl(el, handle, dx, dy, { keep = false, centre = false } = {}) {
  const [cos, sin] = rotation(el.r);
  const sx = Number(handle.includes("e")) - Number(handle.includes("w"));
  const sy = Number(handle.includes("s")) - Number(handle.includes("n"));
  const factor = centre ? 2 : 1;

  // Project the pointer onto the box axes, then project a corner onto the ratio line if needed.
  const dw = (cos * dx + sin * dy) * sx * factor;
  const dh = (-sin * dx + cos * dy) * sy * factor;
  let w = Math.max(4, el.w + dw);
  let h = Math.max(4, el.h + dh);
  if (keep) {
    const ratio = sx && sy ? 1 + (dw * el.w + dh * el.h) / (el.w ** 2 + el.h ** 2)
      : sx ? 1 + dw / el.w : 1 + dh / el.h;
    const scale = Math.max(4 / el.w, 4 / el.h, ratio);
    w = el.w * scale;
    h = el.h * scale;
  }

  // Shift the centre in local coordinates and rotate the shift back into page coordinates.
  const shiftX = centre ? 0 : sx * (w - el.w) / 2;
  const shiftY = centre ? 0 : sy * (h - el.h) / 2;
  return { ...el, x: el.x + (el.w - w) / 2 + cos * shiftX - sin * shiftY,
    y: el.y + (el.h - h) / 2 + sin * shiftX + cos * shiftY, w, h };
}

export function align(els, how, page) {
  if (!els.length) return [];
  const target = els.length === 1 ? { x: 0, y: 0, ...page } : boundsOf(els);
  const horizontal = ["left", "center", "right"].includes(how);
  const dim = horizontal ? xAxis : yAxis;
  const index = ["left", "top"].includes(how) ? 0 : ["center", "middle"].includes(how) ? 1 : 2;
  const at = anchors(span(target, dim))[index];
  return els.map(el => {
    const delta = at - anchors(span(bounds(el), dim))[index];
    return { id: el.id, x: el.x + (horizontal ? delta : 0), y: el.y + (horizontal ? 0 : delta) };
  });
}

export function distribute(els, axis) {
  const { start, size } = axis === "x" ? xAxis : yAxis;
  const positions = els.map(({ id, x, y }) => ({ id, x, y }));
  if (els.length < 3) return positions;
  const sorted = els.map((el, i) => ({ i, box: bounds(el) })).sort((a, b) => a.box[start] - b.box[start]);
  const first = sorted[0].box;
  const last = sorted.at(-1).box;
  // Leave the extremes fixed and distribute the remaining space between the visual bounds.
  const total = sorted.reduce((sum, { box }) => sum + box[size], 0);
  const gap = (last[start] + last[size] - first[start] - total) / (sorted.length - 1);
  let next = first[start] + first[size] + gap;
  for (const { i, box } of sorted.slice(1, -1)) {
    positions[i][start] += next - box[start];
    next += box[size] + gap;
  }
  return positions;
}
