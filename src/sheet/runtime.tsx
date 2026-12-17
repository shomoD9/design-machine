/*
 * runtime.tsx — the sheet runtime: the only thing Design Machine adds to an agent's review sheet.
 *
 * server.ts injects it into every round's sheet.html (with window.__DM: the server's base path, the piece and
 * round folders, and whether this round is the latest), in a browser tab and in the app's stage alike. For each
 * <img> the round's round.json lists as an artefact it appends, in a shadow root so the page's styles never reach
 * it:
 *   - Comments: Yes / Maybe / No and a text box, all optional, saved to comments.json as they change.
 *   - Tweaks, when the artefact's program declares params: a folded panel of controls (controls.tsx). A change
 *     re-renders that artefact in the page with the engine (engine.ts, loaded when Tweaks first opens) and the
 *     program's latest piece.js, into a canvas laid exactly over the image, and the values go to comments.json,
 *     never to piece.json. Renders run one at a time, because the engine keeps module-wide state. (Encoding the
 *     canvas back into the image took about a second per change, against 70 ms for the render, so it is drawn over.)
 * Earlier rounds show their images and saved comments read-only. Built by build.mjs into dist/sheet-runtime.js.
 *
 * In a Claude artifact (artifact.ts writes the page, with __DM.mode "artifact") there is no server: the round's
 * artefacts come inline in __DM, the engine, fonts and programs are the artifact's own files (dm/, p/), and each
 * artefact's comment is one document in the artifact's database (__DM.collection), written in full on every change
 * so Claude can read it with ArtifactData as it stands. Without the database (a viewer who is signed out) the
 * marks and the comment box are off; Tweaks still re-render.
 */

import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState } from "react";
import css from "./sheet.css";
import { Control } from "./controls";
import type { Artefact, CommentEntry, Round } from "./round";

interface Settings {
  base: string; piece: string; round: string; n: number; latest: boolean; newest: number | null;
  /** Set in a Claude artifact: the round's artefacts, and the database collection its comments go to. */
  mode?: "artifact"; artefacts?: Artefact[]; collection?: string;
}
const DM: Settings = (window as any).__DM;
const ART = DM.mode === "artifact";

/** A server address for an absolute path on this Mac, each segment encoded. */
const served = (abs: string) => location.origin + DM.base + abs.split("/").map(encodeURIComponent).join("/");
/** In an artifact, the address of one of its own files. */
const own = (rel: string) => new URL(rel, document.baseURI).toString();
/** Where the engine and the fonts are: the server's /_/ routes, or the artifact's dm/ folder. */
const tools = ART ? own("dm/") : location.origin + DM.base + "/_/";

// The label face, declared on the page itself: @font-face rules inside a shadow root are not used by Chrome.
const face = document.createElement("style");
face.textContent = `@font-face{font-family:"Departure Mono";src:url("${tools}fonts/DepartureMono-Regular.otf")}`;
document.head.appendChild(face);

/* ---------- saving comments ---------- */

/** The artifact's database, once Claude's viewer hands it over; null outside Claude or for a signed-out viewer. */
let db: any = null;
/** Each artefact's comment as it stands, so a change to one part writes the whole document. */
const entries = new Map<string, CommentEntry>();
/** Writes to one document run one after another, as the database asks. */
const chains = new Map<string, Promise<unknown>>();

/** A comment as Claude reads it: what the design is, the verdict and note, and each tweak with its label. */
const doc = (a: Artefact, c: CommentEntry) => ({
  title: a.title ?? a.id, image: a.src, program: a.program, mark: c.mark, text: c.text,
  tweaks: Object.entries(c.tweaks).map(([id, to]) => ({ id, label: a.params.find((p) => p.id === id)?.label ?? id, from: a.values[id] ?? null, to })),
});
/** Back from a stored document to the runtime's own shape. */
const entryOf = (d: any): CommentEntry => ({
  mark: d?.mark ?? null, text: d?.text ?? "",
  tweaks: Object.fromEntries((Array.isArray(d?.tweaks) ? d.tweaks : []).map((t: any) => [t.id, t.to])),
});

