# Fundamentals

Read "Concept first", then each axis, then the note for the format you are making. `s` is the canvas's short side,
`h` its height, `w` its width. Style recipes live in `STYLES.md`.

The numbers come from work that held up, and most rules say what they protect. Measure them on the exported PNG. When
the idea needs to leave one, leave it on purpose and protect the same thing another way. When two disagree, the
first of these wins: the person's words and brand, the format's own section, the recipe you chose, the general rule.
Legibility never yields: people must be able to read every word at the size they will see it.

## Concept first

The idea decides more than any number below, so find it before you draw. How you find it is up to you. A strong
concept does five things:

- **It says something about this subject.** The picture makes a claim beyond naming the subject, and would be wrong
  on another brief. A picture that fits any poster tells the reader nothing.
- **It is read at once.** A stranger names it in about a second at 64 px, even with the title covered. That is all
  the time a wall or a feed gives it.
- **It is one thing.** One idea, one subject, few shapes and colours. A second idea halves the first, so what you take
  out (props, a second subject, extra type, background) counts as much as what you draw.
- **It surprises a little.** The idea everyone has first (a logo on a gradient, a product on a desk, a brain of
  circuits, a lightbulb, a rocket for growth) has been seen so often that people look past it.
- **You can make it well** from a found image, type or flat shapes. An idea that needs an illustration you cannot draw
  arrives looking unfinished.

Places ideas come from, when none has come: two things sharing one contour, negative space, a silhouette that holds a
scene, a small mark that turns the meaning, a reversal, something missing, an extreme of scale, a phrase taken
literally, a found resemblance, one thing built from many. When no picture does the five, type alone can: the words
or the number become the image.

The idea fixes the subject and the composition, and the style comes after it. A look chosen first puts the same
picture on every subject. Recipes from `STYLES.md` supply type, colour, image treatment and surface, one recipe per
axis.

## Owner verdicts

These override the general rules where they disagree.

- Print posters and label sheets are liked. Prefer a print surface on posters.
- Colour wins: an indigo and orange two-ink version beat silver on black. Ship grey or silver monochrome only
  when the brief asks for monochrome.
- Type behind a subject stays readable: at least 90% of each word's glyph ink visible.
- Flat procedural scenes were rejected as "unfinished". Use real found artefacts (a real tree, a real hill) and
  keep procedural drawing for sky, light, particles and texture.
- A display face that "looked like AI slop" was rejected. Pick faces from the pairing table below.
- A title placed loosely on a gig poster was rejected. Seat every title on a line (see Placement).
- No AI image generation, ever.

## Composition

### Frame

- Margins: 5.5% of `w` on posters, 6 to 8% of `s` on social formats, where feeds crop and overlay the edges. Type,
  logos and the subject's edge share these margin lines, so the eye finds one edge instead of five.
- One grid per piece: 4 columns on phone formats, 6 on 16:9, 12 on posters. One gutter value throughout.
- Anything people must read sits inside the safe area. Pictures bleed freely; display type may cross the trim on
  purpose (see Placement, and set `bleed: true`).

### Focus and scale

- One focal point and one light event (a pool of light, a low sun, a glow, a ray). A second bright area
  competes with the first.
- Pick one subject scale: 30 to 50% of the area (object as icon), or under 1% inside a large field (a figure in
  a landscape). A subject at 5 to 15% is too small to be the picture and too big to be a detail.
- At least 35% of the canvas is quiet (no detail, no type), because emptiness is what makes the subject loud. On
  concept pieces the flat or smooth ground covers at least 50%. Dense sheets, collages and all-over type are the
  exception: there the density is the picture.
- The largest element is at least 10 times the information type, so there is no doubt where to look first. On type-led pieces the display cap height is
  at least 15% of `s` and 15 times the information type's cap height.
- A headline has a clear role: label size (cap height 6% of `h` or less) beside a strong image, or image size
  (10% of `h` or more per line) when the type is the picture; on a type-only poster an image-size headline
  fills most of the safe width. On posters, between the two a headline competes with the picture without being it;
  keep that band for editorial layouts where the headline is the only type and the ground is calm (Tech mono
  editorial, Dark gradient launch). Social formats, headers and thumbnails use the sizes in Formats instead,
  because they are seen small.
- At most 3 type sizes on a poster or social card, 4 on a dense sheet. Each size is at least 1.5 times its
  neighbour: closer sizes look like a mistake.

