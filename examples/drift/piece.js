/*
 * piece.js — "Drift", the studio's example GIF: a dithered valley whose light breathes and whose clouds and
 * ridges sway in a seamless loop. Used by test/smoke.mjs to cover the GIF path.
 */
export default async function piece(g) {
  const a = Math.sin(g.t * Math.PI * 2); // -1..1 over the loop, back to its start at t = 1
  const L = g.layer();
  g.gen.sky(["#10154a", "#2b3bd6", "#ff6a2b", "#f6efe3"], { ctx: L.ctx });
  g.gen.glow({ ctx: L.ctx, x: g.w * 0.58, y: g.h * 0.55, r: g.short * (0.55 + 0.06 * a), color: "#ffd2a8", strength: 0.85 });
  g.gen.clouds({ ctx: L.ctx, color: "#f6efe3", cover: 0.32, shift: 0.15 * a, box: { x: 0, y: 0, w: g.w, h: g.h * 0.45 } });
  g.gen.ridge({ ctx: L.ctx, base: 0.64, amp: 0.16, color: "#2b3bd6", seed: 1, shift: 0.04 * a });
  g.gen.ridge({ ctx: L.ctx, base: 0.78, amp: 0.1, color: "#10154a", seed: 2, sharp: true, shift: 0.08 * a });
  g.draw(g.fx.dither(L, { method: "bayer4", scale: 3, palette: ["#10154a", "#2b3bd6", "#ff6a2b", "#f6efe3"] }));
}
