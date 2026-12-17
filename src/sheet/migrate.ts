/*
 * migrate.ts — moves work made before the review-sheet model into it: `graphic migrate` (cli.ts).
 *
 * Before 2026-11-29 the workspace was one flat `pieces/` folder of programs, with chats apart in
 * `.studio/threads/`. The new model (docs/plans/review-sheet-build.md) files pieces in folders, each piece holding
 * its programs, its chat (chat.json) and its rounds. This proposes and, on --yes, carries out:
 *   - a top-level folder for each old piece, from its name and tags (FOLDER_RULES), with the folder's brand
 *     attached when a brand of that name exists;
 *   - one piece per old program, except programs that belong together: numbered slides of one series
 *     (lucky-ones-01 … -05) and programs whose code imports a sibling (`../place-without-fear-shared/frame.js`) become
 *     one piece holding them all, so every relative import still resolves;
 *   - each piece's current renders as its round 01, dated by the newest render;
 *   - each old chat into the piece it made (two chats on one piece are joined in time order).
 * Moves are renames on the same disk. --yes writes an undo manifest in .studio/, and --undo <manifest> puts
 * everything back. Nothing is deleted except what the migration made (rounds, chat.json, .folder.json, new folders).
 */

import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { makeRound } from "./round";

/** Which top-level folder an old piece goes to; the first rule that matches wins, else Studies. */
const FOLDER_RULES: { folder: string; brand?: string; test: (slug: string, tags: string[]) => boolean }[] = [
  { folder: "Armchair Descending", brand: "armchair-descending", test: (s, t) => s.startsWith("armchair-") || t.includes("armchair-descending") || ["why-every-bubble-pops", "exceptional-thumb"].includes(s) },
  { folder: "The Artificer", brand: "artificer", test: (s) => s.startsWith("artificer-") || s === "intelligence-metro" },
  { folder: "Overanalyst's Guide", test: (_s, t) => t.includes("overanalyst") },
  { folder: "Shomo", brand: "shomo", test: (s) => s.startsWith("shomo-") },
  { folder: "Posters", test: (_s, t) => t.some((x) => ["poster", "print", "stamp"].includes(x)) },
];

interface Program { slug: string; dir: string; title: string; tags: string[]; refs: string[] }
export interface PlannedPiece {
  /** Where the piece will be, and its title. */
  folder: string; name: string; dest: string; title: string;
  /** The old program folders it takes (one, or several that belong together) and whether they move inside it. */
  programs: string[]; nested: boolean;
  renders: number; chats: string[]; brand: string | null;
}
export interface Plan { workspace: string; pieces: PlannedPiece[]; folders: { name: string; brand: string | null }[]; leftovers: string[]; warnings: string[] }

const readJson = (p: string) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };
const isDir = (p: string) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

/** The sibling folders a program's code reaches with "../<name>". */
function siblingRefs(dir: string): string[] {
  const out = new Set<string>();
  const scan = (d: string, depth: number) => {
    for (const n of fs.readdirSync(d)) {
      const p = path.join(d, n);
      if (isDir(p)) { if (depth < 2 && n !== "out" && n !== "assets") scan(p, depth + 1); continue; }
      if (!/\.(m?js|json)$/.test(n) || n.startsWith("check")) continue;
      const text = fs.readFileSync(p, "utf8");
      for (const m of text.matchAll(/\.\.\/([A-Za-z0-9_.-]+)/g)) out.add(m[1]);
    }
  };
  scan(dir, 0);
  return [...out];
}

/** "The Lucky Ones review, slide 01" → "The Lucky Ones review"; "The Artificer — carousel cover" stays. */
const seriesTitle = (t: string) => t.replace(/,?\s*slide\s*\d+\s*$/i, "").trim();
const humanize = (s: string) => { const t = s.replace(/[-_]+/g, " ").trim(); return t ? t[0].toUpperCase() + t.slice(1) : s; };

