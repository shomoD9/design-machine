# Styles

Each recipe is split on the six axes of `FUNDAMENTALS.md`, so a piece can take its composition from one
recipe, its surface from another and its colour from a third. Settings are written `fx.name(key: value)`.
Lengths are px at a 1080 px short side; multiply them by short side ÷ 1080. Amounts and strengths run 0 to 1.
Gradient stops and `at` run 0 to 1 in luminance (0 is black). `s` is the short side, `h` the height, `w` the
width. FUNDAMENTALS rules apply on top of every recipe.

| # | Recipe | Look |
| --- | --- | --- |
| 1 | Tech mono editorial | Tech brand system |
| 2 | Dark gradient launch | Tech brand system, screen |
| 3 | Glass and shader gradient | Screen |
| 4 | Swiss grid | Tech brand system, print |
| 5 | Brutalist type poster | Print, type |
| 6 | Editorial magazine cover | Print |
| 7 | Gallery poster frame | Print, tech brand system |
| 8 | Two-ink duotone | Print |
| 9 | Halftone newsprint | Print |
| 10 | Riso overprint | Print |
| 11 | Engraving line screen | Print |
| 12 | Dithered photo | Screen, print |
| 13 | ASCII terminal | Screen |
| 14 | Pixel and CRT | Screen |
| 15 | Luminous landscape | Generative, found |
| 16 | Light on black | Generative |
| 17 | Airbrush retro sci-fi | Generative, print |
| 18 | Label and sticker sheet | Print, brand system |
| 19 | Japanese poster | Print |

## 1. Tech mono editorial

Type-led sheet in the manner of Perplexity, Linear and Vercel: one claim, a mono label row, a large quiet field.

- **Composition:** 12 columns, margins 6% of `s`. Headline flush left, hung from the top margin or seated at 40%
  of `h`. One mono label row at the head or foot with 3 or 4 real facts (date, issue, section). One image or
  diagram block at 30 to 45% of the area, or none. Quiet area 45% or more.
- **Type:** Geist 500 headline, cap height 5 to 8% of `h`, −0.03 em, leading 1.0. Geist Mono 400 labels in caps
  at 1.6% of `h`, +0.12 em. Linear variant: Inter Tight 600, Inter 400, JetBrains Mono 400. Perplexity variant:
  Geist 350 lowercase wordmark at −0.035 em, Geist Mono caps tag at +0.16 em.
- **Colour:** Perplexity-like `#091717` ground, `#FBFAF4` text, `#20808D` accent, `#BADEDD` second tone.
  Linear-like `#08090A`, `#F7F8F8`, `#8A8F98`, `#5E6AD2`. Vercel-like `#0A0A0A`, `#EDEDED`, `#A1A1A1`.
- **Image source:** one found object photo (glass, instrument, flower, mineral) graded into the palette; a chart
  drawn from real data; or no image.
- **Surface:** `fx.gradientMap(stops: palette ramp)` on the image; `fx.glow(radius: 18, strength: 0.2)` on
  image highlights only; `fx.grain(amount: 0.04, size: 1.2)` over the sheet.
- **Motion:** one line types in, or the accent rule draws across; 3 s loop.
- **Pitfalls:** dashboard chrome (cards, pills, 1 px borders) as decoration; label rows of invented metadata;
  grey text under 4.5:1; one weight of Inter for every role; a second accent.

## 2. Dark gradient launch

A name or claim lit by one light source on near-black: the product-launch post.

- **Composition:** 16:9 or 4:5. Name or claim centred at 45 to 55% of `h`, or flush left on the margin. One
  light above or behind, off-centre by 10 to 20% of `w`: a horizon arc of light, or a lit product at 30 to 40%
  of `w`.
- **Type:** Geist 600 or Inter Tight 600, cap height 7 to 10% of `h`, −0.035 em. Geist Mono 400 for date and
  version at 1.8% of `h`.
- **Colour:** ground `#050505`; text `#F5F5F5`; one light ramp per piece: cool `#2F5BFF` to `#A9C1FF`, or warm
  `#FF5A1F` to `#FFD3A8`.
- **Image source:** `gen.glow` for the light, `gen.sky(gradient)` for its falloff, `gen.noiseField` for haze; a
  found product or object photo when one exists.
- **Surface:** `fx.glow(radius: 40, strength: 0.35)` on the light only; `fx.grain(amount: 0.06, size: 1.5)`
  over everything to stop banding.
