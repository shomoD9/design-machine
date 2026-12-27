/* Tests the crop geometry in web/crop.js by following the picture's corners on the page. test/index.js loads this suite. */
import assert from "node:assert/strict";
import test from "node:test";
import { cropFrame, cropStart, cutPlace, movePicture, shown, zoomPicture } from "../web/crop.js";
import { seededNoise } from "../web/engine.js";
import { KINDS } from "../web/kinds.js";

const near = (actual, expected, room = 0.01, what = "") => assert.ok(Math.abs(actual - expected) <= room, `${what} ${actual} vs ${expected}`);
const image = (extra = {}, p = {}) => ({ id: "i", kind: "image", x: 40, y: 60, w: 300, h: 200, r: 0, ...extra, p: { fit: "cover", zoom: 1, px: 0.5, py: 0.5, ...p } });

// Do what the document does with a `set`: fields on the element, dotted keys on its controls.
function wear(e, set) {
  const next = { ...e, p: { ...e.p } };
  for (const [key, value] of Object.entries(set)) if (key.startsWith("p.")) next.p[key.slice(2)] = value; else next[key] = value;
  return next;
}

// Rotate a point of the frame about its centre, as the page does.
function onPage(e, x, y) {
  const turn = (e.r ?? 0) * Math.PI / 180, dx = x - e.w / 2, dy = y - e.h / 2;
  return [e.x + e.w / 2 + dx * Math.cos(turn) - dy * Math.sin(turn), e.y + e.h / 2 + dx * Math.sin(turn) + dy * Math.cos(turn)];
}
const corners = (e, box) => [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => onPage(e, box.x + x * box.w, box.y + y * box.h));
const same = (a, b, room, what) => a.forEach((point, i) => point.forEach((value, k) => near(value, b[i][k], room, what)));
const covers = (e, size) => {
  const box = shown(e, size);
  assert.ok(box.x <= 1e-6 && box.y <= 1e-6 && box.x + box.w >= e.w - 1e-6 && box.y + box.h >= e.h - 1e-6, "the frame shows past the picture");
};

// Seeded cases: frames at any angle, wide and tall pictures, zooms from 1 to 6 and any position.
function cases(count, seed) {
  const { rnd } = seededNoise(seed), between = (a, b) => a + (b - a) * rnd();
  return Array.from({ length: count }, () => ({
    e: image({ x: between(-200, 900), y: between(-200, 900), w: between(20, 800), h: between(20, 800), r: between(-180, 180) },
      { zoom: between(1, 6), px: rnd(), py: rnd() }),
    size: { w: Math.round(between(20, 5000)), h: Math.round(between(20, 5000)) },
    dx: between(-500, 500), dy: between(-500, 500), pick: rnd(),
  }));
}
const handles = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

test("shown is the box the renderer draws, for every fit", () => {
  const size = { w: 400, h: 100 };
  assert.deepEqual(shown(image(), size), { x: -250, y: 0, w: 800, h: 200 });
  assert.deepEqual(shown(image({}, { zoom: 2, px: 0, py: 1 }), size), { x: 0, y: -200, w: 1600, h: 400 });
  assert.deepEqual(shown(image({}, { fit: "contain", py: 0 }), size), { x: 0, y: 0, w: 300, h: 75 });
  assert.deepEqual(shown(image({}, { fit: "stretch", zoom: 2 }), size), { x: -150, y: -100, w: 600, h: 400 });
  // An element that never set its controls is drawn covered, at zoom 1, from the middle.
  assert.deepEqual(shown({ w: 300, h: 200 }, size), { x: -250, y: 0, w: 800, h: 200 });
});

test("a moved picture follows the pointer in a turned frame and stops at its edges", () => {
  const size = { w: 600, h: 200 };
  assert.deepEqual(movePicture(image(), size, 30, 50), { "p.px": 0.4, "p.py": 0.5 });
  assert.deepEqual(movePicture(image(), size, 9999, 0), { "p.px": 0, "p.py": 0.5 });
  assert.deepEqual(movePicture(image(), size, -9999, 0), { "p.px": 1, "p.py": 0.5 });
  // Turned a quarter, a pointer that goes down the page goes along the frame.
  near(movePicture(image({ r: 90 }), size, 0, 30)["p.px"], 0.4, 1e-9);

  for (const { e, size, dx, dy } of cases(200, 11)) {
    const after = wear(e, movePicture(e, size, dx / 20, dy / 20));
    covers(after, size);
    // Where neither axis hit an end, all four corners moved by what the pointer did.
    if (!["px", "py"].some(key => [0, 0.5, 1].includes(after.p[key]))) {
      same(corners(after, shown(after, size)), corners(e, shown(e, size)).map(([x, y]) => [x + dx / 20, y + dy / 20]), 0.01, "corner");
    }
  }
});

