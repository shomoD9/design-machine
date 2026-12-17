# Render in the browser already installed on the computer

On 2026-12-17 the `graphic` CLI stopped drawing pieces in a hidden Electron window and started drawing them in the Chrome, Chromium or Edge already installed on the computer, driven over the Chrome DevTools Protocol. Electron stays only inside the Mac app.

Design Machine is released as a Claude Code plugin (ADR 0001). A plugin has to run on Mac, Windows and Linux, and Anthropic's plugin directory refuses plugins that fetch code at install. Electron is about 100 MB per platform, so it could neither be committed nor downloaded at install. The engine, the render page and the sheet engine were already plain browser code, so any Chromium can draw them.

The renderer is `dist/renderer.js`, plain Node with no dependencies. It finds the browser (`GM_CHROME` first, then the usual install paths per platform, then Playwright's folder in cloud containers), starts it headless with `--remote-debugging-pipe` and a throwaway profile, and serves the render page, the fonts and the piece's files from `127.0.0.1` under a random token. The job format, the queue, the time limit and the replies are the ones the Electron daemon used, so `bin/graphic.js` changed only in what it starts. When no browser is found the CLI says to install Google Chrome.

The pipe was chosen over a debugging port: nothing listens on a port, and Node needs no WebSocket client (Node 18 has none built in).

## Considered Options

- Bundle Playwright or Puppeteer with their own browser download. Rejected: a download at first run, and a large one.
- Keep Electron and ask users to `npm install`. Rejected: the directory refuses install-time fetching, and it would be 100 MB for a skill.
- A pure-JS canvas (node-canvas, skia-canvas). Rejected: native builds per platform, and the engine relies on browser text layout, fonts and filters.
