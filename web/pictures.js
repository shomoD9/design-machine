/* Draws what an agent asks to see and says in plain lines what is on it: one page, a part of one, every page on one sheet, or
   a file to keep. draw.js calls `draw` in the renderer, which is a web view without a window (server/draw.m). Nothing here
   waits for an animation frame or for a short timer, because a page in no window gets no frames and hardly any timers. */
import { fontsOutOfReach } from "./engine.js";
import { exportFile } from "./export.js";
import { KINDS } from "./kinds.js";
import { faces, forgetFont, looks } from "./ui.js";

export const LARGEST = 4096; // No side of a canvas is longer, as in engine.js.
// Google Fonts may answer slowly or never. The picture then comes without the typeface, and says so.
const FONT_WAIT = 6000, FONT_AGAIN = 30000, PROGRAM_TIME = 20000;

const size = (w, h) => `${num(w)}x${num(h)}`, num = (n) => +Number(n).toFixed(1);
const line = (text) => String(text).replace(/\s+/g, " ").trim();

/* ---- Typefaces ---- */

const usual = (kind) => kind?.params?.find((q) => q.id === "font")?.value;
const fontsOf = (el, kinds) => [...new Set(looks(el).map((p) => p.font || usual(kinds[el.kind])).filter(Boolean))];
const PROBE = "mmmmmmllliiWQ@& 0123", there = new Set(), missed = new Map(), refused = new Set();
// A typeface is there when it changes the width of some words that would otherwise be drawn in a plain one. This finds the ones
// from Google, a brand's own and those installed on this Mac alike.
function available(ctx, name) {
  if (there.has(name)) return true;
  const quoted = `"${name.replace(/["\\]/g, "")}"`, wide = (font) => { ctx.font = `40px ${font}`; return ctx.measureText(PROBE).width; };
  const found = ["monospace", "serif", "sans-serif"].some((plain) => Math.abs(wide(`${quoted}, ${plain}`) - wide(plain)) > 0.01);
  if (found) there.add(name);
  return found;
}

// Wait for every typeface on the page, for a while. The answer names the elements whose typeface did not come. A name that did
// not come in time is not waited for again until some time has passed, so that without a network only the first picture is slow.
async function typefaces(ctx, page, kinds, wait) {
  // Custom programs request font files through the engine and report their own font notes.
  const shown = page.els.filter((el) => !el.hide && el.kind === "text" && !kinds.text?.code), late = (name) => Date.now() - (missed.get(name) ?? -FONT_AGAIN) < FONT_AGAIN;
  const jobs = shown.flatMap((el) => looks(el).map((p) => ({ name: p.font || usual(kinds[el.kind]), look: { p: { ...p, marks: undefined } }, kind: kinds[el.kind] }))).filter(({ name }) => name && !late(name));
  // Google said that it has no such name, perhaps because there was no network. Ask again.
  for (const { name } of jobs) if (refused.delete(name)) forgetFont(name);
  let timer;
  await Promise.race([Promise.all(jobs.map(async (job) => { await faces(job.look, job.kind); job.done = true; missed.delete(job.name); })), new Promise((done) => { timer = setTimeout(done, wait); })]);
  clearTimeout(timer);
  for (const job of jobs) if (!job.done) missed.set(job.name, Date.now());
  // Not one came in all that time, so there is no use in the custom programs waiting for theirs as well.
  if (jobs.length && jobs.every((job) => !job.done)) fontsOutOfReach();
  const notes = [];
  for (const el of shown) {
    for (const name of fontsOf(el, kinds)) {
      if (available(ctx, name)) continue;
      notes.push({ id: el.id, note: `font unavailable: ${name}` });
      if (!missed.has(name)) { missed.set(name, Date.now()); refused.add(name); }
    }
  }
  return notes;
}

/* ---- Facts ---- */

// Whether an element can reach into the part of the page that is shown. A turned one is taken by the circle around it.
function touches(el, area) {
  const cx = el.x + el.w / 2, cy = el.y + el.h / 2, far = el.r ? Math.hypot(el.w, el.h) / 2 : 0, w = far || el.w / 2, h = far || el.h / 2;
  return cx + w > area.x && cx - w < area.x + area.w && cy + h > area.y && cy - h < area.y + area.h;
}
// What the engine had to say about each element, then how every visible text came out. A note can hold several things.
export function factsOf(page, notes, texts, area = { x: 0, y: 0, w: page.w, h: page.h }) {
  const said = notes.flatMap(({ id, note }) => note.split(/; (?!"pad" gives it room)/).map((one) => `note ${line(id)} ${line(one)}`));
  const els = new Map(page.els.map((el) => [el.id, el]));
  const read = texts.filter(({ id }) => touches(els.get(id), area)).map(({ id, lines, w, h }) => `text ${line(id)} ${lines} ${lines === 1 ? "line" : "lines"} ${size(Math.ceil(w), Math.ceil(h))} in ${size(els.get(id).w, els.get(id).h)}`);
  return [...said, ...read];
}

/* ---- The sheet ---- */

