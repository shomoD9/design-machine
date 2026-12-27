/* Works out cropping: where a picture lies behind its frame, and what to set when a person moves the picture, zooms it, or
   drags an edge of the frame. Pure functions. The editor's crop mode calls them and hands the answers to a `set`
   operation. test/crop.test.js tests them.
   `shown` repeats the sums of drawImage in engine.js, so a change to how a picture is placed there belongs here too. */
import { resizeEl } from "./snap.js";

const LEAST_SIDE = 8;
const MOST_ZOOM = 20;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

// Turn a distance on the page into one along the frame's own sides, and back.
function angle(e) {
  const turn = (e.r ?? 0) * Math.PI / 180;
  return [Math.cos(turn), Math.sin(turn)];
}
function toFrame(e, dx, dy) {
  const [cos, sin] = angle(e);
  return [cos * dx + sin * dy, cos * dy - sin * dx];
}
function toPage(e, dx, dy) {
  const [cos, sin] = angle(e);
  return [cos * dx - sin * dy, sin * dx + cos * dy];
}

// The whole picture's box, measured from the frame's top left before rotation. It answers for every `fit`, which is how
// cropStart reads a picture that is not cropped yet.
export function shown({ w, h, p = {} }, size) {
  const ratio = (p.fit === "contain" ? Math.min : Math.max)(w / size.w, h / size.h);
  const zoom = Math.max(0.001, p.zoom ?? 1);
  const width = (p.fit === "stretch" ? w : size.w * ratio) * zoom;
  const height = (p.fit === "stretch" ? h : size.h * ratio) * zoom;
  // Adding zero turns a negative zero into a plain one.
  return { x: (w - width) * clamp(p.px ?? 0.5, 0, 1) + 0, y: (h - height) * clamp(p.py ?? 0.5, 0, 1) + 0, w: width, h: height };
}

// The document keeps a picture's place as a share of the spare room. Holding the share to 0 and 1 is what keeps the frame
// covered. An axis whose picture and frame are the same length has no room, so any share draws the same and 0.5 is kept.
const share = (start, room) => Math.abs(room) < 1e-6 ? 0.5 : clamp(start / room, 0, 1);

// The zoom and shares that draw a picture at a given box behind a frame of w by h, with `fit: "cover"`.
function settle(w, h, picture, size) {
  const zoom = picture.w / (size.w * Math.max(w / size.w, h / size.h));
  return { "p.zoom": Math.abs(zoom - 1) < 1e-9 ? 1 : zoom, "p.px": share(picture.x, w - picture.w), "p.py": share(picture.y, h - picture.h) };
}

// Drag the picture behind a frame that stays where it is.
export function movePicture(e, size, dx, dy) {
  const picture = shown(e, size), [x, y] = toFrame(e, dx, dy);
  return { "p.px": share(picture.x + x, e.w - picture.w), "p.py": share(picture.y + y, e.h - picture.h) };
}

// Zoom about the middle of the frame. Near the picture's edge the middle gives way, because the frame has to stay covered.
export function zoomPicture(e, size, zoom) {
  const held = clamp(zoom, 1, MOST_ZOOM), before = shown(e, size);
  const after = shown({ ...e, p: { ...e.p, fit: "cover", zoom: held } }, size);
  const x = e.w / 2 - (e.w / 2 - before.x) / before.w * after.w;
  const y = e.h / 2 - (e.h / 2 - before.y) / before.h * after.h;
  return { "p.zoom": held, "p.px": share(x, e.w - after.w), "p.py": share(y, e.h - after.h) };
}

// How far one edge may go: out to the picture's edge, and in until the side is 8 px. A side that is already shorter than
// that can grow but not shrink.
function reach(wanted, side, room) {
  return clamp(wanted, Math.min(0, LEAST_SIDE - side), Math.max(0, room));
}

