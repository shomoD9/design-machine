/*
 * engine.ts — the engine as one ES module for review sheets in a browser tab or the app's stage.
 *
 * build.mjs bundles it to dist/sheet-engine.js; server.ts serves it at /<token>/_/engine.js; the sheet runtime
 * (runtime.tsx) imports it the first time someone opens Tweaks, so a sheet nobody tweaks never loads it. Fonts
 * load over HTTP from the server's /_/fonts/ (initEngine takes that address), not through the app's gmfile://.
 */

export { initEngine, renderPiece, clearImageCache, paramValues } from "../engine/runtime";