### Placement

- A title sits on a line the layout already has: the top or bottom margin, the centre axis, a column edge, the
  horizon, or the subject's edge. A title floating mid-field with four unequal gaps reads as misplaced.
- Every block shares an edge or a centre line with another block or a margin. Set flush left, ragged right by
  default; centre only on a symmetric layout.
- Information goes in a corner or in one row anchored to the margins, over the quietest part of the finished
  image, where it is easy to find and nothing fights it.
- Large type or a large subject may cross the trim on one or two sides. A cropped letter keeps 60% of its ink;
  at most half the letters of a word are cropped.
- Type behind a subject: 90% or more of each word's glyph ink shows. The subject crosses letters at stems,
  counters or gaps. The stroke that tells a letter apart stays whole (the bar of T, the arms of E and F).
- A lone object stands on a plate, a ground colour or a horizon. A photographed or engraved scene fills its
  plate edge to edge.

### Budget

- Idea layer: 6 shapes or fewer, counting a thing built from many units as one. Social card: 5 groups or fewer
  (subject, headline, one information line, mark, one accent). People take in about that many at a glance.
- A series keeps the frame constant and varies one thing: the image, the colour or the number.

### Tests

- At 64 px wide the subject is still named. At the format's viewing width (see Formats) the headline reads.
- In greyscale the hierarchy holds.
- Thresholded at 50% the subject stays one or two masses.

## Type

### Faces

- At most two families plus one mono. Each face has one job: display, information or data.
- The display face matches the idea's period or material: Bodoni Moda for fashion or the 18th century, Anton
  for a wood-type bill, Departure Mono for a screen, Libre Caslon for a book or a bank. A face picked only for
  personality reads as AI-made.
- Information type is one family, one weight, one size: Geist, Inter, Archivo or a mono.
- Unbounded, Rubik Mono One, Bricolage Grotesque 800, Fraunces at extreme weights and Gloock have so much
  character that a long line in them tires. Set 1 to 5 words, where a recipe or the table below names them for this
  kind of subject.
- Common AI defaults to avoid: Inter at one weight for every role; Space Grotesk headlines; one Instrument
  Serif italic word inside a sans headline. Use that last move only when the italic word is the idea.

| Display or voice | Information | Data | Use for |
| --- | --- | --- | --- |
| Geist 500 to 600 | Geist 400 | Geist Mono | Vercel-like tech systems |
| Inter Tight 600 to 800, tracked −0.02 em | Inter 400 | JetBrains Mono 400 | Linear-like product sheets |
| Instrument Serif italic | Geist or Inter | Geist Mono | Editorial tech, essays |
| Fraunces 600 to 900 | Geist | Geist Mono | Warm editorial, food, craft |
| Bodoni Moda | Jost | DM Mono | Fashion, luxury, retro sci-fi subtitles |
| DM Serif Display | DM Mono | DM Mono | Ribbons, labels, record sleeves |
| Libre Caslon Display | Libre Caslon Text, EB Garamond | IBM Plex Mono | Books, banks, engraved plates |
| Anton | Archivo 400 to 500 | IBM Plex Mono | Bills, headlines as image |
| Archivo 700 to 900 | Archivo 400 | IBM Plex Mono | Swiss grid, technical posters |
| Roboto Flex (`stretch`) | Archivo 500 | IBM Plex Mono | Lines fitted to a width |
| Bricolage Grotesque 800 | Bricolage Grotesque 500 | DM Mono | Riso flyers |
| Departure Mono, Doto 900 | JetBrains Mono 400 | JetBrains Mono | Pixel, CRT, terminal, dot matrix |
| Unbounded 900 | Space Grotesk 500 | IBM Plex Mono | Rave and acid flyers |

### Size

- Information type on posters: em size 1.5 to 2.3% of `h` (0.7 to 1.5% on quiet art posters), because a poster is seen
  large. Social formats, headers and thumbnails need more: use the smallest text in Formats.
- Quiet posters carry one display element at 5% of `h` or less. Type-led posters set display cap height at 15%
  of `s` or more.
- A tagline, when used, is about 3.3% of `h`.

### Tracking and leading

