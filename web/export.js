/* Makes the file a design leaves as: a picture of one page, a PDF, or a zip with a picture for each page. The editor's
   Download button calls it, and so does pictures.js for "desma export", so both give the same file. files.js writes the bytes. */
import { pdf, zip } from "./files.js";

const blobOf = (canvas, type) => new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error("The page is too large to save. Try a smaller size."))), type, 0.92));
// What a page or a design is called on disk.
export const clean = (name) => String(name ?? "").replace(/[^\p{L}\p{N}_ -]+/gu, "").replace(/\s+/g, " ").trim() || "design";

/* `paint(page, k)` draws one page on a canvas. `type` is png, jpg or pdf. Several pages become one PDF or one zip, and `packed`
   asks for a zip of a single page too. `clear` leaves the background of a PNG out. JPEG has no clear parts, so a page
   without a background gets a white one. Pages are drawn one after another, and each canvas is given back, to keep memory low.
   `drawn` hears of every page as it is ready, with its canvas still whole. */
export async function exportFile(design, pages, { type = "png", k = 1, clear = false, packed = pages.length > 1 && type !== "pdf" }, paint, drawn = () => {}) {
  const ext = type === "png" ? "png" : "jpg", several = packed || type === "pdf", done = [];
  for (const p of pages) {
    const c = await paint({ ...p, bg: type === "png" ? (clear ? "none" : p.bg) : p.bg === "none" ? "#FFFFFF" : p.bg }, k);
    const b = await blobOf(c, type === "png" ? "image/png" : "image/jpeg");
    done.push({ p, w: c.width, h: c.height, data: several ? new Uint8Array(await b.arrayBuffer()) : b });
    drawn(p, c); c.width = c.height = 0;
  }
  const name = pages.length > 1 ? design.name : `${design.name} ${pages[0].name}`;
  if (type === "pdf") return { name: `${clean(name)}.pdf`, data: new Blob([pdf(done.map(({ p, w, h, data }) => ({ w: p.w, h: p.h, jpeg: data, pw: w, ph: h })), design.name)], { type: "application/pdf" }) };
  if (packed) return { name: `${clean(name)}.zip`, data: new Blob([zip(done.map(({ p, data }, i) => ({ name: `${i + 1} ${clean(p.name)}.${ext}`, data })))], { type: "application/zip" }) };
  return { name: `${clean(name)}.${ext}`, data: done[0].data };
}
