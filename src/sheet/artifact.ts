/*
 * artifact.ts — a round shown as a Claude artifact: the folder `graphic round` writes when Claude Code runs it.
 *
 * Under Claude Code the person reviews in Claude, so a round becomes a page Claude publishes with its Artifact
 * tool, in place of a sheet on the app's stage or in a browser tab. This flow is separate from the app's: nothing
 * goes into the piece's rounds/, the comments live in the artifact's own database, and Claude reads them there
 * (ArtifactData). Called by cli.ts round().
 *
 * One folder per piece, <out>/design-machine/<folder>-<piece>/, so every round republishes to the same file_path
 * and keeps one link for the whole conversation:
 *   index.html       the agent's sheet as an artifact page (its title, head styles and body), the round in
 *                    window.__DM, and the sheet runtime
 *   dm/runtime.js   the sheet runtime (runtime.tsx); in artifact mode it saves comments to the database
 *   dm/fonts/       Departure Mono for the runtime's labels; with Tweaks, also the library fonts the programs
 *                    name, listed in fonts.json for the engine
 *   dm/engine.js    the engine, when any render has params (Tweaks)
 *   p/               the piece's source files (programs, shared code, the assets they use), when any render has params
 * (The artifact service reserves top-level names that start with "_", so the tools sit in dm/.)
 *   r<nn>/           this round's renders and the other files the sheet links; older r<nn>/ folders are removed
 */

import * as fs from "fs";
import * as path from "path";
import { snapshot, Artefact } from "./round";

const pad = (n: number) => String(n).padStart(2, "0");
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
/** JSON that is safe inside a <script> element. */
const scriptJson = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");

/** An artifact publish takes at most 255 files and 64 MB; the piece's files for Tweaks must fit well inside that. */
const MAX_FILES = 180, MAX_BYTES = 40 * 1024 * 1024, MAX_FILE = 15 * 1024 * 1024;

/**
 * The page's ground in the viewer's theme, the way a Claude artifact does it (prefers-color-scheme, overridden by
 * data-theme on <html>), and a 16 px side gutter for phones. It comes before the agent's styles, so any rule the
 * sheet writes wins.
 */
const BASE_STYLE = `:root{--dm-ground:#ECE5D3;--dm-ink:#1B1A17}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){--dm-ground:#1B1A17;--dm-ink:#ECE5D3;color-scheme:dark}}
:root[data-theme="dark"]{--dm-ground:#1B1A17;--dm-ink:#ECE5D3;color-scheme:dark}
html,body{background:var(--dm-ground);color:var(--dm-ink)}
body{font:15px/1.42 -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;-webkit-font-smoothing:antialiased;padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px))}`;

export interface ArtifactRound {
  n: number;
  /** The folder to publish from (the Artifact tool's `root`). */
  dir: string;
  /** Every file beside index.html, relative to `dir`. */
  files: string[];
  /** The database collection this round's comments go to. */
  collection: string;
  artefacts: Artefact[];
  /** The sheet's own title as plain text, for a publish call that takes one (cli.ts, the connector's steps). */
  title: string;
  /** Why Tweaks are off, when the piece was too large to send along. */
  note?: string;
}

/** Every source file of the piece Tweaks may need: programs, shared code and assets, without renders or rounds. */
function sourceFiles(pieceDir: string, skip: string): string[] {
  const found: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 6) return;
    let names: string[] = [];
    try { names = fs.readdirSync(dir); } catch { return; }
    for (const n of names) {
      if (n.startsWith(".") || n === "out" || n === "rounds" || n === "node_modules" || n === "chat.json" || n.endsWith(".html")) continue;
      const p = path.join(dir, n);
      if (p === skip) continue;
      let st: fs.Stats;
      try { st = fs.statSync(p); } catch { continue; }
      if (st.isDirectory()) walk(p, depth + 1);
      else if (st.isFile() && st.size <= MAX_FILE) found.push(p);
    }
  };
  walk(pieceDir, 0);
  return found;
}

