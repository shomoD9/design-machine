/*
 * piece.js — "Ridge at dusk", the studio's example editable piece: dithered ridges under a sunset glow,
 * with six controls in piece.json. Used by test/smoke.mjs and as a reference for agents.
 */
export default async function piece(g, p) {
  // Scene on a layer, so one dither unifies sky, light and mountains.
  const L = g.layer();
  g.gen.sky(["#160c24", "#4b2a6b", p.ink, "#ffb37a"], { ctx: L.ctx });
  g.gen.glow({ ctx: L.ctx, x: g.w * 0.62, y: g.h * p.sun, r: g.short * 0.5, color: "#ffe2b0" });
  g.gen.ridge({ ctx: L.ctx, base: 0.6, amp: p.height, color: "#3a1f52", seed: 1 });
  g.gen.ridge({ ctx: L.ctx, base: 0.74, amp: p.height * 0.6, color: "#1c0f2c", seed: 2, sharp: true });
  g.draw(g.fx.dither(L, { method: p.dither, scale: p.pixel, palette: ["#160c24", "#4b2a6b", p.ink, "#ffb37a", "#ffe8c2"] }));
  // Type on a six-column grid; the title takes four columns from the top margin.
  const grid = g.grid({ cols: 6 });
  g.text("title", p.title, { x: g.safe.x, y: g.safe.y, w: grid.col(0, 4).w, font: "Geist", weight: 600, fit: { min: 60, max: 200 }, h: g.h * 0.3,
    leading: 0.95, tracking: -0.035, color: "#ffe8c2", accent: { font: "Instrument Serif", style: "italic", weight: 400 },
    why: "The title leads; it hangs from the top margin above the quiet sky." });
  g.text("caption", "DUSK STUDY / SEED " + g.seed, { x: g.safe.x, y: g.h - g.safe.y - 20, size: 20, font: "Geist Mono", tracking: 0.12,
    color: "#ffe8c2", role: "small", why: "A small caption anchors the bottom-left corner." });
}