/** Save one artefact's change: to the artifact's database, or to the server, which refuses an old round. */
async function post(a: Artefact, patch: Partial<CommentEntry>) {
  if (ART) {
    if (!db) return;
    const cur = { ...(entries.get(a.id) ?? { mark: null, text: "", tweaks: {} }), ...patch };
    entries.set(a.id, cur);
    const write = (chains.get(a.id) ?? Promise.resolve()).catch(() => {}).then(() => db.doc(`${DM.collection}/${a.id}`).set(doc(a, cur)));
    chains.set(a.id, write);
    await write.catch(() => { throw new Error("Could not save"); });
    return;
  }
  const r = await fetch(DM.base + "/_/comment", { method: "POST", body: JSON.stringify({ round: DM.round, id: a.id, patch }) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "Could not save");
}

/** The saved comments of an artifact round, read once; give up after 10 s and start blank. */
async function artifactComments(): Promise<Record<string, CommentEntry>> {
  const use = (window as any).claude?.use;
  if (!use) return {};
  db = await use("db").catch(() => null);
  if (!db) return {};
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), 10000));
  const snap: any = await Promise.race([db.collection(DM.collection).get().catch(() => null), timeout]);
  const saved: Record<string, CommentEntry> = {};
  for (const d of snap?.docs ?? []) if (d.exists) entries.set(d.id, (saved[d.id] = entryOf(d.data())));
  return saved;
}

/* ---------- in-page renders for Tweaks ---------- */

let engine: Promise<any> | null = null;
/** The engine and its fonts, loaded once, the first time anything is tweaked. */
const getEngine = () => (engine ??= (async () => {
  const e = await import(/* @vite-ignore */ tools + "engine.js");
  await e.initEngine(tools + "fonts/");
  return e;
})());

const modules = new Map<string, Promise<any>>();
type Done = (r: { error?: string; ms?: number }) => void;
// The newest wanted values per artefact; a value moved five times while a render runs is rendered once.
const wants = new Map<string, { a: Artefact; canvas: HTMLCanvasElement; values: Record<string, any>; done: Done }>();
let pumping = false;

/** Render an artefact's program with these values into its canvas. */
async function renderOne(a: Artefact, canvas: HTMLCanvasElement, values: Record<string, any>) {
  const e = await getEngine();
  // The program as it is now, which is the latest state the agent left (Tweaks are live on the latest round only).
  // In an artifact, the copy under p/ made with this round; ?v= keeps a browser from reusing last round's copy.
  const dir = new URL((a.program ?? ".") + "/", ART ? own("p/") : served(DM.piece) + "/").toString();
  const stamp = ART ? "?v=" + DM.n : "?t=" + Date.now();
  let mod = modules.get(dir);
  if (!mod) { mod = import(/* @vite-ignore */ dir + "piece.js" + stamp); modules.set(dir, mod); }
  const m = await mod;
  const meta = await (await fetch(dir + "piece.json" + (ART ? stamp : ""), { cache: "no-store" })).json();
  // GIF pieces show their cover frame, the frame image.png was made from (src/engine/export.ts).
  const frames = meta.format === "gif" ? meta.frames ?? 48 : 1;
  const c = meta.cover ?? 0;
  const frame = Math.max(0, Math.min(frames - 1, Math.round(c > 0 && c < 1 ? c * frames : c)));
  const r = await e.renderPiece({ canvas, meta: { ...meta, seed: a.seed ?? meta.seed }, mod: m, base: dir, fileBase: ART ? own("p") : location.origin + DM.base, values, frame });
  return r.error ? { error: r.error } : { ms: r.ms };
}

async function pump() {
  if (pumping) return;
  pumping = true;
  while (wants.size) {
    const [id, w] = wants.entries().next().value as [string, { a: Artefact; canvas: HTMLCanvasElement; values: Record<string, any>; done: Done }];
    wants.delete(id);
    try { w.done(await renderOne(w.a, w.canvas, w.values)); } catch (err: any) { w.done({ error: String(err?.message ?? err) }); }
  }
  pumping = false;
}
const requestRender = (a: Artefact, canvas: HTMLCanvasElement, values: Record<string, any>, done: Done) => { wants.set(a.id, { a, canvas, values, done }); pump(); };

/**
 * A canvas laid over an image's content box, in the image's own positioning context, so the page's layout never
 * changes. The render goes into a full-size canvas that is never shown; the visible one is redrawn from it at the
 * size the image takes on screen, with high-quality smoothing. (A full-size canvas scaled down by CSS gets a
 * cheaper filter than an <img>, and a fine dither turned into a coarse moiré.) It follows the image when the page
 * reflows (a resize observer, plus a slow check for moves that do not change its size) and copies the image's fit,
 * position and corner radius.
 */