// Where each page goes when all of them share one picture: rows as wide as the sheet, every page at the same scale, a number
// over each. The number of columns is the one that brings the sheet closest to a square.
export function sheetOf(pages, width) {
  const W = Math.min(LARGEST, width), gap = Math.max(6, Math.round(W / 80)), label = Math.max(12, Math.round(W / 60)), widest = Math.max(...pages.map((p) => p.w));
  const lay = (cols, scale) => {
    let y = gap; const cells = [];
    for (let i = 0; i < pages.length; i += cols) {
      const row = pages.slice(i, i + cols); let tall = 0;
      row.forEach((p, j) => { const w = Math.max(1, Math.round(p.w * scale)), h = Math.max(1, Math.round(p.h * scale)); cells.push({ x: gap + j * (Math.round(widest * scale) + gap), y: y + label + 4, w, h, at: y, k: scale }); tall = Math.max(tall, h); });
      y += label + 4 + tall + gap;
    }
    return { W, H: y, gap, label, cells };
  };
  const all = pages.map((_, i) => { const cols = i + 1; return lay(cols, (W - gap * (cols + 1)) / cols / widest); }).filter((s) => s.cells[0].k > 0);
  let best = all.reduce((a, b) => (Math.abs(b.H - W) < Math.abs(a.H - W) ? b : a));
  // Very tall pages can still pass the limit of a canvas. Then all of them get smaller.
  for (let i = 0; i < 8 && best.H > LARGEST; i++) best = lay(all.indexOf(best) + 1 || 1, best.cells[0].k * (LARGEST / best.H) * 0.98);
  return best;
}

/* ---- One request ---- */

// Fields an element may leave out, for a page that comes from outside a design.
const whole = (page) => ({ ...page, name: page.name ?? page.id, els: page.els.map((el) => ({ x: 0, y: 0, r: 0, o: 1, fx: [], ...el, p: el.p ?? {} })) });

/* `job` is what server/renderer.blood wrote: `do` is "picture" or "export", `design` the document as it was when the request
   arrived, `page` a page's ID, "all" or nothing. The answer is { type, facts, data } with `data` a Blob. */
export async function draw(job, { engine, wait = FONT_WAIT, canvas = () => document.createElement("canvas"), blob = (c) => new Promise((done, fail) => c.toBlob((b) => (b ? done(b) : fail(new Error("The picture could not be made. Try a smaller width."))), "image/png")) }) {
  const { design } = job, kinds = { ...design.kinds, ...KINDS }, pages = design.pages.map(whole), probe = canvas().getContext("2d");
  // Every page of a picture, sheet or exported file draws from the same program budget.
  const budget = { remaining: PROGRAM_TIME };
  for (const p of pages) if (!(p.w > 0 && p.h > 0)) throw new Error("Give the page a width and a height.");
  // A sheet or export waits for its fonts together. A disconnected network gets one wait, even with many pages.
  const missing = new Map();
  const prepare = list => Promise.all(list.map(async page => missing.set(page.id, await typefaces(probe, page, kinds, wait))));
  const paint = async (page, k, crop) => {
    const art = await engine.exportPage(page, kinds, k, crop, budget);
    art.facts = factsOf(page, [...missing.get(page.id), ...art.notes], engine.texts(page, kinds), crop);
    return art;
  };
  const one = (id) => pages.find((p) => p.id === id) ?? (() => { throw new Error("Page is missing. Run desma show to find its ID."); })();

  if (job.do === "export") {
    const facts = [], list = job.page ? [one(job.page)] : pages, made = {};
    await prepare(list);
    const file = await exportFile(design, list, { type: job.type === "zip" ? "png" : job.type, k: job.scale || 1, clear: !!job.clear, packed: job.type === "zip" },
      async (page, k) => { const art = await paint(page, k); made[page.id] = art.facts.filter((l) => l.startsWith("note ")); return art; },
      (page, art) => facts.push(`page ${line(page.id)} ${size(page.w, page.h)}, picture ${size(art.width, art.height)}`, ...made[page.id]));
    return { type: file.data.type, facts, data: file.data };
  }

  const width = Math.min(LARGEST, job.width || 1200);
  if (job.page === "all") {
    await prepare(pages);
    const plan = sheetOf(pages, width), sheet = canvas(), ctx = sheet.getContext("2d"), facts = [`sheet ${size(plan.W, plan.H)}, ${pages.length} ${pages.length === 1 ? "page" : "pages"}`];
    sheet.width = plan.W; sheet.height = plan.H; ctx.fillStyle = "#D4D4D4"; ctx.fillRect(0, 0, plan.W, plan.H);
    for (const [i, page] of pages.entries()) {
      const at = plan.cells[i], art = await paint(page, at.k);
      ctx.drawImage(art, at.x, at.y, at.w, at.h); art.width = art.height = 0;
      ctx.fillStyle = "#1A1A1A"; ctx.font = `600 ${plan.label}px system-ui, sans-serif`; ctx.textBaseline = "top"; ctx.fillText(String(i + 1), at.x, at.at);
      facts.push(`page ${line(page.id)} ${size(page.w, page.h)}, number ${i + 1}, picture ${size(at.w, at.h)}`, ...art.facts);
    }
    const data = await blob(sheet); sheet.width = sheet.height = 0;
    return { type: "image/png", facts, data };
  }

  const page = one(job.page), crop = job.crop ? { x: job.crop[0], y: job.crop[1], w: job.crop[2], h: job.crop[3] } : undefined;
  if (crop && !touches({ ...crop, r: 0 }, { x: 0, y: 0, w: page.w, h: page.h })) throw new Error(`The crop is outside the page, which is ${size(page.w, page.h)}.`);
  await prepare([page]);
  const art = await paint(page, width / (crop?.w ?? page.w), crop), data = await blob(art);
  const facts = [`page ${line(page.id)} ${size(page.w, page.h)}, ${crop ? `crop ${job.crop.map(num).join(",")}, ` : ""}picture ${size(art.width, art.height)}`, ...art.facts];
  art.width = art.height = 0; probe.canvas.width = 0;
  return { type: "image/png", facts, data };
}