/**
 * The photos a search left behind. `graphic image` keeps every candidate (img-<n>) and its contact sheets
 * (candidates, candidates-<n>) beside the one photo the agent chose, and together they can be ten times the size of
 * the piece. Only files with those names, in a folder where a search wrote credits.json, are ever dropped, and only
 * when no program or piece.json names them, so a photo behind a param's option stays.
 */
function leftOver(sources: string[], code: string): Set<string> {
  const searched = new Set(sources.filter((f) => path.basename(f) === "credits.json").map((f) => path.dirname(f)));
  // A name the code puts together (`img-${n}`), or a program that loads the credits, can reach any photo: keep them all.
  const anyPhoto = /img-(?!\d)/.test(code) || /(import|fetch)\b.*credits\.json/.test(code);
  return new Set(sources.filter((f) => {
    const name = path.parse(f).name;
    if (!searched.has(path.dirname(f))) return false;
    if (/^candidates(-\d+)?$/.test(name)) return !code.includes(name + path.extname(f));
    // "img-1" must not count as named because the code says "img-12".
    return /^img-\d+$/.test(name) && !anyPhoto && !new RegExp(`${name}(?!\\d)`).test(code);
  }));
}

/**
 * Write the artifact folder for the next round of a piece. `out` is a folder Claude may publish from (its
 * scratchpad, or one in its working directory); `studio` is the checkout or the app's Resources/app, which holds
 * dist/ and fonts/.
 */
export function artifactRound(pieceDir: string, sheetPath: string | null, out: string, studio: string): ArtifactRound {
  pieceDir = path.resolve(pieceDir);
  if (!fs.existsSync(pieceDir)) throw new Error(`No such piece folder: ${pieceDir}`);
  // Named after the piece and the folder it is filed in, so two pieces with one name in different folders differ.
  const slug = `${path.basename(path.dirname(pieceDir))}-${path.basename(pieceDir)}`.replace(/[^\w.-]+/g, "-");
  const final = path.join(path.resolve(out), "design-machine", slug);

  // The round number counts on from the r<nn>/ folder the last round left.
  let earlier: string[] = [];
  try { earlier = fs.readdirSync(final).filter((n) => /^r\d+$/.test(n)); } catch {}
  const n = Math.max(0, ...earlier.map((e) => parseInt(e.slice(1), 10))) + 1;
  const prefix = `r${pad(n)}/`;

  // The whole folder is written fresh beside the old one and swapped in at the end, so it holds only this round's
  // files (the publish list is everything in it) and a failure leaves the last round as it was.
  const dir = final + ".new";
  fs.rmSync(dir, { recursive: true, force: true });
  const { html, artefacts } = snapshot(pieceDir, sheetPath, path.join(dir, prefix), prefix);
  fs.mkdirSync(path.join(dir, "dm", "fonts"), { recursive: true });
  const dist = path.join(studio, "dist"), fonts = path.join(studio, "fonts");
  fs.copyFileSync(path.join(dist, "sheet-runtime.js"), path.join(dir, "dm", "runtime.js"));
  fs.copyFileSync(path.join(fonts, "DepartureMono-Regular.otf"), path.join(dir, "dm", "fonts", "DepartureMono-Regular.otf"));

  // Tweaks re-render in the page, so they need the engine, the piece's code and assets, and the fonts it names.
  let note: string | undefined;
  if (artefacts.some((a) => a.params.length)) {
    // (When --out points inside the piece, its design-machine/ folder is left out.)
    const all = sourceFiles(pieceDir, path.dirname(final));
    // What the programs say, to tell which photos and fonts they use. credits.json names every photo, so it is left out.
    const code = all.filter((f) => /\.(m?js|json)$/.test(f) && path.basename(f) !== "credits.json").map((f) => fs.readFileSync(f, "utf8")).join("\n");
    const unused = leftOver(all, code);
    const sources = all.filter((f) => !unused.has(f));
    const bytes = sources.reduce((s, f) => s + fs.statSync(f).size, 0);
    if (sources.length > MAX_FILES || bytes > MAX_BYTES) {
      note = `Tweaks are off: the piece holds ${sources.length} files, ${Math.round(bytes / 1048576)} MB, more than an artifact can carry.`;
      for (const a of artefacts) a.params = [];
    } else {
      for (const f of sources) {
        const to = path.join(dir, "p", path.relative(pieceDir, f));
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(f, to);
      }
      fs.copyFileSync(path.join(dist, "sheet-engine.js"), path.join(dir, "dm", "engine.js"));
      // Only the families the code names (and Geist, the engine's default face), not the whole 8 MB library.
      const library: { family: string; file: string }[] = JSON.parse(fs.readFileSync(path.join(fonts, "fonts.json"), "utf8"));
      const used = library.filter((f) => f.family === "Geist" || code.includes(f.family));
      for (const f of used) fs.copyFileSync(path.join(fonts, f.file), path.join(dir, "dm", "fonts", f.file));
      fs.writeFileSync(path.join(dir, "dm", "fonts", "fonts.json"), JSON.stringify(used));
    }
  }

  const collection = `rounds/${pad(n)}/comments`;
  fs.writeFileSync(path.join(dir, "index.html"), page(html, pieceDir, n, artefacts, collection));

  const files: string[] = [];
  const list = (d: string) => {
    for (const name of fs.readdirSync(d)) {
      const p = path.join(d, name);
      if (fs.statSync(p).isDirectory()) list(p);
      else if (p !== path.join(dir, "index.html")) files.push(path.relative(dir, p));
    }
  };
  list(dir);
  fs.rmSync(final, { recursive: true, force: true });
  fs.renameSync(dir, final);
  return { n, dir: final, files, collection, artefacts, title: plain(titleOf(html, pieceDir)), note };
}

