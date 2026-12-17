# Design Machine: how it works

This note explains the public plugin's parts and how they fit. Decisions with their reasons are in `docs/adr/`.

## The pieces of work

A **piece** is one design job: a folder of **programs** and the **rounds** handed to the person. A program is a folder with `piece.json` (size, seed, params, format) and `piece.js`, a module that exports a function drawing with the engine `g`. `graphic render <program>` writes `out/image.png` (and `out/image.gif` for motion), `out/check.json`, and prints a JSON summary for the agent: time taken, rule problems, every element's box, size and contrast, and three image measurements (black share, bright share, fine texture).

## Parts

- **Skill** (`skills/design-machine/`). `SKILL.md` tells the agent how a job goes: interview when asked or when a brand, series or campaign starts; draw a round; hand it over on a sheet; read the comments. `API.md` is the engine reference, `FUNDAMENTALS.md` the rules every piece follows, `STYLES.md` the recipes per axis, `BRANDING.md` the brand interview. The owner's verdicts in `SKILL.md` and `STYLES.md` are the taste the tool was tuned to. `grill-with-docs/`, `grilling/` and `domain-modeling/` are adapted from Matt Pocock's skills (MIT).
- **CLI** (`bin/graphic`, `bin/graphic.js`). The plugin puts `bin/` on Claude's PATH. `graphic new`, `render`, `check`, `image`, `round`, `comments`, `ping`, `fonts`, `palettes`, `presets`, `api`. The comment at the top of `bin/graphic.js` lists every flag.
- **Engine** (`src/engine/`). Plain browser TypeScript: layout and type (`type.ts`), colour and palettes (`color.ts`), print and screen effects (`fx.ts`), generators (`gen.ts`), seeded randomness (`rng.ts`), rule checks (`checks.ts`), PNG and GIF export (`export.ts`), and the `g` object pieces draw with (`runtime.ts`).
- **Renderer** (`src/render/`, built to `dist/renderer.js`, `dist/render.html`, `dist/render.js`). Node starts the Chrome, Chromium or Edge already installed, headless, over the DevTools protocol on a pipe, and serves the render page, fonts and piece files from `127.0.0.1` under a random token. The page imports the piece, draws each seed and returns the encoded images. A background renderer keeps the browser warm between renders and quits after ten idle minutes; jobs reach it through a queue folder in the temp directory. A piece still drawing after 45 seconds (100 for GIFs and several seeds) is stopped. ADR 0002 explains the choice.
- **Review sheets** (`src/sheet/`). `graphic round` snapshots a sheet (an HTML page of renders the agent writes) and shows it where the person reviews: as a Claude artifact folder under Claude Code, or in a browser tab served by a small local server. Each render on a sheet gets Yes / Maybe / No, comments, and Tweaks (sliders and fields for the program's params, redrawn in the page by `dist/sheet-engine.js`). `graphic comments` returns what the person said.
- **Images** (`src/cli/images.ts`). `graphic image "<words>"` searches open-licensed images on Openverse and Wikimedia Commons, downloads the best matches with their credits and renders a contact sheet. No generated images anywhere.
- **Fonts** (`fonts/`). 32 font files in 26 families, all under the SIL Open Font License except Departure Mono (MIT); licences in `fonts/licenses/`.

## Usage count

`graphic ping` holds the person's answer to one question the skill asks on first use. With a yes, `render`, `check` and `round` send at most one `POST https://shomo.dev/api/ping` per ISO week, body `{"id", "machine", "version"}`, where `id` is a random UUID made once per install. Failures are silent after 1.5 seconds. State lives in `~/.design-machine/ping.json`; `DO_NOT_TRACK=1` turns it off.

## Building

`dist/` is committed because a plugin is not built at install. `npm install`, `npm run build`, `npm test` rebuild and test it; the tests render every example through the installed browser and use a fake browser for the queue and time-limit cases.

The Mac app (a separate download) wraps the same engine and skill in Electron with a stage for sheets and agent chats; its sources are not in this repo.
