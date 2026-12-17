# Design Machine engine API

A piece is `piece.js`, an ES module with one default export. It receives `g` (the engine) and `p` (control
values from `piece.json` `params`). It may be `async`. It may import other local `.js` files by relative path,
for example a shared frame for every slide of a carousel: `import { frame } from "../lucky-ones-shared/frame.js"`.
`console.log` output is printed by `graphic render`. Everything below lives on `g`.

```js
export default async function piece(g, p) {
  const photo = await g.image("assets/photo.jpg");
  const L = g.layer();
  g.cover(photo, { x: 0, y: 0, w: g.w, h: g.h }, { ctx: L.ctx });
  g.draw(g.fx.grain(g.fx.dither(L, { method: "atkinson", scale: 2, ink: "#141a5c", paper: "#f6efe3" }), { amount: 0.05 }));
  g.text("title", "Leave the lab", { x: g.safe.x, y: g.safe.y, w: g.safe.w * 0.7, font: "Geist", weight: 600,
    fit: { min: 60, max: 220 }, h: g.h * 0.3, leading: 0.95, tracking: -0.035, color: "#f6efe3",
    why: "Largest thing on the image; the eye starts top-left." });
}
```

## Canvas and basics

| Name | What it is |
| --- | --- |
| `g.w`, `g.h` | Canvas size in px (from `piece.json` `size`). |
| `g.short` | `min(w, h)`. Scale lengths from it: a value written for a 1080 px short side becomes `v * g.short / 1080`. |
| `g.ctx`, `g.canvas` | The main Canvas 2D context and canvas. Any Canvas 2D call works. |
| `g.safe` | Safe box `{x, y, w, h}`: the canvas minus a margin, as a share of the short side, from `piece.json` `"margin"`. `graphic new` writes 0.06 on social presets (x, og, square, portrait, story, header) and 0.05 on the rest; change it freely (0.08 = 8%). Text must stay inside it unless it has `bleed: true`. |
| `g.margin` | The margin in px. |
| `g.frac(x, y, w, h)` | Box from fractions of the canvas. |
| `g.fill(color, ctx?)` | Fill the whole canvas. |
| `g.layer(w?, h?)` | A blank canvas the size of the piece (or `w`×`h`), with `.ctx` (`.canvas` is the layer itself). Draw into layers, run effects on them, then `g.draw` them. |
| `g.draw(src, {x, y, w, h, alpha, blend, ctx})` | Draw a layer or image. `blend` is a canvas composite op: `multiply`, `screen`, `overlay`, `lighter`, `destination-in`… |
| `g.seed` | The piece's seed. Change it to get a variation. |
| `g.rand()` | Seeded random in [0, 1). Also `g.rand.float(a, b)`, `.int(a, b)`, `.pick(arr)`, `.chance(p)`, `.gauss()`. |
| `g.rng(n)` | A separate seeded generator, so adding randomness in one place does not shift another. |
| `g.noise(x, y, z?)` | Simplex noise in [-1, 1]. `g.fbm(x, y, {octaves, gain, lacunarity, z})` adds octaves. |
| `g.lerp`, `g.clamp`, `g.map` | Small maths helpers. |
| `g.p` | Same as `p`. |
| `g.memo(key, deps, fn)` | Run `fn` once and reuse its result until `deps` (the control values it reads) change. Wrap slow steps, such as an effect on a large photo, so slider moves in the canvas only redo what changed: `const plate = g.memo("plate", [p.cell, p.ink], () => g.fx.halftone(photoLayer, {cell: p.cell, ink: p.ink}))`. A memoised layer must not be drawn into afterwards. |

## Images and fonts

| Name | What it is |
| --- | --- |
| `await g.image(path)` | Load an image. Relative paths resolve inside the piece folder (`assets/x.jpg`); absolute paths work too. |
| `g.cover(img, box?, {focus: [fx, fy], zoom, flip, ctx})` | Draw cropped to fill the box. `focus` [0..1, 0..1] picks which part stays. `flip`: `"x"` mirrors left-right, `"y"` top-bottom, `"xy"` both (also on `g.contain`). |
| `g.contain(img, box, {align, flip, ctx})` | Draw fitted inside the box; returns the drawn box. |
| `await g.font(path, family, descriptors?)` | Load an extra font file from the piece's assets. |

