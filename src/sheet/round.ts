/*
 * round.ts — a piece's rounds on disk: making one, reading them back, and saving comments.
 *
 * A piece is a folder holding chat.json and/or rounds/ (docs/plans/review-sheet-build.md, "The contract"). Each
 * round is rounds/<nn>/ with:
 *   sheet.html     the agent's page, its local links rewritten to the copies in img/
 *   img/           copies of every local file the sheet shows (renders, and any image or stylesheet it links)
 *   round.json     { n, at, artefacts: [{ id, src, program, render, values, seed, params, size, format, title }] }
 *   comments.json  { <artefactId>: { mark: "yes"|"maybe"|"no"|null, text, tweaks: { <paramId>: value } } }
 * An artefact is a render: an image the sheet shows that lies in some program's out/ folder (a program is a folder
 * with piece.js and piece.json, the engine's unit). Its values come from the check file the render wrote
 * (src/main/headless.ts), so a round knows what each render was made with.
 *
 * Called by cli.ts (`graphic round`, `graphic comments`, `graphic migrate`), server.ts (comments posted from a
 * sheet), artifact.ts (snapshot, for rounds shown as Claude artifacts) and src/main/app.ts (the stage's rounds
 * switcher).
 */

import * as fs from "fs";
import * as path from "path";
import type { Param } from "../engine/types";

export interface Artefact {
  id: string;
  /** The copy inside the round, relative to the round folder: "img/blue-hour.png" (in a Claude artifact,
   *  relative to the artifact's root: "r02/blue-hour.png"). */
  src: string;
  /** The program that drew it, relative to the piece folder ("." when the piece is itself a program). */
  program: string | null;
  /** Where the render was when the round was made, relative to the piece folder. */
  render: string;
  /** Every param value the render used (defaults plus --set values). */
  values: Record<string, any>;
  seed?: number;
  /** The program's params when the round was made; they drive the Tweaks panel. */
  params: Param[];
  size?: [number, number];
  format?: string;
  title?: string;
}

export interface Round { n: number; at: string; artefacts: Artefact[] }
export interface CommentEntry { mark: "yes" | "maybe" | "no" | null; text: string; tweaks: Record<string, any> }
export type Comments = Record<string, CommentEntry>;

const pad = (n: number) => String(n).padStart(2, "0");
const readJson = (p: string, fallback: any = null) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; } };

/** Write JSON through a temporary file and a rename, so a reader never sees half a file. */
function writeJson(p: string, v: unknown) {
  const tmp = p + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(v, null, 1) + "\n");
  fs.renameSync(tmp, p);
}

/** The round numbers a piece has, lowest first. */
export function listRounds(pieceDir: string): number[] {
  const dir = path.join(pieceDir, "rounds");
  let names: string[] = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  return names
    .filter((n) => /^\d+$/.test(n) && fs.existsSync(path.join(dir, n, "round.json")))
    .map((n) => parseInt(n, 10))
    .sort((a, b) => a - b);
}

export const roundDir = (pieceDir: string, n: number) => path.join(pieceDir, "rounds", pad(n));
export const latestRound = (pieceDir: string): number | null => listRounds(pieceDir).pop() ?? null;

export function readRound(pieceDir: string, n: number): { round: Round; comments: Comments } | null {
  const dir = roundDir(pieceDir, n);
  const round = readJson(path.join(dir, "round.json"));
  if (!round) return null;
  return { round, comments: readJson(path.join(dir, "comments.json"), {}) };
}

