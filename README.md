# Design Machine

> **Desma takes the place of Design Machine.** It is a free Mac app in which you and your agent work on the same designs: <https://statemachines.app/desma>. Design Machine stays here as it is.

A Claude Code plugin for graphic design with exact text: YouTube thumbnails, posters and flyers, book, album and magazine covers, Instagram posts and carousels, newsletter images, art prints, animated GIFs and whole brands.

[![How Design Machine works: a prompt becomes a program that draws a jazz poster, each word is checked, a comment changes the label colour and a slider changes the record size.](https://raw.githubusercontent.com/shomoD9/design-machine-releases/main/docs/how-it-works.gif)](https://design.statemachines.app/video/demo.mp4)

Claude writes each piece as a short program that draws on a canvas. Your own Chrome renders it. The engine checks that every word is readable and inside the safe area. You review each round on a sheet, with comments and sliders, and Claude carries your notes into the next round.

It makes no AI images. Photos come from your own files or from open-licensed archives, with credits: `graphic image` searches Openverse and Wikimedia Commons over the network and downloads the images it picks. When it wants one particular work, the skill has Claude download it from an open-access archive such as The Met or Wikimedia. Apart from these and the usage count below, which is off unless you allow it, Design Machine sends nothing anywhere.

## Install

```bash
claude plugin marketplace add shomoD9/design-machine
```

```bash
claude plugin install design-machine@design-machine
```

Inside a Claude Code session the same steps are `/plugin marketplace add shomoD9/design-machine` and `/plugin install design-machine@design-machine`.

Then ask for something:

> Make a poster for a jazz night at The Blue Room, Friday 9 January, 8 pm. Interview me first.

"Interview me" makes Claude ask about the work before it draws. Without it, Claude draws first and asks only for facts it is missing.

## Requirements

- Claude Code.
- Node.js 18 or newer.
- Google Chrome, Chromium or Microsoft Edge, already installed. Design Machine draws in that browser, headless, with a throwaway profile. It downloads nothing. To use a browser in an unusual place, set `GM_CHROME` to its path.

Works on macOS, Windows and Linux.

## Usage count

On first use Claude asks you once: "Design Machine counts anonymous weekly use to see whether people come back. Allow?"

If you say yes, the `graphic` command sends at most one request per week per install to `https://shomo.dev/api/ping`, with exactly this body:

```json
{"id": "<a random UUID made on this computer>", "machine": "design-machine", "version": "0.4.0"}
```

Nothing else is sent: no file names, no prompts, no images. The server records the week beside those three fields and stores no IP address or user agent. If the request fails it gives up silently after 1.5 seconds. If you say no, nothing is ever sent. Change your answer at any time:

```bash
graphic ping off
```

`graphic ping on` turns it back on and `graphic ping status` shows the current answer. `DO_NOT_TRACK=1` also turns it off. The answer and the UUID are kept in `~/.design-machine/ping.json`.

## The command

The plugin puts `graphic` on Claude's PATH. Claude runs it; you rarely need to. Its commands are listed at the top of `bin/graphic.js`, and `graphic api` prints the engine reference.

## Mac app

There is also a Mac app with a stage for review sheets and agent chats. Download it from [design-machine-releases](https://github.com/shomoD9/design-machine-releases/releases). The plugin does not need it.

## Building from source

`dist/` is committed, so the plugin runs as cloned. To rebuild after changing `src/`:

```bash
npm install && npm run build && npm test
```

## Licence

MIT, see `LICENSE`. The fonts in `fonts/` are under the SIL Open Font License, except Departure Mono, which its repository licenses under MIT; each family's licence is in `fonts/licenses/`. `skills/design-machine/grill-with-docs/`, `grilling/` and `domain-modeling/` come from [Matt Pocock's skills](https://github.com/mattpocock/skills) under MIT; the notice is in `skills/design-machine/LICENSE-mattpocock-skills.txt`.