Library fonts (always loaded, use these family names): Geist (100–900), Geist Mono (100–900), Inter (100–900),
Inter Tight (100–900), Instrument Serif (italic only: pass `style: "italic"`), JetBrains Mono (400, 800),
Departure Mono (pixel), Doto (dot matrix, 900), Space Grotesk (500), IBM Plex Mono (400, 500), Anton,
Bricolage Grotesque (500, 800), DM Serif Display (regular, italic), DM Mono, EB Garamond (400–800),
Fraunces (100–900), Gloock, Jost (100–900), Libre Caslon Text (400–700, italic), Libre Caslon Display, Libre Franklin (100–900),
Archivo (100–900), Bodoni Moda (400–900), Roboto Flex (100–1000), Rubik Mono One, Unbounded (400, 900).

## Text

`g.text(id, string, opts)` sets a block and returns `{x, y, w, h, size, lines}`. `y` is the top of the capitals.

| Option | Meaning |
| --- | --- |
| `x, y, w` | Left edge, cap top, wrap width (default the canvas width). |
| `anchor` | What `y` names: `top` (cap top, default), `middle` (centre of the block) or `bottom` (bottom of the last line). |
| `group` | Elements with the same group drag together in the canvas (a crown and its shadow, a title and its rule). Also on `g.place`. |
| `size` or `fit: {min, max}` + `h` | Fixed px size, or the largest size that fits `w`, `h` and `maxLines`. The min-size check fails text under 1.4% of the short side on screen formats (15 px at 1080 wide), 1% of `h` on print (20 px at 1414×2000, 14 px at 2000×1414; print is any size of 1800 px or more that is not a screen preset, or a piece tagged `print` or `poster`), and 12.8% of `h` on thumbnails. FUNDAMENTALS.md gives cap heights, which are about 0.7 × size. |
| `font, weight, style` | Family (default Geist), weight (default 500: pass 400 for faces with only 400/700, such as Libre Caslon Text), `"italic"`. |
| `color` | Hex. |
| `align` | `left`, `center`, `right` inside `w`. |
| `leading` | Line height ÷ size. 0.9–1.0 for display, 1.3–1.5 for text. |
| `tracking` | Letter spacing in em. −0.02 to −0.05 for large display; 0.08 to 0.2 for small capitals. |
| `upper` | Set in capitals. |
| `plain` | Asterisks are characters, not accent markup. |
| `pre` | Keep every space (leading ones too) and break only at `\n`: monospace columns, receipts, code. Lines do not wrap. |
| `maxLines`, `balance` | Line limit; balanced line lengths (on by default). |
| `accent: {color, font, weight, style}` | Style for words wrapped in `*asterisks*`, e.g. one word in Instrument Serif italic inside a Geist headline. |
| `role` | `display`, `text` or `small` (sets the contrast rule). Display text, meaning `role: "display"` or any size of 4.5% of `g.short` or more, needs 3:1; all other text needs 4.5:1. On thumbnails all text needs 4.5:1. |
| `why` | One sentence on why the text sits there. The canvas shows it to the person. Always write one. |
| `bleed` | Allow it outside the safe area (rare). |
| `ornament` | The text is a mark (quote marks, a bullet, a big numeral): it skips the collision, size and type-count rules; contrast is still checked at 3:1. |
| `ctx` | Draw into a layer instead of the main canvas. Contrast is measured only for text on the main canvas: text drawn into a layer gets no contrast check, so set type on the main canvas when you can and check it by eye when you cannot. |
| `rotate` | Degrees to turn the block about its centre (negative is anticlockwise): tilted stickers, stamps, labels. The checks use the turned block's bounds. Also on `g.place`. |
| `stretch` | Width of a variable font: a number, percent of normal width (Roboto Flex 25–151, Archivo 62–125), smooth enough to animate, or a keyword: `ultra-condensed` (50%), `extra-condensed`, `condensed` (75%), `semi-condensed`, `normal`, `semi-expanded`, `expanded` (125%), `extra-expanded` (150%). The checks count every width as one family. |

The engine measures contrast against what is already drawn under the box, so draw backgrounds first. Lines
break only at ordinary spaces; use a no-break space (U+00A0) to keep two words together, and `\n` to force a
break. Leading spaces are dropped. Balanced lines (the default) avoid most widows.

`g.arcText(id, string, {cx, cy, r, at, size, font, weight, stretch, color, tracking, flip, why, role})` sets one
line along a circle: badges, seals, stamps, record labels. `r` is the radius of the letters' middle, `at` the
angle of the line's centre in degrees clockwise from the top (0 top, 90 right, 180 bottom). The line reads
clockwise with its tops outward; `flip: true` reads anticlockwise with tops inward, so a bottom line stays
upright (its `at` defaults to 180). Put a top and a bottom line on the same `r` to share one ring; track capitals
0.08–0.15. Returns `{from, to, cap}` (the angles the line covers), which tells you where to put a star or dot
between the two lines. The checks treat each glyph as its own box.

