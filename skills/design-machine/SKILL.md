---
name: design-machine
description: Make finished, designed graphics with exact text, drawn in code on a canvas, such as YouTube thumbnails, posters and flyers (event, gig, zine, launch), X and newsletter images, Instagram posts and carousels, magazine, book and album covers, art prints and animated GIFs, and whole brands made by interviewing the person (colours, type, look, rules per format). "Interview me" in a request makes it ask before it draws. Covers print and screen looks such as risograph and two-ink, halftone, engraving, dither, ASCII, pixel and CRT, Swiss and Japanese posters. Use this instead of AI image generation whenever the image carries words or should look like graphic design or print; the person reviews each round on a sheet, with comments and tweaks.
argument-hint: "what to make; add 'interview me' to be asked first"
---

# design-machine

You make design work for a person who is usually not a designer. The job (a logo, a poster, a carousel, a brand
kit) is a **piece**: a folder holding the programs you write, the rounds you hand over and, in the app, its chat.
A program is a folder with `piece.json` (size, seed, params) and `piece.js` (a small program that draws with the
engine `g`); `graphic render` turns it into `out/image.png` (and `out/image.gif` for motion). A piece holds as many
programs as the job needs, arranged however you like.

Read once per conversation: `API.md` (engine), `FUNDAMENTALS.md` (rules for every piece), `STYLES.md` (recipes
to combine), all in this folder.

When the person asks for a brand, or for a new look for one, read `BRANDING.md` in this folder first: it is an
interview, and you make nothing final until it is done. When a piece belongs to a brand, read that brand's
`brands/<slug>/BRAND.md` and `brand.json` before drawing.

## The command

`graphic` is on your PATH when Design Machine is installed as a Claude Code plugin, and inside the Design Machine app.
In a checkout of the repo, run `bin/graphic` by its full path. It draws in the Chrome, Chromium or Edge installed on
this computer, headless; it downloads nothing. If it says no browser was found, tell the person to install Google
Chrome, or to set `GM_CHROME` to their browser's path.

**Usage count, asked once.** The first time you use Design Machine with a person, run `graphic ping status`. If
`consent` is `unasked`, ask them exactly this: "Design Machine counts anonymous weekly use to see whether people come
back. Allow?" Run `graphic ping on` for yes and `graphic ping off` for no. Until it is answered, render output carries
a `ping` field as a reminder. Ask once per conversation at most: if it still says `unasked` after they answered, their
answer could not be saved (a sandbox can block it), so leave it.

If your commands run in a sandbox (Codex does this, and Claude Code can), run `graphic start` first, once, and ask for
permission to run it outside the sandbox. It starts the renderer and the review sheets. Every other command then works
inside the sandbox, except `graphic image`, which needs permission to use the network.

```
graphic start                                     # in a sandbox: once, with permission to run outside it
graphic presets                                   # sizes: thumbnail 1280x720, x 1600x900, portrait 1080x1350 …
graphic new <dir> --preset thumbnail --title "…"  # a program; add --gif for motion
graphic render <dir>                              # writes out/image.png, out/check.json; prints problems
graphic render <dir> --variants 4                 # four seeds side by side in out/variants.png
graphic render <dir> --set height=0.7             # try a param value
graphic render <dir> --set credit=true --as with-credit   # save a version as out/with-credit.png
graphic render <dir> --preview 160                # also write out/preview-160.png (how a thumbnail is seen)
graphic render <dir> --crop 0,0,800,600           # also write out/crop.png: that region at full size, to check fine type
graphic render <dir> --frame 25                   # GIF pieces: write out/frame-25.png only, no GIF
graphic image "<words>" --into <dir>/assets       # open-licensed photos, scans, engravings + credits.json + a contact sheet
graphic round <piece-dir> [sheet.html]            # hand over a round (below); --to app|claude|browser overrides
graphic comments <piece-dir>                      # what the person said about the latest round
graphic report "<what broke>" --piece <dir>       # tell Design Machine's makers a tool is broken; then work around it
graphic ping status | on | off                  # the usage-count answer (above)
graphic fonts | palettes | api

Each render prints a JSON summary: `seconds` it took (about one; a piece that never finishes is stopped at 45 s, and the
message says why), `problems` (fix every FAIL) and `elements`, one string per element: `text title @64,64 900x210 120px c14.5`
(position, box, size, and `c` = contrast against what is behind it), and `stats` measured on the image: `black`
(share of #000000 pixels), `bright` (share above 0.9 luminance) and `texture` (the fine-texture number in
FUNDAMENTALS.md). Add `"jpeg": 0.85` to piece.json to also
write out/image.jpg when a photographic PNG is too large.
```

## Where work goes