export function planMigration(workspace: string): Plan {
  const old = path.join(workspace, "pieces");
  const warnings: string[] = [];
  const names = isDir(old) ? fs.readdirSync(old).filter((n) => !n.startsWith(".") && isDir(path.join(old, n))).sort() : [];
  const programs = new Map<string, Program>();
  const helpers: string[] = [];
  for (const n of names) {
    const dir = path.join(old, n);
    const meta = readJson(path.join(dir, "piece.json"));
    if (meta && fs.existsSync(path.join(dir, "piece.js"))) programs.set(n, { slug: n, dir, title: meta.title ?? humanize(n), tags: meta.tags ?? [], refs: [] });
    else helpers.push(n); // a folder of shared code or images that programs import (artificer-var-shared)
  }
  for (const p of programs.values()) p.refs = siblingRefs(p.dir).filter((r) => r !== p.slug && names.includes(r));

  // Group programs that belong together: shared code (union over "../sibling" references) and numbered series.
  const parent = new Map<string, string>(names.map((n) => [n, n]));
  const find = (x: string): string => { while (parent.get(x) !== x) x = parent.get(x)!; return x; };
  const join = (a: string, b: string) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(rb, ra); };
  for (const p of programs.values()) for (const r of p.refs) join(p.slug, r);
  const series = new Map<string, string[]>();
  for (const n of names) { const m = n.match(/^(.*)-(\d{1,2})$/); if (m) series.set(m[1], [...(series.get(m[1]) ?? []), n]); }
  for (const members of series.values()) if (members.length > 1) members.slice(1).forEach((m) => join(members[0], m));
  const groups = new Map<string, string[]>();
  for (const n of names) groups.set(find(n), [...(groups.get(find(n)) ?? []), n]);

  const pieces: PlannedPiece[] = [];
  const leftovers: string[] = [];
  const threads = readThreads(workspace);
  for (const members of groups.values()) {
    const progs = members.filter((m) => programs.has(m));
    if (!progs.length) { leftovers.push(...members); continue; }
    const first = programs.get(progs[0])!;
    const nested = members.length > 1;
    // A group is named after its numbered series, else the members' common prefix, else its first program.
    let name = first.slug;
    if (nested) {
      const s = [...series.entries()].find(([, ms]) => ms.length > 1 && ms.every((m) => members.includes(m)));
      if (s) name = s[0];
      else {
        let pre = members[0];
        for (const m of members) while (!m.startsWith(pre)) pre = pre.slice(0, -1);
        name = pre.replace(/-+$/, "") || first.slug;
      }
    }
    const allTags = [...new Set(progs.flatMap((p) => programs.get(p)!.tags))];
    const rule = FOLDER_RULES.find((r) => progs.some((p) => r.test(p, allTags)));
    const folder = rule?.folder ?? "Studies";
    const renders = progs.reduce((k, p) => k + (fs.existsSync(path.join(old, p, "out", "image.png")) || fs.existsSync(path.join(old, p, "out", "image.gif")) ? 1 : 0), 0);
    const chats = threads.filter((t) => t.pieces.some((p) => members.includes(p))).map((t) => t.file);
    const brand = rule?.brand && isDir(path.join(workspace, "brands", rule.brand)) ? rule.brand : null;
    pieces.push({
      folder, name, dest: path.join(workspace, folder, name),
      // A numbered series keeps its title without "slide 01"; other groups are called by their name.
      title: !nested ? first.title : /slide\s*\d+\s*$/i.test(first.title) ? seriesTitle(first.title) : humanize(name),
      programs: members, nested, renders, chats, brand,
    });
    if (!renders) warnings.push(`${name}: no render yet, so no round 01`);
  }
  for (const p of pieces) if (fs.existsSync(p.dest)) warnings.push(`${p.folder}/${p.name} already exists; that piece would be skipped`);
  const used = new Set(pieces.flatMap((p) => p.chats));
  for (const t of threads) if (!used.has(t.file)) warnings.push(`chat ${path.basename(t.file)} ("${t.title.slice(0, 40)}") names no piece and stays in .studio/threads`);
  const folders = [...new Set(pieces.map((p) => p.folder))].sort().map((name) => ({ name, brand: pieces.find((p) => p.folder === name)?.brand ?? null }));
  pieces.sort((a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name));
  return { workspace, pieces, folders, leftovers, warnings };
}