`g.measure(string, opts)` lays text out without drawing it and returns `{x, y, w, h, size, lines, cap, lineH}`:
use it to place things relative to a headline before drawing either. `w` is the width the longest line takes
(its advance width, tracking included), not the wrap width you passed, and `x` moves with `align`.

## Movable elements and grids

| Name | What it is |
| --- | --- |
| `g.place(id, box, (ctx, box) => { … }, {why, kind: "image" \| "mark", group, ctx, rotate})` | Draw a non-text element the person can drag in the canvas. Draw relative to the `box` you are given: after a drag the piece re-renders and your function gets the moved box (the `ctx` is not transformed, except that `rotate` turns it about the box centre, so draw upright and let `rotate` tilt it). The function draws on the main canvas, or on a layer with `{ctx: layer.ctx}` in the options; it returns the drawn box. |
| `g.note(id, why)` | Add a note to an element after the fact. |
| `g.grid({cols, rows, gutter, box})` | Column grid in the safe area. `.col(i, span)` → `{x, w}`, `.row(i, span)` → `{y, h}`. The canvas snaps drags to its lines. |

## Effects: `g.fx`

Each takes a source (layer, canvas or image) and returns a new layer of the same size, so they chain.
Lengths are px. Tone options on dither, ascii, halftone, lineScreen, gradientMap, threshold:
`brightness` (shift, −0.5..0.5), `contrast` (−1..2, 0 = none), `gamma` (1 = none), `invert`. These are shifts
around 0; `fx.adjust` uses CSS-style multipliers around 1 instead.

Dither a small subject (a figure, an animal) on a full-size layer at its final position, so its pixels fall on
the same grid as everything else; at scale 3 or more, a subject under about 40 px loses its shape, so draw it
larger, use `scale: 1` for it, or draw it flat in one ink after the dither.