test("zooming keeps the middle of the frame in place as far as the frame stays covered", () => {
  const size = { w: 600, h: 400 };
  assert.deepEqual(zoomPicture(image(), size, 0.2), { "p.zoom": 1, "p.px": 0.5, "p.py": 0.5 });
  assert.equal(zoomPicture(image(), size, 90)["p.zoom"], 20);
  const middle = (e, size) => { const box = shown(e, size); return [(e.w / 2 - box.x) / box.w, (e.h / 2 - box.y) / box.h]; };
  for (const { e, size, pick } of cases(200, 12)) {
    // Zooming in never uncovers anything, so the middle holds exactly.
    const closer = wear(e, zoomPicture(e, size, e.p.zoom + pick * 8));
    middle(closer, size).forEach((value, i) => near(value, middle(e, size)[i], 1e-9, "middle"));
    covers(closer, size);
    // Zooming out may need the picture to slide back over the frame.
    const further = wear(e, zoomPicture(e, size, 1 + (e.p.zoom - 1) * pick));
    covers(further, size);
    const [px, py] = [further.p.px, further.p.py], was = middle(e, size), now = middle(further, size);
    if (px > 0 && px < 1 && px !== 0.5) near(now[0], was[0], 1e-9, "middle across");
    if (py > 0 && py < 1 && py !== 0.5) near(now[1], was[1], 1e-9, "middle down");
  }
});

test("cropping leaves the picture where it is on the page for every handle, angle and zoom", () => {
  let worst = 0, free = 0;
  for (const [i, { e, size, dx, dy }] of cases(800, 13).entries()) {
    const handle = handles[i % 8], set = cropFrame(e, size, handle, dx, dy), after = wear(e, set);
    assert.deepEqual(Object.keys(set), ["x", "y", "w", "h", "p.zoom", "p.px", "p.py"]);
    const was = corners(e, shown(e, size)), now = corners(after, shown(after, size));
    same(now, was, 0.01, `${handle} corner`);
    worst = Math.max(worst, ...now.flatMap((point, k) => point.map((value, j) => Math.abs(value - was[k][j]))));
    covers(after, size);
    assert.ok(after.w >= 8 - 1e-9 && after.h >= 8 - 1e-9, `${after.w} by ${after.h}`);
    // The edges that were not dragged hold their place.
    const fixed = [handle.includes("w") ? 1 : 0, handle.includes("n") ? 1 : 0];
    same([onPage(after, fixed[0] * after.w, fixed[1] * after.h)], [onPage(e, fixed[0] * e.w, fixed[1] * e.h)], 1e-6, "fixed corner");
    if (!/[ew]/.test(handle)) near(after.w, e.w, 1e-9);
    if (!/[ns]/.test(handle)) near(after.h, e.h, 1e-9);
    // A dragged corner that nothing stopped is under the pointer.
    const [sx, sy] = [1 - fixed[0], 1 - fixed[1]], dragged = onPage(after, sx * after.w, sy * after.h), from = onPage(e, sx * e.w, sy * e.h);
    if (handle.length === 2 && Math.abs(dragged[0] - from[0] - dx) < 1e-6 && Math.abs(dragged[1] - from[1] - dy) < 1e-6) free++;
  }
  assert.ok(worst < 1e-6, `the picture moved by ${worst}`);
  assert.ok(free > 10, `only ${free} corners followed the pointer`);
});