/** The old chats (.studio/threads/*.json) and the pieces each one made. */
function readThreads(workspace: string) {
  const dir = path.join(workspace, ".studio", "threads");
  const out: { file: string; title: string; agent: string; pieces: string[]; data: any }[] = [];
  for (const f of (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => f.endsWith(".json")).sort()) {
    const t = readJson(path.join(dir, f));
    if (!t) continue;
    const named = new Set<string>(t.messages?.flatMap((m: any) => m.pieces ?? []) ?? []);
    // Older chats name their piece only in the text ("[Promote] pieces/blue-hour").
    for (const m of t.messages ?? []) for (const x of String(m.text ?? "").matchAll(/pieces\/([\w.-]+)/g)) named.add(x[1]);
    out.push({ file: path.join(dir, f), title: t.title ?? "", agent: t.agent, pieces: [...named], data: t });
  }
  return out;
}

/** The plan as lines for a person to read (the dry run). */
export function describePlan(plan: Plan): string {
  const lines: string[] = [`Migration plan for ${plan.workspace} (nothing has moved)`, ""];
  for (const f of plan.folders) {
    lines.push(`${f.name}/${f.brand ? `   brand: ${f.brand}` : ""}`);
    for (const p of plan.pieces.filter((x) => x.folder === f.name)) {
      const from = p.nested ? `${p.programs.length} programs: ${p.programs.join(", ")}` : `pieces/${p.programs[0]}`;
      const extra = [p.renders ? `round 01 with ${p.renders} render${p.renders > 1 ? "s" : ""}` : "no round", p.chats.length ? `${p.chats.length} chat${p.chats.length > 1 ? "s" : ""}` : ""].filter(Boolean).join(", ");
      lines.push(`  ${p.name}  "${p.title}"  ← ${from}  (${extra})`);
    }
    lines.push("");
  }
  if (plan.leftovers.length) lines.push(`Left in pieces/ (no program, nothing imports it): ${plan.leftovers.join(", ")}`, "");
  if (plan.warnings.length) lines.push("Notes:", ...plan.warnings.map((w) => "  - " + w), "");
  lines.push(`${plan.pieces.length} pieces in ${plan.folders.length} folders, from ${plan.pieces.reduce((k, p) => k + p.programs.length, 0)} old folders.`);
  lines.push("Run `graphic migrate --yes` to do it; it writes an undo manifest in .studio/.");
  return lines.join("\n");
}

interface Manifest {
  at: string; workspace: string;
  /** Set when the emptied pieces/ folder was removed; undo makes it again. */
  removedPieces?: boolean;
  moves: { from: string; to: string }[];
  /** Files and folders the migration made, removed again on undo (deepest first). */
  made: string[];
  /** Claude Code conversations copied to a piece's project key, removed on undo. */
  sessions: string[];
}