/** The sheet's title as HTML text, or the folder's name when the sheet has none. */
const titleOf = (html: string, pieceDir: string) =>
  (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").trim() || esc(path.basename(pieceDir));
/** HTML text as plain text: the entities a title is likely to hold, "&amp;" last so nothing is decoded twice. */
const plain = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

/**
 * The sheet as an artifact page. The Artifact tool wraps a page in its own <html>, <head> and <body>, so this keeps
 * the sheet's title, its <style> and stylesheet links, and its body, and carries the body's class and style over
 * with a line of script. Then the round's settings, and the runtime.
 */
function page(html: string, pieceDir: string, n: number, artefacts: Artefact[], collection: string): string {
  const title = titleOf(html, pieceDir);
  const head = html.match(/<head[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? "";
  const styles = (head.match(/<style[\s\S]*?<\/style>|<link\b[^>]*>/gi) ?? []).filter((t) => !/^<link/i.test(t) || /rel\s*=\s*["']?(stylesheet|preconnect)/i.test(t));
  const bodyMatch = html.match(/<body([^>]*)>([\s\S]*?)(?:<\/body>|$)/i);
  const body = bodyMatch ? bodyMatch[2] : html.replace(/<!doctype[^>]*>|<\/?html[^>]*>|<head[^>]*>[\s\S]*?<\/head>/gi, "");
  const attr = (name: string) => bodyMatch?.[1].match(new RegExp(`\\s${name}\\s*=\\s*(["'])([\\s\\S]*?)\\1`, "i"))?.[2];
  const cls = attr("class"), style = attr("style");
  const bodyScript = cls || style
    ? `<script>${cls ? `document.body.className+=" "+${scriptJson(cls)};` : ""}${style ? `document.body.style.cssText+=";"+${scriptJson(style)};` : ""}</script>\n`
    : "";
  // The runtime reads these: the round's artefacts inline (there is no round.json to fetch) and the collection.
  const settings = { mode: "artifact", base: "", piece: "", round: "", n, latest: true, newest: null, artefacts, collection };
  return `<title>${title}</title>
<style>${BASE_STYLE}</style>
${styles.join("\n")}
${body.trim()}
${bodyScript}<script>window.__DM=${scriptJson(settings)}</script>
<script type="module" src="dm/runtime.js?v=${n}"></script>
`;
}
