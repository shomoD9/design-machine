---
name: desma
description: Make, change and export designs that a person can also open and edit by hand. Posters, social posts, carousels, slides, thumbnails, covers, labels, menus, infographics, prints and whole brand kits, with exact text, layers, fonts, photographs, effects, and new element types you write yourself. Works from the terminal with the `desma` command, and no window has to be open. Use it when someone asks for a designed picture or page, for a change to a design they already have here, for a design in another size or as PNG, JPEG, PDF or zip, or to store and use a brand.
---

# Desma

`desma` keeps designs. A design is pages, a page is a list of elements, and you change it with operations written as JSON. The person has the same design in an editor where they can drag, retype and undo anything you made, and where they can leave comments for you.

How it looks is your decision, within what the person asks, and how you work together is theirs. Nothing here advises you on style, and no check will stop you. The tool reports facts, such as a font that is missing or a text that runs past its box.

## Start

`desma` comes with the Desma app. When it says that the app is not on this Mac or is too old, ask the person before you run `desma get`, which installs the app from its official release.

Run `desma guide` once in a conversation, before the first change. It lists every operation, every kind of element and effect with its controls, and how to write your own. `desma help` lists the commands.

A person may paste a reference that starts with "Design in Desma". It names the design, the page and what they had selected. Every command takes it, or the address or ID in it, as the design.

Put `DESMA_AGENT="Your name"` in front of the commands that change something, so that the person can tell your work from theirs.

## Make, look, change

```bash
desma new "Kite day" --size 1080x1350            # prints the design's ID
desma apply <design> --label "Sky and title" ops.jsonl
desma picture <design> <page> look.png           # then open look.png and look at it
desma picture <design> <page> near.png --crop 0,900,540,450
desma export <design> kite-day.png
```

- Write longer operations to a file, one JSON object per line, and pass the file. One `apply` is one step the person can undo.
- `desma picture` draws the page as it is now and prints facts: each text's lines and drawn size, and anything that went wrong. Look at the picture itself as well. The facts say nothing about whether the page is any good.
- `--crop X,Y,W,H` shows a part of the page close up. `desma picture <design> all sheet.png` shows every page together.
- `desma show <design>` prints the design as it is, including what the person changed since you last looked.
- `desma undo <design>` takes your last step back. `desma history <design>` lists the steps.

## What a page can be made of

- Text in any Google Fonts family, shapes, lines, paths, pictures, and the drawing kinds in the guide. Each has controls, and effects can be stacked on any element.
- When none of them draws what you have in mind, write a new kind: a small canvas program with its own controls. It is a full element. You can use it many times with different values, and the person can turn its controls. The same goes for effects. There is no limit on how much of a page your own kinds may draw.
- Photographs, paintings, prints, scans, engravings, maps and textures from the internet, openly licensed. `desma photos "<words>" --sheet finds.png` searches Wikimedia Commons, Openverse, The Met, the Cleveland Museum of Art, Wellcome Collection and NASA, stores what it finds, prints a `src` for each, and draws them all on one numbered sheet to look at. `--count`, `--shape wide|tall|square` and `--min` narrow it down. `desma credits <design>` gives the credit lines of those a design uses.
- Pictures you find with your own web search. `desma upload <https address> --author "…" --licence "…" --page <where you found it>` stores one and prints its `src`.
- The person's own pictures. `desma upload <file>` does the same for a file.
- A picture without its background. `desma cut-out <src or file>` stores the subject as a PNG with transparency and prints its `src`. `--at 0.3,0.5` keeps the one subject at that point.
- No image generators.

## Brands and templates

`desma brands` lists the brands the person keeps. When a design belongs to one, read it first with `desma show <brand>`, and connect it with `desma use <design> <brand>`. `desma new "Name" --brand` makes an empty one, and you fill it with operations: logos, palettes, type, voice, pictures, rules, or things of a type you make up.

`desma template list | keep | use` works with pages kept to start from.

## The person

- `desma comments` lists what they asked for and where on the page they pinned it. Do it, then `desma reply <design> <comment> "What you did" --done`.
- `desma wait <design>` ends as soon as they send a comment, and prints it. When you hand a design over, leave it running as a background command. Their comments then wake you, and their window shows that you are listening. After you have answered, start it again.
- `desma open <design>` shows them the design: in the Mac app when it is installed, in their browser otherwise. Ask before you open it if they did not ask to see it there.
- When you hand work over, show the picture itself, name the design so that they can find it, and say how to open it.

## Good to know

- Designs live in `~/Library/Application Support/Desma/` on this Mac. The network is used for Google Fonts, `desma photos`, and `desma upload` with an address.
- An element with `"lock": true` belongs to the person as it is. Operations on it are refused.
- The first picture takes about two seconds, later ones a fraction of one.
- It needs a Mac with macOS 15 or later, on Apple silicon. It can't make moving pictures.