/** Carry out a plan. Returns the manifest's path. */
export function runMigration(plan: Plan): string {
  const ws = plan.workspace;
  const m: Manifest = { at: new Date().toISOString(), workspace: ws, moves: [], made: [], sessions: [] };
  const manifestPath = path.join(ws, ".studio", `migrate-${m.at.replace(/[:.]/g, "-")}.json`);
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  const save = () => fs.writeFileSync(manifestPath, JSON.stringify(m, null, 1));
  const mkdir = (d: string) => { if (!fs.existsSync(d)) { fs.mkdirSync(d, { recursive: true }); m.made.push(d); } };
  const threads = readThreads(ws);
  try {
    for (const f of plan.folders) {
      mkdir(path.join(ws, f.name));
      const fj = path.join(ws, f.name, ".folder.json");
      if (f.brand && !fs.existsSync(fj)) { fs.writeFileSync(fj, JSON.stringify({ brand: f.brand }, null, 1) + "\n"); m.made.push(fj); }
    }
    for (const p of plan.pieces) {
      if (fs.existsSync(p.dest)) continue;
      // A single program becomes the piece itself; a group moves inside a new piece folder.
      if (p.nested) {
        mkdir(p.dest);
        for (const prog of p.programs) {
          const from = path.join(ws, "pieces", prog), to = path.join(p.dest, prog);
          fs.renameSync(from, to);
          m.moves.push({ from, to });
          save();
        }
      } else {
        const from = path.join(ws, "pieces", p.programs[0]);
        fs.renameSync(from, p.dest);
        m.moves.push({ from, to: p.dest });
        save();
      }
      // Round 01: the current renders, dated by the newest one.
      if (p.renders) {
        let newest = 0;
        const walk = (d: string) => { for (const n of fs.readdirSync(d)) { const q = path.join(d, n); if (isDir(q)) { if (n !== "rounds" && n !== "assets") walk(q); } else if (/^image\.(png|gif)$/.test(n)) newest = Math.max(newest, fs.statSync(q).mtimeMs); } };
        walk(p.dest);
        const r = makeRound(p.dest, null, new Date(newest || Date.now()));
        m.made.push(path.join(p.dest, "rounds"));
        void r;
      }
      // The chat: the old threads that made it, joined in time order; the last one's session resumes.
      const mine = threads.filter((t) => p.chats.includes(t.file)).map((t) => t.data).sort((a, b) => (a.messages?.[0]?.ts ?? 0) - (b.messages?.[0]?.ts ?? 0));
      const last = mine[mine.length - 1];
      const chat = {
        title: p.title,
        agent: last?.agent ?? "claude",
        model: last?.model ?? null,
        effort: null,
        sessionId: last?.sessionId,
        messages: mine.flatMap((t) => t.messages ?? []),
        updated: Math.max(Date.now(), ...mine.map((t) => t.updated ?? 0)),
      };
      fs.writeFileSync(path.join(p.dest, "chat.json"), JSON.stringify(chat, null, 1));
      m.made.push(path.join(p.dest, "chat.json"));
      // Claude Code finds a conversation by its cwd, which was the workspace and is now the piece.
      if (last?.agent === "claude" && last.sessionId) {
        const key = (q: string) => q.replace(/[^A-Za-z0-9]/g, "-");
        const projects = path.join(os.homedir(), ".claude", "projects");
        const src = path.join(projects, key(ws), last.sessionId + ".jsonl"), dst = path.join(projects, key(p.dest), last.sessionId + ".jsonl");
        if (fs.existsSync(src) && !fs.existsSync(dst)) { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst); m.sessions.push(dst); }
      }
      save();
    }
    // The old flat folder goes once nothing is left in it (a .DS_Store does not count), so the sidebar has no
    // empty "pieces" folder.
    const oldDir = path.join(ws, "pieces");
    if (isDir(oldDir) && !fs.readdirSync(oldDir).some((n) => n !== ".DS_Store")) { fs.rmSync(oldDir, { recursive: true, force: true }); m.removedPieces = true; }
  } finally {
    save();
  }
  return manifestPath;
}

/** Put everything a migration did back, from its manifest. */
export function undoMigration(manifestPath: string): string[] {
  const m: Manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const done: string[] = [];
  for (const s of m.sessions) { fs.rmSync(s, { force: true }); done.push("removed " + s); }
  // Made files first (chat.json, rounds/, .folder.json), then moves back, then the folders it made, deepest first.
  const made = [...m.made].sort((a, b) => b.length - a.length);
  for (const p of made) if (fs.existsSync(p) && !isDir(p)) { fs.rmSync(p, { force: true }); done.push("removed " + p); }
  for (const p of made) if (path.basename(p) === "rounds" && fs.existsSync(p)) { fs.rmSync(p, { recursive: true, force: true }); done.push("removed " + p); }
  fs.mkdirSync(path.join(m.workspace, "pieces"), { recursive: true });
  for (const mv of [...m.moves].reverse()) {
    if (fs.existsSync(mv.to) && !fs.existsSync(mv.from)) { fs.renameSync(mv.to, mv.from); done.push(`moved back ${mv.from}`); }
  }
  for (const p of made) {
    if (fs.existsSync(p) && isDir(p)) {
      // Only an empty folder goes (a .DS_Store does not count); anything the person added since stays.
      const left = fs.readdirSync(p).filter((n) => n !== ".DS_Store");
      if (!left.length) { fs.rmSync(p, { recursive: true, force: true }); done.push("removed " + p); }
    }
  }
  fs.renameSync(manifestPath, manifestPath.replace(/\.json$/, ".undone.json"));
  return done;
}