| Role (size at 1080 to 2048 px) | Tracking (em) | Leading |
| --- | --- | --- |
| Display, over 150 px | −0.02 to −0.04 | 0.88 to 1.00 |
| Headline, 60 to 150 px | −0.015 to −0.025 | 1.00 to 1.12 |
| Deck or pull quote, 28 to 60 px | −0.005 to −0.015 | 1.15 to 1.30 |
| Body, 16 to 28 px | 0 | 1.30 to 1.45, more on wide measures |
| Caption or label, under 16 px | +0.01 to +0.03 | 1.40 to 1.55 |
| All caps, small | +0.05 to +0.12 | as role |
| All caps, display | +0.02 to +0.05 | 0.85 to 0.95 |
| Spaced mono tag | +0.12 to +0.20 | single line |

### Setting

- Measure: 45 to 75 characters for body, 20 to 40 for captions.
- No single word alone on a last line. The last line is at least 20% of the measure.
- Stacked headline lines are within 25% of each other in width, or each line is fitted to the full width by
  size. Fit by size or by Roboto Flex `stretch`; tracking stays within ±0.02 em of the table.
- At a flush edge remove the first glyph's left side bearing; hang opening quotes outside the measure.
- Numbers that stack use tabular figures. Codes and data use a mono face, or Geist with its slashed-zero set
  (`ss09`).
- White type on a dark ground: one weight step lighter, or +0.01 em tracking.
- All-caps settings turn on case forms (`case`) so hyphens, colons and brackets sit at cap centre.

### Contrast and colour of type

- Small type clears 4.5:1 against the worst pixel behind it; display type clears 3:1. Over a halftone or
  dither, measure against the image blurred by one screen cell.
- Type is one of the piece's own colours: an ink, the paper, or a darker tone of the ground. The accent appears in
  type for one word or one mark at most, or it stops being an accent.
- Text that fails contrast moves to a quieter area. Dark bars or boxes pasted under small type read as patches.
- No drop shadows, outer glows or outlines on type: they are patches over a contrast problem. The exception is type
  that is itself a light in the picture (a CRT screen, a neon sign).

## Colour

- Ink count: 1 to 3 inks plus paper or ground on graphic pieces (posters, cards, thumbnails); a small palette is what
  makes separate parts look like one piece. Art pieces and
  landscapes may print a ramp of up to 5 tones built from two hues (dark, mid, light of a cool and a warm ink).
  Full colour only when a photograph stays photographic.
- Two-ink palettes pair one cool dark with one warm ink, at least 90° apart in hue. Choose the pair from the
  subject and the brief: indigo `#2B3A8C` and orange `#F26A3D`, teal `#0F5257` and red `#D7261E`,
  green `#1C4229` and pink `#F4A0B5`, ultramarine `#233DB5` and yellow `#F2C230`, black `#111111` and fluorescent
  red `#FF4D4D`, brown `#3B2416` and blue `#4F7CC9`. Indigo and orange on cream is the pair agents
  reach for by habit, so pieces made with it look alike: use it when the subject itself asks for it.
- Paper luminance is 0.80 to 0.97: `#F1E7D3`, `#F4EFE3`, `#EDE6D6`, `#F2EAD8`. `#FFFFFF` reads as a screen;
  keep it for screen looks and photocopies.
- Black depends on the surface. Print: above pure black, often with a hue, because ink on paper never reaches it
  (`#0D0F1E`, `#16183A`, `#111111`). Pieces where light is the subject (points, beams, stars): `#000000` for 70% or
  more of pixels, so the light has something to come out of. Tech screen looks: `#0A0A0A` to `#111111`.
- One accent, 0.1 to 5% of the area, at the focal point.
- Concept and type-led pieces: 2 or 3 colours that each cover at least 4% of the area; ground 50% or more
  (75% or more on type-led covers).
- A photograph that carries light type or one light event sits low key (median luminance under 0.40). A bright subject
  (food, a beach, a white building) keeps its light, with dark type. Ink on paper sits high key (median over 0.80).
- Overprinted inks multiply. Plan overlaps on 5 to 40% of the inked area.
- Gradients use 2 or 3 stops from the palette, neighbours on the hue wheel, with grain or dither on top, which also
  stops 8-bit banding. The
  violet-to-purple default (`#6366F1` to `#A855F7`) and rainbow mesh gradients are AI tells.
- Give every colour a job (ground, ink, text, accent, light). Compute WCAG contrast for every text-on-ground
  pair before placing type.