| Effect | Options |
| --- | --- |
| `dither(src, o)` | `method`: `bayer2`, `bayer4`, `bayer8`, `floyd`, `atkinson`, `blue`. `ink` (dark tones), `paper` (light tones), or `palette` [dark → light] for several inks (the darkest tone takes `palette[0]`, the lightest the last), or `levels` to add mixed steps between ink and paper. `scale`: pixel size (1 fine, 2–3 default look, 4–8 chunky). The result is opaque: transparent parts of the source become paper. Pass `keepAlpha: true` to dither a cut-out and keep its transparency, so it can be drawn over another layer, and `clearPaper: true` to make the lightest ink transparent (ink dots only, for printing over a coloured ground). A tone palette given light to dark is sorted dark to light. `match: "color"` with a `palette` (any order) gives each pixel the nearest palette colour, so a photo keeps its hues in a fixed set of inks (pixel art); the default `"tone"` maps brightness onto a dark-to-light palette. |
| `ascii(src, o)` | `cell` (px height), `chars` (sparse → dense, default `" .:-=+*#%@"`), `font`, `weight`, `ink`, `paper` (null = transparent), `color`: `mono` or `source`. |
| `halftone(src, o)` | `cell` (px), `angle` (deg), `shape`: `dot`, `line`, `square`, `cross`; `ink`, `paper` (null = transparent), `gain`. |
| `lineScreen(src, o)` | Engraving. `spacing` (px), `angle`, `wave` (px ripple), `ink`, `paper`. |
| `gradientMap(src, stops)` | Tone → colours. Stops: `["#000", "#f60", "#fff"]` evenly, or `[[0, "#000"], [0.7, "#f60"], [1, "#fff"]]`. |
| `duotone(src, dark, light)` | Or `duotone(src, {dark, light})`. |
| `posterize(src, levels)`, `threshold(src, {at, ink, paper})`, `pixelate(src, size)`, `invert(src)` | |
| `grain(src, {amount, size, mono, seed})` | `amount` 0.03 subtle, 0.06 visible, 0.12 heavy. |
| `blur(src, radius)` | |
| `adjust(src, {brightness, contrast, saturation, hue, gamma})` | Multipliers around 1 (hue in degrees). `gamma` above 1 darkens the midtones, below 1 lightens them. |
| `chromatic(src, offset)` | Red/blue channel split in px. |
| `crt(src, {scan, strength, aberration, vignette})` | Scanlines every `scan` px. |
| `glow(src, {radius, strength, threshold})` | Bloom on parts brighter than `threshold` (0..1). |
| `fill(src, color)` | Paint every visible pixel one flat colour, keeping the alpha: a cut-out printed in a single ink. |
| `mask(src, maskSrc, {luminance})` | Keep `src` where the mask has alpha (or is light). |
| `cutout(src, {tolerance, feather, choke, color, edges, holes, minHole})` | Cut a subject out of a photo on a plain backdrop by flood-filling from the border, so light parts inside the subject stay. The fill stops at outlines (`edges`, 0–1, default 0.5; raise it to 0.7 when a pale subject's edge is faint, 0 for the plain colour fill) and grows in small colour steps, so a backdrop that shades from light to dark goes in one pass. `holes: true` also clears backdrop enclosed by the subject (inside a saw frame, between compass legs); leave it off for a subject with large smooth pale areas (marble, a white shirt), which it can punch through. `choke` (px, default 1) removes the halo; `feather` (px) softens the edge. `tolerance` is a colour distance from 0 to 1 (default 0.14). Look at the result on a strong colour before using it; when the fill still eats the subject, draw a polygon mask by hand with `fx.mask`. Use it before dithering a subject over a new ground (`dither(..., {keepAlpha: true})`). |
| `key(src, {color, tolerance, soften})` | Cut a subject off a plain backdrop: pixels near `color` (default: the corners' average) turn transparent. Use on museum objects and product shots before compositing. |

## Generators: `g.gen`

They draw in place on the main canvas, or on `ctx` when given (`contours` returns lines and draws nothing). All are seeded.

| Generator | Options |
| --- | --- |
| `sky(stops, {angle, box, ctx})` | Linear gradient; angle 90 = top to bottom. |
| `ridge({base, amp, freq, octaves, rough, sharp, color, seed, shift, ctx})` | Mountain silhouette filled to the bottom. `base` and `amp` are shares of height. `sharp: true` for peaks. Returns the top edge points. Stack 3–5 ridges from far (pale, high) to near (dark, low). |
| `hills(...)` | Smooth ridge: same options. |
| `glow({x, y, r, color, strength, ctx})` | A pool of light (screen blend). |
| `stars({count, color, size: [min, max], box, seed, ctx})` | |
| `flow({count, steps, step, scale, color (or list), width, alpha, box, seed, turn, ctx})` | Flow-field lines. |
| `noiseField({scale, colors, octaves, seed, contrast, box, ctx, z})` | Colour noise texture. |
| `clouds({color, cover, scale, box, seed, softness, shift, ctx})` | Soft clouds. |
| `scatter(count, (x, y, i, rnd) => {}, {box, seed})` | Call a function at seeded points. |
| `contours((x, y) => height, {levels, step, box, smooth})` | Contour lines of a height function (topographic maps, depth charts, op-art bands): returns `[{level, lines: [[x, y], …][]}]`, nothing drawn. `levels` is a count spread between the sampled min and max (default 10) or a list of heights; `step` the sampling grid in px (default 6; 3 for fine lines, slower); `smooth` Chaikin passes (default 2). Closed lines repeat their first point. Use `g.fbm(x * k, y * k)` as the height for terrain, and stroke every fifth level heavier. |

## Colour

`g.color.mix(a, b, t)`, `.alpha(c, a)` (rgba string), `.shade(c, amt)` (−1..1), `.lum(c)`, `.contrast(a, b)`,
`.rgb(c)`, `.hex([r, g, b])`. `g.palettes[name].colors` (dark → light); run `graphic palettes` to list them.

## Motion

Set `"format": "gif"`, `"frames"`, `"fps"` in `piece.json` (or `graphic new --gif`). The piece runs once per
frame; `g.t` goes 0 → 1 over the loop and `g.frame` counts frames. Make loops seamless: use
`Math.sin(g.t * 2π)` or `g.ease.pingpong(g.t)`, and move noise in a circle (`g.noise(x + cos(a), y + sin(a))`).
`g.ease.inOut`, `.out`, `.in` shape motion. Keep GIFs at 800 px or less on the long side when they move a lot.
`"cover"` in piece.json picks the frame that becomes `image.png` and is checked and measured: a frame number, or
a share of the loop between 0 and 1 (`0.5` is the middle). Default 0; set it when frame 0 is a quiet moment.
`"colors"` (2–256, default 256) sets the colours per GIF frame: 32 to 64 halves the file for flat art.
`graphic render <dir> --frame N` renders one frame to `out/frame-N.png` without the GIF.