// Drag an edge or a corner of the frame over a picture that stays where it is on the page.
export function cropFrame(e, size, handle, dx, dy) {
  const picture = shown(e, size), [x, y] = toFrame(e, dx, dy);
  // Measure outward from each dragged edge, limit it, and give resizeEl the page distance that is left.
  const across = handle.includes("e") ? reach(x, e.w, picture.x + picture.w - e.w) : handle.includes("w") ? -reach(-x, e.w, -picture.x) : 0;
  const down = handle.includes("s") ? reach(y, e.h, picture.y + picture.h - e.h) : handle.includes("n") ? -reach(-y, e.h, -picture.y) : 0;
  const frame = resizeEl(e, handle, ...toPage(e, across, down));

  // A turned frame changes its centre as it changes size, so find the picture again from how far the centre went.
  const [sx, sy] = toFrame(e, frame.x + frame.w / 2 - e.x - e.w / 2, frame.y + frame.h / 2 - e.y - e.h / 2);
  const behind = { ...picture, x: picture.x + (frame.w - e.w) / 2 - sx, y: picture.y + (frame.h - e.h) / 2 - sy };
  return { x: frame.x, y: frame.y, w: frame.w, h: frame.h, ...settle(frame.w, frame.h, behind, size) };
}

// What to set on a picture that was not cropped before, so that cropping starts from what the person already sees.
export function cropStart(e, size) {
  const { fit = "cover", zoom = 1 } = e.p ?? {};
  // A stretched picture gets its own proportions back in the same frame, around the same middle.
  if (fit === "stretch") return { "p.fit": "cover", ...zoomPicture(e, size, zoom) };
  if (fit !== "contain") return null;

  // A contained picture leaves part of its frame empty. The frame shrinks to the part of the picture that shows in it.
  const picture = shown(e, size);
  const left = Math.max(0, picture.x), right = Math.min(e.w, picture.x + picture.w);
  const top = Math.max(0, picture.y), bottom = Math.min(e.h, picture.y + picture.h);
  const w = right - left, h = bottom - top, [cx, cy] = toPage(e, (left + right - e.w) / 2, (top + bottom - e.h) / 2);
  return { x: e.x + e.w / 2 + cx - w / 2, y: e.y + e.h / 2 + cy - h / 2, w, h, "p.fit": "cover",
    ...settle(w, h, { ...picture, x: picture.x - left, y: picture.y - top }, size) };
}

/* What to set so that a cut-out stands where its subject stood. `crop` is the part of the picture it holds, in pixels of `size`.
   `across` and `down` are -1 when an effect draws the picture mirrored that way. The frame closes around the subject, and what the
   old frame hid stays hidden. */
export function cutPlace(e, size, crop, [across, down] = [1, 1]) {
  const picture = shown(e, size), kx = picture.w / size.w, ky = picture.h / size.h, stretched = e.p?.fit === "stretch";
  const whole = { x: picture.x + crop.x * kx, y: picture.y + crop.y * ky, w: crop.w * kx, h: crop.h * ky };
  let left = Math.max(0, whole.x), top = Math.max(0, whole.y), right = Math.min(e.w, whole.x + whole.w), bottom = Math.min(e.h, whole.y + whole.h);
  // A subject that was outside the frame altogether is shown whole. A stretched one has no zoom that could hide a part of it.
  if (stretched || right - left < 1 || bottom - top < 1) [left, top, right, bottom] = [whole.x, whole.y, whole.x + whole.w, whole.y + whole.h];
  const w = right - left, h = bottom - top, [cx, cy] = toPage(e, across * (left + right - e.w) / 2, down * (top + bottom - e.h) / 2);
  const place = stretched ? { "p.zoom": 1, "p.px": 0.5, "p.py": 0.5 } : { "p.fit": "cover", ...settle(w, h, { ...whole, x: whole.x - left, y: whole.y - top }, crop) };
  return { x: e.x + e.w / 2 + cx - w / 2, y: e.y + e.h / 2 + cy - h / 2, w, h, "p.radius": 0, ...place };
}