- A fluorescent ink (pink `#FF48B0`, orange `#FF6C2F`) works as the one accent among dark inks.

## Image source

Order of preference:

1. A found photograph, scan, painting, engraving, scientific plate or museum object, edited with `fx.*`.
2. Type as the image.
3. Vector marks and flat shapes.
4. Procedural generators (`gen.*`) for sky, light, stars, particles, haze and texture.

- Never use an AI image generator. Find a picture and edit it in code.
- Where to look: museum online collections (the Met, Rijksmuseum, Art Institute of Chicago, Smithsonian),
  NASA's image library, the Library of Congress, Wikimedia Commons, NOAA, USGS, old scientific and engraving
  plates.
- Choose pictures with one clear silhouette and two or three tonal masses. After treatment a face, rocket or
  animal still reads at 64 px.
- Source pixels are at least the slot's pixels. Up to 2 times upscale is acceptable under a coarse screen
  (halftone, dither, ASCII, pixel).
- Use the whole picture or one detail: the subject fills 80% or more of its box, or the box is 18 to 55% of the
  sheet inside a flat field.
- Give a found image one clear treatment (a screen with its colour map, a crop, a cut, a frame, one added object).
  Treatments piled up hide the thing you chose the picture for.
- Build pictures from several found things when the idea needs them: coins stacked as a bar chart, a real tree on a
  real dune, a prop that plays on the subject. One photo under one filter is the weakest move, because the photo is
  then the whole idea; it works only when the photograph already makes the claim.
- Old rendering, new subject: an engraving, woodcut or miniature-painting manner on a current subject (an
  emperor at a laptop) makes a strong idea.
- Cut-outs on a solid ink ground have a hard edge with no pale rim. Remove cast shadows and fringe; choke the
  matte by 1 px.
- When a scene is procedural: put a found element where the eye lands, texture inside every mass at two scales,
  haze at the skyline and a light that bends to the ground. Bare bands of flat colour fail.
- Generators: `gen.sky` behind found clouds; `gen.ridge` and `gen.hills` as far layers under a found ground;
  `gen.glow` for the light event; `gen.stars` at night; `gen.flow` for particles, grass and engraving lines;
  `gen.noiseField` for haze, mottle and shader gradients.

## Surface

- A piece seen large carries one surface: grain, halftone, line screen, dither, ASCII, pixel grid or CRT. It gives
  flat colour something to hold the eye up close; a clean digital gradient with no surface is a tell. Thumbnails and
  small headers are seen too small for it: flat colour is right there.
- Fine texture on the export (the `texture` number in the render's `stats`: standard deviation of luminance minus its
  2 px blur) is 0.03 to 0.10 on those pieces. Under 0.03 looks like plastic; over 0.12 looks like noise.
- A halftone or line screen is seen or hidden. Seen: cell or spacing at least 0.45% of `s` (5 px or more at
  1080). Hidden: 0.2% of `s` or less. Values between read as noise.
- Grain is at least 1.6 px at the size people view the piece. Grain on a thumbnail viewed at 160 px vanishes;
  do not rely on it there.
- Texture follows stroke width: small type keeps clean edges; large solids and headlines take grain and mottle.
- Subject and ground take different treatments: the subject screened, the ground flat or in a second screen.
  One texture over subject, ground and type alike looks like a filter laid over the file. A whole-sheet process (a CRT
  screen, a photocopy, ASCII) is the exception.
- Two-ink work: offset each ink layer by 0.1 to 0.4% of `s`, by a different amount per layer.
- Chain order: `fx.adjust`, then a map (`fx.gradientMap`, `fx.duotone`, `fx.posterize`), then a screen
  (`fx.halftone`, `fx.lineScreen`, `fx.dither`, `fx.ascii`, `fx.pixelate`), then `fx.grain`, then light and
  screen artefacts (`fx.glow`, `fx.crt`, `fx.chromatic`). Type sits above the chain unless the recipe prints it
  through the press.

| `fx.dither` method | Use for | In motion |
| --- | --- | --- |
| `bayer2`, `bayer4`, `bayer8` | Flat gradients, skies, retro banding, pixel looks | Stable |
| `floyd` | Photo detail | Shimmers |
| `atkinson` | High-contrast photos, open highlights | Shimmers |
| `blue` | Organic stipple, faces | Stable with a fixed seed |

- Dither, ASCII and pixel patterns use a scale of 2 px or more on any social export. 1 px patterns moiré when a
  platform resizes the image.
