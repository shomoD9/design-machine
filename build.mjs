/*
 * build.mjs — bundles the graphic CLI and, when its sources are present, the Mac app into dist/ with esbuild.
 *
 * dist/main.js and dist/preload.js run in Electron's main process; dist/ask-mcp.js is the AskUserQuestion tool
 * Codex starts for the app (src/main/ask-mcp.ts); dist/render.js is the hidden headless render page; dist/app.js is
 * the app UI. dist/renderer.js drives installed Chrome from bin/graphic without Electron. The review sheet adds three: dist/sheet.js (the round, comments
 * and serve commands for bin/graphic.js, plain Node), dist/sheet-runtime.js (injected into every sheet by
 * src/sheet/server.ts) and dist/sheet-engine.js (the engine for in-page Tweaks). Run with `npm run build` (or `npm run app`,
 * which builds and opens the app). The packaged bin/graphic uses dist/main.js; dist/palettes.json
 * feeds `graphic palettes` and dist/images.js provides `graphic image`. scripts/make-app.sh copies dist/ into the app bundle.
 */

import { build } from "esbuild";
import { existsSync } from "fs";
import { copyFile, mkdir, writeFile, rm } from "fs/promises";
import { pathToFileURL } from "url";

// --ship is the build people download (scripts/make-app.sh). The source is private, so it carries no source map (an
// inline one holds every original file) and is minified, and dist/ is emptied first so nothing left by another branch
// goes out with it. keepNames because the engine and React read function names.
const SHIP = process.argv.includes("--ship");
// --public is the build committed to the public plugin repo (scripts/export-public.sh): readable, unminified code
// with no source map, because the repo carries the source and the plugin directory reviews files over 256 KiB.
const PUBLIC = process.argv.includes("--public");
const common = { bundle: true, sourcemap: SHIP || PUBLIC ? false : "inline", minify: SHIP, keepNames: SHIP, logLevel: "warning", target: "es2022" };

// The plugin export omits both Electron entry points. Build the app only with the full desktop source tree.
const hasApp = existsSync("src/main/main.ts") && existsSync("src/app/index.tsx");
if (SHIP) await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });
await Promise.all([
  ...(hasApp ? [
    build({ ...common, entryPoints: ["src/main/main.ts"], outfile: "dist/main.js", platform: "node", format: "cjs", external: ["electron"] }),
    build({ ...common, entryPoints: ["src/main/preload.ts"], outfile: "dist/preload.js", platform: "node", format: "cjs", external: ["electron"] }),
    // The AskUserQuestion MCP server Codex starts for each turn in the app (src/main/ask-mcp.ts).
    build({ ...common, sourcemap: false, entryPoints: ["src/main/ask-mcp.ts"], outfile: "dist/ask-mcp.js", platform: "node", format: "cjs" }),
    build({
      ...common, entryPoints: ["src/app/index.tsx"], outfile: "dist/app.js", platform: "browser", format: "esm",
      // Images named in styles.css (the ground texture) are inlined, so the app needs no extra files.
      jsx: "automatic", loader: { ".css": "css", ".png": "dataurl", ".jpg": "dataurl" },
    }),
    copyFile("src/app/app.html", "dist/app.html"),
  ] : []),
  build({ ...common, entryPoints: ["src/render/page.ts"], outfile: "dist/render.js", platform: "browser", format: "esm" }),
  build({ ...common, entryPoints: ["src/sheet/cli.ts"], outfile: "dist/sheet.js", platform: "node", format: "cjs" }),
  // The standalone renderer and image search run in Node without Electron.
  build({ ...common, sourcemap: false, target: "node18", entryPoints: ["src/render/chrome.ts"], outfile: "dist/renderer.js", platform: "node", format: "cjs" }),
  build({ ...common, entryPoints: ["src/cli/images.ts"], outfile: "dist/images.js", platform: "node", format: "cjs" }),
  // The runtime ships React inside every sheet, so it is minified with React's production build.
  build({
    ...common, sourcemap: false, minify: true, entryPoints: ["src/sheet/runtime.tsx"], outfile: "dist/sheet-runtime.js",
    platform: "browser", format: "esm", jsx: "automatic", loader: { ".css": "text" },
    define: { "process.env.NODE_ENV": '"production"' },
  }),
  // The engine for in-page Tweaks travels with every Claude artifact round (src/sheet/artifact.ts), so it is
  // minified without a source map; keepNames so errors in the page still name the functions they came from.
  build({ ...common, sourcemap: false, minify: true, keepNames: true, entryPoints: ["src/sheet/engine.ts"], outfile: "dist/sheet-engine.js", platform: "browser", format: "esm" }),
]);
await copyFile("src/render/render.html", "dist/render.html");

// `graphic palettes` reads this list, so the packaged app ships no TypeScript sources.
await build({ ...common, sourcemap: false, entryPoints: ["src/engine/color.ts"], outfile: "dist/.color.mjs", platform: "node", format: "esm" });
const { palettes } = await import(pathToFileURL("dist/.color.mjs").href);
await writeFile("dist/palettes.json", JSON.stringify(palettes, null, 1));
await rm("dist/.color.mjs");
console.log("built dist/");
