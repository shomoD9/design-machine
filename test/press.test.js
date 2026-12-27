/* Tests the redraw guard used by Home, the editor panels and the brand page. test/index.js also loads this suite. */
import assert from "node:assert/strict";
import test from "node:test";
import { watchPress, pressing as inNode } from "../web/press.js";

// A stand-in for capture listeners and timers. The test runs click before it lets timers fire.
function setup() {
  const listeners = new Map(), timers = [], child = {}, node = { contains: (target) => target === child };
  const win = {
    addEventListener(type, fn, capture) { assert.equal(capture, true); listeners.set(type, fn); },
    setTimeout(fn, ms) { assert.equal(ms, 0); timers.push(fn); },
  };
  const send = (type, target = child) => listeners.get(type)({ target });
  const tick = async () => { for (const fn of timers.splice(0)) { fn(); await Promise.resolve(); } };
  return { ...watchPress(win), win, child, node, send, tick };
}

test("two redraw requests wait for the click and draw once", async () => {
  const { calm, node, send, tick } = setup(), order = [], draw = calm(() => node, () => order.push("draw"));
  send("pointerdown"); draw(); draw(); send("pointerup");
  // Even a microtask after pointerup is too early to replace the clicked element.
  await Promise.resolve(); assert.deepEqual(order, []);
  send("click"); order.push("click");
  await Promise.resolve(); assert.deepEqual(order, ["click"]);
  await tick(); assert.deepEqual(order, ["click", "draw"]);
});

test("a press elsewhere and a missing node hold nothing up", () => {
  const { pressing, calm, node, send } = setup(); let draws = 0;
  send("pointerdown", {});
  assert.equal(pressing(node), null); assert.equal(pressing(null), null); assert.equal(inNode(node), null);
  calm(() => node, () => draws++)(); assert.equal(draws, 1);
});

test("a click handler can draw at once while an earlier waiter still waits", async () => {
  const { pressing, calm, node, send, tick } = setup(); let released = false, draws = 0;
  send("pointerdown"); pressing(node).then(() => { released = true; }); send("pointerup"); send("click");
  const onClick = () => { assert.equal(pressing(node), null); calm(() => node, () => draws++)(); };
  onClick(); assert.equal(draws, 1);
  await Promise.resolve(); assert.equal(released, false); assert.equal(pressing(node), null);
  await tick(); assert.equal(released, true); assert.equal(pressing(node), null);
});

test("pointerup without a click, pointercancel and a menu release waiters on the timer", async () => {
  for (const type of ["pointerup", "pointercancel", "contextmenu"]) {
    const { pressing, node, send, tick } = setup(); let released = false;
    send("pointerdown"); const held = pressing(node); held.then(() => { released = true; }); send(type);
    await Promise.resolve(); assert.equal(released, false); assert.equal(pressing(node), held);
    await tick(); assert.equal(released, true); assert.equal(pressing(node), null);
  }
});

test("window blur releases a press and field blur leaves it held", async () => {
  const { pressing, win, node, send, tick } = setup();
  send("pointerdown"); const held = pressing(node); assert.ok(held);
  send("blur"); await tick(); assert.equal(pressing(node), held);
  send("blur", win); assert.equal(pressing(node), held);
  await tick(); assert.equal(pressing(node), null);
});

test("a second press releases the first waiters and survives the first timer", async () => {
  const { pressing, calm, node, send, tick } = setup(); let released = false, draws = 0;
  const draw = calm(() => node, () => draws++);
  send("pointerdown"); const first = pressing(node); first.then(() => { released = true; }); draw(); send("pointerup");
  send("pointerdown"); const second = pressing(node); assert.ok(second); assert.notEqual(second, first); draw();
  await Promise.resolve(); assert.equal(released, true); assert.equal(draws, 0);
  await tick(); assert.equal(pressing(node), second); assert.equal(draws, 0);
  send("pointerup"); await tick(); assert.equal(pressing(node), null); assert.equal(draws, 1);
});