- Halftone: one ink at 45°; two inks at least 30° apart (15° and 75°). `dot` for photos, `line` for scan-line
  looks, `square` for pixel looks, `cross` for textile and stamp looks.
- `fx.glow` goes on light sources only, strength 0.4 or less. `fx.crt` strength 0.4 or less, aberration 1.5 px
  or less. `fx.chromatic` 2 px or less, visible at edges only.
- Before a screen, soften photos with `fx.blur` of 0.5 px per 1000 px of the long side. This stops ringing when
  the platform recompresses the image.
- Export at the platform's exact pixel size as an sRGB PNG. A gradient without grain or dither bands at 8 bits.

## Motion

- GIF loops run 3 to 6 s (video up to 12 s) and are seamless: the frame after the last equals the first.
- 12 to 25 fps. GIF delays come in whole 10 ms steps; use 40 ms (25 fps) or 80 ms (12.5 fps). Browsers slow
  delays under 20 ms.
- One thing moves: the light, the field, the particles or the type. Everything else holds still.
- Moves start on beats and last one or two beats, with ease in and ease out.
- Make noise loop by sampling it on a circle in time.
- In motion use ordered (`bayer*`) or `blue` dither. `floyd` and `atkinson` shimmer from frame to frame.
- Grain is fixed for the piece, or re-seeded at 12 fps or less. Fresh grain at 25 fps flickers.
- Frame 0 is the preview and passes every still rule.
- Keep GIFs under 5 MB and 800 to 1200 px wide. Use 64 colours or fewer when the palette allows.

## Formats

| Format | Size | Viewed at | Smallest text (cap height) | Headline cap | Keep clear |
| --- | --- | --- | --- | --- | --- |
| YouTube thumbnail | 1280×720 | 160 px wide | 9% of `h` (all text) | 9 to 20% of `h` | bottom-right 20% × 15% |
| X post image | 1600×900 or 1200×675 | 375 to 600 px wide | 2.4% of `h` | 6% of `h` or more | top and bottom 7% |
| Link preview | 1200×630 | 500 px wide | 2.4% of `h` | 6% of `h` or more | outer 5% |
| Instagram carousel | 1080×1350 | 390 px wide | 1.5% of `h` (30 px type) | 5% of `h` or more | 4% each side on slide 1 |
| Newsletter header | 1456×816 (post header and social card), 1200×600, 1200×400 | 600 px wide | 3% of `h` | 7% of `h` or more | outside the central 1.91:1 band |
| Poster or art piece | 1:√2, 4:5, 9:16, 1:2 | full screen, zoomed | 0.7% of `h` | 5% or less, or 15% of `s` type-led | margins |

### YouTube thumbnail (1280×720)

- Four words or fewer. They add information the video title lacks.
- Every word has cap height of 9% of `h` (65 px) or more, weight 600 or a display face, and 4.5:1 luminance
  contrast with what is behind it.
- One subject at 30 to 60% of the frame. A tiny figure in a landscape disappears at 160 px: enlarge the
  subject, or let the light event become the subject.
- Flat colour fields and large shapes survive the downscale. Grain, fine halftone and thin line screens vanish
  or alias. Look at the piece at 160 px before export.
- The duration badge covers the bottom-right corner. Keep the subject's face and the words out of it.
- YouTube's dark mode is `#0F0F0F`. A thumbnail with a near-black edge loses its outline there; give at least
  one edge a lit or coloured area.
- A channel keeps title position and face constant across videos and varies image and colour.

### X post image (1600×900, 1200×675)

- Phones show the image about 375 px wide, 31% of 1200: smallest cap height 2.4% of `h`, headline 6% or more.
- A single 16:9 image shows whole in the timeline. Link cards crop toward 2:1, so keep type out of the top and
  bottom 7%.
- One claim and one image. The post text carries the rest.
- A pure link preview is 1200×630.

### Instagram carousel (1080×1350)

- Slide 1 states the claim and carries the strongest image. The last slide gives the takeaway.
- Slides 2 onward share one frame: margins, title position, type sizes and slide-number position stay fixed.
- Body type 30 px or more (cap height about 1.5% of `h`), 40 words or fewer per slide, measure 40 characters or
  fewer.
- Margins 7% of `w`. The profile grid shows a 3:4 centre crop of slide 1, so keep its title 4% in from each
  side.
