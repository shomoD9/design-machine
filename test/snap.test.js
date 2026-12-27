/* Tests the pure editor geometry with Node's test runner. */
import assert from "node:assert/strict";
import test from "node:test";
import { align, bounds, boundsOf, distribute, resizeEl, snapMove, snapResize } from "../web/snap.js";

const page = { w: 300, h: 300 };
const box = (x, y, w, h, extra = {}) => ({ x, y, w, h, ...extra });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.01, `${actual} vs ${expected}`);

test("rotated visual bounds combine across a selection", () => {
  const tall = box(10, 20, 20, 40, { r: 90 });
  assert.deepEqual(bounds(tall), box(0, 30, 40, 20));
  assert.deepEqual(boundsOf([tall, box(30, 10, 30, 15)]), box(0, 10, 60, 40));
  assert.deepEqual(boundsOf([]), box(0, 0, 0, 0));
});

test("snap ties prefer page centre, then page edge, then boxes", () => {
  let result = snapMove(box(2, 51, 296, 32), [box(4, 150, 20, 20)], page, 3);
  assert.equal(result.dx, 0);
  assert.equal(result.guides.find(guide => guide.axis === "x").at, 150);

  result = snapMove(box(2, 51, 294, 32), [box(4, 150, 20, 20)], page, 3);
  assert.equal(result.dx, 1);
  assert.equal(result.guides.find(guide => guide.axis === "x").at, 150);

  result = snapMove(box(2, 51, 33, 32), [box(4, 150, 10, 20)], page, 3);
  assert.equal(result.dx, -2);
  assert.equal(result.guides.find(guide => guide.axis === "x").kind, "page");

  result = snapMove(box(2, 51, 33, 32), [box(3, 150, 10, 20)], page, 3);
  assert.equal(result.dx, 1);
  assert.equal(result.guides.find(guide => guide.axis === "x").kind, "edge");
});

test("spacing guides repeat a gap and center a box between row or column neighbors", () => {
  const row = [box(20, 40, 20, 20), box(65, 41, 20, 18)];
  let result = snapMove(box(108, 42, 20, 16), row, page, 3);
  assert.equal(result.dx, 2);
  assert.deepEqual(result.guides.filter(guide => guide.kind === "gap").map(guide => guide.gap), [25, 25]);
  result = snapMove(box(49, 42, 5, 16), row, page, 3);
  assert.equal(result.dx, 1);
  result = snapMove(box(42, 108, 16, 20), row.map(({ x, y, w, h }) => box(y, x, h, w)), page, 3);
  assert.equal(result.dy, 2);
});

test("resize snapping changes only the handle edges", () => {
  const east = snapResize(box(3, 20, 95, 29), "e", [box(100, 50, 10, 10)], page, 3);
  assert.deepEqual(east.box, box(3, 20, 97, 29));
  const northwest = snapResize(box(3, 2, 44, 29), "nw", [], page, 3);
  assert.deepEqual(northwest.box, box(0, 0, 47, 31));
  assert.deepEqual(northwest.guides.map(guide => guide.axis), ["x", "y"]);
  const safe = snapResize(box(4, 10, 2, 15), "w", [box(6, 50, 10, 10)], page, 2);
  assert.ok(safe.box.w >= 1);
});

function handleAt(el, sx, sy) {
  const theta = el.r * Math.PI / 180;
  const x = el.w / 2 * sx;
  const y = el.h / 2 * sy;
  return [el.x + el.w / 2 + x * Math.cos(theta) - y * Math.sin(theta),
    el.y + el.h / 2 + x * Math.sin(theta) + y * Math.cos(theta)];
}

test("all rotated resize handles hold their opposite page-space point", () => {
  for (const r of [0, 30, 90, 200]) {
    const el = box(70, 50, 80, 42, { id: "a", r });
    for (const [handle, sx, sy] of [["n", 0, -1], ["s", 0, 1], ["w", -1, 0], ["e", 1, 0],
      ["ne", 1, -1], ["nw", -1, -1], ["se", 1, 1], ["sw", -1, 1]]) {
      for (const keep of [false, true]) {
        const changed = resizeEl(el, handle, 29, -15, { keep });
        const fixed = handleAt(el, -sx, -sy);
        handleAt(changed, -sx, -sy).forEach((v, i) => near(v, fixed[i]));
        const centered = resizeEl(el, handle, -290, -150, { centre: true, keep });
        handleAt(centered, 0, 0).forEach((v, i) => near(v, handleAt(el, 0, 0)[i]));
        assert.ok(changed.w >= 4 && changed.h >= 4);
        assert.ok(centered.w >= 4 && centered.h >= 4);
        if (keep) near(changed.w / changed.h, el.w / el.h);
      }
    }
  }
  const el = box(10, 20, 40, 30, { r: 90 });
  assert.deepEqual(resizeEl(el, "e", 0, 10), box(5, 25, 50, 30, { r: 90 }));
});

test("align and distribute use visual bounds while returning element origins", () => {
  const a = box(20, 5, 20, 40, { id: "a", r: 90 });
  const b = box(78, 20, 10, 10, { id: "b" });
  const c = box(150, 65, 20, 25, { id: "c" });
  assert.deepEqual(align([a], "left", page), [{ id: "a", x: 10, y: 5 }]);
  assert.deepEqual(align([a], "center", page), [{ id: "a", x: 140, y: 5 }]);
  assert.deepEqual(align([a], "right", page), [{ id: "a", x: 270, y: 5 }]);
  assert.deepEqual(align([a], "top", page), [{ id: "a", x: 20, y: -10 }]);
  assert.deepEqual(align([a], "middle", page), [{ id: "a", x: 20, y: 130 }]);
  assert.deepEqual(align([a], "bottom", page), [{ id: "a", x: 20, y: 270 }]);
  assert.deepEqual(align([a, c], "right", page), [{ id: "a", x: 140, y: 5 }, { id: "c", x: 150, y: 65 }]);
  assert.deepEqual(distribute([c, b, a], "x"), [
    { id: "c", x: 150, y: 65 }, { id: "b", x: 95, y: 20 }, { id: "a", x: 20, y: 5 },
  ]);
  assert.deepEqual(distribute([a, b, c], "y").map(el => el.y), [5, 45, 65]);
});