test("the frame stops at the picture's edge and at 8 px", () => {
  // The picture is 600 by 400 behind a frame of 300 by 200, with 150 and 100 px to spare on each side.
  const e = image({}, { zoom: 2 }), size = { w: 300, h: 200 };
  let set = cropFrame(e, size, "se", 9999, 9999);
  assert.deepEqual([set.x, set.y, set.w, set.h], [40, 60, 450, 300]);
  set = cropFrame(e, size, "nw", -9999, -9999);
  assert.deepEqual([set.x, set.y, set.w, set.h], [-110, -40, 450, 300]);
  set = cropFrame(e, size, "nw", 9999, 9999);
  assert.deepEqual([set.x, set.y, set.w, set.h], [332, 252, 8, 8]);
  set = cropFrame(e, size, "e", 20, 9999);
  assert.deepEqual([set.x, set.y, set.w, set.h], [40, 60, 320, 200]);
  // A frame opened to the whole picture is back at zoom 1 with no room either way.
  const wide = wear(e, cropFrame(e, size, "se", 9999, 9999));
  set = cropFrame(wide, size, "nw", -9999, -9999);
  assert.deepEqual(set, { x: -110, y: -40, w: 600, h: 400, "p.zoom": 1, "p.px": 0.5, "p.py": 0.5 });
  // Nothing jumps when a side is already shorter than 8 px and the pointer has not moved.
  assert.equal(cropFrame(image({ w: 5 }), size, "e", 0, 0).w, 5);
});

test("cropping starts from what a contained or stretched picture shows", () => {
  assert.equal(cropStart(image(), { w: 10, h: 10 }), null);
  assert.equal(cropStart({ w: 10, h: 10 }, { w: 10, h: 10 }), null);
  // A wide picture at the top of its frame: the empty part below goes.
  assert.deepEqual(cropStart(image({}, { fit: "contain", py: 0 }), { w: 600, h: 200 }),
    { x: 40, y: 60, w: 300, h: 100, "p.fit": "cover", "p.zoom": 1, "p.px": 0.5, "p.py": 0.5 });
  // Stretching distorted the picture, so only its middle and the frame can stay.
  assert.deepEqual(cropStart(image({}, { fit: "stretch", px: 0.1 }), { w: 900, h: 200 }),
    { "p.fit": "cover", "p.zoom": 1, "p.px": 0.5, "p.py": 0.5 });

  for (const { e, size, pick } of cases(200, 14)) {
    // Zoomed in, a contained picture can overflow one way and leave a gap the other way.
    const before = wear(e, { "p.fit": "contain", "p.zoom": pick < 0.4 ? 1 : e.p.zoom }), after = wear(before, cropStart(before, size));
    same(corners(after, shown(after, size)), corners(before, shown(before, size)), 1e-6, "contained corner");
    covers(after, size);
    assert.ok(after.w <= before.w + 1e-9 && after.h <= before.h + 1e-9);
    assert.equal(after.p.fit, "cover");
  }
});

test("the image's zoom control reaches as far as the crop does", () => {
  const zoom = KINDS.image.params.find(param => param.id === "zoom");
  assert.deepEqual([zoom.min, zoom.max], [1, 20]);
});

test("a cut-out stands where its subject stood, in every fit, turned and cropped", () => {
  const size = { w: 1200, h: 900 }, crop = { x: 500, y: 300, w: 200, h: 260 };
  // The corners of the subject on the page, before in the whole picture and after in the cut-out.
  const before = (e) => { const b = shown(e, size), kx = b.w / size.w, ky = b.h / size.h; return corners(e, { x: b.x + crop.x * kx, y: b.y + crop.y * ky, w: crop.w * kx, h: crop.h * ky }); };
  for (const fit of ["cover", "contain", "stretch"]) for (const r of [0, 33, -120]) for (const zoom of [1, 1.7]) {
    const e = image({ r }, { fit, zoom, px: 0.4, py: 0.6 }), next = wear(e, cutPlace(e, size, crop));
    same(before(e), corners(next, shown(next, crop)), 0.01, `${fit} ${r} ${zoom}`);
  }
  // A frame that cuts through the subject still does, and one beside it shows the subject whole.
  const tight = image({ w: 60, h: 60 }, { zoom: 8, px: 0.5, py: 0.5 }), held = wear(tight, cutPlace(tight, size, crop));
  same(before(tight), corners(held, shown(held, crop)), 0.01, "tight"); assert.ok(held.w <= 60.001 && held.h <= 60.001); covers(held, crop);
  const beside = image({ w: 60, h: 60 }, { zoom: 8, px: 0, py: 0 }), out = wear(beside, cutPlace(beside, size, crop)); same(before(beside), corners(out, shown(out, crop)), 0.01, "beside");
  // Mirrored, the subject lies on the other side of the middle.
  const e = image(), plain = cutPlace(e, size, { ...crop, x: 900 }), turned = cutPlace(e, size, { ...crop, x: 900 }, [-1, 1]);
  near(plain.x + plain.w / 2 - 190, -(turned.x + turned.w / 2 - 190)); near(plain.y, turned.y);
});