- **Motion:** the light rises or sweeps along the arc over 2 to 3 s and holds; type stays still; 4 s loop.
- **Pitfalls:** banding at 8 bits; violet-to-purple defaults; glow on the type; a centred, symmetric light;
  lens flares; two lights.

## 3. Glass and shader gradient

Light refracted through glass, or a slow warped colour field.

- **Composition:** one glass object or one gradient field at 40 to 60% of the area, centred or cropped by one
  edge. Wordmark or one line at 3% of `s`, on the object's axis or in a corner.
- **Type:** Geist 350 lowercase wordmark, −0.035 em. Geist Mono 400 caps tag at 1.5% of `h`, +0.16 em.
- **Colour:** teal and apricot `#091717`, `#13343B`, `#20808D`, `#BADEDD`, `#FF8A3D`; or indigo and orange
  `#0B0B12`, `#2B3A8C`, `#9DB2FF`, `#F26A3D`.
- **Image source:** a found photo of glass, ice, water, a lens or a prism does the refraction. A shader field
  is `gen.noiseField`, domain-warped, at 2 or 3 cycles across `w`.
- **Surface:** `fx.gradientMap(stops: 0 #091717, 0.35 #13343B, 0.65 #20808D, 0.85 #BADEDD, 1 #FF8A3D)`;
  `fx.blur(radius: 12)` on shader fields; `fx.chromatic(offset: 1.5)`; `fx.glow(radius: 24, strength: 0.25)`;
  `fx.grain(amount: 0.05, size: 1.2)`.
- **Motion:** move the noise offset around a circle for a seamless 5 s loop; caustics move, the object holds.
- **Pitfalls:** iridescent 3D blobs; more than one hue family plus one warm; no light direction; a gradient
  with no grain.

## 4. Swiss grid

International Typographic Style: asymmetric grid, flush-left type, one geometric figure.

- **Composition:** 6 or 12 columns, margins 6 to 8% of `s`. Type flush left, ragged right, hung from the top
  margin. One figure (circle, bar, square turned in 15° steps) at 30 to 60% of `w`, on column lines, free to
  bleed. Information in one column at the foot.
- **Type:** Archivo 700 headline, cap height 8 to 14% of `h`, −0.02 em. Archivo 400 or Inter 400 information
  at 1.8% of `h`. Three sizes.
- **Colour:** `#F2F0EA` paper, `#111111` ink, `#E3342F` red; or `#F4F1EA`, `#1A1A1A`, `#0057B8`, `#F2C200`.
- **Image source:** vector shapes; or one found black-and-white photo.
- **Surface:** `fx.grain(amount: 0.03, size: 1)` over the sheet; photos through
  `fx.halftone(cell: 7, angle: 45, shape: dot)`.
- **Motion:** the figure turns 15° per beat; type holds.
- **Pitfalls:** centred text; grid lines drawn as decoration; two figure families; sizes off the scale.

## 5. Brutalist type poster

Type is the picture: justified wood-type stacks, crops at the trim, turned blocks.

- **Composition:** type covers 35 to 60% of the sheet. Each display line fills its block width within 2%.
  Display cap height 15% of `s` or more and 15 times the information type's cap height. Display type within 2%
  of the trim on two sides, or cropped by it; on social formats mark those lines `bleed: true` and keep the
  information type inside the safe area. At most 35% of blocks turned 90°. One gutter, 0.5 to 1% of `w`. No empty rectangle
  over 15% of the sheet.
- **Type:** Anton for stacks; Roboto Flex with `stretch` (ultra-condensed to extra-expanded) to fit each line by
  width; Archivo 900 or Unbounded 900 for single words. Neighbouring lines differ by a width ratio of 1.4 (through
  `stretch`, at the same size) or a weight step of 300, so the stack still counts as one display size. Information
  in Archivo 500 or IBM Plex Mono 400 at one size, in one block or bar.
- **Colour:** 2 to 4 flat colours: `#F2E9D8`, `#111111`, `#FF4A1C`, `#2F4BFF`.
- **Image source:** the type. At most one found photo, in one ink.
- **Surface:** wear scaled to cap height: `fx.grain(amount: 0.08, size: 2.5)` on the display ink only; photos
  through `fx.halftone(cell: 10, angle: 45, shape: dot)`; second ink layer offset 2 to 4 px.
