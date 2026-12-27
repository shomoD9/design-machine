# How Desma works

Desma has three parts:

- **The editor**, in `web/`. Plain JavaScript modules with no build step. They draw the pages and the interface.
- **The server**, in `server/`. A small program that keeps the designs as files on your Mac. It is also the `desma` command and the MCP server that agents use. It answers only on this Mac.
- **The window**, in `app/`. A Mac window that shows the editor.

The server and the window are written in [Blood](https://github.com/anomalyco/blood), with a little C and Objective-C where macOS needs it.

## One design, many hands

A design is a document with pages, elements, comments and a history. Every change is an operation from one list, in `web/doc.js`. Dragging a box sends the same operation that an agent sends when it moves the box, so either can undo what the other did.

The server puts the operations in order and passes them on, so two windows and an agent can work on one design at once.

## Elements are small programs

A shape, a texture or an effect is a short program that draws on a canvas, with a list of its controls. The editor turns the controls into sliders, colours and menus. `web/kinds.js` has the ones that come with Desma. A person or an agent can write new ones in the same form, and they are saved with the design.

Each program runs in a worker, apart from the page, and is stopped after four seconds.

## Drawing without a window

When an agent asks for a picture of a page, the server draws it in a web view that nobody sees, with the same code as the editor (`web/engine.js`). So the agent sees what you see, and no window has to be open.

## Principles

- **No opinions about taste.** Nothing is refused or scored for its look. Desma reports facts: a text runs past its box, a typeface is missing, a program failed.
- **No built-in way of working.** The `desma guide` that agents read says what the tools do. How to work with them is up to you.
- **Any agent.** Whatever can run a command or use an MCP server can use Desma.
- **Light.** `scripts/weight.mjs` checks a built app's size, start, memory and how much text an agent has to read, and fails when one is over its limit.

## Tests

| Command | What it checks |
| --- | --- |
| `npm test` | The editor's logic |
| `blood test app` and `blood test server` | The window and the server |
| `scripts/make-app_test.sh` | The finished app |
| `scripts/server-smoke.sh` | The built server and command, from start to finish. Its first lines say how to build them |

Every file starts with a comment that says what it does and what uses it.