function overlay(img: HTMLImageElement) {
  const canvas = document.createElement("canvas"); // the render target, full size
  const view = document.createElement("canvas");
  const s = getComputedStyle(img);
  Object.assign(view.style, { position: "absolute", pointerEvents: "none", display: "none", objectFit: s.objectFit, objectPosition: s.objectPosition, borderRadius: s.borderRadius });
  img.insertAdjacentElement("afterend", view);
  let shown = false, drawn = "";
  const sync = (force = false) => {
    if (!shown) return;
    const cs = getComputedStyle(img), px = (v: string) => parseFloat(v) || 0;
    const left = img.offsetLeft + px(cs.borderLeftWidth) + px(cs.paddingLeft), top = img.offsetTop + px(cs.borderTopWidth) + px(cs.paddingTop);
    const w = img.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight), h = img.clientHeight - px(cs.paddingTop) - px(cs.paddingBottom);
    Object.assign(view.style, { left: left + "px", top: top + "px", width: w + "px", height: h + "px" });
    // Enough pixels to fill the box at the screen's density whatever the fit; object-fit then places them.
    const k = Math.min(1, Math.max(w / canvas.width, h / canvas.height) * (window.devicePixelRatio || 1));
    const vw = Math.max(1, Math.round(canvas.width * k)), vh = Math.max(1, Math.round(canvas.height * k));
    const key = vw + "x" + vh;
    if (!force && key === drawn) return;
    drawn = key;
    view.width = vw; view.height = vh;
    const c = view.getContext("2d")!;
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = "high";
    c.drawImage(canvas, 0, 0, vw, vh);
  };
  new ResizeObserver(() => sync()).observe(img);
  window.addEventListener("resize", () => sync());
  setInterval(() => sync(), 400);
  return {
    canvas,
    show() { shown = true; view.style.display = "block"; sync(true); },
    hide() { shown = false; view.style.display = "none"; },
  };
}

/* ---------- the block under each artefact ---------- */

const MARKS: { id: "yes" | "maybe" | "no"; label: string }[] = [{ id: "yes", label: "Yes" }, { id: "maybe", label: "Maybe" }, { id: "no", label: "No" }];

function Chevron() {
  return <svg width="9" height="9" viewBox="0 0 10 10"><path d="M3.5 2 6.5 5 3.5 8" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>;
}
function SlidersIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
      <path d="M2.5 5h7M12.5 5h1M2.5 11h1M6.5 11h7" /><circle cx="11" cy="5" r="1.6" /><circle cx="5" cy="11" r="1.6" />
    </svg>
  );
}

