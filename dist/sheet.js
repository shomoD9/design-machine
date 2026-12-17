"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/sheet/cli.ts
var cli_exports = {};
__export(cli_exports, {
  askForRenderer: () => askForRenderer,
  comments: () => comments,
  ensureServe: () => ensureServe,
  migrate: () => migrate,
  round: () => round,
  serve: () => serve,
  sheetOpener: () => sheetOpener,
  stopServe: () => stopServe
});
module.exports = __toCommonJS(cli_exports);
var fs6 = __toESM(require("fs"));
var path6 = __toESM(require("path"));
var import_crypto = require("crypto");
var import_child_process = require("child_process");

// src/sheet/round.ts
var fs = __toESM(require("fs"));
var path = __toESM(require("path"));
var pad = (n) => String(n).padStart(2, "0");
var readJson = (p, fallback = null) => {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return fallback;
  }
};
function writeJson(p, v) {
  const tmp = p + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(v, null, 1) + "\n");
  fs.renameSync(tmp, p);
}
function listRounds(pieceDir) {
  const dir = path.join(pieceDir, "rounds");
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter((n) => /^\d+$/.test(n) && fs.existsSync(path.join(dir, n, "round.json"))).map((n) => parseInt(n, 10)).sort((a, b) => a - b);
}
var roundDir = (pieceDir, n) => path.join(pieceDir, "rounds", pad(n));
var latestRound = (pieceDir) => listRounds(pieceDir).pop() ?? null;
function readRound(pieceDir, n) {
  const dir = roundDir(pieceDir, n);
  const round2 = readJson(path.join(dir, "round.json"));
  if (!round2) return null;
  return { round: round2, comments: readJson(path.join(dir, "comments.json"), {}) };
}
function programOf(file) {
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
function renderFacts(program, file, meta) {
  const rel = path.relative(path.join(program, "out"), file);
  const stem = path.basename(file).replace(/\.[^.]+$/, "");
  const variant = rel.match(/^variants\/seed-(\d+)\./);
  const checkName = variant || stem === "image" ? "check.json" : `check-${stem}.json`;
  const check = readJson(path.join(program, "out", checkName), {});
  const defaults = {};
  for (const p of meta.params ?? []) defaults[p.id] = p.value;
  return {
    values: { ...defaults, ...check.values ?? {} },
    seed: variant ? parseInt(variant[1], 10) : check.seed ?? meta.seed ?? 1
  };
}
var REMOTE = /^(https?:|data:|blob:|mailto:|javascript:|#|\/\/)/i;
function localFile(link, base) {
  if (!link || REMOTE.test(link.trim())) return null;
  let p = link.trim().replace(/^file:\/\//i, "").split(/[?#]/)[0];
  try {
    p = decodeURIComponent(p);
  } catch {
  }
  if (p.startsWith("~/")) p = path.join(process.env.HOME ?? "", p.slice(2));
  const abs = path.isAbsolute(p) ? p : path.resolve(base, p);
  try {
    return fs.statSync(abs).isFile() ? abs : null;
  } catch {
    return null;
  }
}
function defaultSheet(pieceDir) {
  const renders = [];
  const walk = (dir, depth) => {
    if (depth > 3) return;
    let names = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      return;
    }
    if (names.includes("piece.json") && names.includes("piece.js")) {
      const meta = readJson(path.join(dir, "piece.json"), {});
      for (const n of ["image.gif", "image.png"]) {
        const f = path.join(dir, "out", n);
        if (fs.existsSync(f)) {
          renders.push({ title: meta.title ?? path.basename(dir), file: f });
          break;
        }
      }
    }
    for (const n of names.sort()) {
      if (n.startsWith(".") || n === "rounds" || n === "out" || n === "assets" || n === "node_modules") continue;
      const sub = path.join(dir, n);
      try {
        if (fs.statSync(sub).isDirectory()) walk(sub, depth + 1);
      } catch {
      }
    }
  };
  walk(pieceDir, 0);
  const esc2 = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const items = renders.map((r) => `  <figure><img src="${esc2(r.file)}" alt="${esc2(r.title)}"><figcaption>${esc2(r.title)}</figcaption></figure>`).join("\n");
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${esc2(path.basename(pieceDir))}</title>
<style>body{margin:0;padding:48px}main{display:flex;flex-wrap:wrap;gap:40px;align-items:flex-start}figure{margin:0;width:min(520px,100%)}img{width:100%;display:block}figcaption{margin-top:10px}</style>
</head><body><main>
${items}
</main></body></html>
`;
}
function makeRound(pieceDir, sheetPath, at = /* @__PURE__ */ new Date()) {
  pieceDir = path.resolve(pieceDir);
  if (!fs.existsSync(pieceDir)) throw new Error(`No such piece folder: ${pieceDir}`);
  const n = (latestRound(pieceDir) ?? 0) + 1;
  const dir = roundDir(pieceDir, n);
  const { html, artefacts } = snapshot(pieceDir, sheetPath, path.join(dir, "img"), "img/");
  fs.writeFileSync(path.join(dir, "sheet.html"), html);
  const round2 = { n, at: at.toISOString(), artefacts };
  writeJson(path.join(dir, "round.json"), round2);
  if (!fs.existsSync(path.join(dir, "comments.json"))) writeJson(path.join(dir, "comments.json"), {});
  return { n, dir, round: round2 };
}
function snapshot(pieceDir, sheetPath, dest, prefix) {
  pieceDir = path.resolve(pieceDir);
  if (!fs.existsSync(pieceDir)) throw new Error(`No such piece folder: ${pieceDir}`);
  let html, base;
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
  const copies = /* @__PURE__ */ new Map();
  const used = /* @__PURE__ */ new Set();
  const artefacts = [];
  const copy = (file) => {
    const have = copies.get(file);
    if (have) return have;
    const program = programOf(file);
    const ext = path.extname(file).toLowerCase();
    const stem = path.basename(file, path.extname(file));
    let name = program ? path.basename(program) + (stem === "image" ? "" : "-" + stem) : stem;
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
        title: meta.title
      });
    }
    return unique + ext;
  };
  const rewrite = (link) => {
    const f = localFile(link, base);
    return f ? prefix + copy(f) : link;
  };
  html = html.replace(/(\s(?:src|href|poster)\s*=\s*)(["'])(.*?)\2/gi, (_m, pre, q, v) => pre + q + rewrite(v) + q);
  html = html.replace(/(\ssrcset\s*=\s*)(["'])(.*?)\2/gi, (_m, pre, q, v) => pre + q + v.split(",").map((part) => {
    const [u, ...rest] = part.trim().split(/\s+/);
    return [rewrite(u), ...rest].join(" ");
  }).join(", ") + q);
  html = html.replace(/url\((['"]?)([^'")]+)\1\)/g, (_m, q, v) => `url(${q}${rewrite(v)}${q})`);
  return { html, artefacts };
}
function writeComment(roundPath, id, patch) {
  const pieceDir = path.dirname(path.dirname(roundPath));
  const n = parseInt(path.basename(roundPath), 10);
  if (latestRound(pieceDir) !== n) throw new Error("This round is closed: a newer round exists.");
  const round2 = readJson(path.join(roundPath, "round.json"));
  if (!round2 || !round2.artefacts.some((a) => a.id === id)) throw new Error(`No artefact ${id} in this round.`);
  const file = path.join(roundPath, "comments.json");
  const all = readJson(file, {});
  const cur = Object.assign({ mark: null, text: "", tweaks: {} }, all[id]);
  if ("mark" in patch) cur.mark = patch.mark === "yes" || patch.mark === "maybe" || patch.mark === "no" ? patch.mark : null;
  if (typeof patch.text === "string") cur.text = patch.text;
  if (patch.tweaks && typeof patch.tweaks === "object") cur.tweaks = patch.tweaks;
  all[id] = cur;
  writeJson(file, all);
  return all;
}
function commentsReport(pieceDir) {
  pieceDir = path.resolve(pieceDir);
  const n = latestRound(pieceDir);
  if (n === null) return { piece: pieceDir, round: null, note: "This piece has no rounds yet. Make one with `graphic round <piece-dir>`." };
  const { round: round2, comments: comments2 } = readRound(pieceDir, n);
  const dir = roundDir(pieceDir, n);
  const touched = [];
  const untouched = [];
  for (const a of round2.artefacts) {
    const c = comments2[a.id];
    const tweaks = c?.tweaks ?? {};
    if (!c || !c.mark && !c.text?.trim() && !Object.keys(tweaks).length) {
      untouched.push(a.id);
      continue;
    }
    const changed = Object.entries(tweaks).map(([id, v]) => ({
      id,
      label: a.params.find((p) => p.id === id)?.label ?? id,
      from: a.values[id],
      to: v
    }));
    touched.push({
      id: a.id,
      title: a.title,
      image: path.join(dir, a.src),
      program: a.program ? path.join(pieceDir, a.program) : null,
      mark: c.mark,
      text: c.text,
      tweaks: changed
    });
  }
  return { piece: pieceDir, round: n, at: round2.at, sheet: path.join(dir, "sheet.html"), comments: touched, untouched };
}

// src/sheet/artifact.ts
var fs2 = __toESM(require("fs"));
var path2 = __toESM(require("path"));
var pad2 = (n) => String(n).padStart(2, "0");
var esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
var scriptJson = (v) => JSON.stringify(v).replace(/</g, "\\u003c");
var MAX_FILES = 180;
var MAX_BYTES = 40 * 1024 * 1024;
var MAX_FILE = 15 * 1024 * 1024;
var BASE_STYLE = `:root{--dm-ground:#ECE5D3;--dm-ink:#1B1A17}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){--dm-ground:#1B1A17;--dm-ink:#ECE5D3;color-scheme:dark}}
:root[data-theme="dark"]{--dm-ground:#1B1A17;--dm-ink:#ECE5D3;color-scheme:dark}
html,body{background:var(--dm-ground);color:var(--dm-ink)}
body{font:15px/1.42 -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;-webkit-font-smoothing:antialiased;padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px))}`;
function sourceFiles(pieceDir, skip) {
  const found = [];
  const walk = (dir, depth) => {
    if (depth > 6) return;
    let names = [];
    try {
      names = fs2.readdirSync(dir);
    } catch {
      return;
    }
    for (const n of names) {
      if (n.startsWith(".") || n === "out" || n === "rounds" || n === "node_modules" || n === "chat.json" || n.endsWith(".html")) continue;
      const p = path2.join(dir, n);
      if (p === skip) continue;
      let st;
      try {
        st = fs2.statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) walk(p, depth + 1);
      else if (st.isFile() && st.size <= MAX_FILE) found.push(p);
    }
  };
  walk(pieceDir, 0);
  return found;
}
function leftOver(sources, code) {
  const searched = new Set(sources.filter((f) => path2.basename(f) === "credits.json").map((f) => path2.dirname(f)));
  const anyPhoto = /img-(?!\d)/.test(code) || /(import|fetch)\b.*credits\.json/.test(code);
  return new Set(sources.filter((f) => {
    const name = path2.parse(f).name;
    if (!searched.has(path2.dirname(f))) return false;
    if (/^candidates(-\d+)?$/.test(name)) return !code.includes(name + path2.extname(f));
    return /^img-\d+$/.test(name) && !anyPhoto && !new RegExp(`${name}(?!\\d)`).test(code);
  }));
}
function artifactRound(pieceDir, sheetPath, out, studio) {
  pieceDir = path2.resolve(pieceDir);
  if (!fs2.existsSync(pieceDir)) throw new Error(`No such piece folder: ${pieceDir}`);
  const slug = `${path2.basename(path2.dirname(pieceDir))}-${path2.basename(pieceDir)}`.replace(/[^\w.-]+/g, "-");
  const final = path2.join(path2.resolve(out), "design-machine", slug);
  let earlier = [];
  try {
    earlier = fs2.readdirSync(final).filter((n2) => /^r\d+$/.test(n2));
  } catch {
  }
  const n = Math.max(0, ...earlier.map((e) => parseInt(e.slice(1), 10))) + 1;
  const prefix = `r${pad2(n)}/`;
  const dir = final + ".new";
  fs2.rmSync(dir, { recursive: true, force: true });
  const { html, artefacts } = snapshot(pieceDir, sheetPath, path2.join(dir, prefix), prefix);
  fs2.mkdirSync(path2.join(dir, "dm", "fonts"), { recursive: true });
  const dist = path2.join(studio, "dist"), fonts = path2.join(studio, "fonts");
  fs2.copyFileSync(path2.join(dist, "sheet-runtime.js"), path2.join(dir, "dm", "runtime.js"));
  fs2.copyFileSync(path2.join(fonts, "DepartureMono-Regular.otf"), path2.join(dir, "dm", "fonts", "DepartureMono-Regular.otf"));
  let note;
  if (artefacts.some((a) => a.params.length)) {
    const all = sourceFiles(pieceDir, path2.dirname(final));
    const code = all.filter((f) => /\.(m?js|json)$/.test(f) && path2.basename(f) !== "credits.json").map((f) => fs2.readFileSync(f, "utf8")).join("\n");
    const unused = leftOver(all, code);
    const sources = all.filter((f) => !unused.has(f));
    const bytes = sources.reduce((s, f) => s + fs2.statSync(f).size, 0);
    if (sources.length > MAX_FILES || bytes > MAX_BYTES) {
      note = `Tweaks are off: the piece holds ${sources.length} files, ${Math.round(bytes / 1048576)} MB, more than an artifact can carry.`;
      for (const a of artefacts) a.params = [];
    } else {
      for (const f of sources) {
        const to = path2.join(dir, "p", path2.relative(pieceDir, f));
        fs2.mkdirSync(path2.dirname(to), { recursive: true });
        fs2.copyFileSync(f, to);
      }
      fs2.copyFileSync(path2.join(dist, "sheet-engine.js"), path2.join(dir, "dm", "engine.js"));
      const library = JSON.parse(fs2.readFileSync(path2.join(fonts, "fonts.json"), "utf8"));
      const used = library.filter((f) => f.family === "Geist" || code.includes(f.family));
      for (const f of used) fs2.copyFileSync(path2.join(fonts, f.file), path2.join(dir, "dm", "fonts", f.file));
      fs2.writeFileSync(path2.join(dir, "dm", "fonts", "fonts.json"), JSON.stringify(used));
    }
  }
  const collection = `rounds/${pad2(n)}/comments`;
  fs2.writeFileSync(path2.join(dir, "index.html"), page(html, pieceDir, n, artefacts, collection));
  const files = [];
  const list = (d) => {
    for (const name of fs2.readdirSync(d)) {
      const p = path2.join(d, name);
      if (fs2.statSync(p).isDirectory()) list(p);
      else if (p !== path2.join(dir, "index.html")) files.push(path2.relative(dir, p));
    }
  };
  list(dir);
  fs2.rmSync(final, { recursive: true, force: true });
  fs2.renameSync(dir, final);
  return { n, dir: final, files, collection, artefacts, title: plain(titleOf(html, pieceDir)), note };
}
var titleOf = (html, pieceDir) => (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").trim() || esc(path2.basename(pieceDir));
var plain = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
function page(html, pieceDir, n, artefacts, collection) {
  const title = titleOf(html, pieceDir);
  const head = html.match(/<head[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? "";
  const styles = (head.match(/<style[\s\S]*?<\/style>|<link\b[^>]*>/gi) ?? []).filter((t) => !/^<link/i.test(t) || /rel\s*=\s*["']?(stylesheet|preconnect)/i.test(t));
  const bodyMatch = html.match(/<body([^>]*)>([\s\S]*?)(?:<\/body>|$)/i);
  const body = bodyMatch ? bodyMatch[2] : html.replace(/<!doctype[^>]*>|<\/?html[^>]*>|<head[^>]*>[\s\S]*?<\/head>/gi, "");
  const attr = (name) => bodyMatch?.[1].match(new RegExp(`\\s${name}\\s*=\\s*(["'])([\\s\\S]*?)\\1`, "i"))?.[2];
  const cls = attr("class"), style = attr("style");
  const bodyScript = cls || style ? `<script>${cls ? `document.body.className+=" "+${scriptJson(cls)};` : ""}${style ? `document.body.style.cssText+=";"+${scriptJson(style)};` : ""}</script>
` : "";
  const settings = { mode: "artifact", base: "", piece: "", round: "", n, latest: true, newest: null, artefacts, collection };
  return `<title>${title}</title>
<style>${BASE_STYLE}</style>
${styles.join("\n")}
${body.trim()}
${bodyScript}<script>window.__DM=${scriptJson(settings)}</script>
<script type="module" src="dm/runtime.js?v=${n}"></script>
`;
}

// src/sheet/migrate.ts
var fs3 = __toESM(require("fs"));
var path3 = __toESM(require("path"));
var os = __toESM(require("os"));
var FOLDER_RULES = [
  { folder: "Armchair Descending", brand: "armchair-descending", test: (s, t) => s.startsWith("armchair-") || t.includes("armchair-descending") || ["why-every-bubble-pops", "exceptional-thumb"].includes(s) },
  { folder: "The Artificer", brand: "artificer", test: (s) => s.startsWith("artificer-") || s === "intelligence-metro" },
  { folder: "Overanalyst's Guide", test: (_s, t) => t.includes("overanalyst") },
  { folder: "Shomo", brand: "shomo", test: (s) => s.startsWith("shomo-") },
  { folder: "Posters", test: (_s, t) => t.some((x) => ["poster", "print", "stamp"].includes(x)) }
];
var readJson2 = (p) => {
  try {
    return JSON.parse(fs3.readFileSync(p, "utf8"));
  } catch {
    return null;
  }
};
var isDir = (p) => {
  try {
    return fs3.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
function siblingRefs(dir) {
  const out = /* @__PURE__ */ new Set();
  const scan = (d, depth) => {
    for (const n of fs3.readdirSync(d)) {
      const p = path3.join(d, n);
      if (isDir(p)) {
        if (depth < 2 && n !== "out" && n !== "assets") scan(p, depth + 1);
        continue;
      }
      if (!/\.(m?js|json)$/.test(n) || n.startsWith("check")) continue;
      const text = fs3.readFileSync(p, "utf8");
      for (const m of text.matchAll(/\.\.\/([A-Za-z0-9_.-]+)/g)) out.add(m[1]);
    }
  };
  scan(dir, 0);
  return [...out];
}
var seriesTitle = (t) => t.replace(/,?\s*slide\s*\d+\s*$/i, "").trim();
var humanize = (s) => {
  const t = s.replace(/[-_]+/g, " ").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : s;
};
function planMigration(workspace) {
  const old = path3.join(workspace, "pieces");
  const warnings = [];
  const names = isDir(old) ? fs3.readdirSync(old).filter((n) => !n.startsWith(".") && isDir(path3.join(old, n))).sort() : [];
  const programs = /* @__PURE__ */ new Map();
  const helpers = [];
  for (const n of names) {
    const dir = path3.join(old, n);
    const meta = readJson2(path3.join(dir, "piece.json"));
    if (meta && fs3.existsSync(path3.join(dir, "piece.js"))) programs.set(n, { slug: n, dir, title: meta.title ?? humanize(n), tags: meta.tags ?? [], refs: [] });
    else helpers.push(n);
  }
  for (const p of programs.values()) p.refs = siblingRefs(p.dir).filter((r) => r !== p.slug && names.includes(r));
  const parent = new Map(names.map((n) => [n, n]));
  const find = (x) => {
    while (parent.get(x) !== x) x = parent.get(x);
    return x;
  };
  const join7 = (a, b) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };
  for (const p of programs.values()) for (const r of p.refs) join7(p.slug, r);
  const series = /* @__PURE__ */ new Map();
  for (const n of names) {
    const m = n.match(/^(.*)-(\d{1,2})$/);
    if (m) series.set(m[1], [...series.get(m[1]) ?? [], n]);
  }
  for (const members of series.values()) if (members.length > 1) members.slice(1).forEach((m) => join7(members[0], m));
  const groups = /* @__PURE__ */ new Map();
  for (const n of names) groups.set(find(n), [...groups.get(find(n)) ?? [], n]);
  const pieces = [];
  const leftovers = [];
  const threads = readThreads(workspace);
  for (const members of groups.values()) {
    const progs = members.filter((m) => programs.has(m));
    if (!progs.length) {
      leftovers.push(...members);
      continue;
    }
    const first = programs.get(progs[0]);
    const nested = members.length > 1;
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
    const allTags = [...new Set(progs.flatMap((p) => programs.get(p).tags))];
    const rule = FOLDER_RULES.find((r) => progs.some((p) => r.test(p, allTags)));
    const folder = rule?.folder ?? "Studies";
    const renders = progs.reduce((k, p) => k + (fs3.existsSync(path3.join(old, p, "out", "image.png")) || fs3.existsSync(path3.join(old, p, "out", "image.gif")) ? 1 : 0), 0);
    const chats = threads.filter((t) => t.pieces.some((p) => members.includes(p))).map((t) => t.file);
    const brand = rule?.brand && isDir(path3.join(workspace, "brands", rule.brand)) ? rule.brand : null;
    pieces.push({
      folder,
      name,
      dest: path3.join(workspace, folder, name),
      // A numbered series keeps its title without "slide 01"; other groups are called by their name.
      title: !nested ? first.title : /slide\s*\d+\s*$/i.test(first.title) ? seriesTitle(first.title) : humanize(name),
      programs: members,
      nested,
      renders,
      chats,
      brand
    });
    if (!renders) warnings.push(`${name}: no render yet, so no round 01`);
  }
  for (const p of pieces) if (fs3.existsSync(p.dest)) warnings.push(`${p.folder}/${p.name} already exists; that piece would be skipped`);
  const used = new Set(pieces.flatMap((p) => p.chats));
  for (const t of threads) if (!used.has(t.file)) warnings.push(`chat ${path3.basename(t.file)} ("${t.title.slice(0, 40)}") names no piece and stays in .studio/threads`);
  const folders = [...new Set(pieces.map((p) => p.folder))].sort().map((name) => ({ name, brand: pieces.find((p) => p.folder === name)?.brand ?? null }));
  pieces.sort((a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name));
  return { workspace, pieces, folders, leftovers, warnings };
}
function readThreads(workspace) {
  const dir = path3.join(workspace, ".studio", "threads");
  const out = [];
  for (const f of (fs3.existsSync(dir) ? fs3.readdirSync(dir) : []).filter((f2) => f2.endsWith(".json")).sort()) {
    const t = readJson2(path3.join(dir, f));
    if (!t) continue;
    const named = new Set(t.messages?.flatMap((m) => m.pieces ?? []) ?? []);
    for (const m of t.messages ?? []) for (const x of String(m.text ?? "").matchAll(/pieces\/([\w.-]+)/g)) named.add(x[1]);
    out.push({ file: path3.join(dir, f), title: t.title ?? "", agent: t.agent, pieces: [...named], data: t });
  }
  return out;
}
function describePlan(plan) {
  const lines = [`Migration plan for ${plan.workspace} (nothing has moved)`, ""];
  for (const f of plan.folders) {
    lines.push(`${f.name}/${f.brand ? `   brand: ${f.brand}` : ""}`);
    for (const p of plan.pieces.filter((x) => x.folder === f.name)) {
      const from = p.nested ? `${p.programs.length} programs: ${p.programs.join(", ")}` : `pieces/${p.programs[0]}`;
      const extra = [p.renders ? `round 01 with ${p.renders} render${p.renders > 1 ? "s" : ""}` : "no round", p.chats.length ? `${p.chats.length} chat${p.chats.length > 1 ? "s" : ""}` : ""].filter(Boolean).join(", ");
      lines.push(`  ${p.name}  "${p.title}"  \u2190 ${from}  (${extra})`);
    }
    lines.push("");
  }
  if (plan.leftovers.length) lines.push(`Left in pieces/ (no program, nothing imports it): ${plan.leftovers.join(", ")}`, "");
  if (plan.warnings.length) lines.push("Notes:", ...plan.warnings.map((w) => "  - " + w), "");
  lines.push(`${plan.pieces.length} pieces in ${plan.folders.length} folders, from ${plan.pieces.reduce((k, p) => k + p.programs.length, 0)} old folders.`);
  lines.push("Run `graphic migrate --yes` to do it; it writes an undo manifest in .studio/.");
  return lines.join("\n");
}
function runMigration(plan) {
  const ws = plan.workspace;
  const m = { at: (/* @__PURE__ */ new Date()).toISOString(), workspace: ws, moves: [], made: [], sessions: [] };
  const manifestPath = path3.join(ws, ".studio", `migrate-${m.at.replace(/[:.]/g, "-")}.json`);
  fs3.mkdirSync(path3.dirname(manifestPath), { recursive: true });
  const save = () => fs3.writeFileSync(manifestPath, JSON.stringify(m, null, 1));
  const mkdir = (d) => {
    if (!fs3.existsSync(d)) {
      fs3.mkdirSync(d, { recursive: true });
      m.made.push(d);
    }
  };
  const threads = readThreads(ws);
  try {
    for (const f of plan.folders) {
      mkdir(path3.join(ws, f.name));
      const fj = path3.join(ws, f.name, ".folder.json");
      if (f.brand && !fs3.existsSync(fj)) {
        fs3.writeFileSync(fj, JSON.stringify({ brand: f.brand }, null, 1) + "\n");
        m.made.push(fj);
      }
    }
    for (const p of plan.pieces) {
      if (fs3.existsSync(p.dest)) continue;
      if (p.nested) {
        mkdir(p.dest);
        for (const prog of p.programs) {
          const from = path3.join(ws, "pieces", prog), to = path3.join(p.dest, prog);
          fs3.renameSync(from, to);
          m.moves.push({ from, to });
          save();
        }
      } else {
        const from = path3.join(ws, "pieces", p.programs[0]);
        fs3.renameSync(from, p.dest);
        m.moves.push({ from, to: p.dest });
        save();
      }
      if (p.renders) {
        let newest = 0;
        const walk = (d) => {
          for (const n of fs3.readdirSync(d)) {
            const q = path3.join(d, n);
            if (isDir(q)) {
              if (n !== "rounds" && n !== "assets") walk(q);
            } else if (/^image\.(png|gif)$/.test(n)) newest = Math.max(newest, fs3.statSync(q).mtimeMs);
          }
        };
        walk(p.dest);
        const r = makeRound(p.dest, null, new Date(newest || Date.now()));
        m.made.push(path3.join(p.dest, "rounds"));
      }
      const mine = threads.filter((t) => p.chats.includes(t.file)).map((t) => t.data).sort((a, b) => (a.messages?.[0]?.ts ?? 0) - (b.messages?.[0]?.ts ?? 0));
      const last = mine[mine.length - 1];
      const chat = {
        title: p.title,
        agent: last?.agent ?? "claude",
        model: last?.model ?? null,
        effort: null,
        sessionId: last?.sessionId,
        messages: mine.flatMap((t) => t.messages ?? []),
        updated: Math.max(Date.now(), ...mine.map((t) => t.updated ?? 0))
      };
      fs3.writeFileSync(path3.join(p.dest, "chat.json"), JSON.stringify(chat, null, 1));
      m.made.push(path3.join(p.dest, "chat.json"));
      if (last?.agent === "claude" && last.sessionId) {
        const key = (q) => q.replace(/[^A-Za-z0-9]/g, "-");
        const projects = path3.join(os.homedir(), ".claude", "projects");
        const src = path3.join(projects, key(ws), last.sessionId + ".jsonl"), dst = path3.join(projects, key(p.dest), last.sessionId + ".jsonl");
        if (fs3.existsSync(src) && !fs3.existsSync(dst)) {
          fs3.mkdirSync(path3.dirname(dst), { recursive: true });
          fs3.copyFileSync(src, dst);
          m.sessions.push(dst);
        }
      }
      save();
    }
    const oldDir = path3.join(ws, "pieces");
    if (isDir(oldDir) && !fs3.readdirSync(oldDir).some((n) => n !== ".DS_Store")) {
      fs3.rmSync(oldDir, { recursive: true, force: true });
      m.removedPieces = true;
    }
  } finally {
    save();
  }
  return manifestPath;
}
function undoMigration(manifestPath) {
  const m = JSON.parse(fs3.readFileSync(manifestPath, "utf8"));
  const done = [];
  for (const s of m.sessions) {
    fs3.rmSync(s, { force: true });
    done.push("removed " + s);
  }
  const made = [...m.made].sort((a, b) => b.length - a.length);
  for (const p of made) if (fs3.existsSync(p) && !isDir(p)) {
    fs3.rmSync(p, { force: true });
    done.push("removed " + p);
  }
  for (const p of made) if (path3.basename(p) === "rounds" && fs3.existsSync(p)) {
    fs3.rmSync(p, { recursive: true, force: true });
    done.push("removed " + p);
  }
  fs3.mkdirSync(path3.join(m.workspace, "pieces"), { recursive: true });
  for (const mv of [...m.moves].reverse()) {
    if (fs3.existsSync(mv.to) && !fs3.existsSync(mv.from)) {
      fs3.renameSync(mv.to, mv.from);
      done.push(`moved back ${mv.from}`);
    }
  }
  for (const p of made) {
    if (fs3.existsSync(p) && isDir(p)) {
      const left = fs3.readdirSync(p).filter((n) => n !== ".DS_Store");
      if (!left.length) {
        fs3.rmSync(p, { recursive: true, force: true });
        done.push("removed " + p);
      }
    }
  }
  fs3.renameSync(manifestPath, manifestPath.replace(/\.json$/, ".undone.json"));
  return done;
}

// src/sheet/server.ts
var http = __toESM(require("http"));
var fs4 = __toESM(require("fs"));
var path4 = __toESM(require("path"));
var crypto = __toESM(require("crypto"));

// src/render/file-server.ts
var import_node_path = require("node:path");
function pieceUrlPath(dir, platform = process.platform) {
  if (platform !== "win32") return dir;
  const slashes = dir.replace(/\\/g, "/");
  return slashes.startsWith("//") ? slashes : "/" + slashes;
}
function decodedPath(raw) {
  try {
    const parts = raw.split("/").map(decodeURIComponent);
    if (parts.some((part) => part === "." || part === ".." || /[\/\\\0]/.test(part))) return void 0;
    return parts.join("/");
  } catch {
    return void 0;
  }
}
function localFilePath(raw, platform = process.platform) {
  const decoded = decodedPath(raw);
  if (!decoded?.startsWith("/")) return void 0;
  if (platform !== "win32") return import_node_path.posix.normalize(decoded);
  const drive = /^\/[a-z]:\//i.test(decoded);
  if (!drive && !/^\/\/[^/]+\/[^/]+\//.test(decoded)) return void 0;
  const tail = drive ? decoded.slice(4) : decoded.slice(2);
  if (/[<>:"|?*]/.test(tail) || tail.split("/").some((part) => /[ .]$/.test(part))) return void 0;
  const normalized = import_node_path.win32.normalize(drive ? decoded.slice(1) : decoded);
  return import_node_path.win32.isAbsolute(normalized) ? normalized : void 0;
}

// src/sheet/server.ts
var TYPES2 = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".css": "text/css",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".avif": "image/avif",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".txt": "text/plain"
};
function allowed(abs, root) {
  if (abs === root || abs.startsWith(root + path4.sep)) return true;
  let dir = path4.dirname(abs);
  for (let i = 0; i < 8; i++) {
    if (fs4.existsSync(path4.join(dir, "rounds"))) return true;
    const up = path4.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return false;
}
var BASE_STYLE2 = `<style data-dm>
:where(html){background:#ECE5D3;color:#1B1A17;font:15px/1.42 -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
@media (prefers-color-scheme: dark){:where(html){background:#1B1A17;color:#ECE5D3}}
::-webkit-scrollbar{width:12px;height:12px}::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent}
::-webkit-scrollbar-thumb{background:#B3AB97;border:3px solid transparent;border-radius:6px;background-clip:content-box}
@media (prefers-color-scheme: dark){::-webkit-scrollbar-thumb{background-color:#514C42}}
</style>`;
function inject(html, settings, token) {
  const head = `${BASE_STYLE2}
<script>window.__DM=${JSON.stringify(settings).replace(/</g, "\\u003c")}</script>`;
  const tail = `<script type="module" src="/${token}/_/runtime.js"></script>`;
  html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + "\n" + head) : head + "\n" + html;
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, tail + "\n</body>") : html + "\n" + tail;
}
function startSheetServer(o) {
  const token = crypto.randomBytes(9).toString("base64url");
  const root = path4.resolve(o.root);
  const dist = path4.join(o.studio, "dist"), fonts = path4.join(o.studio, "fonts");
  const send = (res, code, body, type = "text/plain; charset=utf-8") => {
    res.writeHead(code, { "content-type": type, "cache-control": "no-store", "access-control-allow-origin": "*" });
    res.end(body);
  };
  const sendFile = (res, file) => {
    fs4.readFile(file, (err, buf) => {
      if (err) return send(res, 404, "Not found");
      send(res, 200, buf, TYPES2[path4.extname(file).toLowerCase()] ?? "application/octet-stream");
    });
  };
  const server = http.createServer((req, res) => {
    o.onRequest?.();
    const u = new URL(req.url ?? "/", "http://127.0.0.1");
    const parts = u.pathname.split("/");
    if (parts[1] !== token) return send(res, 403, "Forbidden");
    const rest = "/" + parts.slice(2).join("/");
    if (rest === "/_/ping") return send(res, 200, "ok");
    if (rest === "/_/runtime.js") return sendFile(res, path4.join(dist, "sheet-runtime.js"));
    if (rest === "/_/engine.js") return sendFile(res, path4.join(dist, "sheet-engine.js"));
    if (rest.startsWith("/_/fonts/")) {
      const f = path4.join(fonts, path4.basename(decodeURIComponent(rest.slice(9))));
      return sendFile(res, f);
    }
    if (rest === "/_/comment" && req.method === "POST") {
      let body = "";
      req.on("data", (d) => {
        body += d;
        if (body.length > 1e6) req.destroy();
      });
      req.on("end", () => {
        try {
          const { round: round2, id, patch } = JSON.parse(body);
          const dir = path4.resolve(String(round2));
          if (!allowed(path4.join(dir, "comments.json"), root)) return send(res, 403, "Forbidden");
          send(res, 200, JSON.stringify(writeComment(dir, String(id), patch ?? {})), "application/json");
        } catch (e) {
          send(res, 409, JSON.stringify({ error: String(e?.message ?? e) }), "application/json");
        }
      });
      return;
    }
    let abs;
    try {
      const file = process.platform === "win32" ? localFilePath(rest) : path4.resolve(decodeURIComponent(rest));
      if (!file) return send(res, 400, "Bad path");
      abs = path4.resolve(file);
    } catch {
      return send(res, 400, "Bad path");
    }
    const m = pieceUrlPath(abs).match(/^(.*)\/rounds\/(\d+)(\/sheet\.html)?$/);
    if (m && (rest.endsWith("/") || m[3])) {
      const roundPath = m[3] ? path4.dirname(abs) : abs;
      const pieceDir = path4.dirname(path4.dirname(roundPath));
      const n = parseInt(m[2], 10);
      if (!allowed(path4.join(roundPath, "sheet.html"), root)) return send(res, 403, "Forbidden");
      return fs4.readFile(path4.join(roundPath, "sheet.html"), "utf8", (err, html) => {
        if (err) return send(res, 404, "No sheet in this round");
        const latest = latestRound(pieceDir);
        const settings = { base: "/" + token, piece: pieceUrlPath(pieceDir), round: roundPath, n, latest: latest === n, newest: latest };
        send(res, 200, inject(html, settings, token), TYPES2[".html"]);
      });
    }
    if (m && !rest.endsWith("/")) {
      res.writeHead(302, { location: u.pathname + "/" + u.search });
      return res.end();
    }
    if (!allowed(abs, root)) return send(res, 403, "Forbidden");
    sendFile(res, abs);
  });
  return new Promise((resolve6, reject) => {
    server.on("error", reject);
    server.listen(o.port ?? 0, "127.0.0.1", () => {
      const port = server.address().port;
      resolve6({ url: `http://127.0.0.1:${port}/${token}`, token, port, close: () => server.close() });
    });
  });
}
function sheetUrl(serverUrl, roundPath) {
  return serverUrl + pieceUrlPath(path4.resolve(roundPath)).split("/").map(encodeURIComponent).join("/") + "/";
}

// src/sheet/paths.ts
var fs5 = __toESM(require("fs"));
var os2 = __toESM(require("os"));
var path5 = __toESM(require("path"));
function sharedDir() {
  const temporary = process.platform === "win32" ? os2.tmpdir() : "/tmp";
  return process.env.GM_SHARED_DIR || path5.join(temporary, `design-machine-${process.getuid?.() ?? 0}`);
}
var appStateFile = () => path5.join(sharedDir(), "sheet-app.json");
var serveStateFile = () => path5.join(sharedDir(), "sheet-serve.json");
var showDir = () => path5.join(sharedDir(), "show");
var askDir = () => path5.join(sharedDir(), "ask");
function workspaceRoot() {
  return path5.resolve(process.env.GM_WORKSPACE || path5.join(os2.homedir(), "DesignMachine"));
}
function readState(file) {
  try {
    const s = JSON.parse(fs5.readFileSync(file, "utf8"));
    if (!Number.isSafeInteger(s.pid) || s.pid <= 0 || typeof s.url !== "string") return null;
    try {
      process.kill(s.pid, 0);
    } catch (e) {
      if (e?.code !== "EPERM") throw e;
    }
    return s;
  } catch {
    return null;
  }
}
function appState() {
  if (process.env.GM_NO_APP === "1") return null;
  const q = process.env.GM_RENDER_QUEUE;
  if (q && !fs5.existsSync(q)) return null;
  try {
    if (Date.now() - fs5.statSync(path5.join(sharedDir(), "app-alive")).mtimeMs > 6e3) return null;
  } catch {
    return null;
  }
  return readState(appStateFile());
}

// src/sheet/cli.ts
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function answers(s) {
  if (!s) return false;
  try {
    const r = await fetch(s.url + "/_/ping", { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch (error) {
    const failure = error;
    return (failure.code === "EPERM" || failure.cause?.code === "EPERM") && readState(serveStateFile())?.pid === s.pid;
  }
}
function startupError(detail) {
  return Object.assign(new Error(detail), { code: "GM_STARTUP" });
}
async function stopServer(s) {
  try {
    process.kill(s.pid, "SIGTERM");
  } catch (error) {
    if (error.code === "EPERM") return false;
    if (error.code === "ESRCH") return true;
    throw error;
  }
  const until = Date.now() + 2e4;
  while (readState(serveStateFile())?.pid === s.pid) {
    if (Date.now() >= until) throw new Error("The sheet server did not stop. Run `graphic stop` again after it exits.");
    await sleep(50);
  }
  return true;
}
async function stopServe() {
  const s = readState(serveStateFile());
  if (s && !await stopServer(s)) throw Object.assign(new Error("Cannot stop the sheet server from this sandbox."), { code: "EPERM" });
}
async function ensureServe(graphicJs, version) {
  const current = readState(serveStateFile());
  if (current?.version === version && await answers(current)) return { state: current, already: true };
  const lock = path6.join(sharedDir(), "sheet-starting");
  fs6.mkdirSync(sharedDir(), { recursive: true, mode: 448 });
  const until = Date.now() + 3e4;
  for (; ; ) {
    try {
      fs6.mkdirSync(lock, { mode: 448 });
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      try {
        if (Date.now() - fs6.statSync(lock).mtimeMs > 28e3) fs6.rmdirSync(lock);
      } catch (error2) {
        if (error2.code !== "ENOENT") throw error2;
      }
      if (Date.now() >= until) throw startupError("Timed out waiting for the sheet server startup lock.");
      await sleep(50);
    }
  }
  let child, ready = false;
  try {
    const have = readState(serveStateFile());
    if (have) {
      const good = await answers(have);
      if (good && have.version === version) return { state: have, already: true };
      if (!await stopServer(have)) {
        if (good) return { state: have, already: true };
        throw startupError("The existing sheet server did not answer and could not be stopped.");
      }
    }
    let failure = "";
    child = (0, import_child_process.spawn)(process.execPath, [graphicJs, "serve"], {
      detached: true,
      stdio: "ignore",
      env: { ...process.env, GM_SERVE_CHILD: "1" }
    });
    child.once("error", (error) => {
      failure = error.message;
    });
    child.once("exit", (code, signal) => {
      failure = `The sheet server exited with ${signal || code}.`;
    });
    child.unref();
    const readyUntil = Date.now() + 5e3;
    while (Date.now() < readyUntil) {
      if (failure) throw startupError(failure);
      const s = readState(serveStateFile());
      if (s && s.pid === child.pid && await answers(s)) {
        ready = true;
        return { state: s, already: false };
      }
      await sleep(100);
    }
    throw startupError("Timed out waiting for the sheet server.");
  } finally {
    if (child && !ready) child.kill();
    fs6.rmdirSync(lock);
  }
}
function askHelper(request) {
  const dir = askDir();
  if (!fs6.lstatSync(dir).isDirectory()) throw new Error(`Expected a request folder at ${dir}.`);
  const file = path6.join(dir, (0, import_crypto.randomUUID)() + ".json");
  const temp = file + ".tmp";
  fs6.writeFileSync(temp, JSON.stringify(request), { flag: "wx", mode: 384 });
  try {
    fs6.renameSync(temp, file);
  } finally {
    fs6.rmSync(temp, { force: true });
  }
  return file;
}
function askForRenderer(queue, version) {
  const helper = readState(serveStateFile());
  if (helper?.queue !== queue || helper.version !== version) return null;
  try {
    return askHelper({ do: "renderer" });
  } catch {
    return null;
  }
}
function defaultPlace() {
  const e = process.env;
  const appAgent = e.GM_APP_AGENT === "1" || !!e.GM_WORKSPACE && !!e.GM_RENDER_QUEUE && fs6.existsSync(e.GM_RENDER_QUEUE);
  return !appAgent && e.CLAUDECODE === "1" ? "claude" : "app";
}
function claudeScratchpad() {
  const sid = process.env.CLAUDE_CODE_SESSION_ID;
  if (!sid) return null;
  for (const tmp of process.platform === "win32" ? [] : ["/private/tmp", "/tmp"]) {
    const root = path6.join(tmp, `claude-${process.getuid?.() ?? 0}`);
    let projects = [];
    try {
      projects = fs6.readdirSync(root);
    } catch {
      continue;
    }
    for (const p of projects) {
      const session = path6.join(root, p, sid);
      if (fs6.existsSync(session)) {
        fs6.mkdirSync(path6.join(session, "scratchpad"), { recursive: true });
        return path6.join(session, "scratchpad");
      }
    }
  }
  return null;
}
function take(args, name) {
  const i = args.indexOf("--" + name);
  if (i < 0) return void 0;
  const v = args[i + 1];
  if (!v || v.startsWith("--")) throw new Error(`--${name} needs a value`);
  args.splice(i, 2);
  return v;
}
async function round(args, graphicJs, version, extra = {}) {
  args = [...args];
  const to = take(args, "to") ?? defaultPlace();
  const out = take(args, "out");
  if (!["app", "claude", "artifact", "connector", "browser"].includes(to)) throw new Error("--to takes app, claude, artifact, connector or browser");
  const dir = args[0];
  if (!dir || dir.startsWith("-")) throw new Error("usage: graphic round <piece-dir> [sheet.html] [--to app|claude|browser] [--out <dir>]");
  const sheet = args[1] && !args[1].startsWith("-") ? args[1] : null;
  if (to !== "app" && to !== "browser") {
    const connector = to === "connector" || to === "claude" && process.env.CLAUDE_CODE_ENTRYPOINT === "claude-desktop";
    const base = out ?? claudeScratchpad();
    if (!base) throw new Error("No Claude scratchpad found for this session. Run again with --out <a folder in your scratchpad or working directory>.");
    const r = artifactRound(dir, sheet, base, path6.resolve(__dirname, ".."));
    const description = "Design Machine review sheet: mark, comment on and tweak each design.";
    const handOver = "Give the person the link, ask for comments in one line, and end the message there.";
    const steps = connector ? {
      // The connector takes each file's own path, has no description, and sets the database in a call of its own.
      // `mode` only means something for an artifact that exists, so the first round goes without it.
      publish: {
        title: r.title,
        icon: "palette",
        ...r.n > 1 ? { mode: "replace" } : {},
        files: ["index.html", ...r.files].map((f) => ({ as: f, path: path6.join(r.dir, f) }))
      },
      next: "Publish it with the claude-artifacts tool publish_files, passing `publish` as given" + (r.n > 1 ? " plus the artifact's slug and base_version, so the link stays the same; this round's files replace the last round's. If this piece has no artifact yet, leave out `mode`, slug and base_version, and afterwards call " : ". Then call ") + `declare_capabilities with {"db": {}}, which is what saves comments. ${handOver} When they reply, read the comments with db_list: the slug, and collection "${r.collection}" (one document per design they marked, wrote on or tweaked). If your tool is called Artifact, run this again with --to artifact. With neither, use --to browser.`
    } : {
      publish: {
        file_path: path6.join(r.dir, "index.html"),
        root: r.dir,
        files: r.files.map((f) => ({ path: f })),
        capabilities: { db: {} },
        icon: "palette",
        description
      },
      next: `Publish it with the Artifact tool, passing \`publish\` as given; the same file_path every round keeps one link. ${handOver} When they reply, read the comments with ArtifactData: action "list" on that artifact's url, collection "${r.collection}" (one document per design they marked, wrote on or tweaked). If your tool is called publish_files, run this again with --to connector. With neither, use --to browser.`
    };
    print({ ok: true, round: r.n, where: "claude", ...steps, ...r.note ? { note: r.note } : {}, artefacts: r.artefacts.map((a) => a.id), ...extra });
    return;
  }
  const app = to === "app" ? appState() : null;
  const abs = path6.resolve(dir);
  const comments2 = `When they reply, run \`graphic comments ${shellPath(abs)}\`.`;
  if (app && (abs === app.root || abs.startsWith(app.root + path6.sep))) {
    const made2 = makeRound(dir, sheet);
    fs6.mkdirSync(showDir(), { recursive: true });
    const req = path6.join(showDir(), `${Date.now()}-${process.pid}.json`);
    fs6.writeFileSync(req + ".tmp", JSON.stringify({ piece: path6.resolve(dir), n: made2.n }));
    fs6.renameSync(req + ".tmp", req);
    const next2 = `It is on Design Machine's stage. Ask for comments in one line and end the message there. ${comments2}`;
    print({ ok: true, round: made2.n, where: "app", url: sheetUrl(app.url, made2.dir), artefacts: made2.round.artefacts.map((a) => a.id), next: next2, ...extra });
    return;
  }
  const { state: s } = await ensureServe(graphicJs, version);
  const made = makeRound(dir, sheet);
  const url = sheetUrl(s.url, made.dir);
  let opened = "";
  if (process.env.GM_NO_OPEN !== "1" && s.queue !== void 0) {
    try {
      askHelper({ do: "open", url });
      opened = "The sheet is open in the person's browser. ";
    } catch {
    }
  }
  const next = opened + `Give them this url as the link (not sheet.html, which has no comment controls), ask for comments in one line, and end the message there. ${comments2}`;
  print({ ok: true, round: made.n, where: "browser", url, artefacts: made.round.artefacts.map((a) => a.id), next, ...extra });
}
function comments(args) {
  const dir = args[0];
  if (!dir || dir.startsWith("-")) throw new Error("usage: graphic comments <piece-dir>");
  print(commentsReport(dir));
}
function takeRequest(file, active) {
  let fd;
  let request;
  let removed = false;
  try {
    fd = fs6.openSync(file, fs6.constants.O_RDONLY | fs6.constants.O_NOFOLLOW | fs6.constants.O_NONBLOCK);
    const stat = fs6.fstatSync(fd);
    if (!stat.isFile() || Date.now() - stat.mtimeMs > 3e4 || stat.size > 16384) return;
    const buf = Buffer.alloc(16385);
    const size = fs6.readSync(fd, buf, 0, buf.length, 0);
    if (size > 16384) return;
    active();
    request = JSON.parse(buf.toString("utf8", 0, size));
  } catch {
    return;
  } finally {
    if (fd !== void 0) fs6.closeSync(fd);
    try {
      fs6.unlinkSync(file);
      removed = true;
    } catch {
    }
  }
  return removed ? request : void 0;
}
function openOwnSheet(base, url) {
  if (typeof url !== "string" || !url.startsWith(base + "/")) return;
  let normalized;
  try {
    normalized = new URL(url).href;
  } catch {
    return;
  }
  if (!normalized.startsWith(base + "/")) return;
  const opener = sheetOpener(normalized);
  if (opener) (0, import_child_process.execFile)(opener.file, opener.args, opener.options ?? {}, () => {
  });
}
function sheetOpener(url, platform = process.platform) {
  if (platform === "darwin") return { file: "/usr/bin/open", args: [url] };
  if (platform === "linux") return { file: "xdg-open", args: [url] };
  if (platform === "win32" && !/["\r\n]/.test(url)) {
    return {
      file: "cmd.exe",
      args: ["/d", "/v:off", "/s", "/c", 'start "" "%DM_REVIEW_URL%"'],
      options: { windowsVerbatimArguments: true, env: { ...process.env, DM_REVIEW_URL: url } }
    };
  }
}
function shellPath(p) {
  return /^[\w/.-]+$/.test(p) ? p : "'" + p.replace(/'/g, "'\\''") + "'";
}
async function serve(args, queue, version, startRenderer) {
  const i = args.indexOf("--port");
  const port = i >= 0 ? parseInt(args[i + 1], 10) : 0;
  const studio = path6.resolve(__dirname, "..");
  let last = Date.now();
  const active = () => {
    last = Date.now();
  };
  const dir = path6.resolve(askDir());
  const stateFile = path6.resolve(serveStateFile());
  const root = workspaceRoot();
  fs6.mkdirSync(dir, { recursive: true, mode: 448 });
  const inbox = fs6.lstatSync(dir);
  if (!inbox.isDirectory()) throw new Error(`Expected a request folder at ${dir}.`);
  process.chdir(dir);
  const isInbox = (stat) => stat.isDirectory() && stat.dev === inbox.dev && stat.ino === inbox.ino;
  if (!isInbox(fs6.statSync("."))) throw new Error(`The request folder at ${dir} was replaced. Run \`graphic start\` again.`);
  const s = await startSheetServer({ root, studio, port, onRequest: active }).catch((error) => {
    throw error.code === "EPERM" || error.code === "EACCES" ? startupError(error.message) : error;
  });
  const state = { url: s.url, token: s.token, port: s.port, pid: process.pid, root, version, queue };
  const temp = stateFile + `.${process.pid}.tmp`;
  try {
    fs6.writeFileSync(temp, JSON.stringify(state), { flag: "wx", mode: 384 });
    fs6.renameSync(temp, stateFile);
  } catch (error) {
    s.close();
    throw error;
  } finally {
    fs6.rmSync(temp, { force: true });
  }
  let starting;
  const poll = setInterval(() => {
    let files;
    try {
      if (!isInbox(fs6.lstatSync(dir))) return;
      files = fs6.readdirSync(".");
    } catch {
      return;
    }
    for (const name of files) {
      if (!name.endsWith(".json")) continue;
      const request = takeRequest(name, active);
      if (request?.do === "open") openOwnSheet(s.url, request.url);
      if (request?.do === "renderer" && !starting) {
        starting = startRenderer().catch(() => {
        }).finally(() => {
          starting = void 0;
        });
      }
    }
  }, 250);
  const bye = async () => {
    clearInterval(poll);
    clearInterval(idle);
    s.close();
    await starting;
    try {
      if (JSON.parse(fs6.readFileSync(stateFile, "utf8")).pid === process.pid) fs6.rmSync(stateFile);
    } catch {
    }
    process.exit(0);
  };
  process.on("SIGINT", bye);
  process.on("SIGTERM", bye);
  const idle = setInterval(() => {
    if (Date.now() - last > 8 * 3600 * 1e3) void bye();
  }, 60 * 1e3);
  if (process.env.GM_SERVE_CHILD !== "1") console.log(`Sheet server at ${s.url}/ (Ctrl-C stops it)`);
}
function migrate(args) {
  const i = args.indexOf("--workspace");
  const ws = i >= 0 ? path6.resolve(args[i + 1]) : workspaceRoot();
  const u = args.indexOf("--undo");
  if (u >= 0) {
    print({ ok: true, undone: undoMigration(path6.resolve(args[u + 1])) });
    return;
  }
  const plan = planMigration(ws);
  if (args.includes("--json")) {
    print(plan);
    return;
  }
  if (!args.includes("--yes")) {
    process.stdout.write(describePlan(plan) + "\n");
    return;
  }
  const manifest = runMigration(plan);
  print({ ok: true, pieces: plan.pieces.length, folders: plan.folders.map((f) => f.name), manifest, undo: `graphic migrate --workspace "${ws}" --undo "${manifest}"` });
}
function print(v) {
  const text = JSON.stringify(v, null, 1).replace(/\{\n\s*("path": "[^"\n]*")\n\s*\}/g, "{$1}");
  process.stdout.write(text + "\n");
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  askForRenderer,
  comments,
  ensureServe,
  migrate,
  round,
  serve,
  sheetOpener,
  stopServe
});
