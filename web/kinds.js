// The starting materials: element types and effects written as small programs, plus the controls of the built-in
// primitives. editor.js merges KINDS into every design's `kinds`, and builds each control panel from `params`.
// engine.js runs `code` in a worker with (ctx, w, h, p, u); `desma guide` lists what `u`
// has. An agent makes new ones in exactly this shape, and nothing here has a privilege that one of theirs lacks.

const body = (f) => f.toString().replace(/^[^{]*\{\n?/, "").replace(/\}$/, "");
const range = (id, label, value, min, max, step = 1) => ({ id, label, type: "range", value, min, max, step });
const color = (id, label, value) => ({ id, label, type: "color", value });
const pick = (id, label, value, options) => ({ id, label, type: "select", value, options });
const onoff = (id, label, value) => ({ id, label, type: "toggle", value });
const seed = range("seed", "Seed", 1, 1, 999);
const kind = (type, id, name, params, draw, pad = 0) => ({ id, name, type, by: "machine", params, pad, code: draw && body(draw) });
const el = (...a) => kind("element", ...a), fx = (...a) => kind("effect", ...a);

// Built-in primitives: engine.js draws these itself, so they carry controls and no program.
const primitives = [
  el("text", "Text", [
    { id: "text", label: "Words", type: "text", value: "Your words" }, { id: "font", label: "Font", type: "font", value: "Instrument Serif" },
    range("size", "Size", 96, 6, 600), range("weight", "Weight", 400, 100, 900, 100), onoff("italic", "Italic", false), color("color", "Colour", "#1B1A17"),
    pick("align", "Align", "left", ["left", "center", "right", "justify"]), pick("valign", "Vertical", "top", ["top", "middle", "bottom"]),
    range("lead", "Line height", 1.05, 0.6, 2.5, 0.01), range("track", "Letter spacing", 0, -0.1, 0.6, 0.005), onoff("upper", "Capitals", false), onoff("fit", "Fit to box", false),
    onoff("underline", "Underline", false), onoff("strike", "Strike through", false), pick("list", "List", "none", ["none", "bullet", "number"]),
    // A curve is opt-in. The path's coordinates are local to the element.
    pick("curve", "Curve", "none", ["none", "arc", "circle", "wave", "path"]),
    range("bend", "Arc bend", 90, -360, 360),
    { id: "along", label: "Text path", type: "text", value: "M0 60 Q150 0 300 60" },
    // Styles on part of the words. web/words.js says what a mark is, and the text.mark operation writes them.
    { id: "marks", label: "Styled words", type: "marks", value: [] }]),
  el("shape", "Shape", [
    pick("shape", "Shape", "rect", ["rect", "ellipse", "triangle", "diamond", "star", "polygon", "arch", "heart", "arc", "ring"]), color("fill", "Fill", "#1B1A17"), color("stroke", "Outline", "none"),
    range("strokeW", "Outline width", 4, 0, 80), range("dash", "Dash", 0, 0, 80), range("radius", "Corners", 0, 0, 400), range("sides", "Points", 5, 3, 40), range("inner", "Inner size", 0.5, 0.05, 0.98, 0.01),
    range("start", "Start angle", -90, -180, 180), range("sweep", "Sweep", 360, 1, 360)]),
  el("line", "Line", [color("color", "Colour", "#1B1A17"), range("width", "Width", 4, 0.5, 80, 0.5), pick("cap", "Ends", "round", ["round", "butt", "square"]), range("dash", "Dash", 0, 0, 80),
    onoff("headStart", "Start arrow", false), onoff("headEnd", "End arrow", false), range("bend", "Bend", 0, -400, 400)]),
  el("path", "Drawing", [{ id: "d", label: "Path", type: "text", value: "M0 100 C30 0 70 0 100 100" }, range("vw", "Path width", 100, 1, 2000), range("vh", "Path height", 100, 1, 2000),
    color("fill", "Fill", "none"), color("stroke", "Line", "#1B1A17"), range("strokeW", "Line width", 4, 0, 80, 0.5), pick("rule", "Overlap", "nonzero", ["nonzero", "evenodd"])]),
  el("image", "Image", [{ id: "src", label: "Picture", type: "image", value: "" }, pick("fit", "Fit", "cover", ["cover", "contain", "stretch"]), range("zoom", "Zoom", 1, 1, 20, 0.01),
    range("px", "Move across", 0.5, 0, 1, 0.01), range("py", "Move down", 0.5, 0, 1, 0.01), range("radius", "Corners", 0, 0, 400), pick("mask", "Mask", "none", ["none", "ellipse", "triangle", "diamond", "star", "polygon", "arch", "heart"])]),
];

const elements = [
  el("engraved", "Engraved disc", [color("ink", "Ink", "#1B1A17"), range("lines", "Lines", 58, 8, 200), range("light", "Light from", 310, 0, 360), range("depth", "Depth", 0.85, 0, 1, 0.01), range("hand", "Unsteadiness", 0.25, 0, 1, 0.01), onoff("bright", "Ink is the light", false), seed],
    function (ctx, w, h, p, u) {
      // One tapering stroke per row: thick where the ball is in shade, a hair where the light falls.
      const R = Math.min(w, h) / 2, cx = w / 2, cy = h / 2, gap = (2 * R) / p.lines, a = (p.light * Math.PI) / 180;
      const lx = Math.sin(a) * 0.72, ly = -Math.cos(a) * 0.72, lz = 0.69;
      ctx.fillStyle = p.ink; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.clip();
      for (let i = 0; i < p.lines; i++) {
        const y = -R + gap * (i + 0.5), half = Math.sqrt(Math.max(0, R * R - Math.max(0, Math.abs(y) - gap / 2) ** 2)), up = [], down = [];
        for (let x = -half; x <= half + 0.01; x += Math.max(1.5, half / 90)) {
          const nx = x / R, ny = y / R, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
          const lit = u.clamp(nx * lx + ny * ly + nz * lz, 0, 1), shade = p.bright ? lit : 1 - lit, t = gap * (0.05 + 0.9 * Math.pow(shade, 1.35) * p.depth) / 2;
          const wob = u.noise(x / 60, i * 0.37) * gap * 0.35 * p.hand;
          up.push([cx + x, cy + y + wob - t]); down.push([cx + x, cy + y + wob + t]);
        }
        ctx.beginPath(); up.concat(down.reverse()).forEach((q, k) => (k ? ctx.lineTo(...q) : ctx.moveTo(...q))); ctx.fill();
      }
    }),
  el("tide", "Tide lines", [color("ink", "Ink", "#1B1A17"), color("ground", "Behind the lines", "none"), range("lines", "Lines", 44, 4, 160), range("swell", "Swell", 0.5, 0, 2, 0.01), range("reach", "Wave length", 0.45, 0.05, 2, 0.01), range("weight", "Weight", 0.5, 0.05, 1, 0.01), range("near", "Nearness", 0.65, 0, 1, 0.01), seed],
    function (ctx, w, h, p, u) {
      // Rows crowd together at the top as water does toward the horizon; each row's thickness follows its slope.
      if (p.ground !== "none") { ctx.fillStyle = p.ground; ctx.fillRect(0, 0, w, h); }
      ctx.fillStyle = p.ink;
      for (let i = 0; i < p.lines; i++) {
        const t = (i + 0.5) / p.lines, v = u.lerp(t, t * t, p.near), y0 = v * h, room = u.lerp(1, 2 * t, p.near) * h / p.lines, up = [], down = [];
        for (let x = 0; x <= w; x += 3) {
          const s = x / (w * p.reach), n = u.noise(s, t * 5), n2 = u.noise(s * 2.3 + 9, t * 9) * 0.4;
          const y = y0 + (n + n2) * room * 1.6 * p.swell, k = room * p.weight * (0.12 + 0.88 * u.smooth(0, 1, 0.5 + u.noise(s + 0.25, t * 5) * 0.7)) / 2;
          up.push([x, y - k]); down.push([x, y + k]);
        }
        ctx.beginPath(); up.concat(down.reverse()).forEach((q, k) => (k ? ctx.lineTo(...q) : ctx.moveTo(...q))); ctx.fill();
      }
    }),
  el("contours", "Contours", [color("ink", "Ink", "#1B1A17"), range("levels", "Levels", 16, 2, 60), range("zoom", "Zoom", 1.6, 0.3, 8, 0.05), range("weight", "Weight", 2, 0.3, 14, 0.1), range("strong", "Every nth heavier", 4, 1, 12), seed],
    function (ctx, w, h, p, u) {
      // Marching squares over a noise surface.
      const n = 130, sx = w / n, m = Math.ceil(h / sx), g = [];
      for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) g.push(u.noise((i / n) * p.zoom, (j / n) * p.zoom) + 0.35 * u.noise((i / n) * p.zoom * 2.2, (j / n) * p.zoom * 2.2, 4));
      const at = (i, j) => g[j * (n + 1) + i];
      ctx.strokeStyle = p.ink; ctx.lineCap = "round";
      for (let l = 1; l < p.levels; l++) {
        const z = -1.1 + (2.2 * l) / p.levels; ctx.lineWidth = l % p.strong ? p.weight : p.weight * 2.2; ctx.beginPath();
        for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
          const c = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], q = [];
          [[0, 1, 0, 0, 1, 0], [1, 2, 1, 0, 0, 1], [3, 2, 0, 1, 1, 0], [0, 3, 0, 0, 0, 1]].forEach(([a, b, x, y, dx, dy]) => { if (c[a] < z !== c[b] < z) { const t = (z - c[a]) / (c[b] - c[a]); q.push([(i + x + dx * t) * sx, (j + y + dy * t) * sx]); } });
          for (let k = 0; k + 1 < q.length; k += 2) { ctx.moveTo(...q[k]); ctx.lineTo(...q[k + 1]); }
        }
        ctx.stroke();
      }
    }),
  el("points", "Light points", [color("ink", "Light", "#F3E9D2"), range("count", "How many", 900, 10, 8000, 10), range("size", "Size", 2.2, 0.4, 24, 0.1), range("vary", "Variation", 0.7, 0, 1, 0.01), range("gather", "Gather to centre", 0.35, 0, 1, 0.01), range("glow", "Glow", 0.25, 0, 1, 0.01), seed],
    function (ctx, w, h, p, u) {
      ctx.fillStyle = p.ink;
      for (let i = 0; i < p.count; i++) {
        const a = u.rnd() * 6.2832, d = Math.pow(u.rnd(), 0.5 + p.gather * 2), x = u.lerp(u.rnd() * w, w / 2 + Math.cos(a) * d * w / 2, p.gather), y = u.lerp(u.rnd() * h, h / 2 + Math.sin(a) * d * h / 2, p.gather);
        const r = p.size * (1 - p.vary * Math.pow(u.rnd(), 0.4)) + 0.2;
        if (p.glow && r > p.size * 0.55) { ctx.globalAlpha = 0.16 * p.glow; ctx.beginPath(); ctx.arc(x, y, r * 4.5, 0, 7); ctx.fill(); }
        ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      }
    }),
  el("rays", "Rays", [color("ink", "Ink", "#1B1A17"), range("count", "Rays", 48, 3, 240), range("inner", "Inner gap", 0.3, 0, 0.98, 0.01), range("width", "Width", 0.45, 0.02, 1, 0.01), range("twist", "Twist", 0, -180, 180), range("ragged", "Uneven lengths", 0, 0, 1, 0.01), seed],
    function (ctx, w, h, p, u) {
      const R = Math.min(w, h) / 2, tw = (p.twist * Math.PI) / 180; ctx.translate(w / 2, h / 2); ctx.fillStyle = p.ink;
      for (let i = 0; i < p.count; i++) {
        const a = (i / p.count) * 6.2832, d = (Math.PI / p.count) * p.width, r1 = R * (1 - p.ragged * u.rnd() * (1 - p.inner)), r0 = R * p.inner, P = (r, b) => [Math.cos(b) * r, Math.sin(b) * r];
        ctx.beginPath(); ctx.moveTo(...P(r0, a - d)); ctx.quadraticCurveTo(...P((r0 + r1) / 2, a - d + tw / 2), ...P(r1, a - d + tw)); ctx.lineTo(...P(r1, a + d + tw)); ctx.quadraticCurveTo(...P((r0 + r1) / 2, a + d + tw / 2), ...P(r0, a + d)); ctx.fill();
      }
    }),
  el("fade", "Dithered fade", [color("ink", "Ink", "#1B1A17"), range("angle", "Direction", 180, 0, 360), range("from", "Starts at", 0, 0, 1, 0.01), range("to", "Ends at", 1, 0, 1, 0.01), range("cell", "Dot size", 3, 1, 24), range("drift", "Drift", 0.15, 0, 1, 0.01), seed],
    function (ctx, w, h, p, u) {
      // A screen of interleaved gradient noise: fine and even, with no visible tile.
      const a = (p.angle * Math.PI) / 180, dx = Math.sin(a), dy = -Math.cos(a), L = Math.abs(dx) * w + Math.abs(dy) * h; ctx.fillStyle = p.ink;
      for (let j = 0, y = 0; y < h; y = ++j * p.cell) for (let i = 0, x = 0; x < w; x = ++i * p.cell) {
        const t = ((x - w / 2) * dx + (y - h / 2) * dy) / L + 0.5 + u.noise(x / 160, y / 160) * p.drift * 0.4, v = u.clamp((t - p.from) / (p.to - p.from || 1e-6), 0, 1);
        const n = (52.9829189 * ((0.06711056 * i + 0.00583715 * j) % 1)) % 1; if (v > n) ctx.fillRect(x, y, p.cell, p.cell);
      }
    }),
  el("tiles", "Quarter tiles", [color("ink", "Ink", "#1B1A17"), range("across", "Across", 6, 1, 40), range("bands", "Bands", 3, 1, 12), range("weight", "Weight", 0.5, 0.05, 1, 0.01), seed],
    function (ctx, w, h, p, u) {
      const s = w / p.across, rows = Math.ceil(h / s), t = s / p.bands / 1; ctx.strokeStyle = p.ink; ctx.lineWidth = t * p.weight;
      for (let j = 0; j < rows; j++) for (let i = 0; i < p.across; i++) {
        const flip = u.rnd() < 0.5; ctx.save(); ctx.beginPath(); ctx.rect(i * s, j * s, s, s); ctx.clip();
        [[flip ? 0 : s, 0], [flip ? s : 0, s]].forEach(([x, y]) => { for (let k = 0; k < p.bands; k++) { ctx.beginPath(); ctx.arc(i * s + x, j * s + y, t * (k + 0.5), 0, 7); ctx.stroke(); } }); ctx.restore();
      }
    }),
];