/** The program folder a render belongs to: the nearest folder above it with piece.json and piece.js, whose out/ holds it. */
function programOf(file: string): string | null {
  let dir = path.dirname(file);
  for (let i = 0; i < 4; i++) {
    if (fs.existsSync(path.join(dir, "piece.json")) && fs.existsSync(path.join(dir, "piece.js"))) {
      return file.startsWith(path.join(dir, "out") + path.sep) ? dir : null;
    }
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

/**
 * What a render was made with. `out/image.png` (and .gif, .jpg) has out/check.json; `--as NAME` renders have
 * out/check-NAME.json; variants (out/variants/seed-N.png) share check.json with their own seed. Renders made before
 * check files carried `values` fall back to the params' defaults in piece.json.
 */
function renderFacts(program: string, file: string, meta: any) {
  const rel = path.relative(path.join(program, "out"), file);
  const stem = path.basename(file).replace(/\.[^.]+$/, "");
  const variant = rel.match(/^variants\/seed-(\d+)\./);
  const checkName = variant || stem === "image" ? "check.json" : `check-${stem}.json`;
  const check = readJson(path.join(program, "out", checkName), {});
  const defaults: Record<string, any> = {};
  for (const p of meta.params ?? []) defaults[p.id] = p.value;
  return {
    values: { ...defaults, ...(check.values ?? {}) },
    seed: variant ? parseInt(variant[1], 10) : check.seed ?? meta.seed ?? 1,
  };
}

/** Links a sheet may hold that are not files on this Mac. */
const REMOTE = /^(https?:|data:|blob:|mailto:|javascript:|#|\/\/)/i;

/** The local file a link in the sheet names, or null. Relative links resolve against the sheet's own folder. */
function localFile(link: string, base: string): string | null {
  if (!link || REMOTE.test(link.trim())) return null;
  let p = link.trim().replace(/^file:\/\//i, "").split(/[?#]/)[0];
  try { p = decodeURIComponent(p); } catch {}
  if (p.startsWith("~/")) p = path.join(process.env.HOME ?? "", p.slice(2));
  const abs = path.isAbsolute(p) ? p : path.resolve(base, p);
  try { return fs.statSync(abs).isFile() ? abs : null; } catch { return null; }
}

/** The plain sheet used when the agent gives none: every program's latest render, large, with its title. */
function defaultSheet(pieceDir: string): string {
  const renders: { title: string; file: string }[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 3) return;
    let names: string[] = [];
    try { names = fs.readdirSync(dir); } catch { return; }
    if (names.includes("piece.json") && names.includes("piece.js")) {
      const meta = readJson(path.join(dir, "piece.json"), {});
      for (const n of ["image.gif", "image.png"]) {
        const f = path.join(dir, "out", n);
        if (fs.existsSync(f)) { renders.push({ title: meta.title ?? path.basename(dir), file: f }); break; }
      }
    }
    for (const n of names.sort()) {
      if (n.startsWith(".") || n === "rounds" || n === "out" || n === "assets" || n === "node_modules") continue;
      const sub = path.join(dir, n);
      try { if (fs.statSync(sub).isDirectory()) walk(sub, depth + 1); } catch {}
    }
  };
  walk(pieceDir, 0);
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
  const items = renders.map((r) => `  <figure><img src="${esc(r.file)}" alt="${esc(r.title)}"><figcaption>${esc(r.title)}</figcaption></figure>`).join("\n");
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${esc(path.basename(pieceDir))}</title>
<style>body{margin:0;padding:48px}main{display:flex;flex-wrap:wrap;gap:40px;align-items:flex-start}figure{margin:0;width:min(520px,100%)}img{width:100%;display:block}figcaption{margin-top:10px}</style>
</head><body><main>
${items}
</main></body></html>
`;
}

/**
 * Make the next round of a piece: copy every local file the sheet links into img/, rewrite the links, and write
 * round.json with one artefact per render. `sheetPath` defaults to <piece>/sheet.html, then to a plain sheet of
 * every program's latest render. Returns the round's number and folder.
 */
export function makeRound(pieceDir: string, sheetPath?: string | null, at = new Date()): { n: number; dir: string; round: Round } {
  pieceDir = path.resolve(pieceDir);
  if (!fs.existsSync(pieceDir)) throw new Error(`No such piece folder: ${pieceDir}`);
  const n = (latestRound(pieceDir) ?? 0) + 1;
  const dir = roundDir(pieceDir, n);
  const { html, artefacts } = snapshot(pieceDir, sheetPath, path.join(dir, "img"), "img/");
  fs.writeFileSync(path.join(dir, "sheet.html"), html);
  const round: Round = { n, at: at.toISOString(), artefacts };
  writeJson(path.join(dir, "round.json"), round);
  if (!fs.existsSync(path.join(dir, "comments.json"))) writeJson(path.join(dir, "comments.json"), {});
  return { n, dir, round };
}

/**
 * The sheet with every local file it links copied into `dest` and its links rewritten to `prefix` + the copy's
 * name, plus one artefact per render among them. makeRound uses it for rounds/<nn>/img/; artifact.ts uses it for
 * a Claude artifact's r<nn>/ folder. `sheetPath` defaults to <piece>/sheet.html, then to a plain sheet.
 */
export function snapshot(pieceDir: string, sheetPath: string | null | undefined, dest: string, prefix: string): { html: string; artefacts: Artefact[] } {
  pieceDir = path.resolve(pieceDir);
  if (!fs.existsSync(pieceDir)) throw new Error(`No such piece folder: ${pieceDir}`);
  let html: string, base: string;
  // Agents name the sheet from where they stand or from the piece; take either.
  const inPiece = sheetPath && !fs.existsSync(sheetPath) && fs.existsSync(path.join(pieceDir, sheetPath));
  const given = sheetPath ? path.resolve(inPiece ? pieceDir : ".", sheetPath) : fs.existsSync(path.join(pieceDir, "sheet.html")) ? path.join(pieceDir, "sheet.html") : null;
  if (given) {
    if (!fs.existsSync(given)) throw new Error(`No such sheet: ${given}`);
    html = fs.readFileSync(given, "utf8");
    base = path.dirname(given);
  } else {
    html = defaultSheet(pieceDir);
    base = pieceDir;
  }
  fs.mkdirSync(dest, { recursive: true });

  const copies = new Map<string, string>(); // source file -> name in dest
  const used = new Set<string>();
  const artefacts: Artefact[] = [];
  const copy = (file: string): string => {
    const have = copies.get(file);
    if (have) return have;
    const program = programOf(file);
    const ext = path.extname(file).toLowerCase();
    const stem = path.basename(file, path.extname(file));
    // Renders are named after their program ("blue-hour.png", "blue-hour-red.png"); other files keep their own name.
    let name = program
      ? path.basename(program) + (stem === "image" ? "" : "-" + stem)
      : stem;
    name = name.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "file";
    let unique = name, k = 2;
    while (used.has(unique + ext)) unique = `${name}-${k++}`;
    used.add(unique + ext);
    fs.copyFileSync(file, path.join(dest, unique + ext));
    copies.set(file, unique + ext);
    if (program && /\.(png|gif|jpe?g|webp)$/.test(ext)) {
      const meta = readJson(path.join(program, "piece.json"), {});
      artefacts.push({
        id: unique,
        src: prefix + unique + ext,
        program: path.relative(pieceDir, program) || ".",
        render: path.relative(pieceDir, file),
        ...renderFacts(program, file, meta),
        params: meta.params ?? [],
        size: meta.size,
        format: meta.format,
        title: meta.title,
      });
    }
    return unique + ext;
  };
  const rewrite = (link: string) => {
    const f = localFile(link, base);
    return f ? prefix + copy(f) : link;
  };

  // src, href, poster and srcset attributes, then url(...) in style blocks and style attributes.
  html = html.replace(/(\s(?:src|href|poster)\s*=\s*)(["'])(.*?)\2/gi, (_m, pre, q, v) => pre + q + rewrite(v) + q);
  html = html.replace(/(\ssrcset\s*=\s*)(["'])(.*?)\2/gi, (_m, pre, q, v: string) =>
    pre + q + v.split(",").map((part) => { const [u, ...rest] = part.trim().split(/\s+/); return [rewrite(u), ...rest].join(" "); }).join(", ") + q);
  html = html.replace(/url\((['"]?)([^'")]+)\1\)/g, (_m, q, v) => `url(${q}${rewrite(v)}${q})`);

  return { html, artefacts };
}

/** Merge one artefact's comment change into a round's comments.json. Only the latest round takes comments. */
export function writeComment(roundPath: string, id: string, patch: Partial<CommentEntry>): Comments {
  const pieceDir = path.dirname(path.dirname(roundPath));
  const n = parseInt(path.basename(roundPath), 10);
  if (latestRound(pieceDir) !== n) throw new Error("This round is closed: a newer round exists.");
  const round: Round | null = readJson(path.join(roundPath, "round.json"));
  if (!round || !round.artefacts.some((a) => a.id === id)) throw new Error(`No artefact ${id} in this round.`);
  const file = path.join(roundPath, "comments.json");
  const all: Comments = readJson(file, {});
  const cur: CommentEntry = Object.assign({ mark: null, text: "", tweaks: {} }, all[id]);
  if ("mark" in patch) cur.mark = patch.mark === "yes" || patch.mark === "maybe" || patch.mark === "no" ? patch.mark : null;
  if (typeof patch.text === "string") cur.text = patch.text;
  if (patch.tweaks && typeof patch.tweaks === "object") cur.tweaks = patch.tweaks;
  all[id] = cur;
  writeJson(file, all);
  return all;
}

/**
 * The latest round's comments for an agent (`graphic comments`): each artefact someone marked, wrote on or
 * tweaked, with the render's path and its program's path so the agent can open both, and the ids nobody touched.
 */
export function commentsReport(pieceDir: string) {
  pieceDir = path.resolve(pieceDir);
  const n = latestRound(pieceDir);
  if (n === null) return { piece: pieceDir, round: null, note: "This piece has no rounds yet. Make one with `graphic round <piece-dir>`." };
  const { round, comments } = readRound(pieceDir, n)!;
  const dir = roundDir(pieceDir, n);
  const touched: any[] = [];
  const untouched: string[] = [];
  for (const a of round.artefacts) {
    const c = comments[a.id];
    const tweaks = c?.tweaks ?? {};
    if (!c || (!c.mark && !c.text?.trim() && !Object.keys(tweaks).length)) { untouched.push(a.id); continue; }
    // Tweaks are listed with the param's label and the value the render had, so the change reads at a glance.
    const changed = Object.entries(tweaks).map(([id, v]) => ({
      id, label: a.params.find((p) => p.id === id)?.label ?? id, from: a.values[id], to: v,
    }));
    touched.push({
      id: a.id, title: a.title, image: path.join(dir, a.src),
      program: a.program ? path.join(pieceDir, a.program) : null,
      mark: c.mark, text: c.text, tweaks: changed,
    });
  }
  return { piece: pieceDir, round: n, at: round.at, sheet: path.join(dir, "sheet.html"), comments: touched, untouched };
}