- An element that crosses a slide edge into the next slide pulls the swipe. Use it once per carousel.

### Newsletter header (1456×816 post header; 1200×600 or 1200×400 banner)

- Email shows it 600 px wide; export 1200 px wide for 2× screens.
- Some readers block images, so the title also exists in the email text.
- Dark-mode mail clients recolour around the image. Use an opaque ground and export without transparency.
- The header doubles as the post's social preview: keep the title inside the central 1.91:1 band.
- Under 1 MB: set `"jpeg": 0.85` in piece.json for photographic headers (writes out/image.jpg); PNG for flat ones.

### Poster or art piece

- Formats: 1:√2 (A-series; 2000×2828 for screen), 4:5 (1080×1350), 9:16 or 1:2 for phone-format art posts.
- Information type 0.7 to 2.3% of `h`. One display element at 5% of `h` or less, or a type-led display at 15%
  of `s` or more.
- The idea reads at 64 px; the surface rewards viewing at 100%.
- On art pieces type is absent, one tracked caps line at about 1% of `h`, or a wordmark at about 3%.

## Common tells of amateur or AI-made work

| Tell | Fix |
| --- | --- |
| Title floating in the middle of a field | Seat it on a line the layout already has (Placement) |
| Everything centred and the same size | Flush left on a grid; one large element at 10 times the information type |
| Four or more type sizes, three weights | Three sizes from one scale, one weight per role |
| Violet-to-purple gradient, glossy 3D blobs, rainbow mesh | A palette chosen from the subject, with grain |
| Flat procedural scene with bare colour bands | Found sky, ground and subject; texture inside every mass |
| One grain or speck size over subject, ground and type | Separate treatments; texture scaled to stroke width; clean small type |
| Razor-sharp vectors in a print look | Edge wear, ink grain and a 1 to 4 px offset between ink layers |
| Clean digital gradient with no surface, on a piece seen large | Grain or ordered dither; texture measure 0.03 to 0.10 |
| Dark label bars pasted under small type | Move the text to a quiet area of the image |
| Drop shadows, outer glows or outlines on type that is not a light | Remove them; get contrast from placement |
| Subject covering the letters of a title | Cross at stems and gaps; 90% of glyph ink visible |
| Display face chosen for personality | A face from the pairing table that matches the idea's period or material |
| Instrument Serif italic word inside every sans headline | Only when that word is the idea |
| Mono corner captions as filler (coordinates, version numbers, fake serials) | Every line of furniture states a real fact, or delete it |
| Placeholder copy, 555 numbers, example.com domains | Real copy from the brief |
| Dashboard chrome as decoration (cards, pills, 1 px borders, icon sets) | The idea image and type only |
| Perfect ellipse of light, perfect symmetry of light | Offset the light 10 to 20%; let the pool follow the ground |
| Pale halo around a cut-out | Hard matte, choked 1 px |
| One shadow and one radius on every element | One light direction; shadow length from each object's height |
| Upscaled, soft source photo | Source at slot size or larger, or hide it under a coarse screen |
| Glow on everything | Glow on the light source only, strength 0.4 or less |
| 1 px dither that turns grey or moirés on the platform | Dither scale 2 px or more; export at the exact pixel size |
| Two ideas or two subjects | One idea, one subject; write down what was removed |
| Packed grid with even gutters (sheets, collages) | Overlap, tilt and run items off the edge |
| All caps with no tracking | +0.05 to +0.12 em on small caps settings |
| Grey or silver monochrome by default | A cool and warm pair chosen from the subject (Colour) |

## Before export

1. View at the format's viewing width: the headline reads and the subject is named.
2. View in greyscale: the hierarchy holds.
3. Check contrast on the worst pixel under every text block: 4.5:1 small, 3:1 display.
4. Count type sizes (3 or fewer), families (2 plus a mono), inks (3 or fewer plus paper; art pieces up to a
   5-tone two-hue ramp).
5. Check margins, alignment groups and the title's seat.
6. Check behind-type visibility: 90% of glyph ink or more.
7. On pieces seen large, check `texture` in the render's `stats`: 0.03 to 0.10.
8. Export sRGB PNG at the platform's exact size; GIF under 5 MB with a seamless loop. Grain over large flat
   areas makes PNGs large: when the file is too big, set `"jpeg": 0.88` in piece.json.
