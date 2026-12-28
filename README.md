# Desma

Free, local and blazingly fast graphic design toolset for you and your agent.

A Mac app, open source under MIT.

Your agent makes posters, posts, slides, covers and whole brands with exact text. You open the same design and drag, retype, recolour or undo any part of it. Pin a comment on the page and your agent answers it.

It is a 3.4 MB download. A design opens in 6 milliseconds on a MacBook Air from 2020.

<https://statemachines.app/desma>

## Install

[Download Desma](https://github.com/shomoD9/desma-releases/releases/latest/download/Desma.dmg), open it, and drag the app into Applications. It is signed and notarized by Apple. You need a Mac with Apple silicon and macOS 15 or later.

Then press **Connect an agent** in the app. It has the steps for Claude, Claude Code, Codex, Cursor and others.

### The Claude Code plugin

```bash
claude plugin marketplace add shomoD9/design-machine
```

```bash
claude plugin install desma@desma
```

Then ask for something:

> Make a poster for a jazz night at The Blue Room, Friday 8 January, 8 pm.

If the app isn't on your Mac, your agent asks to install it. The plugin has three skills:

- **desma** makes, changes and exports designs with the `desma` command.
- **brand** makes a brand, or reads one from a website, and puts it into a codebase.
- **ideas** draws many rough ideas before finishing any. It runs only when you ask for it.

## What goes over the network

Your designs stay on your Mac. The app goes online for typefaces from Google Fonts, for photo searches in six open archives, for addresses that you or your agent give it, and once a day to see whether there is a new version. It counts nothing and has no account. Your agent has its own terms.

## What it is written in

The server, the `desma` command and the Mac window are written in [Blood](https://github.com/anomalyco/blood), a language that compiles to native code, with a little C and Objective-C where macOS needs it. The editor inside the window is plain JavaScript. GitHub doesn't know Blood yet, so its language bar on this page leaves those files out.

## Build it yourself

You need a Mac with Apple silicon, Xcode's command line tools, Node, and [Blood](https://github.com/anomalyco/blood) 0.0.19.

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood pkg fetch             # downloads Blood's window and web libraries
npm test                    # tests the editor's logic
scripts/make-app.sh         # builds target/release/Desma.app, signed for your own Mac
```

An app you build has the same identity as the released one and opens the same designs. To keep yours apart while you try things, run it as [`app/README.md`](app/README.md) shows, with a folder of its own.

[How it works](docs/HOW-IT-WORKS.md) explains the parts.

## If you had Design Machine

This repository held the Design Machine plugin before. Desma takes its place. The older plugin, for Mac, Windows and Linux, is at the tag [`design-machine-0.4.0`](https://github.com/shomoD9/design-machine/tree/design-machine-0.4.0), and an installed copy keeps working. Designs made with it stay in `~/DesignMachine/`, and Desma doesn't open them.

## Licence

Desma is under the [MIT licence](LICENSE). [THIRD-PARTY.md](THIRD-PARTY.md) lists the work of others in it. What you make with Desma is yours.