- **Motion:** Roboto Flex `stretch` steps per line while each line keeps its width; 4 to 8 s loop on beats.
- **Pitfalls:** justifying by tracking (keep it within ±0.02 em); letters cropped below 60%; random angles; one
  speck size on every type size; razor-sharp vectors.

## 6. Editorial magazine cover

A masthead, one image, and one cover line or one full-width headline.

- **Composition:** 3:4. Masthead box 8 to 11% of `h` at the head, the same box every issue. Image 50 to 100% of
  the cover; it may cross the masthead while 60% or more of the masthead letters show. One cover line at 1.5
  to 2.5% of `h` in the quietest corner; or a 2 to 4 line headline with each line fitted to the full width (10
  to 22% of `h`). A page number may serve as the full stop.
- **Type:** masthead in Bodoni Moda, Libre Caslon Display or Gloock, or two stacked words in Archivo 800.
  Headline in Anton or Archivo 900. Cover line in Inter 500 or Libre Caslon Text italic.
- **Colour:** concept and type covers use 2 or 3 colours with ground 75% or more: `#EDE7DA`, `#111111`,
  `#D7261E`. Photo covers up to 6. The masthead colour comes from the image and changes per issue.
- **Image source:** one found photo: one subject on a seamless backdrop, or one detail (a hand, a horn, the
  edge of a face) printed in one ink or one ink plus black.
- **Surface:** `fx.duotone(dark: #111111, light: #EDE7DA)`; for print feel `fx.halftone(cell: 6, angle: 45,
  shape: dot)`; `fx.grain(amount: 0.04, size: 1.5)`.
- **Motion:** none; a series changes the masthead colour per issue.
- **Pitfalls:** several cover lines; a headline at 6 to 10% of `h`; a masthead that changes size; a neutral
  summary where the cover should take a side.

## 7. Gallery poster frame

Quartr's earnings-call poster: a small constant frame around one image idea. The owner liked this look printed
in colour.

- **Composition:** portrait 1080×1308 or 4:5. Margins 5.5% of `w`. Logo row at the head, logos 3% of `h`, own
  mark left, partner right, sized by ink area. Footer of 3 columns starting at 5.5%, 43% and 78% of `w`, 2 lines
  each, leading 1.3. Subject 30 to 50% of the area; 35% or more quiet. Optional tagline at 3.3% of `h` in a
  quiet area.
- **Type:** Geist 430, em 2.3% of `s`, one size and one weight, slashed zero. Nothing else.
- **Colour:** one hue plus neutrals. Indigo set: `#0D0F1E`, `#25308A`, `#F0642E`, `#F1E7D3`, `#FBF8F1`. Type is
  white, black or a darker tone of the ground.
