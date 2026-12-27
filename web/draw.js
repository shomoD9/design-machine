/* Answers the server's requests to draw, one at a time. draw.html loads it in the web view of "desma draw" (server/draw.m), and
   server/renderer.blood is the other end: it sends the number of a request over one open stream, this page fetches what it is
   about, pictures.js draws it, and the answer goes back. The key in the address belongs to this one process, so that a page
   someone opened in a browser, or a process the server gave up on, can never take a request. */
import { createEngine } from "./engine.js";
import { KINDS } from "./kinds.js";
import { draw } from "./pictures.js";
import { ownFont, useServerFonts } from "./ui.js";

const LARGEST_FILE = 39 * 1024 * 1024; // The server takes 40 MB with everything around it.
const MANY = 12; // Every program keeps a worker with a heap of its own. After this many different ones they all start afresh.
const BEAT = 5000; // While it draws, the page says this often that it is still alive.

const stop = () => globalThis.webkit?.messageHandlers?.draw?.postMessage("stop");
// This page always opens on desma.
useServerFonts();
let engine = createEngine({ serverFonts: true });

// The programs a request drew with, so that the workers of a design nobody asks about any more do not stay.
const met = new Set();
function tidy(design) {
  for (const page of design.pages) for (const el of page.els) for (const id of [el.kind, ...(el.fx ?? []).map((fx) => fx.kind)]) met.add(`${id} ${design.kinds?.[id]?.code ?? ""}`);
  if (met.size <= MANY) return;
  engine.dispose(); engine = createEngine({ serverFonts: true }); met.clear();
}

async function answer(id) {
  const at = `/api/draw/${encodeURIComponent(id)}`, beat = setInterval(() => fetch(at, { method: "POST" }).catch(() => {}), BEAT);
  let body, type = "application/x-desma-drawing";
  try {
    const reply = await fetch(at);
    if (!reply.ok) return; // Whoever asked has gone.
    const job = await reply.json();
    // The typefaces a brand keeps as files answer to their names from here on, as they do in the editor.
    for (const font of job.fonts ?? []) ownFont(font.name, font.files);
    engine.useBrandFonts(job.fonts ?? []);
    const { type: kind, facts, data } = await draw(job, { engine });
    if (data.size > LARGEST_FILE) throw new Error(`The file would be ${Math.ceil(data.size / 1048576)} MB, and desma makes files of up to 39 MB. Ask for one page or a smaller scale.`);
    // One line says what the bytes after it are.
    body = new Blob([JSON.stringify({ type: kind, facts }), "\n", data]);
    tidy(job.design);
  } catch (error) { body = error?.message || String(error); type = "text/plain"; }
  finally { clearInterval(beat); }
  await fetch(`/api/answers/${encodeURIComponent(id)}`, { method: "PUT", headers: { "Content-Type": type }, body });
}

// Text and shapes use the main canvas. Bring up its drawing and bitmap paths with a system face before asking for work.
// The scratch page has no files or effects and cannot request a typeface from the network.
async function ready() {
  const box = { x: 0, y: 0, w: 12, h: 12 };
  const scratch = await engine.exportPage({ ...box, els: [
    { ...box, id: "shape", kind: "shape", p: {} },
    { ...box, id: "text", kind: "text", p: { text: "a", font: "sans-serif", size: 8 } },
  ] }, KINDS);
  scratch.width = scratch.height = 0;
}
const entry = new URLSearchParams(location.hash.slice(1));
if (entry.has("warm")) await ready().catch(() => {});

const key = entry.get("key") ?? "";
const stream = new EventSource(`/api/draw?key=${encodeURIComponent(key)}`);
// The server sends the next request only after this one's answer. The chain keeps the order if it ever sends two.
let last = Promise.resolve();
stream.addEventListener("draw", (event) => { const { id } = JSON.parse(event.data); last = last.then(() => answer(id)).catch(() => {}); });
// The stream ends when the server has ended or has no use for this process any more.
stream.addEventListener("error", stop);