// Effects change the pixels an element already has. `each` below visits every pixel of the bitmap.
const effects = [
  fx("flip", "Flip", [onoff("across", "Across", true), onoff("down", "Down", false)], function (ctx, w, h, p, u) {
    // Mirrors the whole bitmap, so what an element draws outside its box turns over with it.
    if (!p.across && !p.down) return;
    const im = u.pixels(), a = new Uint32Array(im.data.buffer), W = im.width, H = im.height;
    if (p.across) for (let y = 0; y < H; y++) a.subarray(y * W, (y + 1) * W).reverse();
    if (p.down) for (let y = 0; y < H >> 1; y++) { const row = a.slice(y * W, (y + 1) * W), far = (H - 1 - y) * W; a.copyWithin(y * W, far, far + W); a.set(row, far); }
    u.put(im);
  }),
  fx("adjust", "Adjust", [range("light", "Brightness", 0, -1, 1, 0.01), range("contrast", "Contrast", 0, -1, 1, 0.01), range("colour", "Saturation", 0, -1, 1, 0.01), range("warm", "Warmth", 0, -1, 1, 0.01), range("fade", "Fade", 0, 0, 1, 0.01)], function (ctx, w, h, p, u) {
    // Brightness, contrast and saturation are the CSS filters of those names at 1 + the control. Warmth trades blue for red. Fade lifts black halfway to white.
    if (!(p.light || p.contrast || p.colour || p.warm || p.fade)) return;
    const im = u.pixels(), d = im.data, s = 1 + p.colour, less = Math.abs(p.warm) * 0.09;
    // Everything but saturation treats a channel by itself, so each channel looks its answer up in a table of 256.
    const table = (gain) => Float32Array.from({ length: 256 }, (_, v) => { const t = u.clamp((v * (1 + p.light) - 127.5) * (1 + p.contrast) + 127.5, 0, 255) * gain; return t + (255 - t) * p.fade * 0.5; });
    const R = table(1 + p.warm * 0.3), G = table(1 - less), B = table(1 - p.warm * 0.3);
    for (let i = 0; i < d.length; i += 4) if (d[i + 3]) { const r = R[d[i]], g = G[d[i + 1]], b = B[d[i + 2]], grey = (0.213 * r + 0.715 * g + 0.072 * b) * (1 - s); d[i] = r * s + grey; d[i + 1] = g * s + grey; d[i + 2] = b * s + grey; } u.put(im);
  }),
  fx("grain", "Fine grain", [range("amount", "Amount", 0.12, 0, 0.6, 0.01), range("size", "Size", 1, 1, 6), seed], function (ctx, w, h, p, u) {
    const im = u.pixels(), d = im.data, s = Math.max(1, Math.round(p.size * u.scale)), W = im.width, row = Math.ceil(W / s) + 1, n = Array.from({ length: row * (Math.ceil(im.height / s) + 1) }, () => (u.rnd() + u.rnd() - 1) * 255 * p.amount);
    for (let i = 0; i < d.length; i += 4) if (d[i + 3]) { const k = i / 4, v = n[Math.floor(Math.floor(k / W) / s) * row + Math.floor((k % W) / s)]; d[i] += v; d[i + 1] += v; d[i + 2] += v; } u.put(im);
  }),
  fx("inkbleed", "Ink edge", [range("amount", "Roughness", 0.4, 0, 1, 0.01), range("size", "Size", 5, 1, 40, 0.5), range("wear", "Wear", 0.1, 0, 1, 0.01), seed], function (ctx, w, h, p, u) {
    const src = u.pixels(), out = ctx.createImageData(src.width, src.height), s = src.data, o = out.data, W = src.width, H = src.height, z = p.size * u.scale, r = p.amount * z * 0.6;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const a = u.noise(x / z, y / z), b = u.noise(x / z + 40, y / z + 7), X = u.clamp(Math.round(x + a * r), 0, W - 1), Y = u.clamp(Math.round(y + b * r), 0, H - 1), i = (y * W + x) * 4, k = (Y * W + X) * 4;
      o[i] = s[k]; o[i + 1] = s[k + 1]; o[i + 2] = s[k + 2]; o[i + 3] = p.wear && u.noise(x / z / 0.6 + 3, y / z / 0.6 + 90) > 1 - p.wear * 0.9 ? 0 : s[k + 3];
    } u.put(out);
  }, 6),
  fx("dither", "Dither", [color("ink", "Ink", "#1B1A17"), color("paper", "Paper", "none"), range("cell", "Dot size", 2, 1, 16), range("tone", "Tone", 0, -1, 1, 0.01)], function (ctx, w, h, p, u) {
    // Floyd-Steinberg error diffusion on cells of the bitmap.
    const im = u.pixels(), d = im.data, c = Math.max(1, Math.round(p.cell * u.scale)), W = im.width, H = im.height, m = Math.ceil(W / c), n = Math.ceil(H / c), g = new Float32Array(m * n), al = new Uint8Array(m * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < m; i++) { const k = (Math.min(H - 1, j * c + (c >> 1)) * W + Math.min(W - 1, i * c + (c >> 1))) * 4; g[j * m + i] = (0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2]) / 255 - p.tone * 0.5; al[j * m + i] = d[k + 3]; }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
    for (let j = 0; j < n; j++) for (let i = 0; i < m; i++) {
      const k = j * m + i, on = g[k] < 0.5, e = g[k] - (on ? 0 : 1); if (i + 1 < m) g[k + 1] += (e * 7) / 16; if (j + 1 < n) { if (i) g[k + m - 1] += (e * 3) / 16; g[k + m] += (e * 5) / 16; if (i + 1 < m) g[k + m + 1] += e / 16; }
      const f = on ? p.ink : p.paper; if (al[k] > 127 && f !== "none") { ctx.fillStyle = f; ctx.fillRect(i * c, j * c, c, c); }
    } ctx.restore();
  }),
  fx("linescreen", "Engraving lines", [color("ink", "Ink", "#1B1A17"), color("paper", "Paper", "none"), range("pitch", "Spacing", 7, 2, 60, 0.5), range("angle", "Angle", 20, 0, 180), range("tone", "Tone", 0, -1, 1, 0.01)], function (ctx, w, h, p, u) {
    const im = u.pixels(), d = im.data, W = im.width, a = (p.angle * Math.PI) / 180, s = Math.sin(a), c = Math.cos(a), P = p.pitch * u.scale, ink = u.rgb(p.ink), pap = p.paper === "none" ? null : u.rgb(p.paper);
    for (let i = 0; i < d.length; i += 4) if (d[i + 3]) {
      const x = (i / 4) % W, y = Math.floor(i / 4 / W), dark = 1 - (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255 + p.tone * 0.5, q = Math.abs((((y * c - x * s) / P) % 1 + 1) % 1 - 0.5) * 2, k = u.clamp((dark - q) * P * 0.5 + 0.5, 0, 1);
      if (pap) for (let z = 0; z < 3; z++) d[i + z] = u.lerp(pap[z], ink[z], k); else { d[i] = ink[0]; d[i + 1] = ink[1]; d[i + 2] = ink[2]; d[i + 3] *= k; }
    } u.put(im);
  }),
  fx("duotone", "Two colours", [color("dark", "Darks", "#16264F"), color("light", "Lights", "#F3E9D2"), range("contrast", "Contrast", 1, 0.2, 4, 0.05)], function (ctx, w, h, p, u) {
    const im = u.pixels(), d = im.data, a = u.rgb(p.dark), b = u.rgb(p.light);
    for (let i = 0; i < d.length; i += 4) { const t = u.clamp(((0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255 - 0.5) * p.contrast + 0.5, 0, 1); for (let z = 0; z < 3; z++) d[i + z] = u.lerp(a[z], b[z], t); } u.put(im);
  }),
  fx("wave", "Wave", [range("amount", "Amount", 18, 0, 200), range("length", "Length", 180, 10, 1200), range("angle", "Phase", 0, 0, 360), pick("way", "Direction", "across", ["across", "down"])], function (ctx, w, h, p, u) {
    const s = u.pixels(), o = ctx.createImageData(s.width, s.height), a = new Uint32Array(s.data.buffer), b = new Uint32Array(o.data.buffer), W = s.width, H = s.height, k = 6.2832 / (p.length * u.scale), f = (p.angle * Math.PI) / 180, A = p.amount * u.scale;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const X = p.way === "across" ? Math.round(x + Math.sin(y * k + f) * A) : x, Y = p.way === "down" ? Math.round(y + Math.sin(x * k + f) * A) : y; if (X >= 0 && X < W && Y >= 0 && Y < H) b[y * W + x] = a[Y * W + X]; } u.put(o);
  }, "amount"),
  fx("shadow", "Shadow", [color("ink", "Colour", "#00000066"), range("x", "Across", 0, -60, 60), range("y", "Down", 14, -60, 60), range("blur", "Blur", 24, 0, 60)], function (ctx, w, h, p, u) {
    const c = new OffscreenCanvas(u.W, u.H); c.getContext("2d").drawImage(ctx.canvas, 0, 0); ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, u.W, u.H);
    ctx.shadowColor = p.ink; ctx.shadowBlur = p.blur * u.scale; ctx.shadowOffsetX = p.x * u.scale; ctx.shadowOffsetY = p.y * u.scale; ctx.drawImage(c, 0, 0); ctx.restore();
  }, 130),
  fx("outline", "Outline", [color("ink", "Colour", "#F3E9D2"), range("width", "Width", 8, 1, 60, 0.5), onoff("only", "Outline only", false)], function (ctx, w, h, p, u) {
    // Stamps the element's silhouette around a circle, then puts the element back on top or cuts it out.
    const c = new OffscreenCanvas(u.W, u.H), s = new OffscreenCanvas(u.W, u.H), S = s.getContext("2d"), r = p.width * u.scale; c.getContext("2d").drawImage(ctx.canvas, 0, 0);
    S.drawImage(c, 0, 0); S.globalCompositeOperation = "source-in"; S.fillStyle = p.ink; S.fillRect(0, 0, u.W, u.H); ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, u.W, u.H);
    for (let i = 0; i < 48; i++) ctx.drawImage(s, Math.cos(i * 0.1309) * r, Math.sin(i * 0.1309) * r); if (p.only) ctx.globalCompositeOperation = "destination-out"; ctx.drawImage(c, 0, 0); ctx.restore();
  }, "width"),
  fx("blur", "Blur", [range("amount", "Amount", 10, 0, 60, 0.5)], function (ctx, w, h, p, u) {
    // Soften the current bitmap by the Amount control in page pixels.
    u.blur(p.amount);
  }, 130),
];

export const KINDS = Object.fromEntries([...primitives, ...elements, ...effects].map((k) => [k.id, k]));