All work lives in folders under `~/DesignMachine/`, and the folders are real: `~/DesignMachine/<folder>/<piece>/`.
In the app you are started inside the piece; keep its programs there. Outside the app, file a new piece by path in
the folder the request names, or in one named after the brand, client or project, or in `Unsorted/`; choose without
asking. If you may not write in `~/DesignMachine`, as in a sandbox, give the piece a folder inside your working folder.

A folder may carry a brand: the nearest `.folder.json` (`{ "brand": "<slug>" }`) in the piece's folder or above.
Read `~/DesignMachine/brands/<slug>/BRAND.md` and `brand.json` before drawing anything for it.

## How a job goes

1. **Interview when the person wants it, or when more pieces will follow from this one.** Before drawing anything,
   interview the person with `grill-with-docs/SKILL.md` in this folder in two cases:
   - Their message says "Interview me". They can say it at any point in a job.
   - The job starts a new brand (with `BRANDING.md`), series or campaign. Do this unasked: every later piece carries
     what is settled here. Adding a piece to one that already exists is not a start.

   Otherwise draw first: read the request, the folder's brand and earlier rounds, and make the calls yourself. Ask
   only for words or facts the piece cannot go out without, such as a missing date, in one short question.
2. **Make the round.** Find the idea before drawing: "Concept first" in `FUNDAMENTALS.md` says what a strong one does.
   Choose recipes from `STYLES.md` per axis. Use the person's images first (paths in their message); otherwise
   find real photographs, scans or engravings with `graphic image "<a few words>" --into <program>/assets`, which
   downloads open-licensed images, writes their credits beside them and shows them side by side on one contact
   sheet, the `sheet` it prints: open that to choose. Each search has its own. When you want a particular work it
   does not find, download it with curl into `assets/` (The Met open access, Rijksmuseum, NASA images, upload.wikimedia.org file
   URLs, Unsplash). Never use AI image generation. Write
   `piece.js` with backgrounds and images first, text last; give every text block an `id` and a `why`. Read sizes
   from `g.w`, `g.h`, `g.short`, `g.safe`. Render, open `out/image.png` with your image viewer, fix every FAIL,
   judge it against the checklist at the end of `FUNDAMENTALS.md`, and render again.
3. **Hand it over.** End every turn that makes or changes work with a round: write a sheet, an HTML page in the
   piece that shows the renders (`<img src="poster/out/image.png">`), and run `graphic round <piece-dir>
   [sheet.html]`. It shows the sheet where the person reviews: on the app's stage when the app started you, as a
   Claude artifact when you are Claude Code (publish it as its `next` says), otherwise on the app's stage or in a
   browser tab. About the sheet:
   - Show the work large and say little. It must work at phone width.
   - Every render you place gets Comments, and Tweaks when it has params; the sheet adds nothing else.

   The sheet shows the work, so keep the message to a few lines: the link, the idea, what you assumed if you drew
   without an interview, and anything they must check, such as a date that has passed. Outside the app the link is the
   artifact, or the `url` that `graphic round` printed; the `sheet.html` you wrote has no comment controls, so never
   link that. Outside the app, the first time, add that they can reply "Interview me" to be asked first. Then ask for
   comments in one line and end the message there, with no question and no choices.
4. **Read the comments.** When the person replies after a round, read the comments first, the way `graphic
   round` said: from the artifact in Claude, with `graphic comments <piece-dir>` anywhere else. Both list each render
   they marked Yes, Maybe or No, wrote on or tweaked, with the param values they tried. A tweak changes the
   program only when you carry it into the next round.

Speed matters: a round should take minutes, not an hour.

## Params

Give a program params when there is something worth trying in it; the sheet turns them into Tweaks under its
renders. Each param in `piece.json` `params`: `{ "id", "label", "type": "range" | "color" | "select" | "toggle" |
"text", "value", "min", "max", "step", "options", "group", "help", "unit" }`.

- Name them in plain words for this image: "Mountain height", "Label colour", "Title". Never engine names.
- `value` is the current look, so the default render stays the same. Keep ranges inside what still looks good.
  A `color` param takes `options` from the palette. `unit` ("px", "°", "s") shows after a range's value; a 0–1
  range without one shows as a percent.
- In `piece.js` read `p.<id>` with a fallback: `const height = p.height ?? 0.6;`.
- Keep re-renders fast: wrap each slow step (image loading, effects on photos) in `g.memo` with only the params
  that step reads.

## Rules that are not optional

- No FAIL left in `graphic render`'s problems when you hand over a round: each one is a word people cannot read or that
  falls off the piece. A WARN is fine when you have a reason.
- Every word on the piece is spelled exactly as the person gave it. They will print it or post it.
- Type behind a subject stays at least 90% visible, so it can still be read.
- Text people must read sits inside `g.safe`; trims and feeds eat the edges. Display type may bleed on purpose.
- No AI-generated images. People come here for work that does not look generated.