- **Image source:** a found museum object or photo that names the subject without words (a pun, a mascot, the
  product, the logo's geometry); or an assembly of several found objects.
- **Surface:** pick one per image: newsprint `fx.halftone(cell: 8, angle: 45, shape: dot)`, engraving
  `fx.lineScreen(spacing: 6, angle: 30, wave: 0.6)`, or full tone `fx.duotone(dark: #0D0F1E, light: #F1E7D3)`.
  Then `fx.grain(amount: 0.05, size: 1.8)` over the sheet.
- **Motion:** none. A series varies the image only.
- **Pitfalls:** accent-coloured type; a frame that shifts between posters of a series; logos at different
  optical sizes; type over a mid-tone part of the image.

## 8. Two-ink duotone

Any photo or painting reduced to two inks with a warm highlight.

- **Composition:** full bleed with the subject filling 80% or more, or a plate at 18 to 55% of the sheet in a
  flat field. Type sits in the field.
- **Type:** one tracked caps line, Inter 500 at 1% of `h`, +0.12 em; or Anton display with IBM Plex Mono labels.
- **Colour:** indigo `#2B3A8C`, orange `#F26A3D`, cream `#F2EAD8` (the owner's pair). Alternatives: blue
  `#1D3D90` and black `#111111` on pale cyan `#A3DCE7`; ultramarine `#233DB5` and pink `#F4A0B5` on `#F5F0E6`.
- **Image source:** a found photo, painting, statue or landscape.
- **Surface:** `fx.adjust(contrast: 1.2, gamma: 0.9)`; then `fx.gradientMap(stops: 0 #151A45, 0.4 #2B3A8C,
  0.72 #F26A3D, 1 #F2EAD8)` for a warm highlight, or `fx.duotone(dark: #2B3A8C, light: #F2EAD8)`; then
  `fx.grain(amount: 0.06, size: 1.8)`. For the blurred web-hero version add `fx.blur(radius: 3)` before grain.
- **Motion:** push in 2% over 4 s, or slide the warm stop by 0.05 and back.
- **Pitfalls:** muddy mid-tones (raise contrast first); inks under 90° apart in hue; pure white paper; a face
  lost in the dark ink.

## 9. Halftone newsprint

One ink on newsprint through a coarse dot.

- **Composition:** the subject crop fills 60 to 90% and is cut by one edge; or a detail enlarged 4 to 12 times
  until the dots become the texture.
- **Type:** Anton or Archivo 800 headline; Libre Caslon Text deck; IBM Plex Mono data.
- **Colour:** red `#D7261E` on newsprint `#EDE6D6` with black `#1A1A1A`; or `#1A1A1A` on `#E9E4D8`.
- **Image source:** a found portrait, crowd, object or old press photo.
- **Surface:** `fx.adjust(contrast: 1.3)`; `fx.halftone(cell: 10, angle: 45, shape: dot)` (cell 6 to 16 px:
  0.55 to 1.5% of `s`); `fx.duotone(dark: #D7261E, light: #EDE6D6)`; `fx.grain(amount: 0.05, size: 2)`. A
  fold is one 1 px light line beside one dark line at about 4°.
- **Motion:** the dot cell grows from 6 to 16 px and back over 4 s.
- **Pitfalls:** a cell of 2 to 5 px (between seen and hidden); dots inside small type; newsprint with no fold
  or grain.

## 10. Riso overprint

Two or three translucent spot inks that multiply where they cross.

- **Composition:** 2 or 3 bold shapes (arch, circle, half-moon, stripe band) bleeding off the trim. Type
  overprints a shape in the other ink. Overlaps cover 5 to 40% of the inked area.
- **Type:** Bricolage Grotesque 800 display; Bricolage Grotesque 500 text; Instrument Serif italic for one
  accent word; DM Mono information. Small type prints in the darker key ink only.
- **Colour:** riso drums on paper `#F4EFE3`: Blue `#0078BF`, Fluorescent Pink `#FF48B0`, Federal Blue
  `#3D5588`, Orange `#FF6C2F`, Yellow `#FFE800`, Teal `#00838A`, Burgundy `#914E72`. Pick two: Federal Blue and
  Orange, Blue and Fluorescent Pink, or Teal and Orange.
- **Image source:** a found photo split into one layer per ink by tone; flat shapes.
- **Surface:** per ink layer `fx.halftone(cell: 6, angle: 15, shape: dot)` and `angle: 75` for the second;
  layers multiply; offset the second layer 2 to 4 px and turn it 0.2°; `fx.grain(amount: 0.07, size: 2)` per
  layer with its own seed; paper `fx.grain(amount: 0.03, size: 1)`.
- **Motion:** layers drift 1 to 2 px in and out of register; 8 to 12 fps.
- **Pitfalls:** colours no drum prints; small type in two inks (it fringes); perfect even solids; overlaps
  left to chance; the same texture on paper and ink.

## 11. Engraving line screen

Banknote and book-plate engraving: lines that swell with tone and bend over the form.

- **Composition:** a plate (oval, stadium or rectangle with a ruled border) at 40 to 60% of the sheet, centred;
  the engraved scene fills the plate edge to edge. Information in small caps under or around it.
- **Type:** Libre Caslon Display or Bodoni Moda caps at 2 to 3% of `h`, +0.08 em; Libre Caslon Text italic or
  EB Garamond for small lines; Geist for a modern frame.
- **Colour:** banknote green `#1C4229` on `#E9E4D3`; ink black `#13161F` on `#EFE8D8`; or indigo `#25308A`
  with orange `#F0642E` on `#F1E7D3`.
- **Image source:** a found engraving, bust, armour, coin, bird, plant or ship from a museum collection.
- **Surface:** `fx.adjust(contrast: 1.25)`; `fx.lineScreen(spacing: 6, angle: 30, wave: 0.6)`; for darks past
  0.55 add a second `fx.lineScreen(spacing: 6, angle: 90, wave: 0.6)` masked by `fx.threshold(at: 0.45)`;
  `fx.duotone(dark: #1C4229, light: #E9E4D3)`; `fx.grain(amount: 0.03, size: 1)`.
- **Motion:** `wave` moves between 0.4 and 0.7 so the lines ripple over the form; 4 s loop.
- **Pitfalls:** lines of constant width that ignore tone; straight lines that ignore form (`wave: 0`); spacing
  under 5 px (it posterises); a lone object floating with no plate.

## 12. Dithered photo

A photo reduced to one or a few inks by a dither pattern.

- **Composition:** subject at 40 to 70% of the area, cut by one edge (a profile, a statue, a building); a type
  block on the open side.
- **Type:** Archivo 800 or Anton display; JetBrains Mono 400 or IBM Plex Mono 400 data; Departure Mono labels
  on screen looks.
- **Colour:** 1-bit `#111111` on `#EAE6DC`; screen `#E9E6DD` on `#0B0B0A` with `#FF5F1F` accent; colour 1-bit
  `#2B3A8C` on `#F2EAD8`.
- **Image source:** a found photo with two or three tonal masses and a clear silhouette.
- **Surface:** `fx.adjust(contrast: 1.3, gamma: 1.1)`, then one of: photo `fx.dither(method: atkinson, levels:
  2, scale: 2, ink: #111111, paper: #EAE6DC)`; skies and gradients `fx.dither(method: bayer8, levels: 2, scale:
  3)`; coarse retro `bayer4` at `scale: 4`; stipple `blue`. Several inks: `fx.dither(method: bayer4, scale: 3,
  palette: [#0D0F1E, #2B3A8C, #F26A3D, #F2EAD8])`.
- **Motion:** sweep `fx.adjust(brightness)` from −0.2 to 0.2 under `bayer8` so the tone fills in; 12 fps.
- **Pitfalls:** `scale: 1` turns grey or moirés after resizing; `floyd` worms in flat low-contrast areas; error
  diffusion shimmering in motion; a face lost in the dark.

## 13. ASCII terminal

Pictures, frames and type typed from one monospaced character grid.

- **Composition:** image, frames and type share one cell grid; the image is 70 to 110 columns across 1080 px.
  Box-drawing frames (`┌─┐│└┘`), block bars (`░▒▓█`) and one accent highlight.
- **Type:** JetBrains Mono 400 and 800 for characters and text; Departure Mono for banners. All type sits on
  the image's cell grid.
- **Colour:** terminal `#0B0B0A`, `#E9E6DD`, `#6B675E`, accent `#FF5F1F`; phosphor `#0A0F0A`, `#B8F7B0`,
  `#3E6B3A`, accent `#F2FF5A`; paper `#EFEDE6` with `#111111`.
- **Image source:** a found photo with a strong silhouette, or a `gen.noiseField` terrain.
- **Surface:** `fx.adjust(contrast: 1.2)`; `fx.ascii(cell: 12, chars: " .:-=+*#%@", font: JetBrains Mono, color:
  mono)`; far tones in the dim colour, the top 3% of tone in the accent; phosphor glow
  `fx.glow(radius: 6, strength: 0.2)`.
- **Motion:** characters resample as the source drifts; a typed reveal of one line per beat; 12 fps.
- **Pitfalls:** cells under 10 px (characters stop reading as characters); a ramp not ordered by the font's
  real ink coverage; a second font; accent on more than 5% of cells.

## 14. Pixel and CRT

A low-resolution picture on a glowing screen.

- **Composition:** a small picture scaled up by a whole number; sprite subjects about 40 cells high; optional
  screen furniture (bezel, title bar, status line).
- **Type:** Departure Mono at whole multiples of its pixel size (one pixel is 1/11 of the font size, so 88, 176
  or 264 px line up with an 8, 16 or 24 px grid); Doto 900 for dot-matrix numerals and words.
- **Colour:** 4 to 8 colours: `#0E0E12`, `#2B3A8C`, `#F26A3D`, `#F4E9D0`, `#7FD1B9`.
- **Image source:** a found photo or figure silhouette, pixelated.
- **Surface:** `fx.pixelate(size: 8)`; `fx.dither(method: bayer4, scale: 8, match: "color", palette: [#0E0E12,
  #2B3A8C, #F26A3D, #F4E9D0])` to keep a photo's hues in the inks, or `fx.posterize(levels: 5)`;
  `fx.crt(scan: 3, strength: 0.3, aberration: 1)` for a 1080 still, `scan: 4` for a GIF or anything seen on a
  phone; `fx.glow(radius: 8, strength: 0.25)`.
- **Motion:** a 2 to 4 pose sprite cycle, each pose held for 2 to 3 frames at 12.5 fps (GIF delays are 80 ms);
  scanlines roll; brightness flickers 2%.
- **Pitfalls:** scaling by a fraction (soft pixels); mixed pixel sizes; CRT over small type; `strength` over 0.5.

## 15. Luminous landscape

Phone-format scene from the owner's folder: a hill, one cloud or tree, one tiny figure, one pool of light.

- **Composition:** 4:5, 9:16 or 1:2. Horizon 55 to 70% down. Figure 1.5 to 3% of `h` (under 1% of the area)
  with a shadow cast away from the light. Light pool 3 to 8% of the area; pixels above 60% tone under 10%. One
  tracked caps line at about 1% of `h`.
- **Type:** Inter 500 caps, +0.12 em, 1% of `h`; or one Instrument Serif italic line at 2.5% of `h`.
- **Colour:** one sky ramp and one land ramp. Dusk: `#1C2F86`, `#3D5FC2`, `#8C2A0C`, `#FFB04A`, `#FFF2DC`. Day:
  `#1F4FB0`, `#4A88E0`, `#2B661A`, `#E2E266`, `#FFFBE8`.
- **Image source:** a found sky or cloud photo; a found hill or dune cut along its skyline; a found tree or
  figure silhouette. `gen.sky(gradient)` behind a found cloud only; `gen.hills` or `gen.ridge` as far layers;
  `gen.glow` for the pool; `gen.stars` at night.
- **Surface:** `fx.gradientMap` per region (sky stops on the sky, land stops on the ground); sky
  `fx.grain(amount: 0.04, size: 1)`; ground `fx.grain(amount: 0.08, size: 2.2)`; `fx.glow(radius: 30,
  strength: 0.25)` on the light; a haze band where the far ground takes the sky's colour.
- **Motion:** the cloud drifts 1 to 2% of `w` over 6 s; grass shimmers through `gen.noiseField`; the light
  breathes ±5%.
- **Pitfalls:** all-procedural scenes with bare colour bands (the owner rejected these as unfinished); a
  perfect ellipse of light; a hard cut between sky and ground; a figure with no shadow; a horizon band
  brighter than the pool.

## 16. Light on black

A figure or object drawn by particles, rays or fine lines on black, with one tracked caps line.

- **Composition:** black on 70% or more of pixels. One subject at 20 to 40% of `h`, on the centre axis. Fine
  rings round the light centre at a pitch of 0.6 to 1.2% of `w`, 1 px lines, broken by the subject.
- **Type:** Geist Mono 400 caps, +0.2 em, 1% of `h`, centred under the subject.
- **Colour:** ground `#000000`; one light ink, `#FF7A2F` or `#8FB8FF`; core `#FFF6E8`.
- **Image source:** a found photo cut out as the density map (figure, hand, horse, statue). Particles sample
  it, weighted toward the edge and the lit side. `gen.flow` for drift, `gen.stars` for dust, `gen.glow` for
  the source.
- **Surface:** two glows, `fx.glow(radius: 6, strength: 0.5)` and `fx.glow(radius: 40, strength: 0.2)`;
  `fx.grain(amount: 0.03, size: 1)`.
- **Motion:** particles drift along `gen.flow` with looping noise; 3 to 5 s seamless loop.
- **Pitfalls:** subjects built from capsules and circles (they read as pictograms); glow that greys the black;
  even particle density with no rim; a second light hue.

## 17. Airbrush retro sci-fi

A 1970s paperback cover: ringed planet, striped river, banded sky, heavy dither.

- **Composition:** planet 30 to 60% of `w`, off-centre; low horizon; a striped river or road leads to the
  vanishing point; one small craft or figure.
- **Type:** Jost 500 caps at 4 to 6% of `h`, +0.1 em; Bodoni Moda subtitle; Space Grotesk 500 credits.
- **Colour:** `#120C2E`, `#3B2A7A`, `#A63A8C`, `#F2545B`, `#FFB347`.
- **Image source:** a found NASA photo of Jupiter, Saturn or the Moon for the body; a found photo of a city or
  rocket for machines; `gen.sky(gradient)` for the sky; `gen.stars` with a few four-point flares; `gen.flow`
  for the river stripes.
- **Surface:** `fx.gradientMap` along the ramp; `fx.posterize(levels: 10)` on the sky for bands;
  `fx.dither(method: bayer4, scale: 3, palette: ramp)`; `fx.grain(amount: 0.1, size: 3)` in the shadows for
  airbrush speckle; `fx.glow(radius: 20, strength: 0.3)` on the sun.
- **Motion:** planet bands rotate; stars twinkle at 2 Hz; 6 s loop.
- **Pitfalls:** smooth digital gradients; the synthwave grid and striped sun; cities drawn in code; a flat
  planet with no terminator shadow.

## 18. Label and sticker sheet

A brand shown as a kit of die-cut labels. The owner liked these sheets.

- **Composition:** 6 to 13 stickers scattered on a module grid; they overlap and run off the edge; tilts up to
  ±6°, one in five square. The wordmark at several scales and rotations; barcodes, globes, stars, halftone
  steps, a second script. No header, footer or caption filler.
- **Type:** two families plus one mono, as everywhere: Archivo 800 or Anton for wordmarks and stamp labels,
  Instrument Serif italic as the second voice, IBM Plex Mono or DM Mono for codes and numerals. Rubik Mono One or
  Doto 900 may replace the mono for a sheet that is all stamps or all numerals.
- **Colour:** 3 or 4 flat inks plus paper: `#E9E3D3`, `#16183A`, `#2D3C92`, `#E85A3A`, `#EFB73E`.
- **Image source:** vector marks and barcodes; one found object cut-out per sheet.
- **Surface:** one light direction for the whole sheet: flat stickers cast tight contact shadows, lifted
  corners cast long soft ones, gloss stickers catch a band of light. Paper stock takes `fx.grain(amount: 0.06,
  size: 2.5)`, vinyl `fx.grain(amount: 0.02, size: 1)`. Tint steps through `fx.halftone(cell: 6, angle: 45,
  shape: dot)`.
- **Motion:** one sticker lands per beat and settles with a 2° overshoot.
- **Pitfalls:** the same shadow on every sticker; one grain over sheet and stickers; a packed grid with even
  gutters; icons from circles and arcs at one stroke; text crossing a pictogram.

## 19. Japanese poster

Two manners: the Hara horizon (an empty field) and the Yokoo collage (a crowded symmetric field).

- **Composition:** Hara: ground 60 to 99%; one horizon photograph; subject under 1% of the area; the title sits
  on the horizon within 1% of `h`. Yokoo: mirrored about the vertical axis; white under 30%; 5 or more panels
  clipped to ovals, rectangles and ribbons; a burst of 12 to 24 rays in two alternating inks in the top half.
- **Type:** Hara: Inter 400 caps, +0.12 em, information at 0.7 to 1.5% of `h`, one display line at 5% or less.
  Yokoo: DM Serif Display on a ribbon, Inter 500 information. No CJK face is bundled, so leave out vertical
  Japanese.
- **Colour:** Hara `#EAF7FD`, `#C0E3EC`, `#50CAE5`, `#1A1A1A`. Yokoo `#E8D7B9`, `#3A6C94`, `#FD495B`, `#F954A6`,
  `#1A1416`.
- **Image source:** Hara: a found sea or salt-flat photo cropped so its horizon falls on the layout line, plus
  one tiny found figure. Yokoo: found woodblock prints and old studio portraits.
- **Surface:** Hara: `fx.grain(amount: 0.02, size: 1)` only; ground texture under 0.03. Yokoo: each panel
  `fx.halftone(cell: 6, angle: 45, shape: dot)` then `fx.duotone` in its own ink; `fx.grain(amount: 0.05,
  size: 1.5)` over the sheet.
- **Motion:** Hara: none, or the horizon light shifts over 8 s. Yokoo: the burst turns one ray per beat and
  loops by symmetry.
- **Pitfalls:** Hara: a second object, or type off the line. Yokoo: full-colour photos (each panel prints in
  one ink); a lopsided frame; a turned Latin line posing as vertical text.

## Combining recipes

Take each axis from one recipe, then apply FUNDAMENTALS. When two recipes disagree on an axis, the format's
limits win.

### A. Dithered Perplexity in monochrome

| Axis | From | Settings |
| --- | --- | --- |
| Composition | 1 Tech mono editorial | 12 columns, margins 6% of `s`; headline flush left at 40% of `h`; object at 35% of the area on the right; mono label row at the foot |
| Type | 1, Perplexity variant | Geist 350 headline at −0.035 em; Geist Mono caps labels at +0.16 em |
| Colour | one ink | `#091717` and `#FBFAF4` only; the turquoise drops out because the brief says monochrome |
| Image source | 3 Glass | a found photo of a glass object |
| Surface | 12 Dithered photo | `fx.adjust(contrast: 1.3)`, `fx.dither(method: bayer8, levels: 2, scale: 3, ink: #091717, paper: #FBFAF4)` on the image; `fx.grain(amount: 0.03, size: 1)` on the ground |
| Motion | 12 | none, or a 3 s threshold sweep |

The dither carries all tone, so the palette needs only the two colours. Type stays vector and sits above the
chain at about 17:1 contrast. `bayer8` keeps the glass highlights as clean bands; switch to `atkinson` if the
subject is a face.

### B. Riso landscape for a YouTube thumbnail

| Axis | From | Settings |
| --- | --- | --- |
| Composition | FUNDAMENTALS, YouTube thumbnail | a found tree on the lit hill as the subject at 35% of the frame; horizon at 60% of `h`; three-word title, cap height 12% of `h`, seated on the top-left margin; bottom-right clear |
| Type | 10 Riso | Bricolage Grotesque 800, in the key ink only |
| Colour | 10 Riso | Federal Blue `#3D5588` and Orange `#FF6C2F` on `#F4EFE3`; overlap multiplies to `#3D2419` |
| Image source | 15 Luminous landscape | found sky photo, found hill cut along its skyline, found tree; `gen.glow` for the pool |
| Surface | 10 Riso | tone split into two layers with `fx.posterize(levels: 3)`; blue layer `fx.halftone(cell: 8, angle: 15, shape: dot)`, orange layer `fx.halftone(cell: 8, angle: 75, shape: dot)`; orange offset 3 px; layers multiply; `fx.grain(amount: 0.07, size: 2)` per layer |
| Motion | none | still |

The landscape's tiny figure fails at 160 px, so the tree and the light become the subject. Flat riso inks
survive the downscale; at 160 px the dots merge into flat tone, which still reads. The title in Federal Blue
on paper clears 6.4:1.

### C. Engraved coins on a gallery poster frame

| Axis | From | Settings |
| --- | --- | --- |
| Composition | 7 Gallery poster frame | 1080×1308; logo row and 3-column footer; subject at 40% of the area |
| Type | 7 | Geist 430 at 2.3% of `s`, one size, slashed zero |
| Colour | 8 Two-ink duotone | `#0D0F1E`, `#25308A`, `#F0642E`, `#F1E7D3` |
| Image source | 7 assembly | six found museum coins stacked into a rising bar chart |
| Surface | 11 Engraving | `fx.lineScreen(spacing: 6, angle: 30, wave: 0.6)`; `fx.gradientMap(stops: 0 #0D0F1E, 0.5 #25308A, 0.85 #F0642E, 1 #F1E7D3)` so orange lands on the coin highlights; `fx.grain(amount: 0.05, size: 1.8)` |
| Motion | none | still |

The frame gives the information, the coins give the idea (growth as a stack of money), and the two inks follow
the owner's preference over silver on black.

### D. Five-slide Instagram carousel: Swiss grid with ASCII pictures

| Axis | From | Settings |
| --- | --- | --- |
| Composition | 4 Swiss grid, FUNDAMENTALS carousel | 4 columns, margins 7% of `w`; title hung from the top margin on every slide; picture block in the lower 55%; slide number top-right |
| Type | 4 and 13 | Archivo 700 titles at cap 5% of `h`; JetBrains Mono 400 body at 30 px |
| Colour | 13 ASCII terminal | `#0B0B0A`, `#E9E6DD`, `#6B675E`, accent `#FF5F1F` on slide 1 only |
| Image source | one found photo per slide | same crop scale on every slide |
| Surface | 13 | `fx.ascii(cell: 18, chars: " .:-=+*#%@", font: JetBrains Mono, color: mono)` |
| Motion | none | stills |

A phone shows the slide 390 px wide, so a 12 px cell shrinks to 4 px and the characters turn to texture. Cell
18 (60 columns) keeps them readable as characters. The frame holds across slides 2 to 5; only the picture and
the copy change.
