/*
 * piece.js — the Design Machine app icon, drawn with the engine itself.
 * Rendered by scripts/make-app.sh (graphic render assets/icon) and turned into AppIcon.icns.
 */
export default async function piece(g) {
  const { ctx, w } = g;
  // macOS icon grid: an 824 px rounded square centred on the 1024 canvas.
  const s = 824, x0 = (w - s) / 2, r = 186;
  const L = g.layer();
  g.gen.sky(["#0b0d2e", "#141a5c", "#2b3bd6"], { ctx: L.ctx, angle: 90 });
  g.gen.glow({ ctx: L.ctx, x: w * 0.5, y: w * 0.56, r: 420, color: "#ff6a2b", strength: 1 });
  g.gen.glow({ ctx: L.ctx, x: w * 0.5, y: w * 0.56, r: 200, color: "#ffd2a8", strength: 0.9 });
  const d = g.fx.dither(L, { method: "bayer4", scale: 8, palette: ["#0b0d2e", "#2b3bd6", "#ff6a2b", "#f6efe3"] });
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x0, x0, s, s, r);
  ctx.clip();
  ctx.drawImage(d, 0, 0);
  // A horizon line across the light: the machine's one mark.
  ctx.fillStyle = "#0b0d2e";
  ctx.fillRect(x0, w * 0.6, s, s);
  ctx.restore();
}