function Block({ a, img, saved }: { a: Artefact; img: HTMLImageElement; saved?: CommentEntry }) {
  const live = DM.latest;
  // An artifact without its database can still be tweaked, but nothing said here would reach Claude.
  const mute = ART && !db;
  const [mark, setMark] = useState<CommentEntry["mark"]>(saved?.mark ?? null);
  const [text, setText] = useState(saved?.text ?? "");
  const [tweaks, setTweaks] = useState<Record<string, any>>(saved?.tweaks ?? {});
  const [open, setOpen] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const params = a.params ?? [];
  const groups = [...new Set(params.map((p) => p.group ?? ""))];
  const [shut, setShut] = useState<Record<string, boolean>>(() => Object.fromEntries(groups.slice(1).map((g) => [g, true])));
  const over = useRef<ReturnType<typeof overlay> | null>(null);
  const textTimer = useRef<any>(), tweakTimer = useRef<any>();

  const save = (patch: Partial<CommentEntry>) => post(a, patch).then(() => setErr(null), (e) => setErr(e.message));

  // Draw a tweaked render over the image; with no tweaks, the round's own image shows again.
  const show = (t: Record<string, any>) => {
    if (!Object.keys(t).length) { over.current?.hide(); setRendering(false); return; }
    over.current ??= overlay(img);
    const o = over.current;
    setRendering(true);
    requestRender(a, o.canvas, { ...a.values, ...t }, (r) => {
      setRendering(false);
      if (r.error) { setErr(r.error); return; }
      setErr(null);
      o.show();
    });
  };
  // A latest round reopened with saved tweaks shows them again.
  useEffect(() => { if (live && Object.keys(tweaks).length) show(tweaks); }, []);

  const pick = (m: CommentEntry["mark"]) => { const next = mark === m ? null : m; setMark(next); save({ mark: next }); };
  const write = (v: string) => { setText(v); clearTimeout(textTimer.current); textTimer.current = setTimeout(() => save({ text: v }), 400); };
  const tweak = (id: string, v: any) => {
    const t = { ...tweaks, [id]: v };
    if (JSON.stringify(v) === JSON.stringify(a.values[id])) delete t[id];
    setTweaks(t);
    show(t);
    clearTimeout(tweakTimer.current);
    tweakTimer.current = setTimeout(() => save({ tweaks: t }), 300);
  };
  const reset = () => { setTweaks({}); show({}); save({ tweaks: {} }); };
  const closedNote = DM.newest && DM.newest > DM.n ? `Round ${DM.newest} is newer; comments go there.` : "";

  return (
    <>
      <style>{css}</style>
      <div className="row">
        <span className="seg marks" title={closedNote || "Your verdict on this one, if you have one"}>
          {MARKS.map((m) => (
            <button key={m.id} disabled={!live || mute} className={mark === m.id ? "on" : ""} onClick={() => pick(m.id)}>{m.label}</button>
          ))}
        </span>
        <span className="grow" />
        {rendering && <span className="rendering">Rendering</span>}
        {live && params.length > 0 && (
          <button className={"tw-toggle" + (open ? " on" : "")} onClick={() => { if (!open) getEngine(); setOpen(!open); }} title={open ? "Hide tweaks" : "Tweaks"} aria-expanded={open}>
            <SlidersIcon />
            <svg width="9" height="9" viewBox="0 0 10 10" style={{ transform: open ? "rotate(180deg)" : undefined }}><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>
          </button>
        )}
      </div>
      {mute && <div className="closed">Open this page in Claude to leave comments.</div>}
      {((live && !mute) || text) && (
        <textarea className="field note" rows={1} placeholder="Comment" value={text} readOnly={!live || mute}
          onChange={(e) => write(e.target.value)} />
      )}
      {/* An earlier round: its marks are dimmed, and this says why (the newer round takes the comments). */}
      {!live && closedNote && <div className="closed">{closedNote}</div>}
      {!live && Object.keys(tweaks).length > 0 && (
        <div className="closed">Tweaked: {Object.entries(tweaks).map(([id, v]) => `${params.find((p) => p.id === id)?.label ?? id} ${v}`).join(" · ")}</div>
      )}
      {err && <div className="err">{err}</div>}
      {live && open && (
        <div className="tweaks">
          <div className="tw-head"><b>Tweaks</b><span className="grow" />
            <button className="link" disabled={!Object.keys(tweaks).length} onClick={reset}>Reset</button>
          </div>
          {groups.map((g) => (
            <div key={g} className="group">
              {g && groups.length > 1 && (
                <button className={"group-h" + (shut[g] ? "" : " open")} onClick={() => setShut({ ...shut, [g]: !shut[g] })}><Chevron />{g}</button>
              )}
              {!(g && groups.length > 1 && shut[g]) && params.filter((p) => (p.group ?? "") === g).map((p) => (
                <Control key={p.id} p={{ ...p, value: p.id in tweaks ? tweaks[p.id] : a.values[p.id] ?? p.value }} onValue={tweak} />
              ))}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/* ---------- placing blocks on the page ---------- */

/**
 * Put the block under its image. In a row of a flex or grid container a block of its own would become a column
 * beside the image, so the image and its block are wrapped together, the wrapper taking the image's place: in a
 * grid its cell, in a flex row its flex and its share of the row's width (measured once the image has loaded), with
 * the image filling the wrapper. The block takes the image's width (at least 260 px, so the controls fit under a
 * small icon).
 */
async function place(img: HTMLImageElement, host: HTMLElement) {
  if (!img.complete) await new Promise((r) => { img.addEventListener("load", r, { once: true }); img.addEventListener("error", r, { once: true }); });
  const anchor = img.parentElement && /^(PICTURE|A)$/.test(img.parentElement.tagName) ? img.parentElement : img;
  const parent = anchor.parentElement!;
  const ps = getComputedStyle(parent);
  const grid = ps.display.includes("grid");
  const row = ps.display.includes("flex") && !ps.flexDirection.startsWith("column");
  if (grid || row) {
    const s = getComputedStyle(anchor);
    const wrap = document.createElement("div");
    wrap.style.cssText = "display:flex;flex-direction:column";
    Object.assign(wrap.style, { gridColumn: s.gridColumn, gridRow: s.gridRow, alignSelf: s.alignSelf, justifySelf: s.justifySelf, order: s.order });
    if (row) {
      const inner = parent.clientWidth - parseFloat(ps.paddingLeft) - parseFloat(ps.paddingRight);
      const share = inner > 0 ? (anchor.getBoundingClientRect().width / inner) * 100 : 100;
      Object.assign(wrap.style, { flex: s.flex, width: share.toFixed(3) + "%", minWidth: "0" });
    }
    parent.insertBefore(wrap, anchor);
    wrap.appendChild(anchor);
    wrap.appendChild(host);
    // In a flex row the wrapper now holds the image's share, so the image fills it. In a grid the wrapper sits in
    // the image's cell and the image keeps the agent's own sizing (a max-height, say).
    if (row) Object.assign((anchor as HTMLElement).style, { width: "100%", maxWidth: "100%" });
  } else {
    anchor.insertAdjacentElement("afterend", host);
  }
  const fit = () => { const w = img.getBoundingClientRect().width; if (w) host.style.width = Math.max(260, w) + "px"; };
  new ResizeObserver(fit).observe(img);
  fit();
}

/**
 * The ground a block sits on: the nearest background colour behind it that is at least half opaque, as "light" or
 * "dark", whichever of the two inks (sheet.css --text) reads better on it. Null when the page paints none, or paints
 * an image there, which cannot be measured.
 */
function groundUnder(host: HTMLElement): "light" | "dark" | null {
  for (let el = host.parentElement; el; el = el!.parentElement) {
    const s = getComputedStyle(el);
    if (s.backgroundImage !== "none") return null;
    // One pixel of a canvas turns any CSS colour (oklch, color-mix) into sRGB bytes.
    const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    c.fillStyle = s.backgroundColor;
    c.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data;
    if (a < 128) continue;
    const lin = (v: number) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    // Cream and near-black ink have equal contrast on a ground of luminance 0.17.
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) > 0.17 ? "light" : "dark";
  }
  return null;
}

/**
 * Give every block the ink that reads on the page behind it. A sheet often fixes its own ground, so following the
 * system alone left cream comments on a cream page in dark mode (found 2026-12-11). Where the page paints nothing, the
 * block follows the page's theme choice (a Claude artifact's data-theme on <html>) or the system. Checked now and
 * whenever either of those changes.
 */
function followTheme() {
  const root = document.documentElement;
  const apply = () => {
    for (const h of document.querySelectorAll<HTMLElement>("[data-dm-artefact]")) {
      const t = groundUnder(h) ?? root.getAttribute("data-theme");
      t ? h.setAttribute("data-theme", t) : h.removeAttribute("data-theme");
    }
  };
  // A sheet may fade its colours when the theme flips, so look again once a fade has had time to end.
  const soon = () => { apply(); setTimeout(apply, 600); };
  new MutationObserver(soon).observe(root, { attributes: true, attributeFilter: ["data-theme", "class", "style"] });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", soon);
  soon();
}

async function start() {
  // On the app's stage (an iframe), buttons take the app's arrow cursor; in a browser tab or an artifact, the hand.
  if (window.parent !== window && !ART) document.documentElement.style.setProperty("--dm-cursor", "default");
  const here = new URL(".", ART ? document.baseURI : location.href);
  let round: Round, comments: Record<string, CommentEntry>;
  if (ART) {
    round = { n: DM.n, at: "", artefacts: DM.artefacts ?? [] };
    comments = await artifactComments();
  } else {
    round = await (await fetch(new URL("round.json", here), { cache: "no-store" })).json();
    comments = await fetch(new URL("comments.json", here), { cache: "no-store" }).then((r) => (r.ok ? r.json() : {}), () => ({}));
  }
  const imgs = [...document.querySelectorAll("img")];
  for (const a of round.artefacts) {
    const want = new URL(a.src, here).pathname;
    const img = imgs.find((i) => new URL(i.getAttribute("src") ?? "", here).pathname === want);
    if (!img) continue;
    const host = document.createElement("div");
    host.setAttribute("data-dm-artefact", a.id);
    host.style.maxWidth = "100%";
    await place(img, host);
    createRoot(host.attachShadow({ mode: "open" })).render(<Block a={a} img={img} saved={comments[a.id]} />);
  }
  followTheme();
}

start().catch((e) => console.error("Design Machine sheet runtime:", e));
